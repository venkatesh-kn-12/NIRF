"use client";

import React, { createContext, useContext, useState, useEffect } from "react";
import { NIRF_CYCLES, CycleDefinition } from "@/lib/reportingWindow";

interface CycleContextType {
  activeCycle: CycleDefinition;
  setActiveCycle: (cycle: CycleDefinition) => void;
  selectCycleById: (id: string) => void;
  selectCycleByAcademicYear: (ay: string) => void;
  cycles: CycleDefinition[];
}

const CycleContext = createContext<CycleContextType | undefined>(undefined);

const STORAGE_KEY = "mca_nirf_active_cycle_id";

export function CycleProvider({ children }: { children: React.ReactNode }) {
  // Default to Cycle 3: NIRF 2026 (AY 2024-25)
  const defaultCycle = NIRF_CYCLES.find((c) => c.id === "cycle-2026") || NIRF_CYCLES[2] || NIRF_CYCLES[0];
  const [activeCycle, setActiveCycleState] = useState<CycleDefinition>(defaultCycle);

  // Restore user's last selected cycle from localStorage if present
  useEffect(() => {
    try {
      const savedId = localStorage.getItem(STORAGE_KEY);
      if (savedId) {
        const found = NIRF_CYCLES.find((c) => c.id === savedId);
        if (found) {
          setActiveCycleState(found);
        }
      }
    } catch {
      // localStorage may not be available (SSR or privacy mode)
    }
  }, []);

  const setActiveCycle = (cycle: CycleDefinition) => {
    setActiveCycleState(cycle);
    try {
      localStorage.setItem(STORAGE_KEY, cycle.id);
    } catch {
      // ignore
    }
  };

  const selectCycleById = (id: string) => {
    const found = NIRF_CYCLES.find((c) => c.id === id);
    if (found) {
      setActiveCycle(found);
    }
  };

  const selectCycleByAcademicYear = (ay: string) => {
    const found = NIRF_CYCLES.find((c) => c.academicYear === ay);
    if (found) {
      setActiveCycle(found);
    }
  };

  return (
    <CycleContext.Provider
      value={{
        activeCycle,
        setActiveCycle,
        selectCycleById,
        selectCycleByAcademicYear,
        cycles: NIRF_CYCLES,
      }}
    >
      {children}
    </CycleContext.Provider>
  );
}

export function useCycle() {
  const context = useContext(CycleContext);
  if (!context) {
    throw new Error("useCycle must be used within a CycleProvider");
  }
  return context;
}
