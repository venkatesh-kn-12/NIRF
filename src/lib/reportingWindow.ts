/**
 * RP Reporting Window Helper for MCA Department Score Simulator
 *
 * Implements deterministic reporting-period window calculations for:
 * - Publications (calendar years)
 * - Patents: Published (publication date) & Granted (grant date)
 * - Research Projects & Consultancy (receipt date or financial year)
 *
 * In NIRF Engineering 2025, a 3-year assessment period is evaluated.
 * For Academic Year 2024-25:
 * - 3 Calendar Years: 2021, 2022, 2023 (or trailing up to 2024)
 * - 3 Financial Years: 2021-22, 2022-23, 2023-24
 */

export interface RPReportingWindow {
  academicYear: string;
  startCalendarYear: number;
  endCalendarYear: number;
  startDate: Date;
  endDate: Date;
  calendarYears: number[];
  financialYears: string[];
  yearsCount: number;
  description: string;
}

/**
 * Calculates the standard 3-year RP evaluation window for a given academic year.
 * e.g., "2024-25" -> Start Year: 2021, End Year: 2023 (or 2024 inclusive for recent activity)
 */
export function getRPReportingWindow(academicYear = "2024-25"): RPReportingWindow {
  // Parse starting year from academic year format "YYYY-YY" or "YYYY"
  const startYearMatch = academicYear.match(/^(\d{4})/);
  const baseEndYear = startYearMatch ? parseInt(startYearMatch[1], 10) : 2024;

  // Standard NIRF 3-calendar-year window preceding the assessment cycle:
  // e.g., for AY 2024-25, evaluation covers calendar years (baseEndYear - 3) to (baseEndYear - 1) = [2021, 2022, 2023].
  // However, for ongoing department simulations including recent work, we support up to baseEndYear (2024).
  const startCalYear = baseEndYear - 3; // e.g. 2021
  const endCalYear = baseEndYear;     // e.g. 2024 (inclusive of latest year)
  
  const calendarYears: number[] = [];
  for (let y = startCalYear; y <= endCalYear; y++) {
    calendarYears.push(y);
  }

  // Financial years covering the 3-year window
  const financialYears = [
    `${startCalYear}-${String(startCalYear + 1).slice(-2)}`, // e.g. 2021-22
    `${startCalYear + 1}-${String(startCalYear + 2).slice(-2)}`, // e.g. 2022-23
    `${startCalYear + 2}-${String(startCalYear + 3).slice(-2)}`, // e.g. 2023-24
    `${baseEndYear}-${String(baseEndYear + 1).slice(-2)}`,       // e.g. 2024-25
  ];

  const startDate = new Date(Date.UTC(startCalYear, 0, 1, 0, 0, 0, 0));
  const endDate = new Date(Date.UTC(endCalYear, 11, 31, 23, 59, 59, 999));

  return {
    academicYear,
    startCalendarYear: startCalYear,
    endCalendarYear: endCalYear,
    startDate,
    endDate,
    calendarYears,
    financialYears,
    yearsCount: 3, // N = 3 years NIRF normalisation divisor
    description: `3-Year Window (${startCalYear}–${endCalYear} / FYs ${financialYears[0]} to ${financialYears[financialYears.length - 1]})`,
  };
}

/**
 * Checks if a publication year falls within the RP reporting window.
 */
export function isPublicationInWindow(
  pubYear: number | undefined | null,
  window: RPReportingWindow
): boolean {
  if (!pubYear || isNaN(pubYear)) return false;
  return pubYear >= window.startCalendarYear && pubYear <= window.endCalendarYear;
}

/**
 * Checks if a date falls within the RP reporting window.
 */
export function isDateInWindow(
  date: Date | string | undefined | null,
  window: RPReportingWindow
): boolean {
  if (!date) return false;
  const d = typeof date === "string" ? new Date(date) : date;
  if (isNaN(d.getTime())) return false;
  return d >= window.startDate && d <= window.endDate;
}

