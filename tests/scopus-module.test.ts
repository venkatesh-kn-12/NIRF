import assert from "node:assert/strict";
import fsSync from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { NextRequest } from "next/server";

for (const line of fsSync.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
}

import { connectDB } from "../src/lib/db";
import { User } from "../src/models/User";
import { Session } from "../src/models/Session";
import { ScopusCheckpoint } from "../src/models/ScopusCheckpoint";
import { ScopusStaging } from "../src/models/ScopusStaging";
import { Publication } from "../src/models/Publication";
import { hashPassword } from "../src/lib/auth";
import {
  RateLimiter5Rps,
  ScopusClient,
  ScopusConfig,
  runScopusPreflight,
} from "../src/services/scopus/scopusClient";
import {
  approveScopusStaging,
  fetchPublications,
} from "../src/services/scopus/scopusFetchService";
import { resolveApprovedMetricInputs } from "../src/services/metrics/inputResolver";
import { evaluateMetric } from "../src/services/metrics/formulaEvaluator";
import { GET as preflightGet } from "../src/app/api/scopus/preflight/route";
import { POST as fetchPost } from "../src/app/api/scopus/fetch/route";
import { GET as stagingGet, POST as stagingPost } from "../src/app/api/scopus/staging/route";

// Recorded offline SYNTHETIC Elsevier Scopus Search fixtures (zero network calls)
const SYNTHETIC_PAGE_1 = {
  "search-results": {
    "opensearch:totalResults": "3",
    cursor: { "@current": "*", "@next": "CURSOR_PAGE_2" },
    entry: [
      {
        eid: "2-s2.0-85000000001",
        "prism:doi": "10.1000/synth.001",
        "dc:title": "SYNTHETIC: Graph Neural Networks for Academic Ranking",
        "prism:coverDate": "2023-06-15",
        subtypeDescription: "Article",
        "prism:publicationName": "Synthetic Journal of Computing",
        "prism:issn": "1234-5678",
        "citedby-count": "14",
      },
      {
        eid: "2-s2.0-85000000002",
        "prism:doi": "10.1000/synth.002",
        "dc:title": "SYNTHETIC: Distributed Ledger Auditing",
        "prism:coverDate": "2022-11-01",
        subtypeDescription: "Conference Paper",
        "prism:publicationName": "Synthetic IEEE Conf",
        "prism:eIssn": "9876-5432",
        "citedby-count": "6",
      },
    ],
  },
};

const SYNTHETIC_PAGE_2 = {
  "search-results": {
    "opensearch:totalResults": "3",
    cursor: { "@current": "CURSOR_PAGE_2", "@next": "CURSOR_PAGE_2" },
    entry: [
      {
        eid: "2-s2.0-85000000003",
        "prism:doi": "10.1000/synth.003",
        "dc:title": "SYNTHETIC: Cloud Telemetry Optimization",
        "prism:coverDate": "2021-04-10",
        subtypeDescription: "Article",
        "prism:publicationName": "Synthetic Systems Review",
        "prism:issn": "2222-3333",
        "citedby-count": "5",
      },
    ],
  },
};

