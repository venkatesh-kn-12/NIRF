import { execFile } from "child_process";
import path from "path";
import { promisify } from "util";
import {
  DcsParsedSection,
  DcsValidationFlag,
  extractDcsSectionWithLlmFallback,
  validateLlmSectionPayload,
} from "./dcsLlmFallback";

const execFileAsync = promisify(execFile);

export interface DcsHeaderInfo {
  isDcs: boolean;
  category: string;
  nirfYear: number | null;
  cycleId: string;
  academicYear: string;
  instituteName: string;
  irId: string;
}

export interface DcsMissingDataItem {
  field: string;
  status: "MISSING_REQUIRED" | "NOT_IN_DCS_BY_DESIGN";
  reason: string;
}

export interface DcsMappingGapItem {
  dcsSection: string;
  dcsField: string;
  targetModel: string;
  status: "MAPPED" | "AGGREGATE_STORED_IN_DCS" | "UNMAPPED_GAP";
  notes: string;
}

export interface DcsParseOutput {
  ok: boolean;
  errorCode?: string;
  error?: string;
  pageCount?: number;
  scannedPages?: number[];
  header?: DcsHeaderInfo;
  sections?: Record<string, DcsParsedSection>;
  validationFlags?: DcsValidationFlag[];
  missingDataReport?: DcsMissingDataItem[];
  mappingGaps?: DcsMappingGapItem[];
}

export const DCS_MAPPING_GAPS: DcsMappingGapItem[] = [
  {
    dcsSection: "sanctionedIntake",
    dcsField: "byYear (2021-22..2024-25)",
    targetModel: "SanctionedIntake",
    status: "MAPPED",
    notes: "Mapped per academicYear with totalSanctionedIntake and source='DCS'.",
  },
  {
    dcsSection: "facultyDetails",
    dcsField: "rows (name, designation, gender, qualification, experienceMonths, associationType, currentlyWorking)",
    targetModel: "Faculty",
    status: "MAPPED",
    notes: "Mapped per faculty row (no department column in DCS; tagged department from active scope and source='DCS').",
  },
  {
    dcsSection: "studentStrength",
    dcsField: "male, female, total, withinState, outsideState, outsideCountry, economicallyBackward, sociallyChallenged, feeCategories[4]",
    targetModel: "DcsSubmission (Aggregate)",
    status: "AGGREGATE_STORED_IN_DCS",
    notes: "DCS provides institution-level aggregates, not student-level rows. Stored as aggregates with source='DCS'; no synthetic Student records invented.",
  },
  {
    dcsSection: "placementHigherStudies",
    dcsField: "graduating, placed, medianSalary, higherStudies by year",
    targetModel: "DcsSubmission (Aggregate)",
    status: "AGGREGATE_STORED_IN_DCS",
    notes: "DCS provides cohort-level aggregates, not student-level PlacementOutcome rows. Stored as aggregates with source='DCS'.",
  },
  {
    dcsSection: "phdDetails",
    dcsField: "pursuing (fullTime/partTime) & graduated (fullTime/partTime by year)",
    targetModel: "DoctoralEnrolmentStatement",
    status: "MAPPED",
    notes: "Mapped to DoctoralEnrolmentStatement / PhD aggregates with source='DCS'.",
  },
  {
    dcsSection: "capitalExpenditure",
    dcsField: "heads & totalsByYear",
    targetModel: "FinanceRecord",
    status: "MAPPED",
    notes: "Mapped per financialYear and expenditure head as CAPITAL expenditure with source='DCS'.",
  },
  {
    dcsSection: "operationalExpenditure",
    dcsField: "heads & totalsByYear",
    targetModel: "FinanceRecord",
    status: "MAPPED",
    notes: "Mapped per financialYear and expenditure head as OPERATIONAL expenditure with source='DCS'.",
  },
  {
    dcsSection: "patents",
    dcsField: "published (2022..2024), granted (2022..2024)",
    targetModel: "DcsSubmission / Patent (Aggregate)",
    status: "AGGREGATE_STORED_IN_DCS",
    notes: "DCS provides annual patent counts only (no patent numbers/titles/inventors). Stored as aggregate counts with source='DCS'.",
  },
  {
    dcsSection: "sponsoredResearch",
    dcsField: "projects, agencies, amountReceived by year",
    targetModel: "ProjectConsultancy (Aggregate)",
    status: "AGGREGATE_STORED_IN_DCS",
    notes: "DCS provides annual totals only (no individual project titles/PIs). Stored as aggregate summary with source='DCS'.",
  },
  {
    dcsSection: "consultancy",
    dcsField: "projects, agencies, amountReceived by year",
    targetModel: "ProjectConsultancy (Aggregate)",
    status: "AGGREGATE_STORED_IN_DCS",
    notes: "DCS provides annual consultancy totals only. Stored as aggregate summary with source='DCS'.",
  },
  {
    dcsSection: "pcsFacilities",
    dcsField: "3 PCS facility Q&A responses",
    targetModel: "OutreachRecord (or DcsSubmission)",
    status: "MAPPED",
    notes: "Mapped to OutreachRecord PCS fields / DcsSubmission with source='DCS'.",
  },
  {
    dcsSection: "publications / citations / perception",
    dcsField: "N/A",
    targetModel: "ResearchPublication / Perception",
    status: "UNMAPPED_GAP",
    notes: "NOT_IN_DCS_BY_DESIGN: Scopus/WoS publications, citations, and Perception scores are not included in NIRF DCS PDFs.",
  },
];

