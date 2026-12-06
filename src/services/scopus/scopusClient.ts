export interface ScopusConfig {
  apiKey: string;
  instToken?: string;
  afids: string[];
  baseUrl: string;
  minQuotaRemaining: number;
}

export interface ScopusEntry {
  eid: string;
  doi?: string;
  title: string;
  year: number | null;
  doctype: string;
  sourceTitle: string;
  issn?: string;
  citedByCount: number | null;
}

export interface ScopusPageResult {
  entries: ScopusEntry[];
  totalResults: number;
  nextCursor: string | null;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
}

export interface ScopusPreflightResult {
  ok: boolean;
  keyConfigured: boolean;
  authMode: "INSTTOKEN" | "IP_OR_APIKEY" | "UNCONFIGURED";
  entitledCompleteView: boolean;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  afidResults: Array<{ afid: string; totalResults: number | null; error?: string }>;
  errorCode?: string;
  message: string;
}

export class ScopusApiError extends Error {
  status: number;
  code: string;
  quotaRemaining: number | null;
  quotaResetAt: string | null;

  constructor(
    message: string,
    status: number,
    code: string,
    quotaRemaining: number | null = null,
    quotaResetAt: string | null = null
  ) {
    super(message);
    this.status = status;
    this.code = code;
    this.quotaRemaining = quotaRemaining;
    this.quotaResetAt = quotaResetAt;
  }
}

