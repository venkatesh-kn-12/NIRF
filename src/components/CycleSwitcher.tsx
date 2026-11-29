"use client";

import React from "react";
import { useCycle } from "@/context/CycleContext";
import { Calendar, Sparkles, Clock, CheckCircle2 } from "lucide-react";

interface CycleSwitcherProps {
  compact?: boolean;
}

export function CycleSwitcher({ compact = false }: CycleSwitcherProps) {
  const { activeCycle, selectCycleById, cycles } = useCycle();

  const getTagColor = (tag: string) => {
    switch (tag) {
      case "CURRENT_PROVISIONAL":
        return "bg-amber-100 text-amber-800 border-amber-200";
      case "CURRENT_COMPLETED":
        return "bg-emerald-100 text-emerald-800 border-emerald-200";
      default:
        return "bg-blue-100 text-blue-800 border-blue-200";
    }
  };

  const getTagLabel = (tag: string) => {
    switch (tag) {
      case "CURRENT_PROVISIONAL":
        return "Provisional";
      case "CURRENT_COMPLETED":
        return "Baseline (Target)";
      case "HISTORICAL_1":
        return "Historical (-2Y)";
      case "HISTORICAL_2":
        return "Historical (-1Y)";
      default:
        return "Cycle";
    }
  };

  if (compact) {
    return (
      <div className="relative">
        <select
          value={activeCycle.id}
          onChange={(e) => selectCycleById(e.target.value)}
          aria-label="Active NIRF Cycle"
          className="w-full text-xs font-semibold py-1.5 px-2.5 rounded-md border border-slate-200 bg-white text-slate-800 shadow-sm focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
        >
          {cycles.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} {c.isProvisional ? "⚡" : ""}
            </option>
          ))}
        </select>
      </div>
    );
  }

  return (
    <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 shadow-xs">
      <div className="flex items-center justify-between mb-2">
        <div className="flex items-center gap-2">
          <Calendar className="w-4 h-4 text-indigo-600" />
          <span className="text-xs font-bold uppercase tracking-wider text-slate-700">
            Active NIRF Cycle
          </span>
        </div>
        <span
          className={`text-[10px] font-semibold px-2 py-0.5 rounded-full border ${getTagColor(
            activeCycle.statusTag
          )}`}
        >
          {getTagLabel(activeCycle.statusTag)}
        </span>
      </div>

      <div className="relative">
        <select
          value={activeCycle.id}
          onChange={(e) => selectCycleById(e.target.value)}
          aria-label="Select Active NIRF Cycle"
          className="w-full text-sm font-semibold py-2 px-3 rounded-lg border border-slate-300 bg-white text-slate-900 shadow-xs hover:border-indigo-400 focus:outline-none focus:ring-2 focus:ring-indigo-500 cursor-pointer"
        >
          {cycles.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label} — {c.statusTag.replace(/_/g, " ")}
            </option>
          ))}
        </select>
      </div>

      <p className="text-[11px] text-slate-500 mt-2 line-clamp-2">
        {activeCycle.description}
      </p>

      {activeCycle.isProvisional && (
        <div className="mt-2.5 flex items-center gap-1.5 text-[11px] text-amber-700 bg-amber-50 border border-amber-200 rounded px-2 py-1">
          <Clock className="w-3.5 h-3.5 flex-shrink-0 text-amber-600" />
          <span>Cutoff: Nov 29, 2026. Ongoing cycle; subject to revision.</span>
        </div>
      )}
    </div>
  );
}
