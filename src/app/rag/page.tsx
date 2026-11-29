"use client";

import React, { useState, useEffect, useRef } from "react";
import {
  Sparkles,
  Send,
  Loader2,
  Database,
  RefreshCw,
  AlertCircle,
  FileText,
  ShieldCheck,
  Building2,
  BookOpen,
  Award,
  Users,
  Coins,
  GraduationCap,
  Info,
  Clock,
  ChevronRight,
} from "lucide-react";
import { useCycle } from "@/context/CycleContext";
import { CycleSwitcher } from "@/components/CycleSwitcher";

interface SafeUser {
  id: string;
  name: string;
  email: string;
  role: "DEPARTMENT_ADMIN" | "FACULTY_CONTRIBUTOR" | "REVIEWER" | "VIEWER";
  department: string;
}

interface Citation {
  sourceType: string;
  sourceId: string;
  title?: string;
  score?: number;
}

interface ChatMessage {
  id: string;
  sender: "user" | "assistant";
  text: string;
  citations?: Citation[];
  limitations?: string;
  timestamp: Date;
}

const SAMPLE_QUESTIONS = [
  "What is our latest NIRF score and TLR breakdown?",
  "How many research publications and citations do we have?",
  "What are our sanctioned intake capacities?",
  "What were the graduation and placement outcomes?",
  "What is our faculty cadre and Ph.D. qualification count?",
];