export function loadScopusConfigFromEnv(): ScopusConfig {
  const apiKey = (process.env.SCOPUS_API_KEY || "").trim();
  const instToken = (process.env.SCOPUS_INSTTOKEN || "").trim() || undefined;
  const afids = (process.env.SCOPUS_AFIDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  return {
    apiKey,
    instToken,
    afids,
    baseUrl: "https://api.elsevier.com/content/search/scopus",
    minQuotaRemaining: Number(process.env.SCOPUS_MIN_QUOTA_REMAINING || 25),
  };
}

/**
 * Token-bucket / min-spacing limiter enforcing <= 5 req/s (Elsevier limit is 9 req/s).
 */
export class RateLimiter5Rps {
  private lastCallMs = 0;
  private readonly minIntervalMs: number;

  constructor(minIntervalMs = 200) {
    this.minIntervalMs = minIntervalMs;
  }

  async waitTurn(): Promise<void> {
    const now = Date.now();
    const waitMs = Math.max(0, this.lastCallMs + this.minIntervalMs - now);
    if (waitMs > 0) {
      await new Promise((r) => setTimeout(r, waitMs));
    }
    this.lastCallMs = Date.now();
  }
}

function parseQuotaHeaders(headers: Headers): {
  quotaRemaining: number | null;
  quotaResetAt: string | null;
} {
  const remRaw = headers.get("X-RateLimit-Remaining") ?? headers.get("x-ratelimit-remaining");
  const resetRaw = headers.get("X-RateLimit-Reset") ?? headers.get("x-ratelimit-reset");
  const quotaRemaining = remRaw !== null && remRaw !== "" && !Number.isNaN(Number(remRaw)) ? Number(remRaw) : null;
  let quotaResetAt: string | null = null;
  if (resetRaw) {
    const num = Number(resetRaw);
    quotaResetAt = !Number.isNaN(num) && num > 1_000_000_000
      ? new Date(num * 1000).toISOString()
      : resetRaw;
  }
  return { quotaRemaining, quotaResetAt };
}

function mapRawScopusEntry(raw: Record<string, any>): ScopusEntry | null {
  const eid = String(raw.eid || "").trim();
  if (!eid) return null;
  const coverDate = String(raw["prism:coverDate"] || "");
  const yrMatch = coverDate.match(/^(\d{4})/);
  const year = yrMatch ? Number(yrMatch[1]) : null;
  const citedRaw = raw["citedby-count"];
  const citedByCount = citedRaw !== undefined && citedRaw !== null && citedRaw !== "" && !Number.isNaN(Number(citedRaw))
    ? Number(citedRaw)
    : null;

  return {
    eid,
    doi: raw["prism:doi"] ? String(raw["prism:doi"]).trim() : undefined,
    title: String(raw["dc:title"] || "Untitled").trim(),
    year,
    doctype: String(raw.subtypeDescription || raw.subtype || "UNKNOWN").trim(),
    sourceTitle: String(raw["prism:publicationName"] || "").trim(),
    issn: raw["prism:issn"] ? String(raw["prism:issn"]).trim() : raw["prism:eIssn"] ? String(raw["prism:eIssn"]).trim() : undefined,
    citedByCount,
  };
}

export class ScopusClient {
  private readonly config: ScopusConfig;
  private readonly fetchFn: typeof fetch;
  private readonly limiter: RateLimiter5Rps;
  private readonly maxRetries: number;

  constructor(
    config: ScopusConfig = loadScopusConfigFromEnv(),
    fetchFn: typeof fetch = fetch,
    limiter: RateLimiter5Rps = new RateLimiter5Rps(200),
    maxRetries = 3
  ) {
    this.config = config;
    this.fetchFn = fetchFn;
    this.limiter = limiter;
    this.maxRetries = maxRetries;
  }

  getAuthMode(): "INSTTOKEN" | "IP_OR_APIKEY" | "UNCONFIGURED" {
    if (!this.config.apiKey) return "UNCONFIGURED";
    return this.config.instToken ? "INSTTOKEN" : "IP_OR_APIKEY";
  }

  private buildHeaders(): Record<string, string> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      "X-ELS-APIKey": this.config.apiKey,
    };
    if (this.config.instToken) {
      headers["X-ELS-Insttoken"] = this.config.instToken;
    }
    return headers;
  }

  async requestSearch(params: {
    query: string;
    view: "STANDARD" | "COMPLETE";
    count: number;
    cursor?: string;
  }): Promise<ScopusPageResult> {
    if (!this.config.apiKey) {
      throw new ScopusApiError("SCOPUS_API_KEY is not configured in .env.local", 401, "MISSING_API_KEY");
    }

    const url = new URL(this.config.baseUrl);
    url.searchParams.set("query", params.query);
    url.searchParams.set("view", params.view);
    url.searchParams.set("count", String(params.count));
    if (params.cursor) {
      url.searchParams.set("cursor", params.cursor);
    }

    let attempt = 0;
    while (true) {
      await this.limiter.waitTurn();
      const res = await this.fetchFn(url.toString(), {
        method: "GET",
        headers: this.buildHeaders(),
        signal: AbortSignal.timeout(20000),
      });

      const { quotaRemaining, quotaResetAt } = parseQuotaHeaders(res.headers);

      if (res.status === 429 || res.status >= 500) {
        if (attempt < this.maxRetries) {
          attempt++;
          const retryAfterSec = Number(res.headers.get("Retry-After") || "0");
          const backoffMs = retryAfterSec > 0 ? retryAfterSec * 1000 : 300 * Math.pow(2, attempt);
          await new Promise((r) => setTimeout(r, Math.min(backoffMs, 5000)));
          continue;
        }
        throw new ScopusApiError(
          `Scopus API error HTTP ${res.status} after ${attempt} retries`,
          res.status,
          res.status === 429 ? "RATE_LIMITED" : "SERVER_ERROR",
          quotaRemaining,
          quotaResetAt
        );
      }

      if (res.status === 401) {
        throw new ScopusApiError(
          "Scopus 401 Unauthorized: Invalid or inactive SCOPUS_API_KEY.",
          401,
          "UNAUTHORIZED",
          quotaRemaining,
          quotaResetAt
        );
      }

      if (res.status === 403) {
        throw new ScopusApiError(
          "Scopus 403 Forbidden: Institutional entitlement missing (connect to campus Wi-Fi IP whitelist or provide SCOPUS_INSTTOKEN).",
          403,
          "FORBIDDEN_ENTITLEMENT",
          quotaRemaining,
          quotaResetAt
        );
      }

      if (!res.ok) {
        throw new ScopusApiError(
          `Scopus API returned HTTP ${res.status}`,
          res.status,
          "HTTP_ERROR",
          quotaRemaining,
          quotaResetAt
        );
      }

      const data = (await res.json()) as Record<string, any>;
      const sr = data["search-results"] || {};
      const totalResults = Number(sr["opensearch:totalResults"] || 0);
      const rawEntries = Array.isArray(sr.entry) ? sr.entry : [];
      const entries = rawEntries
        .map(mapRawScopusEntry)
        .filter((e: ScopusEntry | null): e is ScopusEntry => e !== null);
      const nextCursor = sr.cursor?.["@next"] ? String(sr.cursor["@next"]) : null;

      if (quotaRemaining !== null && quotaRemaining <= this.config.minQuotaRemaining) {
        throw new ScopusApiError(
          `Scopus quota remaining (${quotaRemaining}) is at or below safety threshold (${this.config.minQuotaRemaining}). Stopping safely.`,
          429,
          "QUOTA_LOW_STOP",
          quotaRemaining,
          quotaResetAt
        );
      }

      return {
        entries,
        totalResults,
        nextCursor,
        quotaRemaining,
        quotaResetAt,
      };
    }
  }
}