interface PythonRawOutput {
  ok: boolean;
  errorCode?: string;
  error?: string;
  pageCount?: number;
  scannedPages?: number[];
  header?: DcsHeaderInfo;
  sections?: Record<string, DcsParsedSection>;
  validationFlags?: DcsValidationFlag[];
  missingDataReport?: DcsMissingDataItem[];
  pageTexts?: Record<string, string>;
}

/**
 * Run rule-based Python pdfplumber parser first, then invoke LLM fallback
 * ONLY for sections where rules failed (`failedRules === true`).
 */
export async function parseDcsPdfFile(
  pdfPath: string,
  options?: { enableLlmFallback?: boolean; fetchFn?: typeof fetch }
): Promise<DcsParseOutput> {
  const scriptPath = path.join(process.cwd(), "scripts", "parse_dcs_pdf.py");
  const pythonBin = process.env.PYTHON_BIN || "python";

  let rawOut: string;
  try {
    const { stdout } = await execFileAsync(pythonBin, [scriptPath, pdfPath], {
      maxBuffer: 25 * 1024 * 1024,
      timeout: 60000,
    });
    rawOut = stdout;
  } catch (err) {
    return {
      ok: false,
      errorCode: "PARSER_EXEC_FAILED",
      error: err instanceof Error ? err.message : "Failed to execute DCS PDF parser",
    };
  }

  let parsed: PythonRawOutput;
  try {
    parsed = JSON.parse(rawOut) as PythonRawOutput;
  } catch {
    return {
      ok: false,
      errorCode: "PARSER_INVALID_JSON",
      error: "Python parser returned invalid JSON",
    };
  }

  if (!parsed.ok || !parsed.sections || !parsed.header) {
    return {
      ok: false,
      errorCode: parsed.errorCode || "PARSE_ERROR",
      error: parsed.error || "Unable to parse DCS PDF",
    };
  }

  const sections = parsed.sections;
  const pageTexts = parsed.pageTexts || {};
  const enableFallback = options?.enableLlmFallback !== false;

  if (enableFallback) {
    for (const [secKey, sec] of Object.entries(sections)) {
      if (!sec.failedRules) continue;

      // Send ONLY the failing page's text (or page 1..2 if page unknown)
      const targetPage = sec.sourcePages?.[0] ? String(sec.sourcePages[0]) : "1";
      const pageText = pageTexts[targetPage] || pageTexts["1"] || "";
      if (!pageText.trim()) continue;

      const llmRes = await extractDcsSectionWithLlmFallback(
        secKey,
        pageText,
        options?.fetchFn || fetch
      );
      if (llmRes.ok && llmRes.parsedJson) {
        const llmFlags = validateLlmSectionPayload(secKey, llmRes.parsedJson);
        sec.value = llmRes.parsedJson;
        sec.extractedBy = "LLM";
        sec.llmProviderUsed = llmRes.provider;
        sec.validationFlags = [
          ...sec.validationFlags,
          ...llmFlags,
          {
            code: "LLM_REQUIRES_ADMIN_APPROVAL",
            severity: "WARNING",
            message: "Extracted by LLM fallback; manual Admin approval required.",
          },
        ];
        sec.failedRules = llmFlags.some((f) => f.severity === "ERROR");
      }
    }
  }

  const allFlags: DcsValidationFlag[] = [];
  for (const sec of Object.values(sections)) {
    allFlags.push(...sec.validationFlags);
  }

  return {
    ok: true,
    pageCount: parsed.pageCount,
    scannedPages: parsed.scannedPages || [],
    header: parsed.header,
    sections,
    validationFlags: allFlags,
    missingDataReport: parsed.missingDataReport || [],
    mappingGaps: DCS_MAPPING_GAPS,
  };
}
