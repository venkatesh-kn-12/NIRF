import { connectDB } from "@/lib/db";
import { logAuditEvent } from "@/lib/audit";
import { ScopusCheckpoint } from "@/models/ScopusCheckpoint";
import { ScopusStaging } from "@/models/ScopusStaging";
import { Publication, PublicationType } from "@/models/Publication";
import {
  ScopusApiError,
  ScopusClient,
  ScopusConfig,
  loadScopusConfigFromEnv,
} from "./scopusClient";

export interface FetchPublicationsOptions {
  cycleId: string;
  department?: string;
  userId?: string;
  config?: ScopusConfig;
  fetchFn?: typeof fetch;
  resetCheckpoint?: boolean;
  sourceOverride?: "SCOPUS" | "SYNTHETIC";
}

export interface FetchPublicationsSummary {
  ok: boolean;
  cycleId: string;
  snapshotDate: string;
  authMode: string;
  totalFetched: number;
  totalUpserted: number;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  stoppedEarlyForQuota: boolean;
  queries: Array<{
    afid: string;
    query: string;
    status: string;
    fetchedCount: number;
    totalResults: number;
  }>;
  error?: string;
}

function mapDoctypeToPubType(doctype: string): PublicationType {
  const d = doctype.toLowerCase();
  if (d.includes("article") || d.includes("review") || d === "ar" || d === "re") return "JOURNAL";
  if (d.includes("conference") || d === "cp") return "CONFERENCE";
  if (d.includes("book") || d.includes("chapter") || d === "ch") return "BOOK_CHAPTER";
  return "OTHER";
}

export async function fetchPublications(
  afids: string[],
  yearFrom: number,
  yearTo: number,
  options: FetchPublicationsOptions
): Promise<FetchPublicationsSummary> {
  await connectDB();

  const config = options.config || loadScopusConfigFromEnv();
  const client = new ScopusClient(config, options.fetchFn || fetch);
  const authMode = options.sourceOverride === "SYNTHETIC" ? "SYNTHETIC" : client.getAuthMode();
  if (authMode === "UNCONFIGURED") {
    return {
      ok: false,
      cycleId: options.cycleId,
      snapshotDate: new Date().toISOString(),
      authMode,
      totalFetched: 0,
      totalUpserted: 0,
      quotaRemaining: null,
      quotaResetAt: null,
      stoppedEarlyForQuota: false,
      queries: [],
      error: "SCOPUS_API_KEY is not configured in .env.local",
    };
  }

  const department = options.department || "MCA";
  const snapshotDate = new Date();
  let totalFetched = 0;
  let totalUpserted = 0;
  let quotaRemaining: number | null = null;
  let quotaResetAt: string | null = null;
  let stoppedEarlyForQuota = false;
  const querySummaries: FetchPublicationsSummary["queries"] = [];

  for (const afid of afids) {
    const query = `AF-ID(${afid}) AND PUBYEAR > ${yearFrom - 1} AND PUBYEAR < ${yearTo + 1}`;
    let cp = await ScopusCheckpoint.findOne({ cycleId: options.cycleId, query });

    if (options.resetCheckpoint && cp) {
      cp.nextCursor = "*";
      cp.fetchedCount = 0;
      cp.status = "IN_PROGRESS";
      cp.lastError = undefined;
      await cp.save();
    }

    if (!cp) {
      cp = await ScopusCheckpoint.create({
        cycleId: options.cycleId,
        afid,
        yearFrom,
        yearTo,
        query,
        nextCursor: "*",
        fetchedCount: 0,
        totalResults: 0,
        status: "IN_PROGRESS",
        snapshotDate,
      });
    } else if (cp.status === "COMPLETED" && !options.resetCheckpoint) {
      querySummaries.push({
        afid,
        query,
        status: cp.status,
        fetchedCount: cp.fetchedCount,
        totalResults: cp.totalResults,
      });
      continue;
    }

    let cursor: string | undefined = cp.nextCursor || "*";

    try {
      while (cursor) {
        const page = await client.requestSearch({
          query,
          view: "STANDARD",
          count: 200,
          cursor,
        });

        quotaRemaining = page.quotaRemaining ?? quotaRemaining;
        quotaResetAt = page.quotaResetAt ?? quotaResetAt;
        cp.totalResults = page.totalResults;
        cp.quotaRemaining = quotaRemaining;
        cp.quotaResetAt = quotaResetAt;
        cp.snapshotDate = snapshotDate;

        for (const entry of page.entries) {
          await ScopusStaging.updateOne(
            { eid: entry.eid, cycleId: options.cycleId },
            {
              $set: {
                doi: entry.doi,
                title: entry.title,
                year: entry.year,
                doctype: entry.doctype,
                sourceTitle: entry.sourceTitle,
                issn: entry.issn,
                citedByCount: entry.citedByCount,
                snapshotDate,
                query,
                authMode,
                source: options.sourceOverride || "SCOPUS",
                department,
              },
              $setOnInsert: {
                approvalStatus: "PENDING",
                uploadedBy: options.userId || null,
              },
            },
            { upsert: true }
          );
          totalUpserted++;
        }

        totalFetched += page.entries.length;
        cp.fetchedCount += page.entries.length;

        if (page.entries.length === 0 || !page.nextCursor || page.nextCursor === cursor) {
          cp.nextCursor = null;
          cp.status = "COMPLETED";
          await cp.save();
          break;
        }

        cursor = page.nextCursor;
        cp.nextCursor = cursor;
        cp.status = "IN_PROGRESS";
        await cp.save();
      }

      querySummaries.push({
        afid,
        query,
        status: cp.status,
        fetchedCount: cp.fetchedCount,
        totalResults: cp.totalResults,
      });
    } catch (err) {
      if (err instanceof ScopusApiError && err.code === "QUOTA_LOW_STOP") {
        stoppedEarlyForQuota = true;
        quotaRemaining = err.quotaRemaining;
        quotaResetAt = err.quotaResetAt;
        cp.status = "PAUSED_QUOTA";
        cp.quotaRemaining = err.quotaRemaining;
        cp.quotaResetAt = err.quotaResetAt;
        cp.lastError = err.message;
        await cp.save();
        querySummaries.push({
          afid,
          query,
          status: cp.status,
          fetchedCount: cp.fetchedCount,
          totalResults: cp.totalResults,
        });
        break;
      }

      cp.status = "FAILED";
      cp.lastError = err instanceof Error ? err.message : "Scopus fetch failed";
      await cp.save();
      throw err;
    }
  }

  return {
    ok: true,
    cycleId: options.cycleId,
    snapshotDate: snapshotDate.toISOString(),
    authMode,
    totalFetched,
    totalUpserted,
    quotaRemaining,
    quotaResetAt,
    stoppedEarlyForQuota,
    queries: querySummaries,
  };
}

