"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Database,
  Play,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

interface PreflightResult {
  ok: boolean;
  keyConfigured: boolean;
  authMode: string;
  entitledCompleteView: boolean;
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  afidResults: Array<{ afid: string; totalResults: number | null; error?: string }>;
  errorCode?: string;
  message: string;
}

interface StagingRow {
  _id: string;
  eid: string;
  doi?: string;
  title: string;
  year: number | null;
  doctype: string;
  sourceTitle: string;
  citedByCount: number | null;
  snapshotDate: string;
  source: "SCOPUS" | "SYNTHETIC";
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
}

interface CheckpointRow {
  _id: string;
  afid: string;
  query: string;
  status: string;
  fetchedCount: number;
  totalResults: number;
  quotaRemaining: number | null;
  snapshotDate: string;
}

export default function ScopusAdminPage() {
  const router = useRouter();
  const [cycleId, setCycleId] = useState("cycle-2025");
  const [preflight, setPreflight] = useState<PreflightResult | null>(null);
  const [loadingPreflight, setLoadingPreflight] = useState(false);
  const [fetching, setFetching] = useState(false);
  const [approving, setApproving] = useState(false);
  const [items, setItems] = useState<StagingRow[]>([]);
  const [checkpoints, setCheckpoints] = useState<CheckpointRow[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const loadStaging = useCallback(async () => {
    try {
      const res = await fetch(`/api/scopus/staging?cycleId=${encodeURIComponent(cycleId)}`);
      if (res.status === 401) {
        router.push("/login");
        return;
      }
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Forbidden");
      setItems(data.items || []);
      setCheckpoints(data.checkpoints || []);
      setCounts(data.counts || {});
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Failed to load Scopus staging");
    }
  }, [cycleId, router]);

  const runPreflightCheck = useCallback(async () => {
    setLoadingPreflight(true);
    setErrorMsg(null);
    try {
      const res = await fetch("/api/scopus/preflight");
      const data = await res.json();
      if (res.status === 403) {
        setErrorMsg(data.error || "Forbidden: Admin access required.");
        return;
      }
      setPreflight(data);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Preflight request failed");
    } finally {
      setLoadingPreflight(false);
    }
  }, []);

  useEffect(() => {
    runPreflightCheck();
    loadStaging();
  }, [runPreflightCheck, loadStaging]);

  const handleFetch = async () => {
    setFetching(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/scopus/fetch", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Scopus fetch failed");
      }
      setStatusMsg(
        `Fetched ${data.totalFetched} records (${data.totalUpserted} upserted) at ${data.snapshotDate}. Quota remaining: ${data.quotaRemaining ?? "N/A"}.`
      );
      await loadStaging();
      await runPreflightCheck();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Scopus fetch failed");
    } finally {
      setFetching(false);
    }
  };

  const handleDecision = async (action: "APPROVE" | "REJECT", opts: { ids?: string[]; approveAll?: boolean }) => {
    setApproving(true);
    setErrorMsg(null);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/scopus/staging", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId, action, ...opts }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "Approval failed");
      }
      setStatusMsg(`Processed ${data.processed} staged Scopus record(s); ${data.publicationsUpserted} Publication(s) upserted.`);
      await loadStaging();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Action failed");
    } finally {
      setApproving(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9ff] text-slate-900 p-6 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold flex items-center gap-2">
              <Database className="h-6 w-6 text-blue-700" />
              Scopus API Ingestion &amp; Staging (Admin Only)
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              SCOPUS_ONLY_ESTIMATE — NIRF also uses Web of Science. Lifetime citedby-count is labelled LIFETIME_CITED_BY_NOT_WINDOWED.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              value={cycleId}
              onChange={(e) => setCycleId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold"
            >
              <option value="cycle-2025">NIRF 2025 (cycle-2025)</option>
              <option value="cycle-2026">NIRF 2026 (cycle-2026)</option>
              <option value="cycle-2027">NIRF 2027 (cycle-2027)</option>
            </select>
            <button
              type="button"
              onClick={runPreflightCheck}
              disabled={loadingPreflight}
              className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold hover:bg-slate-50 inline-flex items-center gap-1.5"
            >
              <RefreshCw className={`h-3.5 w-3.5 ${loadingPreflight ? "animate-spin" : ""}`} />
              Preflight
            </button>
            <button
              type="button"
              onClick={handleFetch}
              disabled={fetching || !preflight?.keyConfigured}
              className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 disabled:opacity-50 inline-flex items-center gap-1.5"
            >
              <Play className="h-3.5 w-3.5" />
              {fetching ? "Fetching..." : "Run Scopus Fetch"}
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-xs flex items-center gap-2">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {statusMsg && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{statusMsg}</span>
          </div>
        )}

        {/* Preflight & Quota Cards */}
        <div className="grid grid-cols-1 md:grid-cols-4 gap-4">
          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-[11px] font-bold uppercase text-slate-500">Preflight Status</div>
            <div className="mt-1 text-sm font-bold flex items-center gap-1.5">
              {preflight?.ok ? (
                <span className="text-emerald-700 inline-flex items-center gap-1">
                  <ShieldCheck className="h-4 w-4" /> Ready ({preflight.authMode})
                </span>
              ) : (
                <span className="text-amber-700 inline-flex items-center gap-1">
                  <AlertTriangle className="h-4 w-4" /> {preflight?.errorCode || "Not Ready"}
                </span>
              )}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">{preflight?.message}</div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-[11px] font-bold uppercase text-slate-500">Quota Remaining</div>
            <div className="mt-1 text-lg font-bold text-slate-900">
              {preflight?.quotaRemaining ?? "N/A"}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Reset: {preflight?.quotaResetAt || "Unknown"}
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-[11px] font-bold uppercase text-slate-500">Latest Snapshot</div>
            <div className="mt-1 text-xs font-mono font-bold text-slate-900">
              {checkpoints[0]?.snapshotDate ? new Date(checkpoints[0].snapshotDate).toLocaleString() : "No fetch yet"}
            </div>
            <div className="text-[11px] text-slate-500 mt-1">
              Checkpoints: {checkpoints.length} ({checkpoints[0]?.status || "NONE"})
            </div>
          </div>

          <div className="bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
            <div className="text-[11px] font-bold uppercase text-slate-500">Staged Counts</div>
            <div className="mt-1 text-xs font-semibold text-slate-800">
              Pending: {counts.PENDING || 0} • Approved: {counts.APPROVED || 0} • Rejected: {counts.REJECTED || 0}
            </div>
            <button
              type="button"
              disabled={approving || (counts.PENDING || 0) === 0}
              onClick={() => handleDecision("APPROVE", { approveAll: true })}
              className="mt-2 px-3 py-1 rounded-lg bg-emerald-700 text-white text-[11px] font-bold hover:bg-emerald-800 disabled:opacity-50"
            >
              Approve All Pending
            </button>
          </div>
        </div>

        {/* Staged Records Table */}
        <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold flex items-center gap-2">
              <Activity className="h-4 w-4 text-blue-700" />
              Staged Scopus Metadata ({items.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 text-slate-600">
                  <th className="py-2 pr-3">EID</th>
                  <th className="py-2 pr-3">Title</th>
                  <th className="py-2 pr-3">Year</th>
                  <th className="py-2 pr-3">Doctype</th>
                  <th className="py-2 pr-3">Cited-By (Lifetime)</th>
                  <th className="py-2 pr-3">Source</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((row) => (
                  <tr key={row._id} className="border-b border-slate-100">
                    <td className="py-2 pr-3 font-mono text-[11px]">{row.eid}</td>
                    <td className="py-2 pr-3 max-w-md truncate font-medium">{row.title}</td>
                    <td className="py-2 pr-3">{row.year ?? "-"}</td>
                    <td className="py-2 pr-3">{row.doctype}</td>
                    <td className="py-2 pr-3">{row.citedByCount ?? "N/A"}</td>
                    <td className="py-2 pr-3">{row.source}</td>
                    <td className="py-2 pr-3 font-bold">{row.approvalStatus}</td>
                    <td className="py-2 flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={approving}
                        onClick={() => handleDecision("APPROVE", { ids: [row._id] })}
                        className="px-2 py-0.5 rounded bg-emerald-700 text-white text-[10px] font-semibold"
                      >
                        Approve
                      </button>
                      <button
                        type="button"
                        disabled={approving}
                        onClick={() => handleDecision("REJECT", { ids: [row._id] })}
                        className="px-2 py-0.5 rounded bg-red-50 text-red-700 border border-red-200 text-[10px] font-semibold"
                      >
                        Reject
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}