export async function runScopusPreflight(
  config: ScopusConfig = loadScopusConfigFromEnv(),
  fetchFn: typeof fetch = fetch
): Promise<ScopusPreflightResult> {
  if (!config.apiKey) {
    return {
      ok: false,
      keyConfigured: false,
      authMode: "UNCONFIGURED",
      entitledCompleteView: false,
      quotaRemaining: null,
      quotaResetAt: null,
      afidResults: [],
      errorCode: "MISSING_API_KEY",
      message: "SCOPUS_API_KEY is missing in .env.local.",
    };
  }

  const client = new ScopusClient(config, fetchFn);
  const authMode = client.getAuthMode();
  const testQuery = config.afids.length > 0 ? `AF-ID(${config.afids[0]})` : "ALL(engineering)";

  let entitledCompleteView = false;
  let quotaRemaining: number | null = null;
  let quotaResetAt: string | null = null;

  try {
    const completeTest = await client.requestSearch({
      query: testQuery,
      view: "COMPLETE",
      count: 1,
    });
    entitledCompleteView = true;
    quotaRemaining = completeTest.quotaRemaining;
    quotaResetAt = completeTest.quotaResetAt;
  } catch (err) {
    if (err instanceof ScopusApiError && (err.status === 401 || err.status === 403)) {
      return {
        ok: false,
        keyConfigured: true,
        authMode,
        entitledCompleteView: false,
        quotaRemaining: err.quotaRemaining,
        quotaResetAt: err.quotaResetAt,
        afidResults: [],
        errorCode: err.code,
        message: err.message,
      };
    }
    return {
      ok: false,
      keyConfigured: true,
      authMode,
      entitledCompleteView: false,
      quotaRemaining: null,
      quotaResetAt: null,
      afidResults: [],
      errorCode: err instanceof ScopusApiError ? err.code : "PREFLIGHT_ERROR",
      message: err instanceof Error ? err.message : "Scopus preflight failed",
    };
  }

  const afidResults: Array<{ afid: string; totalResults: number | null; error?: string }> = [];
  for (const afid of config.afids) {
    try {
      const res = await client.requestSearch({
        query: `AF-ID(${afid})`,
        view: "STANDARD",
        count: 1,
      });
      quotaRemaining = res.quotaRemaining ?? quotaRemaining;
      quotaResetAt = res.quotaResetAt ?? quotaResetAt;
      afidResults.push({ afid, totalResults: res.totalResults });
    } catch (err) {
      afidResults.push({
        afid,
        totalResults: null,
        error: err instanceof Error ? err.message : "Failed to resolve AF-ID",
      });
    }
  }

  return {
    ok: true,
    keyConfigured: true,
    authMode,
    entitledCompleteView,
    quotaRemaining,
    quotaResetAt,
    afidResults,
    message: `Scopus preflight passed (${authMode}). COMPLETE view entitled. Resolved ${afidResults.length} AF-ID(s).`,
  };
}