export async function approveScopusStaging(params: {
  cycleId: string;
  action: "APPROVE" | "REJECT";
  ids?: string[];
  approveAll?: boolean;
  adminUserId: string;
  adminEmail?: string;
  department?: string;
}): Promise<{ processed: number; publicationsUpserted: number }> {
  await connectDB();
  const department = params.department || "MCA";
  const filter: Record<string, any> = { cycleId: params.cycleId };
  if (!params.approveAll && params.ids && params.ids.length > 0) {
    filter._id = { $in: params.ids };
  } else if (params.approveAll) {
    filter.approvalStatus = "PENDING";
  }

  const rows = await ScopusStaging.find(filter);
  let publicationsUpserted = 0;

  for (const row of rows) {
    if (params.action === "APPROVE") {
      const pubYear = row.year || Number(params.cycleId.replace(/\D/g, "")) - 2 || 2023;
      const existing = await Publication.findOne({
        department,
        $or: [
          { documentId: row.eid },
          { "indexingList.recordId": row.eid },
          ...(row.doi ? [{ normalizedDoi: row.doi.toLowerCase() }] : []),
        ],
      });

      const indexingEntry = {
        sourceName: "SCOPUS" as const,
        recordId: row.eid,
        url: `https://www.scopus.com/record/display.uri?eid=${encodeURIComponent(row.eid)}`,
        referenceYear: pubYear,
        provenance: "EXTERNAL_SOURCE" as const,
        retrievedAt: row.snapshotDate,
      };

      if (existing) {
        existing.citationCount = row.citedByCount;
        existing.citationSource = "SCOPUS_LIFETIME_CITED_BY_NOT_WINDOWED";
        existing.citationWindow = "LIFETIME_CITED_BY_NOT_WINDOWED";
        existing.citationRetrievedAt = row.snapshotDate;
        existing.status = "APPROVED";
        existing.updatedBy = params.adminUserId as any;
        await existing.save();
      } else {
        await Publication.create({
          title: row.title,
          publicationType: mapDoctypeToPubType(row.doctype),
          journalOrConference: row.sourceTitle || "Scopus Indexed Venue",
          issnOrIsbn: row.issn || "",
          pubStatus: "PUBLISHED",
          publicationYear: pubYear,
          datePrecision: "YEAR",
          doi: row.doi || "",
          normalizedDoi: row.doi ? row.doi.toLowerCase() : null,
          documentId: row.eid,
          authorsList: [],
          authors: [],
          internalFaculty: [],
          indexingList: [indexingEntry],
          indexing: row.source === "SYNTHETIC" ? "SCOPUS_SYNTHETIC" : "SCOPUS",
          quartiles: [], // TOP25P not available from STANDARD view -> stays PENDING_INPUT
          citationCount: row.citedByCount,
          citationMeasurementDate: row.snapshotDate,
          citationWindow: "LIFETIME_CITED_BY_NOT_WINDOWED",
          citationSource: "SCOPUS_LIFETIME_CITED_BY_NOT_WINDOWED",
          citationRetrievedAt: row.snapshotDate,
          retractionStatus: "UNKNOWN", // Pret stays PENDING_INPUT until verified
          academicYear: `${pubYear}-${String(pubYear + 1).slice(-2)}`,
          department,
          createdBy: params.adminUserId,
          updatedBy: params.adminUserId,
          status: "APPROVED",
        });
      }
      publicationsUpserted++;
      row.approvalStatus = "APPROVED";
      row.approvedBy = params.adminUserId as any;
      row.approvedAt = new Date();
      await row.save();
    } else {
      row.approvalStatus = "REJECTED";
      row.approvedBy = params.adminUserId as any;
      row.approvedAt = new Date();
      await row.save();
    }
  }

  await logAuditEvent({
    action: params.action === "APPROVE" ? "approval" : "rejection",
    userId: params.adminUserId,
    userEmail: params.adminEmail,
    userRole: "DEPARTMENT_ADMIN",
    department,
    resourceType: "ScopusStaging",
    resourceId: params.cycleId,
    details: {
      processed: rows.length,
      publicationsUpserted,
    },
    status: "SUCCESS",
  });

  return { processed: rows.length, publicationsUpserted };
}