export default function RagChatPage() {
  const { activeCycle } = useCycle();
  const [user, setUser] = useState<SafeUser | null>(null);
  const [loadingUser, setLoadingUser] = useState(true);

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputQuestion, setInputQuestion] = useState("");
  const [asking, setAsking] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Admin reindexing state
  const [reindexing, setReindexing] = useState(false);
  const [reindexSuccess, setReindexSuccess] = useState<string | null>(null);

  const messagesEndRef = useRef<HTMLDivElement>(null);

  // Load current user
  useEffect(() => {
    async function loadUser() {
      try {
        const res = await fetch("/api/auth/me");
        if (res.ok) {
          const data = await res.json();
          setUser(data.user);
        }
      } catch (err) {
        console.error("Failed to load user session", err);
      } finally {
        setLoadingUser(false);
      }
    }
    loadUser();
  }, []);

  // Auto-scroll to bottom of messages
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages, asking]);

  const handleAsk = async (questionText?: string) => {
    const q = (questionText || inputQuestion).trim();
    if (!q || asking) return;

    setErrorMsg(null);
    setInputQuestion("");

    const userMsg: ChatMessage = {
      id: "u-" + Date.now(),
      sender: "user",
      text: q,
      timestamp: new Date(),
    };

    setMessages((prev) => [...prev, userMsg]);
    setAsking(true);

    try {
      const res = await fetch("/api/rag/ask", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: q,
          cycleId: activeCycle.id,
        }),
      });

      const data = await res.json();

      if (!res.ok) {
        throw new Error(data.error || "Failed to retrieve response");
      }

      const assistantMsg: ChatMessage = {
        id: "a-" + Date.now(),
        sender: "assistant",
        text: data.answer || "Insufficient evidence in permitted data.",
        citations: data.citations || [],
        limitations: data.limitations,
        timestamp: new Date(),
      };

      setMessages((prev) => [...prev, assistantMsg]);
    } catch (err: any) {
      setErrorMsg(err.message || "An error occurred while answering.");
    } finally {
      setAsking(false);
    }
  };

  const handleReindex = async () => {
    if (!user || user.role !== "DEPARTMENT_ADMIN" || reindexing) return;

    setReindexing(true);
    setReindexSuccess(null);
    setErrorMsg(null);

    try {
      const res = await fetch("/api/rag/reindex", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ cycleId: activeCycle.id }),
      });

      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Reindexing failed");

      setReindexSuccess(
        `Successfully reindexed ${data.indexedCount} chunks for ${activeCycle.label}`
      );
      setTimeout(() => setReindexSuccess(null), 6000);
    } catch (err: any) {
      setErrorMsg(err.message || "Failed to trigger reindexing");
    } finally {
      setReindexing(false);
    }
  };

  const getRoleAccessBadge = () => {
    if (!user) return null;
    if (user.role === "DEPARTMENT_ADMIN") {
      return {
        label: "Admin Access (Unrestricted)",
        desc: "Permitted to query all departmental records including expenditure heads and student summaries.",
        color: "bg-purple-100 text-purple-800 border-purple-200",
      };
    }
    if (user.role === "FACULTY_CONTRIBUTOR" || user.role === "REVIEWER") {
      return {
        label: "Faculty Access (ALL_ROLES + FACULTY_AND_ABOVE)",
        desc: "Permitted to query publications, patents, projects, formula traces, and public summaries.",
        color: "bg-blue-100 text-blue-800 border-blue-200",
      };
    }
    return {
      label: "Viewer Access (ALL_ROLES Only)",
      desc: "Permitted to query public and institutional metric scores and high-level summaries only.",
      color: "bg-emerald-100 text-emerald-800 border-emerald-200",
    };
  };

  const accessBadge = getRoleAccessBadge();

  return (
    <div className="flex flex-col h-[calc(100vh-80px)] max-w-6xl mx-auto p-4 md:p-6">
      {/* Header Bar */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-4 flex-shrink-0">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-indigo-600 flex items-center justify-center text-white shadow-sm">
              <Sparkles size={22} />
            </div>
            <div>
              <h1 className="text-xl font-bold text-slate-900 flex items-center gap-2">
                MCA Department NIRF AI Knowledge Assistant
                <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-indigo-100 text-indigo-700">
                  RAG v1.0
                </span>
              </h1>
              <p className="text-xs text-slate-500">
                Grounded institutional retrieval with role-based security & zero fabrication.
              </p>
            </div>
          </div>

          {/* Cycle & Admin Controls */}
          <div className="flex items-center gap-3">
            <div className="w-64">
              <CycleSwitcher compact={true} />
            </div>

            {/* Admin-only Reindex Button */}
            {user?.role === "DEPARTMENT_ADMIN" && (
              <button
                onClick={handleReindex}
                disabled={reindexing}
                className="flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg border border-slate-300 transition-colors disabled:opacity-50"
                title="Re-embed and index current cycle records into rag_chunks"
              >
                <RefreshCw size={14} className={reindexing ? "animate-spin text-indigo-600" : ""} />
                {reindexing ? "Reindexing..." : "Reindex Cycle"}
              </button>
            )}
          </div>
        </div>

        {/* Role & Cycle Scope Banner */}
        {accessBadge && (
          <div className="mt-3 pt-3 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2">
              <span className={`px-2 py-0.5 rounded font-semibold border ${accessBadge.color}`}>
                {accessBadge.label}
              </span>
              <span className="text-slate-600">{accessBadge.desc}</span>
            </div>
            <div className="flex items-center gap-1.5 text-slate-500">
              <Clock size={13} />
              <span>Target Cycle: <strong>{activeCycle.label}</strong></span>
            </div>
          </div>
        )}

        {/* Reindex notification */}
        {reindexSuccess && (
          <div className="mt-2.5 p-2 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-md text-xs flex items-center gap-2">
            <ShieldCheck size={14} className="text-emerald-600 flex-shrink-0" />
            <span>{reindexSuccess}</span>
          </div>
        )}
      </div>

      {/* Chat Messages Area */}
      <div className="flex-1 bg-white rounded-xl shadow-sm border border-slate-200 p-4 md:p-6 overflow-y-auto mb-4 space-y-4">
        {messages.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center text-center p-6 text-slate-500 max-w-lg mx-auto">
            <div className="w-14 h-14 rounded-2xl bg-indigo-50 border border-indigo-100 flex items-center justify-center text-indigo-600 mb-4 shadow-sm">
              <Sparkles size={28} />
            </div>
            <h2 className="text-base font-semibold text-slate-800 mb-1">
              Ask anything about Department NIRF records
            </h2>
            <p className="text-xs text-slate-500 mb-6">
              Answers are retrieved directly from verified MCA records for {activeCycle.label}. If sufficient evidence is not in permitted records, the assistant will explicitly state refusal.
            </p>

            <div className="w-full space-y-2 text-left">
              <div className="text-xs font-medium text-slate-400 uppercase tracking-wider mb-2 text-center">
                Suggested Questions
              </div>
              {SAMPLE_QUESTIONS.map((q, idx) => (
                <button
                  key={idx}
                  onClick={() => handleAsk(q)}
                  className="w-full text-xs text-slate-700 bg-slate-50 hover:bg-indigo-50 hover:text-indigo-700 border border-slate-200 hover:border-indigo-200 rounded-lg p-2.5 transition-all text-left flex items-center justify-between group"
                >
                  <span>{q}</span>
                  <ChevronRight size={14} className="text-slate-400 group-hover:text-indigo-600 group-hover:translate-x-0.5 transition-all flex-shrink-0" />
                </button>
              ))}
            </div>
          </div>
        ) : (
          messages.map((msg) => (
            <div
              key={msg.id}
              className={`flex flex-col ${
                msg.sender === "user" ? "items-end" : "items-start"
              }`}
            >
              <div
                className={`max-w-3xl rounded-2xl p-4 text-sm ${
                  msg.sender === "user"
                    ? "bg-indigo-600 text-white rounded-br-sm shadow-sm"
                    : "bg-slate-50 text-slate-800 border border-slate-200 rounded-bl-sm shadow-sm"
                }`}
              >
                <div className="whitespace-pre-wrap leading-relaxed">{msg.text}</div>

                {/* Citations Card for Assistant */}
                {msg.sender === "assistant" && msg.citations && msg.citations.length > 0 && (
                  <div className="mt-3 pt-3 border-t border-slate-200/80">
                    <div className="text-xs font-semibold text-slate-600 mb-1.5 flex items-center gap-1.5">
                      <FileText size={13} className="text-indigo-600" />
                      Retrieved Institutional Evidence ({msg.citations.length}):
                    </div>
                    <div className="flex flex-wrap gap-1.5">
                      {msg.citations.map((c, i) => (
                        <div
                          key={i}
                          className="text-xs px-2 py-1 rounded bg-white border border-slate-200 text-slate-700 shadow-2xs flex items-center gap-1.5"
                        >
                          <span className="font-semibold text-indigo-700">{c.sourceType}</span>
                          <span className="text-slate-400">|</span>
                          <span className="truncate max-w-[200px]" title={c.title || c.sourceId}>
                            {c.title || c.sourceId}
                          </span>
                          {c.score !== undefined && (
                            <span className="text-[10px] font-mono px-1 py-0.2 bg-slate-100 rounded text-slate-500">
                              {(c.score * 100).toFixed(0)}%
                            </span>
                          )}
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Limitations footer */}
                {msg.sender === "assistant" && msg.limitations && (
                  <div className="mt-2 text-[11px] text-slate-400 flex items-center gap-1">
                    <Info size={11} className="flex-shrink-0" />
                    <span>{msg.limitations}</span>
                  </div>
                )}
              </div>
            </div>
          ))
        )}

        {asking && (
          <div className="flex items-center gap-2 text-xs text-indigo-600 bg-indigo-50 border border-indigo-100 rounded-lg p-3 w-fit">
            <Loader2 size={16} className="animate-spin" />
            <span>Searching vector index & synthesizing permitted departmental evidence...</span>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Error alert */}
      {errorMsg && (
        <div className="mb-3 p-2.5 bg-red-50 border border-red-200 text-red-700 rounded-lg text-xs flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle size={15} className="flex-shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-red-500 hover:text-red-800">
            &times;
          </button>
        </div>
      )}

      {/* Question Input Footer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          handleAsk();
        }}
        className="bg-white rounded-xl shadow-sm border border-slate-200 p-2.5 flex items-center gap-2 flex-shrink-0"
      >
        <input
          type="text"
          value={inputQuestion}
          onChange={(e) => setInputQuestion(e.target.value)}
          placeholder={`Ask about MCA scores, publications, faculty, or intake for ${activeCycle.label}...`}
          disabled={asking}
          className="flex-1 text-sm py-2 px-3 focus:outline-none text-slate-800 placeholder-slate-400"
        />
        <button
          type="submit"
          disabled={asking || !inputQuestion.trim()}
          className="px-4 py-2 bg-indigo-600 hover:bg-indigo-700 text-white rounded-lg text-sm font-medium transition-colors flex items-center gap-1.5 disabled:opacity-40 disabled:cursor-not-allowed shadow-xs"
        >
          {asking ? <Loader2 size={16} className="animate-spin" /> : <Send size={16} />}
          <span>Ask</span>
        </button>
      </form>
    </div>
  );
}
