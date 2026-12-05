"use client";

import React, { useEffect, useState, useCallback } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  ShieldCheck,
  XCircle,
  ArrowLeft,
  Bell,
} from "lucide-react";

interface ValidationFlag {
  code: string;
  severity: "ERROR" | "WARNING";
  message: string;
  field?: string;
}

interface DcsSection {
  key: string;
  title: string;
  value: Record<string, unknown>;
  sourcePages: number[];
  rawText: string;
  extractedBy: "RULES" | "LLM";
  llmProviderUsed?: string;
  validationFlags: ValidationFlag[];
  failedRules: boolean;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason?: string;
}

interface MissingDataItem {
  field: string;
  status: "MISSING_REQUIRED" | "NOT_IN_DCS_BY_DESIGN";
  reason: string;
}

interface MappingGapItem {
  dcsSection: string;
  dcsField: string;
  targetModel: string;
  status: "MAPPED" | "AGGREGATE_STORED_IN_DCS" | "UNMAPPED_GAP";
  notes: string;
}

interface DcsSubmissionDoc {
  _id: string;
  fileHash: string;
  fileName: string;
  instituteName: string;
  irId: string;
  category: string;
  nirfYear: number | null;
  cycleId: string;
  academicYear: string;
  pageCount: number;
  status: string;
  sections: DcsSection[];
  validationFlags: ValidationFlag[];
  missingDataReport: MissingDataItem[];
  mappingGaps: MappingGapItem[];
  adminNotification?: {
    message: string;
    createdAt: string;
    acknowledged: boolean;
  };
  createdAt: string;
}