/**
 * Checks if a financial year string falls within the RP reporting window.
 */
export function isFinancialYearInWindow(
  fy: string | undefined | null,
  window: RPReportingWindow
): boolean {
  if (!fy) return false;
  const cleaned = fy.trim();
  return window.financialYears.some(
    (wfy) => wfy.toLowerCase() === cleaned.toLowerCase()
  );
}

export interface GOReportingWindow {
  academicYear: string;
  graduatingYears: number[];
  cohortBatches: string[];
  startGradYear: number;
  endGradYear: number;
  yearsCount: number;
  description: string;
}

/**
 * Calculates the standard 3 graduating cohorts evaluation window for GO.
 * For MCA (2-year program), graduation in AY 2024-25 corresponds to:
 * - Graduating Years: 2022, 2023, 2024 (batches 2020-22, 2021-23, 2022-24)
 * - Or including 2023, 2024, 2025.
 */
export function getGOReportingWindow(academicYear = "2024-25"): GOReportingWindow {
  const match = academicYear.match(/^(\d{4})/);
  const baseEndYear = match ? parseInt(match[1], 10) : 2024;

  const graduatingYears = [baseEndYear - 2, baseEndYear - 1, baseEndYear]; // e.g. [2022, 2023, 2024]
  const cohortBatches = graduatingYears.map((yr) => `${yr - 2}-${yr}`); // e.g. ["2020-2022", "2021-2023", "2022-2024"]

  return {
    academicYear,
    graduatingYears,
    cohortBatches,
    startGradYear: graduatingYears[0],
    endGradYear: graduatingYears[graduatingYears.length - 1],
    yearsCount: 3,
    description: `3 Graduating Cohorts: ${cohortBatches.join(", ")} (Graduation Years ${graduatingYears.join(", ")})`,
  };
}

export type SimulationPolicy = "COMPLETED_BASELINE" | "CURRENT_PROVISIONAL";

export interface CycleDefinition {
  id: string; // e.g. "cycle-2024", "cycle-2025", "cycle-2026", "cycle-2027"
  label: string; // e.g. "NIRF 2024 (AY 2022-23)", "NIRF 2027 Provisional (AY 2025-26)"
  nirfYear: number;
  academicYear: string; // "2022-23", "2023-24", "2024-25", "2025-26"
  policy: SimulationPolicy;
  isProvisional: boolean;
  statusTag: "HISTORICAL_1" | "HISTORICAL_2" | "CURRENT_COMPLETED" | "CURRENT_PROVISIONAL";
  description: string;
  defaultIntakeYear: number;
  defaultBatch: string;
  defaultFinancialYear: string;
  defaultCalendarYear: number;
}

export const NIRF_CYCLES: CycleDefinition[] = [
  {
    id: "cycle-2024",
    label: "NIRF 2024 (AY 2022-23)",
    nirfYear: 2024,
    academicYear: "2022-23",
    policy: "COMPLETED_BASELINE",
    isProvisional: false,
    statusTag: "HISTORICAL_1",
    description: "Historical Cycle 1: Completed baseline for Academic Year 2022-23 (2 years prior).",
    defaultIntakeYear: 2022,
    defaultBatch: "2021-2023",
    defaultFinancialYear: "2022-23",
    defaultCalendarYear: 2022,
  },
  {
    id: "cycle-2025",
    label: "NIRF 2025 (AY 2023-24)",
    nirfYear: 2025,
    academicYear: "2023-24",
    policy: "COMPLETED_BASELINE",
    isProvisional: false,
    statusTag: "HISTORICAL_2",
    description: "Historical Cycle 2: Completed baseline for Academic Year 2023-24 (1 year prior).",
    defaultIntakeYear: 2023,
    defaultBatch: "2022-2024",
    defaultFinancialYear: "2023-24",
    defaultCalendarYear: 2023,
  },
  {
    id: "cycle-2026",
    label: "NIRF 2026 (AY 2024-25)",
    nirfYear: 2026,
    academicYear: "2024-25",
    policy: "COMPLETED_BASELINE",
    isProvisional: false,
    statusTag: "CURRENT_COMPLETED",
    description: "Cycle 3: Official completed baseline for AY 2024-25.",
    defaultIntakeYear: 2024,
    defaultBatch: "2023-2025",
    defaultFinancialYear: "2024-25",
    defaultCalendarYear: 2024,
  },
  {
    id: "cycle-2027",
    label: "NIRF 2027 Provisional (AY 2025-26)",
    nirfYear: 2027,
    academicYear: "2025-26",
    policy: "CURRENT_PROVISIONAL",
    isProvisional: true,
    statusTag: "CURRENT_PROVISIONAL",
    description: "Cycle 4 (Provisional): Ongoing/upcoming cycle for AY 2025-26 as of Nov 2026. Evaluates provisional records up to cutoff.",
    defaultIntakeYear: 2025,
    defaultBatch: "2024-2026",
    defaultFinancialYear: "2025-26",
    defaultCalendarYear: 2025,
  },
];

