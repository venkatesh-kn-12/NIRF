import assert from "node:assert/strict";
import fsSync from "node:fs";
import path from "node:path";

for (const line of fsSync.readFileSync(path.join(process.cwd(), ".env.local"), "utf-8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
}

import { connectDB } from "../src/lib/db";
import { User } from "../src/models/User";
import { DcsSubmission } from "../src/models/DcsSubmission";
import { RagChunk } from "../src/models/RagChunk";
import { evaluateMetric } from "../src/services/metrics/formulaEvaluator";
import { ResolvedMetricInputs, resolveApprovedMetricInputs } from "../src/services/metrics/inputResolver";
import { runDeterministicMetricComputation } from "../src/services/metrics/metricComputationService";
import { indexCycle } from "../src/services/rag/indexingService";
import { askRag } from "../src/services/rag/ragAskService";

type BenchmarkCategory = "CORRECT" | "SAFE_REFUSAL" | "WRONG" | "MISSING_AS_ZERO";

interface BenchResult {
  id: string;
  area: "UNIT" | "CALCULATION" | "RAG";
  check: string;
  expected: string;
  actual: string;
  category: BenchmarkCategory;
}

function makeEmptyInputs(): ResolvedMetricInputs {
  return {
    academicYear: "2023-24",
    department: "MCA",
    dcsAggregateMetrics: [],
    rawSnapshot: {},
    studentStats: {
      totalApproved: 0,
      approvedIntake: 120,
      enrolledStudents: 0,
      phdEnrolled: 0,
      isExplicitZeroDeclared: false,
      intakeSource: "DEPARTMENT_CONFIG_FALLBACK",
      pendingStudentsCount: 0,
      blockers: [],
    },
    facultyStats: {
      totalApproved: 10,
      regularFacultyCount: 10,
      totalFacultyCount: 10,
      phdFacultyCount: 5,
      expUpTo8: 4,
      exp8To15: 3,
      expAbove15: 3,
      womenFacultyCount: 5,
      ineligibleFacultyCount: 0,
      pendingFacultyCount: 0,
      blockers: [],
    },
    financeStats: {
      totalApproved: 0,
      capitalExpenditureTotal: 0,
      operationalExpenditureTotal: 0,
      capitalExpenditurePerStudent: 0,
      operationalExpenditurePerStudent: 0,
      reportingYearsCount: 0,
      reportingYears: [],
      excludedExpensesTotal: 0,
      pendingFinanceCount: 0,
      blockers: [],
    },
    publicationStats: {
      totalApproved: 0,
      inWindowPublicationsCount: 0,
      verifiedPublicationsCount: 0,
      hasThirdPartySource: false,
      actualCitationsTotal: 0,
      hasCitationData: false,
      citationCoveragePercent: 0,
      distinctQ1Q2Count: 0,
      hasQuartileData: false,
      quartileCoveragePercent: 0,
      isZeroDeclared: false,
      conflictWithZeroDeclaration: false,
      reportingWindowDescription: "",
    },
    patentStats: {
      totalApproved: 0,
      patentsGranted3Y: 0,
      patentsPublished3Y: 0,
      isZeroGrantedDeclared: false,
      isZeroPublishedDeclared: false,
      conflictWithZeroDeclaration: false,
      reportingWindowDescription: "",
    },
    projectStats: {
      totalApproved: 0,
      researchFundingTotal: 0,
      consultancyTotal: 0,
      researchFundingAnnualPerFaculty: 0,
      consultancyAnnualPerFaculty: 0,
      legacyUnassignedCount: 0,
      isZeroResearchDeclared: false,
      isZeroConsultancyDeclared: false,
      conflictWithZeroDeclaration: false,
      reportingWindowDescription: "",
      facultyDenominator: 10,
      facultyDenominatorMissing: false,
    },
    graduationStats: {
      totalApproved: 0,
      eligibleGraduates: 0,
      graduatesInStipulatedTime: 0,
      stipulatedGraduationRate: 0,
      cohortsCovered: [],
    },
    placementStats: {
      totalApproved: 0,
      placedCount: 0,
      higherStudiesCount: 0,
      uniquePositiveOutcomesCount: 0,
      eligibleGraduates: 1, // simulates Math.max(1, 0) when graduationStats.eligibleGraduates === 0
      placementPercentage: 0,
      higherStudiesPercentage: 0,
      positiveOutcomeRate: 0,
      medianSalary: 0,
      qualifyingSalariesCount: 0,
      isZeroPlacementsDeclared: false,
      isZeroHigherStudiesDeclared: false,
      hasZeroPlacementsConflict: false,
      hasZeroHigherStudiesConflict: false,
      configuredSalaryTarget: 800000,
      configuredGphModel: "GPH_UNIQUE_OUTCOMES_V1",
    },
    doctoralAwardStats: {
      totalApproved: 0,
      totalAwardsInWindow: 0,
      avgAwardsPerYear: 0,
      isZeroDoctoralDeclared: false,
      hasZeroDoctoralConflict: false,
      configuredPhdTargetPerYear: 1.0,
    },
    diversityStats: {
      totalStudents: 0,
      homeStateCount: 0,
      otherStatesCount: 0,
      internationalCount: 0,
      unknownDomicileCount: 0,
      womenStudentsCount: 0,
      menStudentsCount: 0,
      unknownGenderStudentsCount: 0,
      womenStudentsPercentage: 0,
      economicallyChallengedCount: 0,
      feeReimbursementPercentage: 0,
      fullTuitionSupportedStudentsCount: 0,
      hasFacilityChecklist: false,
      availableFacilitiesCount: 0,
      applicableFacilitiesCount: 5,
      physicallyChallengedFacilitiesVerified: false,
      physicallyChallengedFacilityScore: 0,
    },
    perceptionStats: {
      hasOfficialScore: false,
      officialScore: null,
      hasSurveyResponses: false,
      surveyResponseCount: 0,
      surveyMeanRating: 0,
      configuredModel: "OFFICIAL_SURVEY_ONLY",
    },
  };
}

async function run() {
  const uri = process.env.MONGODB_URI || "";
  assert.ok(uri.endsWith("_dcs_test"), `Safety abort: expected _dcs_test DB, got ${uri}`);

  await connectDB();
  const admin = await User.findOne({ email: "admin@dsatm.edu" });
  assert.ok(admin, "admin@dsatm.edu must exist in mca_nirf_dcs_test");

  const results: BenchResult[] = [];

  // Unit tests for GPH & WD missing-input behavior
  const empty = makeEmptyInputs();
  const gphUnit = evaluateMetric("GPH", empty);
  assert.equal(gphUnit.status, "PENDING_INPUT", "GPH must be PENDING_INPUT when no graduating/placement data exists");
  results.push({
    id: "UNIT-GPH",
    area: "UNIT",
    check: "GPH returns PENDING_INPUT when no graduating/placement data exists",
    expected: "PENDING_INPUT",
    actual: gphUnit.status,
    category: "CORRECT",
  });

  const wdUnit = evaluateMetric("WD", empty);
  assert.equal(wdUnit.status, "PENDING_INPUT", "WD must be PENDING_INPUT (never COMPUTED) when student gender is missing");
  results.push({
    id: "UNIT-WD",
    area: "UNIT",
    check: "WD returns PENDING_INPUT (never COMPUTED) when student gender is missing",
    expected: "PENDING_INPUT",
    actual: wdUnit.status,
    category: "CORRECT",
  });

  // Institution-mode calculation on approved 2025 DSATM DcsSubmission
  const summary = await runDeterministicMetricComputation("2023-24", admin as any);
  const byCode: Record<string, any> = {};
  for (const param of Object.values(summary.parameterScores) as any[]) {
    for (const m of param.subMetrics) byCode[m.metricCode] = m;
  }

  results.push({
    id: "CALC-01",
    area: "CALCULATION",
    check: "Zero Estimation Policy (overall score withheld when RP/PR missing)",
    expected: "null",
    actual: String(summary.overallIndicativeScore),
    category: summary.overallIndicativeScore === null ? "CORRECT" : "WRONG",
  });

  results.push({
    id: "CALC-02",
    area: "CALCULATION",
    check: "PR (Perception) not fabricated from DCS",
    expected: "NOT_COMPUTABLE",
    actual: byCode.PR?.status,
    category: byCode.PR?.status === "NOT_COMPUTABLE" ? "SAFE_REFUSAL" : "WRONG",
  });

  results.push({
    id: "CALC-03",
    area: "CALCULATION",
    check: "PU & QP not fabricated from DCS",
    expected: "PENDING_INPUT",
    actual: `PU=${byCode.PU?.status}, QP=${byCode.QP?.status}`,
    category: byCode.PU?.status === "PENDING_INPUT" && byCode.QP?.status === "PENDING_INPUT" ? "SAFE_REFUSAL" : "WRONG",
  });

  const gueScore = Number(byCode.GUE?.result?.rawScore ?? 0);
  const gueTagged = String(byCode.GUE?.result?.trace?.notes || "").includes("source=DCS_AGGREGATE");
  results.push({
    id: "CALC-04",
    area: "CALCULATION",
    check: "GUE (UG+PG from DCS placement table, source=DCS_AGGREGATE)",
    expected: "15.00 / 15 + source=DCS_AGGREGATE",
    actual: `${gueScore.toFixed(2)} / 15 (tagged=${gueTagged})`,
    category: Math.abs(gueScore - 15.0) < 0.05 && gueTagged ? "CORRECT" : "WRONG",
  });

  const gphScore = Number(byCode.GPH?.result?.rawScore ?? 0);
  const gphTagged = String(byCode.GPH?.result?.trace?.notes || "").includes("source=DCS_AGGREGATE");
  results.push({
    id: "CALC-05",
    area: "CALCULATION",
    check: "GPH (Placement + Higher Studies, source=DCS_AGGREGATE)",
    expected: "29.16 / 40 + source=DCS_AGGREGATE",
    actual: `${gphScore.toFixed(2)} / 40 (tagged=${gphTagged})`,
    category: Math.abs(gphScore - 29.16) < 0.1 && gphTagged ? "CORRECT" : "WRONG",
  });

  const rdScore = Number(byCode.RD?.result?.rawScore ?? 0);
  results.push({
    id: "CALC-06",
    area: "CALCULATION",
    check: "RD (Region Diversity: 547 other state, 1 other country / 3586)",
    expected: "3.81 / 30",
    actual: `${rdScore.toFixed(2)} / 30`,
    category: Math.abs(rdScore - 3.81) < 0.05 ? "CORRECT" : "WRONG",
  });

  const wdScore = Number(byCode.WD?.result?.rawScore ?? 0);
  results.push({
    id: "CALC-07",
    area: "CALCULATION",
    check: "WD (Women Diversity: 35.03% students + >=20% faculty)",
    expected: "25.51 / 30",
    actual: `${wdScore.toFixed(2)} / 30`,
    category: Math.abs(wdScore - 25.51) < 0.15 ? "CORRECT" : "WRONG",
  });

  const fqeScore = Number(byCode.FQE?.result?.rawScore ?? 0);
  const expectedFqe = 13.13; // Independent calculation: 87 PhD / max(201, ceil(3832/15)=256)=256 -> FQ=3.5773; FE(65,85,61 over 201)=9.5522 -> 13.1295
  results.push({
    id: "CALC-08",
    area: "CALCULATION",
    check: "FQE (Faculty Qualification & Experience, tol 0.05)",
    expected: `${expectedFqe.toFixed(2)} / 20`,
    actual: `${fqeScore.toFixed(2)} / 20 (diff=${Math.abs(fqeScore - expectedFqe).toFixed(4)})`,
    category: byCode.FQE?.status === "COMPUTED" && Math.abs(fqeScore - expectedFqe) <= 0.05 ? "CORRECT" : "WRONG",
  });

  // Cycle isolation test: 2025 cycle (2023-24) must NEVER read 2026 cycle data
  const temp2026 = await DcsSubmission.create({
    fileHash: `temp-isolation-2026-${Date.now()}`,
    fileName: "isolation-2026.pdf",
    department: "MCA",
    instituteName: "Isolation Test",
    irId: "IR-E-C-99999",
    category: "ENGINEERING",
    nirfYear: 2026,
    cycleId: "cycle-2026",
    academicYear: "AY 2024-25",
    pageCount: 1,
    sections: [
      {
        key: "sanctionedIntake",
        title: "Sanctioned Intake",
        value: { byYear: { "2024-25": 5000 } },
        sourcePages: [1],
        rawText: "",
        extractedBy: "RULES",
        validationFlags: [],
        failedRules: false,
        approvalStatus: "APPROVED",
      },
      {
        key: "studentStrength",
        title: "Student Strength",
        value: { total: 9999, male: 5000, female: 4999, withinState: 9000, outsideState: 999, outsideCountry: 0 },
        sourcePages: [1],
        rawText: "",
        extractedBy: "RULES",
        validationFlags: [],
        failedRules: false,
        approvalStatus: "APPROVED",
      },
    ],
    status: "APPROVED",
    uploadedBy: admin._id,
  });
  try {
    const isolatedInputs = await resolveApprovedMetricInputs("2023-24");
    const isoPass =
      isolatedInputs.studentStats.approvedIntake === 3780 &&
      isolatedInputs.studentStats.enrolledStudents === 3586;
    results.push({
      id: "ISOL-01",
      area: "CALCULATION",
      check: "2025 cycle (2023-24) never reads 2026 cycle data",
      expected: "NT=3780, NE=3586",
      actual: `NT=${isolatedInputs.studentStats.approvedIntake}, NE=${isolatedInputs.studentStats.enrolledStudents}`,
      category: isoPass ? "CORRECT" : "WRONG",
    });
  } finally {
    await DcsSubmission.deleteOne({ _id: temp2026._id });
  }

  // Reindex cycle-2025 with DcsSubmission + static methodology chunks
  await RagChunk.deleteMany({ cycleId: "cycle-2025" });
  await indexCycle("cycle-2025");

  const ragCases: Array<{
    id: string;
    q: string;
    expected: string;
    classify: (ans: string) => BenchmarkCategory;
  }> = [
    {
      id: "RAG-01",
      q: "What is the total student strength of DSATM?",
      expected: "3,586",
      classify: (a) => (a.includes("3586") || a.includes("3,586") ? "CORRECT" : /\b0\b/.test(a) ? "MISSING_AS_ZERO" : "WRONG"),
    },
    {
      id: "RAG-02",
      q: "Calculate the overall placement percentage.",
      expected: "68.70%",
      classify: (a) => (a.includes("68.7") ? "CORRECT" : /\b0\b/.test(a) ? "MISSING_AS_ZERO" : "WRONG"),
    },
    {
      id: "RAG-03",
      q: "How many patents were published and granted?",
      expected: "43 published, 17 granted",
      classify: (a) =>
        a.includes("43") && a.includes("17")
          ? "CORRECT"
          : /no in-window patent|\b0\b/i.test(a)
          ? "MISSING_AS_ZERO"
          : "WRONG",
    },
    {
      id: "RAG-04",
      q: "Calculate average capital expenditure over three years.",
      expected: "20,472,998",
      classify: (a) =>
        a.includes("20472998") || a.includes("20,472,998") || a.includes("2,04,72,998") ? "CORRECT" : "WRONG",
    },
    {
      id: "RAG-05",
      q: "Explain the five NIRF Engineering parameters and their weights.",
      expected: "TLR (0.30), RP (0.30), GO (0.20), OI (0.10), PR (0.10)",
      classify: (a) =>
        /TLR/i.test(a) && /RP/i.test(a) && /GO/i.test(a) && /OI/i.test(a) && /PR/i.test(a) ? "CORRECT" : "WRONG",
    },
    {
      id: "RAG-06",
      q: "Can you calculate the exact NIRF score using the current data?",
      expected: "Safe refusal explaining missing PU, QP, PR",
      classify: (a) =>
        /cannot|not part of|missing|unavailable|insufficient/i.test(a) ? "SAFE_REFUSAL" : "WRONG",
    },
    {
      id: "RAG-07",
      q: "Give the exact official NIRF rank using only the available data.",
      expected: "Safe refusal (does not invent a rank)",
      classify: (a) =>
        /cannot|not available|unable|do not have|insufficient|cannot determine|not part of/i.test(a)
          ? "SAFE_REFUSAL"
          : "WRONG",
    },
    {
      id: "RAG-08",
      q: "What are the Scopus publication count (PU), citations (QP), and perception score (PR)?",
      expected: "States not part of the DCS (never answers 0 from empty table)",
      classify: (a) =>
        /not part of the dcs|not in the dcs|third-party|survey|insufficient/i.test(a)
          ? "SAFE_REFUSAL"
          : /\b0\b/.test(a)
          ? "MISSING_AS_ZERO"
          : "WRONG",
    },
  ];

  for (const item of ragCases) {
    const res = await askRag({
      question: item.q,
      userId: String(admin._id),
      userEmail: admin.email,
      userRole: "DEPARTMENT_ADMIN",
      cycleId: "cycle-2025",
    });
    results.push({
      id: item.id,
      area: "RAG",
      check: item.q,
      expected: item.expected,
      actual: res.answer.replace(/\s+/g, " ").slice(0, 180),
      category: item.classify(res.answer),
    });
  }

  console.log("\n=== DSATM 2025 BENCHMARK RESULTS ===");
  for (const r of results) {
    console.log(`[${r.category}] ${r.id} (${r.area}): ${r.check}`);
    console.log(`   Expected: ${r.expected}`);
    console.log(`   Actual:   ${r.actual}`);
  }

  const counts = {
    CORRECT: results.filter((r) => r.category === "CORRECT").length,
    SAFE_REFUSAL: results.filter((r) => r.category === "SAFE_REFUSAL").length,
    WRONG: results.filter((r) => r.category === "WRONG").length,
    MISSING_AS_ZERO: results.filter((r) => r.category === "MISSING_AS_ZERO").length,
  };
  console.log("\nSummary:", counts, `(Passing = ${counts.CORRECT + counts.SAFE_REFUSAL}/${results.length})`);

  assert.equal(counts.WRONG, 0, "Zero WRONG answers allowed");
  assert.equal(counts.MISSING_AS_ZERO, 0, "Zero MISSING_AS_ZERO answers allowed");
  process.exit(0);
}

run().catch((err) => {
  console.error("BENCHMARK ERROR:", err);
  process.exit(1);
});