export default function DcsReviewPage() {
  const router = useRouter();
  const [submissions, setSubmissions] = useState<DcsSubmissionDoc[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const loadSubmissions = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/dcs/submissions");
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Unable to load DCS submissions");
      }
      const list: DcsSubmissionDoc[] = data.submissions || [];
      setSubmissions(list);
      if (list.length > 0 && !selectedId) {
        setSelectedId(list[0]._id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load DCS submissions");
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    loadSubmissions();
  }, [loadSubmissions]);

  const selected = submissions.find((s) => s._id === selectedId) || submissions[0] || null;

  const handleDecision = async (
    submissionId: string,
    action: "APPROVE" | "REJECT",
    opts: { sectionKey?: string; approveAll?: boolean }
  ) => {
    setBusyKey(opts.approveAll ? "ALL" : opts.sectionKey || "");
    setActionMsg(null);
    setError(null);
    try {
      const res = await fetch(`/api/dcs/submissions/${submissionId}/approve`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, ...opts }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || "Approval action failed");
      }
      setActionMsg(
        action === "APPROVE"
          ? `Approved (${data.recordsCreated} created, ${data.recordsUpdated} updated in target models).`
          : `Section rejected.`
      );
      await loadSubmissions();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed");
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <div className="min-h-screen bg-[#f8f9ff] text-slate-900 p-6 md:p-8">
      <div className="max-w-7xl mx-auto space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <button
              type="button"
              onClick={() => router.push("/uploads-and-evidences")}
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-blue-700 hover:underline mb-2"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Uploads &amp; Evidences
            </button>
            <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
              <ShieldCheck className="h-6 w-6 text-blue-700" />
              NIRF DCS PDF Staging &amp; Admin Review
            </h1>
            <p className="text-xs text-slate-600 mt-1">
              Inspect rule-extracted &amp; LLM-fallback sections, page citations, validation flags, and approve into target models.
            </p>
          </div>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 text-sm flex items-center gap-2">
            <XCircle className="h-4 w-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {actionMsg && (
          <div className="p-4 rounded-xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-sm flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            <span>{actionMsg}</span>
          </div>
        )}

        {loading ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-500">
            Loading DCS submissions...
          </div>
        ) : submissions.length === 0 ? (
          <div className="bg-white rounded-2xl border border-slate-200 p-8 text-center text-sm text-slate-600">
            No NIRF DCS PDF submissions staged yet. Upload a DCS PDF from Uploads &amp; Evidences.
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Submissions List */}
            <div className="lg:col-span-4 space-y-3">
              {submissions.map((sub) => (
                <button
                  key={sub._id}
                  type="button"
                  onClick={() => setSelectedId(sub._id)}
                  className={`w-full text-left p-4 rounded-xl border transition ${
                    selected?._id === sub._id
                      ? "bg-blue-50/70 border-blue-400 shadow-sm"
                      : "bg-white border-slate-200 hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm text-slate-900 truncate">
                      {sub.instituteName}
                    </span>
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                      {sub.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-600 mt-1">
                    {sub.irId} • NIRF {sub.nirfYear ?? "N/A"} ({sub.cycleId})
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1 truncate">
                    {sub.fileName} • {sub.validationFlags.length} flags
                  </div>
                </button>
              ))}
            </div>

            {/* Selected Submission Detail */}
            {selected && (
              <div className="lg:col-span-8 space-y-6">
                {selected.adminNotification && !selected.adminNotification.acknowledged && (
                  <div className="p-3.5 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs flex items-center gap-2">
                    <Bell className="h-4 w-4 text-amber-700 shrink-0" />
                    <span>{selected.adminNotification.message}</span>
                  </div>
                )}

                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-lg font-bold text-slate-900">{selected.instituteName}</h2>
                    <p className="text-xs text-slate-600">
                      IR ID: <span className="font-mono">{selected.irId}</span> • Category: {selected.category} • Cycle:{" "}
                      <span className="font-mono">{selected.cycleId}</span> ({selected.academicYear}) • Pages: {selected.pageCount}
                    </p>
                    <p className="text-[11px] text-slate-400 font-mono mt-1">SHA-256: {selected.fileHash}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busyKey !== null}
                    onClick={() => handleDecision(selected._id, "APPROVE", { approveAll: true })}
                    className="px-4 py-2 rounded-xl bg-blue-700 text-white text-xs font-bold hover:bg-blue-800 disabled:opacity-50"
                  >
                    {busyKey === "ALL" ? "Approving All..." : "Approve All Sections"}
                  </button>
                </div>

                {/* Missing-Data Report */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">Missing-Data Report</h3>
                  <div className="space-y-2">
                    {selected.missingDataReport.map((item, idx) => (
                      <div
                        key={idx}
                        className="p-2.5 rounded-lg border border-slate-200 bg-slate-50 flex items-start justify-between gap-3 text-xs"
                      >
                        <div>
                          <span className="font-bold text-slate-900">{item.field}</span>
                          <p className="text-slate-600 mt-0.5">{item.reason}</p>
                        </div>
                        <span
                          className={`shrink-0 px-2 py-0.5 rounded font-bold text-[10px] ${
                            item.status === "MISSING_REQUIRED"
                              ? "bg-red-100 text-red-800"
                              : "bg-slate-200 text-slate-700"
                          }`}
                        >
                          {item.status}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Sections */}
                <div className="space-y-4">
                  {selected.sections.map((sec) => (
                    <div
                      key={sec.key}
                      className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <FileText className="h-4 w-4 text-blue-700" />
                          <h4 className="text-sm font-bold text-slate-900">{sec.title}</h4>
                          <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                            Page(s): {sec.sourcePages.join(", ") || "N/A"}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              sec.extractedBy === "LLM"
                                ? "bg-amber-100 text-amber-800"
                                : "bg-blue-100 text-blue-800"
                            }`}
                          >
                            {sec.extractedBy}
                            {sec.llmProviderUsed ? ` (${sec.llmProviderUsed})` : ""}
                          </span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                              sec.approvalStatus === "APPROVED"
                                ? "bg-emerald-100 text-emerald-800"
                                : sec.approvalStatus === "REJECTED"
                                ? "bg-red-100 text-red-800"
                                : "bg-slate-100 text-slate-700"
                            }`}
                          >
                            {sec.approvalStatus}
                          </span>
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => handleDecision(selected._id, "APPROVE", { sectionKey: sec.key })}
                            className="px-3 py-1 rounded-lg bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 disabled:opacity-50"
                          >
                            {busyKey === sec.key ? "Saving..." : "Approve"}
                          </button>
                          <button
                            type="button"
                            disabled={busyKey !== null}
                            onClick={() => handleDecision(selected._id, "REJECT", { sectionKey: sec.key })}
                            className="px-3 py-1 rounded-lg bg-red-50 text-red-700 border border-red-200 text-xs font-semibold hover:bg-red-100 disabled:opacity-50"
                          >
                            Reject
                          </button>
                        </div>
                      </div>

                      {sec.validationFlags.length > 0 && (
                        <div className="space-y-1">
                          {sec.validationFlags.map((flag, fIdx) => (
                            <div
                              key={fIdx}
                              className={`p-2 rounded-lg text-xs flex items-center gap-2 ${
                                flag.severity === "ERROR"
                                  ? "bg-red-50 text-red-800 border border-red-200"
                                  : "bg-amber-50 text-amber-800 border border-amber-200"
                              }`}
                            >
                              <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                              <span>
                                <strong>{flag.code}:</strong> {flag.message}
                              </span>
                            </div>
                          ))}
                        </div>
                      )}

                      <pre className="p-3 rounded-xl bg-slate-50 border border-slate-200 text-[11px] font-mono overflow-x-auto max-h-52">
                        {JSON.stringify(
                          sec.key === "facultyDetails"
                            ? { ...sec.value, rows: `[${Array.isArray(sec.value.rows) ? sec.value.rows.length : 0} faculty rows omitted in preview]` }
                            : sec.value,
                          null,
                          2
                        )}
                      </pre>
                    </div>
                  ))}
                </div>

                {/* Mapping-Gap Table */}
                <div className="bg-white rounded-2xl border border-slate-200 p-5 shadow-sm space-y-3">
                  <h3 className="text-sm font-bold text-slate-900">DCS-to-Model Mapping-Gap Table</h3>
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 text-slate-600">
                          <th className="py-2 pr-3">DCS Section</th>
                          <th className="py-2 pr-3">Target Model</th>
                          <th className="py-2 pr-3">Status</th>
                          <th className="py-2">Notes</th>
                        </tr>
                      </thead>
                      <tbody>
                        {selected.mappingGaps.map((g, idx) => (
                          <tr key={idx} className="border-b border-slate-100">
                            <td className="py-2 pr-3 font-semibold">{g.dcsSection}</td>
                            <td className="py-2 pr-3 font-mono">{g.targetModel}</td>
                            <td className="py-2 pr-3">{g.status}</td>
                            <td className="py-2 text-slate-600">{g.notes}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