export interface ScoreYearConfig {
  scoringYear: number;
  academicYear: string;
  policy: SimulationPolicy;
  isProvisional: boolean;
  provisionalCutoffDate: string;
  bannerMessage?: string;
  applicableCohorts: string[];
  applicableIntakeYears: number[];
  rpCalendarYears: number[];
  goGraduationYears: number[];
  financialYears: string[];
}

/**
 * Resolves scoring year policy parameters for MCA NIRF simulator.
 * Supports all cycles:
 * - 2024 (AY 2022-23 Completed)
 * - 2025 (AY 2023-24 Completed)
 * - 2026 (AY 2024-25 Completed Baseline or Provisional)
 * - 2027 (AY 2025-26 Current Provisional as of Nov 29, 2026)
 */
export function getScoreYearConfig(
  scoringYear = 2026,
  policy: SimulationPolicy = "COMPLETED_BASELINE",
  academicYear = "2024-25",
  provisionalCutoffDate = "2026-11-29"
): ScoreYearConfig {
  const isProvisional = policy === "CURRENT_PROVISIONAL" || academicYear === "2025-26";
  const startYearMatch = academicYear.match(/^(\d{4})/);
  const baseYear = startYearMatch ? parseInt(startYearMatch[1], 10) : 2024;

  const applicableIntakeYears = [baseYear - 1, baseYear];
  const applicableCohorts = [
    `${baseYear - 1}-${baseYear + 1}`,
    `${baseYear}-${baseYear + 2}`,
  ];

  // RP 3-calendar-year window preceding or up to cutoff
  const rpCalendarYears = isProvisional
    ? [baseYear - 1, baseYear, baseYear + 1]
    : [baseYear - 2, baseYear - 1, baseYear];

  const goGraduationYears = isProvisional
    ? [baseYear - 1, baseYear, baseYear + 1]
    : [baseYear - 2, baseYear - 1, baseYear];

  const financialYears = [
    `${baseYear - 2}-${String(baseYear - 1).slice(-2)}`,
    `${baseYear - 1}-${String(baseYear).slice(-2)}`,
    `${baseYear}-${String(baseYear + 1).slice(-2)}`,
  ];

  return {
    scoringYear,
    academicYear,
    policy: isProvisional ? "CURRENT_PROVISIONAL" : policy,
    isProvisional,
    provisionalCutoffDate,
    bannerMessage: isProvisional
      ? `PROVISIONAL ${scoringYear} SIMULATION: Evaluated under Policy B (Current Provisional) for AY ${academicYear} as of ${provisionalCutoffDate}. Subject to data revision until cycle close.`
      : undefined,
    applicableCohorts,
    applicableIntakeYears,
    rpCalendarYears,
    goGraduationYears,
    financialYears,
  };
}