function makeAuthReq(url: string, token: string, method = "GET", body?: string) {
  return new NextRequest(url, {
    method,
    body,
    headers: {
      cookie: `nirf_session=${token}`,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
  });
}

async function run() {
  const uri = process.env.MONGODB_URI || "";
  assert.ok(uri.endsWith("_dcs_test"), `Safety abort: expected _dcs_test DB, got ${uri}`);
  await connectDB();

  // 1. Test RateLimiter <= 5 req/s (min 200ms spacing)
  const limiter = new RateLimiter5Rps(200);
  const t0 = Date.now();
  await limiter.waitTurn();
  await limiter.waitTurn();
  const elapsed = Date.now() - t0;
  assert.ok(elapsed >= 180, `Expected >=180ms spacing for 5 rps limiter, got ${elapsed}ms`);
  console.log("[1/6] RateLimiter 5 req/s PASS");

  // 2. Test scopusClient headers, 429 retry/backoff, and quota low stop
  const testCfg: ScopusConfig = {
    apiKey: "dummy-offline-key",
    instToken: "dummy-inst-token",
    afids: ["60099999"],
    baseUrl: "https://api.elsevier.com/content/search/scopus",
    minQuotaRemaining: 25,
  };

  let retryCalls = 0;
  const retryFetch: typeof fetch = async (_url, init) => {
    const h = (init?.headers || {}) as Record<string, string>;
    assert.equal(h["X-ELS-APIKey"], "dummy-offline-key");
    assert.equal(h["X-ELS-Insttoken"], "dummy-inst-token");
    assert.equal(h["Accept"], "application/json");
    retryCalls++;
    if (retryCalls === 1) {
      return new Response("Rate limit", { status: 429, headers: { "Retry-After": "0" } });
    }
    return new Response(JSON.stringify(SYNTHETIC_PAGE_2), {
      status: 200,
      headers: { "Content-Type": "application/json", "X-RateLimit-Remaining": "500", "X-RateLimit-Reset": "1800000000" },
    });
  };
  const client = new ScopusClient(testCfg, retryFetch, new RateLimiter5Rps(10), 2);
  const retriedPage = await client.requestSearch({ query: "AF-ID(60099999)", view: "STANDARD", count: 200, cursor: "*" });
  assert.equal(retryCalls, 2);
  assert.equal(retriedPage.entries.length, 1);

  // Preflight 403 entitlement check + valid preflight check
  const forbiddenFetch: typeof fetch = async () => new Response("Forbidden", { status: 403 });
  const pf403 = await runScopusPreflight(testCfg, forbiddenFetch);
  assert.equal(pf403.ok, false);
  assert.equal(pf403.errorCode, "FORBIDDEN_ENTITLEMENT");

  const okPreflightFetch: typeof fetch = async () =>
    new Response(JSON.stringify(SYNTHETIC_PAGE_1), {
      status: 200,
      headers: { "X-RateLimit-Remaining": "900", "X-RateLimit-Reset": "1800000000" },
    });
  const pfOk = await runScopusPreflight(testCfg, okPreflightFetch);
  assert.equal(pfOk.ok, true);
  assert.equal(pfOk.authMode, "INSTTOKEN");
  assert.equal(pfOk.entitledCompleteView, true);
  assert.equal(pfOk.afidResults[0].totalResults, 3);
  console.log("[2/6] scopusClient retry, headers, and preflight contract PASS");

  // 3. Test resumable checkpoint (pause on low quota -> resume from CURSOR_PAGE_2)
  const testCycle = "cycle-2025";
  const admin = await User.findOne({ email: "admin@dsatm.edu" });
  assert.ok(admin, "admin@dsatm.edu must exist");

  let facultyUser = await User.findOne({ email: "scopus.test.faculty@dsatm.local" });
  if (!facultyUser) {
    facultyUser = await User.create({
      name: "Scopus Test Faculty",
      email: "scopus.test.faculty@dsatm.local",
      passwordHash: await hashPassword("TestPass@123"),
      role: "FACULTY_CONTRIBUTOR",
      department: "MCA",
      employeeId: "SCOPUS-FAC-1",
      isActive: true,
    });
  }
  const facToken = crypto.randomBytes(16).toString("hex");
  await Session.create({
    userId: facultyUser._id,
    token: facToken,
    role: "FACULTY_CONTRIBUTOR",
    department: "MCA",
    expiresAt: new Date(Date.now() + 3600_000),
    userAgent: "scopus-test",
  });

  try {
    // RBAC checks (Faculty gets 403 on all Scopus endpoints)
    assert.equal((await preflightGet(makeAuthReq("http://localhost:3000/api/scopus/preflight", facToken))).status, 403);
    assert.equal((await fetchPost(makeAuthReq("http://localhost:3000/api/scopus/fetch", facToken, "POST", "{}"))).status, 403);
    assert.equal((await stagingGet(makeAuthReq("http://localhost:3000/api/scopus/staging", facToken))).status, 403);
    assert.equal((await stagingPost(makeAuthReq("http://localhost:3000/api/scopus/staging", facToken, "POST", "{}"))).status, 403);
    console.log("[3/6] Scopus Admin-only RBAC PASS");

    // Clean any previous synthetic test rows
    await ScopusCheckpoint.deleteMany({ afid: "60099999" });
    await ScopusStaging.deleteMany({ source: "SYNTHETIC" });
    await Publication.deleteMany({ documentId: { $in: ["2-s2.0-85000000001", "2-s2.0-85000000002", "2-s2.0-85000000003"] } });

    // Page 1 returns low quota (20 <= 25) -> stops safely with PAUSED_QUOTA
    const lowQuotaFetch: typeof fetch = async () =>
      new Response(JSON.stringify(SYNTHETIC_PAGE_1), {
        status: 200,
        headers: { "X-RateLimit-Remaining": "20", "X-RateLimit-Reset": "1800000000" },
      });
    const pauseSummary = await fetchPublications(["60099999"], 2021, 2023, {
      cycleId: testCycle,
      userId: String(admin._id),
      config: testCfg,
      fetchFn: lowQuotaFetch,
      sourceOverride: "SYNTHETIC",
    });
    assert.equal(pauseSummary.stoppedEarlyForQuota, true);

    // Resume from checkpoint with healthy quota -> fetches Page 2 and completes
    const resumeFetch: typeof fetch = async (url) => {
      const u = new URL(String(url));
      const c = u.searchParams.get("cursor");
      const payload = c === "CURSOR_PAGE_2" ? SYNTHETIC_PAGE_2 : SYNTHETIC_PAGE_1;
      return new Response(JSON.stringify(payload), {
        status: 200,
        headers: { "X-RateLimit-Remaining": "800", "X-RateLimit-Reset": "1800000000" },
      });
    };
    const resumeSummary = await fetchPublications(["60099999"], 2021, 2023, {
      cycleId: testCycle,
      userId: String(admin._id),
      config: testCfg,
      fetchFn: resumeFetch,
      sourceOverride: "SYNTHETIC",
    });
    assert.equal(resumeSummary.stoppedEarlyForQuota, false);
    assert.equal(await ScopusStaging.countDocuments({ source: "SYNTHETIC", cycleId: testCycle }), 3);
    console.log("[4/6] Resumable cursor checkpoint & eid upsert PASS");

    // 4. Approve staging -> Publication -> verify PU & QP wiring
    const appRes = await approveScopusStaging({
      cycleId: testCycle,
      action: "APPROVE",
      approveAll: true,
      adminUserId: String(admin._id),
      adminEmail: admin.email,
      department: "MCA",
    });
    assert.equal(appRes.publicationsUpserted, 3);

    const inputs = await resolveApprovedMetricInputs("2023-24");
    const pu = evaluateMetric("PU", inputs);
    const qp = evaluateMetric("QP", inputs);
    assert.equal(pu.status, "COMPUTED");
    assert.ok(pu.result.trace.notes?.includes("SCOPUS_ONLY_ESTIMATE"), "PU must be labelled SCOPUS_ONLY_ESTIMATE");
    assert.equal(qp.status, "COMPUTED");
    assert.ok(qp.result.trace.notes?.includes("LIFETIME_CITED_BY_NOT_WINDOWED"), "QP must be labelled LIFETIME_CITED_BY_NOT_WINDOWED");
    assert.ok(qp.result.trace.notes?.includes("TOP25P=PENDING_INPUT"), "QP must mark TOP25P as PENDING_INPUT");
    assert.ok(qp.result.trace.notes?.includes("Pret=PENDING_INPUT"), "QP must mark Pret as PENDING_INPUT");
    console.log("[5/6] Staging approval & PU/QP Scopus labels PASS");

    // 5. Missing key -> PENDING_INPUT (never 0)
    await Publication.deleteMany({ documentId: { $in: ["2-s2.0-85000000001", "2-s2.0-85000000002", "2-s2.0-85000000003"] } });
    const prevKey = process.env.SCOPUS_API_KEY;
    delete process.env.SCOPUS_API_KEY;
    const missingInputs = await resolveApprovedMetricInputs("2023-24");
    const puMissing = evaluateMetric("PU", missingInputs);
    const qpMissing = evaluateMetric("QP", missingInputs);
    assert.equal(puMissing.status, "PENDING_INPUT");
    assert.equal(qpMissing.status, "PENDING_INPUT");
    assert.ok(puMissing.result.trace.blockers?.[0].includes("SCOPUS_API_KEY"));
    if (prevKey) process.env.SCOPUS_API_KEY = prevKey;
    console.log("[6/6] Missing SCOPUS_API_KEY -> PENDING_INPUT (never 0) PASS");
  } finally {
    await Session.deleteMany({ userAgent: "scopus-test" });
    await User.deleteMany({ email: "scopus.test.faculty@dsatm.local" });
    await ScopusCheckpoint.deleteMany({ afid: "60099999" });
    await ScopusStaging.deleteMany({ source: "SYNTHETIC" });
    await Publication.deleteMany({ documentId: { $in: ["2-s2.0-85000000001", "2-s2.0-85000000002", "2-s2.0-85000000003"] } });
  }

  console.log("ALL SCOPUS MODULE CONTRACT TESTS PASSED.");
  process.exit(0);
}

run().catch((err) => {
  console.error("SCOPUS TEST FAILED:", err);
  process.exit(1);
});
