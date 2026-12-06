import { Student } from "@/models/Student";
import { Faculty } from "@/models/Faculty";
import { FinanceRecord } from "@/models/FinanceRecord";
import { Publication } from "@/models/Publication";
import { Patent } from "@/models/Patent";
import { ProjectConsultancy } from "@/models/ProjectConsultancy";
import { GraduationOutcome } from "@/models/GraduationOutcome";
import { PlacementRecord } from "@/models/PlacementRecord";
import { OutreachRecord } from "@/models/OutreachRecord";
import { PerceptionRecord } from "@/models/PerceptionRecord";
import { DepartmentConfig } from "@/models/DepartmentConfig";
import { SanctionedIntake } from "@/models/SanctionedIntake";
import { DoctoralEnrolmentStatement } from "@/models/DoctoralEnrolmentStatement";
import { FacultyReportingFact } from "@/models/FacultyReportingFact";
import { ZeroActivityDeclaration } from "@/models/ZeroActivityDeclaration";
import { DoctoralAward } from "@/models/DoctoralAward";
import { DcsSubmission } from "@/models/DcsSubmission";
import {
  getRPReportingWindow,
  getGOReportingWindow,
  getScoreYearConfig,
  isPublicationInWindow,
  isDateInWindow,
  isFinancialYearInWindow,
} from "@/lib/reportingWindow";

export interface ResolvedMetricInputs {
  academicYear: string;
  department: "MCA";
  dcsAggregateMetrics?: string[];
  rawSnapshot: Record<string, any>;

  // TLR inputs
  studentStats: {
    totalApproved: number;
    approvedIntake: number; // NT: total sanctioned approved capacity
    enrolledStudents: number; // NE: total enrolled students
    phdEnrolled: number; // NP: total doctoral students
    isExplicitZeroDeclared: boolean;
    intakeSource: "SANCTIONED_INTAKE_RECORDS" | "DEPARTMENT_CONFIG_FALLBACK";
    pendingStudentsCount: number;
    blockers: string[];
  };
  facultyStats: {
    totalApproved: number;
    regularFacultyCount: number; // F: eligible regular faculty who taught both semesters
    totalFacultyCount: number;
    phdFacultyCount: number;
    expUpTo8: number;
    exp8To15: number;
    expAbove15: number;
    womenFacultyCount: number;
    ineligibleFacultyCount: number;
    pendingFacultyCount: number;
    blockers: string[];
  };
  financeStats: {
    totalApproved: number;
    capitalExpenditureTotal: number;
    operationalExpenditureTotal: number;
    capitalExpenditurePerStudent: number; // BC
    operationalExpenditurePerStudent: number; // BO
    reportingYearsCount: number;
    reportingYears: string[];
    excludedExpensesTotal: number;
    pendingFinanceCount: number;
    blockers: string[];
  };

  // RP inputs
  publicationStats: {
    totalApproved: number;
    inWindowPublicationsCount: number;
    verifiedPublicationsCount: number;
    hasThirdPartySource: boolean;
    actualCitationsTotal: number;
    hasCitationData: boolean;
    citationCoveragePercent: number;
    distinctQ1Q2Count: number;
    hasQuartileData: boolean;
    quartileCoveragePercent: number;
    isZeroDeclared: boolean;
    conflictWithZeroDeclaration: boolean;
    reportingWindowDescription: string;
    configuredPubTargetPerFaculty?: number;
    configuredCitationTargetWindow?: number;
    configuredQpModel?: string;
    isScopusOnlyEstimate?: boolean;
    hasLifetimeCitedByOnly?: boolean;
    scopusMissingReason?: string;
  };
  patentStats: {
    totalApproved: number;
    patentsGranted3Y: number;
    patentsPublished3Y: number;
    isZeroGrantedDeclared: boolean;
    isZeroPublishedDeclared: boolean;
    conflictWithZeroDeclaration: boolean;
    reportingWindowDescription: string;
    configuredPatentsPublishedTarget?: number;
    configuredPatentsGrantedTarget?: number;
  };
  projectStats: {
    totalApproved: number;
    researchFundingTotal: number;
    consultancyTotal: number;
    researchFundingAnnualPerFaculty: number;
    consultancyAnnualPerFaculty: number;
    legacyUnassignedCount: number;
    isZeroResearchDeclared: boolean;
    isZeroConsultancyDeclared: boolean;
    conflictWithZeroDeclaration: boolean;
    reportingWindowDescription: string;
    facultyDenominator: number;
    facultyDenominatorMissing: boolean;
    configuredResearchTargetPerFacultyYear?: number;
    configuredConsultancyTargetPerFacultyYear?: number;
  };

  // GO inputs
  graduationStats: {
    totalApproved: number;
    eligibleGraduates: number;
    graduatesInStipulatedTime: number;
    stipulatedGraduationRate: number; // percentage
    cohortsCovered: string[];
  };
  placementStats: {
    totalApproved: number;
    placedCount: number;
    higherStudiesCount: number;
    uniquePositiveOutcomesCount: number;
    eligibleGraduates: number;
    placementPercentage: number;
    higherStudiesPercentage: number;
    positiveOutcomeRate: number;
    medianSalary: number;
    qualifyingSalariesCount: number;
    isZeroPlacementsDeclared: boolean;
    isZeroHigherStudiesDeclared: boolean;
    hasZeroPlacementsConflict: boolean;
    hasZeroHigherStudiesConflict: boolean;
    configuredSalaryTarget: number;
    configuredGphModel: string;
  };
  doctoralAwardStats: {
    totalApproved: number;
    totalAwardsInWindow: number;
    avgAwardsPerYear: number;
    isZeroDoctoralDeclared: boolean;
    hasZeroDoctoralConflict: boolean;
    configuredPhdTargetPerYear: number;
  };

  // OI inputs
  diversityStats: {
    totalStudents: number;
    homeStateCount: number;
    otherStatesCount: number;
    internationalCount: number;
    unknownDomicileCount: number;
    womenStudentsCount: number;
    menStudentsCount: number;
    unknownGenderStudentsCount: number;
    womenStudentsPercentage: number;
    economicallyChallengedCount: number;
    feeReimbursementPercentage: number;
    fullTuitionSupportedStudentsCount: number;
    hasFacilityChecklist: boolean;
    availableFacilitiesCount: number;
    applicableFacilitiesCount: number;
    physicallyChallengedFacilitiesVerified: boolean;
    physicallyChallengedFacilityScore: number; // 0 to 20
  };

  // PR inputs
  perceptionStats: {
    hasOfficialScore: boolean;
    officialScore: number | null;
    hasSurveyResponses: boolean;
    surveyResponseCount: number;
    surveyMeanRating: number;
    configuredModel?: string;
  };
}

/**
 * Resolves all inputs strictly from APPROVED records for the MCA department.
 * Implements Rule 4: Never estimate missing values.
 */
export async function resolveApprovedMetricInputs(
  academicYear: string
): Promise<ResolvedMetricInputs> {
  const department = "MCA";
  // Rule 4: Include RECORDED and legacy APPROVED records in calculation snapshots
  const activeRecordQuery = { department, status: { $in: ["RECORDED", "APPROVED"] } };
  const pendingQuery = { department, status: { $in: ["DRAFT", "SUBMITTED", "CORRECTION_REQUESTED"] } };
  const inputReadBoundary = new Date().toISOString();

  // 1. Fetch records and institutional configuration in parallel
  const [
    deptConfig,
    sanctionedIntakeRecords,
    doctoralStatements,
    facultyReportingFacts,
    students,
    pendingStudentsCount,
    faculty,
    pendingFacultyCount,
    finance,
    pendingFinanceCount,
    publications,
    patents,
    projects,
    gradOutcomes,
    placements,
    doctoralAwards,
    outreach,
    perceptions,
    zeroDeclarationsDocs,
  ] = await Promise.all([
    DepartmentConfig.findOne({ department }).lean(),
    SanctionedIntake.find(activeRecordQuery).sort({ intakeYear: -1 }).lean(),
    DoctoralEnrolmentStatement.findOne({ department, academicYear, status: { $in: ["RECORDED", "APPROVED"] } }).lean(),
    FacultyReportingFact.find({ department, academicYear, status: { $in: ["RECORDED", "APPROVED"] } }).lean(),
    Student.find(activeRecordQuery).lean(),
    Student.countDocuments(pendingQuery),
    Faculty.find(activeRecordQuery).lean(),
    Faculty.countDocuments(pendingQuery),
    FinanceRecord.find(activeRecordQuery).lean(),
    FinanceRecord.countDocuments(pendingQuery),
    Publication.find(activeRecordQuery).lean(),
    Patent.find(activeRecordQuery).lean(),
    ProjectConsultancy.find(activeRecordQuery).lean(),
    GraduationOutcome.find(activeRecordQuery).lean(),
    PlacementRecord.find(activeRecordQuery).lean(),
    DoctoralAward.find(activeRecordQuery).lean(),
    OutreachRecord.find(activeRecordQuery).lean(),
    PerceptionRecord.find(activeRecordQuery).lean(),
    ZeroActivityDeclaration.find({ department, academicYear }).lean(),
  ]);

  const zeroDeclarations = new Set<string>(
    (zeroDeclarationsDocs || []).map((d: any) => d.activityType)
  );
  const rpWindow = getRPReportingWindow(academicYear);
  const scoreYearConfig = getScoreYearConfig(
    deptConfig?.scoringYear || 2026,
    (deptConfig?.simulationPolicy as any) || "COMPLETED_BASELINE",
    academicYear,
    deptConfig?.provisionalCutoffDate || "2026-11-29"
  );

  // 2. Student Analytics (SS, RD, WD, FSR)
  const studentBlockers: string[] = [];
  let approvedIntake = 0;
  let intakeSource: "SANCTIONED_INTAKE_RECORDS" | "DEPARTMENT_CONFIG_FALLBACK" = "DEPARTMENT_CONFIG_FALLBACK";

  const baseYearMatch = academicYear.match(/^(\d{4})/);
  const baseYear = baseYearMatch ? parseInt(baseYearMatch[1], 10) : 2024;

  if (sanctionedIntakeRecords.length > 0) {
    intakeSource = "SANCTIONED_INTAKE_RECORDS";
    // For MCA 2-year PG, match the 2 active cohorts: intakeYear (1st yr) and intakeYear - 1 (2nd yr)
    const matchedFirstYear = sanctionedIntakeRecords.find((r) => r.intakeYear === baseYear);
    const matchedSecondYear = sanctionedIntakeRecords.find((r) => r.intakeYear === baseYear - 1);

    if (matchedFirstYear && matchedSecondYear) {
      approvedIntake = (matchedFirstYear.approvedIntake || 0) + (matchedSecondYear.approvedIntake || 0);
    } else if (matchedFirstYear || matchedSecondYear) {
      const presentCohorts = [matchedFirstYear, matchedSecondYear].filter(Boolean) as typeof sanctionedIntakeRecords;
      approvedIntake = presentCohorts.reduce((acc, r) => acc + (r.approvedIntake || 0), 0);
      const missingYear = !matchedFirstYear ? baseYear : baseYear - 1;
      studentBlockers.push(`MISSING_INPUT: Sanctioned intake record missing for required cohort year ${missingYear}`);
    } else {
      approvedIntake = deptConfig?.sanctionedIntake || 120;
      intakeSource = "DEPARTMENT_CONFIG_FALLBACK";
      studentBlockers.push(
        `SANCTIONED_INTAKE_STATIC_FALLBACK: No sanctioned intake records found for cohorts ${baseYear - 1} or ${baseYear}`
      );
    }
  } else {
    approvedIntake = deptConfig?.sanctionedIntake || 120;
    studentBlockers.push("SANCTIONED_INTAKE_STATIC_FALLBACK: Using DepartmentConfig static intake instead of approved cohort-wise EOA records");
  }

  // Active student reference population:
  // For MCA 2-year PG, students active in academicYear YYYY-YY are those enrolled in:
  // 1. Year 1 cohort: admissionYear === baseYear (batch: `${baseYear}-${baseYear + 2}`)
  // 2. Year 2 cohort: admissionYear === baseYear - 1 (batch: `${baseYear - 1}-${baseYear + 1}`)
  // Graduated or future cohorts are excluded from active enrollment and diversity N.
  const activeBatches = new Set([
    `${baseYear - 1}-${baseYear + 1}`,
    `${baseYear}-${baseYear + 2}`,
  ]);

  const activeStudents = students.filter((s) => {
    // If student has explicit batch, check active batches
    if (s.batch && activeBatches.has(s.batch.trim())) return true;
    // Check admission year
    if (s.admissionYear === baseYear || s.admissionYear === baseYear - 1) return true;
    // Check graduation year (graduating in baseYear+1 or baseYear+2)
    const gradYr = (s as any).expectedGraduationYear || (s as any).graduationYear;
    if (gradYr === baseYear + 1 || gradYr === baseYear + 2) return true;
    // Fallback: if single academicYear record matching
    if ((s as any).academicYear === academicYear && (s as any).currentStatus !== "GRADUATED") return true;
    return false;
  });

  const studentsToEvaluate = activeStudents.length > 0 ? activeStudents : students;

  const totalApprovedStudents = studentsToEvaluate.length;
  if (totalApprovedStudents === 0) {
    if (pendingStudentsCount > 0) {
      studentBlockers.push(`STUDENTS_PENDING_APPROVAL: ${pendingStudentsCount} student records submitted awaiting verification`);
    } else {
      studentBlockers.push("MISSING_INPUT: Zero approved student records found in repository");
    }
  }

  let enrolledStudents = 0; // NT: enrolled PG students
  let phdEnrolled = 0;      // NP: enrolled doctoral students
  let isExplicitZeroDeclared = false;

  if (doctoralStatements) {
    phdEnrolled = doctoralStatements.enrolledDoctoralCount || 0;
    isExplicitZeroDeclared = doctoralStatements.isExplicitZero;
  }

  let otherStatesCount = 0;
  let internationalCount = 0;
  let homeStateCount = 0;
  let unknownDomicileCount = 0;
  let womenStudentsCount = 0;
  let menStudentsCount = 0;
  let unknownGenderStudentsCount = 0;

  for (const s of studentsToEvaluate) {
    const prog = (s.programme || "").toUpperCase();
    if (prog.includes("PHD") || prog.includes("DOCTOR")) {
      if (!doctoralStatements) phdEnrolled++;
    } else {
      enrolledStudents++;
    }

    const rawDom = (s.domicileType || (s as any).stateType || "").toString().trim().toUpperCase();
    const domState = ((s as any).domicileState || "").toString().trim();
    const normDomState = domState.toLowerCase();
    const configuredHome = (deptConfig?.homeState || "").toString().trim().toLowerCase();
    const isUnrecognizedState =
      !normDomState || ["unknown", "n/a", "na", "-", "null", "none"].includes(normDomState);

    if (rawDom.includes("INT")) {
      internationalCount++;
    } else if (rawDom.includes("OTHER")) {
      otherStatesCount++;
    } else if (
      rawDom.includes("HOME") ||
      normDomState === "karnataka" ||
      (Boolean(normDomState) && Boolean(configuredHome) && normDomState === configuredHome)
    ) {
      homeStateCount++;
    } else if (!rawDom && isUnrecognizedState) {
      unknownDomicileCount++;
    } else if (!rawDom && !isUnrecognizedState) {
      otherStatesCount++;
    } else {
      unknownDomicileCount++;
    }

    const g = (s.gender || "").toUpperCase();
    if (g === "FEMALE" || g === "F") womenStudentsCount++;
    else if (g === "MALE" || g === "M") menStudentsCount++;
    else unknownGenderStudentsCount++;
  }

  if (enrolledStudents === 0 && phdEnrolled === 0 && totalApprovedStudents > 0) {
    enrolledStudents = totalApprovedStudents;
  }

  const womenStudentsPercentage =
    totalApprovedStudents > 0
      ? (womenStudentsCount / totalApprovedStudents) * 100
      : 0;

  // 3. Faculty Analytics (FSR, FQE, WD)
  const facultyBlockers: string[] = [];
  const totalApprovedFaculty = facultyReportingFacts.length > 0 ? facultyReportingFacts.length : faculty.length;
  let regularFacultyCount = 0; // F
  let phdFacultyCount = 0;
  let expUpTo8 = 0;
  let exp8To15 = 0;
  let expAbove15 = 0;
  let womenFacultyCount = 0;
  let ineligibleFacultyCount = 0;

  // Map faculty gender by facultyId for reliable lookup
  const facultyGenderMap = new Map<string, string>();
  for (const f of faculty) {
    const g = (f as any).gender || (f as any).sex || "";
    facultyGenderMap.set(f.facultyId, g.toUpperCase());
    if (f._id) facultyGenderMap.set(f._id.toString(), g.toUpperCase());
  }

  if (totalApprovedFaculty === 0) {
    if (pendingFacultyCount > 0) {
      facultyBlockers.push(`FACULTY_PENDING_APPROVAL: ${pendingFacultyCount} faculty records submitted awaiting verification`);
    } else {
      facultyBlockers.push("MISSING_INPUT: Zero approved faculty records found in repository");
    }
  }

  if (facultyReportingFacts.length > 0) {
    for (const fact of facultyReportingFacts) {
      if (fact.isEligibleForFSR) {
        regularFacultyCount++;
      } else {
        ineligibleFacultyCount++;
      }

      const qual = (fact.highestQualification || "").toUpperCase();
      if (fact.phdStatus === "AWARDED" || qual.includes("PHD") || qual.includes("PH.D")) {
        phdFacultyCount++;
      }

      if (fact.experienceBracket === "UP_TO_8") expUpTo8++;
      else if (fact.experienceBracket === "EIGHT_TO_15") exp8To15++;
      else expAbove15++;

      const g = (fact as any).gender || facultyGenderMap.get(fact.facultyId) || (fact.faculty ? facultyGenderMap.get(fact.faculty.toString()) : "") || "";
      if (g === "FEMALE" || g === "F") womenFacultyCount++;
    }
  } else {
    for (const f of faculty) {
      const isRegular = f.employmentType === "PERMANENT" || f.employmentType === "CONTRACT";
      const qual = (f.highestQualification || "").toUpperCase();
      const isEligibleDegree =
        qual.includes("PHD") ||
        qual.includes("PH.D") ||
        qual.includes("M.TECH") ||
        qual.includes("M.E") ||
        qual.includes("MCA") ||
        qual.includes("MASTER");

      if (isRegular && isEligibleDegree) {
        regularFacultyCount++;
      } else {
        ineligibleFacultyCount++;
      }

      // Exclude Visiting/Adjunct faculty from FQE (PhD & Experience) and WD (Women Faculty)
      if (isRegular) {
        if (/\bph\.?\s*d\b/i.test(qual) || f.phdStatus === "AWARDED") {
          phdFacultyCount++;
        }

        const exp = f.experienceYears || 0;
        if (exp <= 8) expUpTo8++;
        else if (exp <= 15) exp8To15++;
        else expAbove15++;

        if ((f as any).gender === "FEMALE") womenFacultyCount++;
      }
    }
  }

  // 4. Finance Analytics (FRU)
  const financeBlockers: string[] = [];
  const totalApprovedFinance = finance.length;
  let capitalExpenditureTotal = 0;
  let operationalExpenditureTotal = 0;
  let excludedExpensesTotal = 0;

  if (totalApprovedFinance === 0) {
    if (pendingFinanceCount > 0) {
      financeBlockers.push(`FINANCE_PENDING_APPROVAL: ${pendingFinanceCount} finance records submitted awaiting verification`);
    } else {
      financeBlockers.push("MISSING_INPUT: Zero approved finance expenditure records found");
    }
  }

  // Prevent double counting: Partition by financial year and granularity
  const yearRecordsMap = new Map<string, typeof finance>();
  for (const fr of finance) {
    const fy = fr.financialYear || "UNKNOWN";
    if (!yearRecordsMap.has(fy)) {
      yearRecordsMap.set(fy, []);
    }
    yearRecordsMap.get(fy)!.push(fr);
  }

  const distinctYears = new Set<string>();
  const inWindowYears = new Set<string>();

  for (const [fy, records] of yearRecordsMap.entries()) {
    if (fy !== "UNKNOWN") distinctYears.add(fy);

    // Only sum years within the RP reporting window
    const fyInWindow = fy === "UNKNOWN" || isFinancialYearInWindow(fy, rpWindow);

    // Sum excluded amounts for tracking (regardless of window, for audit)
    for (const r of records) {
      if (r.isExcluded) {
        excludedExpensesTotal += (r.amountInINR || r.amount || 0);
      }
    }

    if (!fyInWindow) continue; // Skip years outside the 3-year window
    if (fy !== "UNKNOWN") inWindowYears.add(fy);

    const nonExcluded = records.filter((r) => !r.isExcluded);

    // Check if there are ANNUAL_AGGREGATE records for this year
    const aggregates = nonExcluded.filter((r) => (r as any).granularity === "ANNUAL_AGGREGATE");
    const recordsToSum = aggregates.length > 0 ? aggregates : nonExcluded;

    for (const fr of recordsToSum) {
      const amt = fr.amountInINR || fr.amount || 0;
      if (fr.expenditureType === "CAPITAL") {
        capitalExpenditureTotal += amt;
      } else if (fr.expenditureType === "OPERATIONAL") {
        operationalExpenditureTotal += amt;
      }
    }
  }

  const reportingYears = Array.from(inWindowYears);
  const reportingYearsCount = reportingYears.length;
  if (reportingYearsCount < 3 && totalApprovedFinance > 0) {
    financeBlockers.push(`INCOMPLETE_REPORTING_YEARS: NIRF requires 3 consecutive financial years; only ${reportingYearsCount} year(s) found in window (${reportingYears.join(", ")})`);
  }

  const yearsCount = Math.max(1, reportingYearsCount || rpWindow.yearsCount || 3);
  const totalStudentBody = enrolledStudents + phdEnrolled;

  const annualCapital = capitalExpenditureTotal / yearsCount;
  const annualOperational = operationalExpenditureTotal / yearsCount;

  let capitalExpenditurePerStudent = totalStudentBody > 0 ? annualCapital / totalStudentBody : 0;
  let operationalExpenditurePerStudent = totalStudentBody > 0 ? annualOperational / totalStudentBody : 0;

  // 5. Research & IPR Analytics (PU, QP, IPR, FPPP)
  // —— Publications ——
  const totalApprovedPublications = publications.length;
  let inWindowPublicationsCount = 0;
  let verifiedPublicationsCount = 0;
  let hasThirdPartySource = false;

  // Citation tracking — only sum publications that HAVE a non-null citationCount
  let actualCitationsTotal = 0;
  let citationCoveredCount = 0;  // pubs with non-null citationCount (including 0)

  // Q1/Q2 counting — deduplicate by pub _id (a paper is counted once even with multiple quartile entries)
  const distinctQ1Q2PubIds = new Set<string>();
  let quartileCoveredCount = 0;  // pubs with at least one quartile entry
  const seenInWindowKeys = new Set<string>();
  const allowedDocTypes = (process.env.SCOPUS_ALLOWED_DOCTYPES || "")
    .split(",")
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  let hasScopusSource = false;
  let hasWosSource = false;
  let hasLifetimeCitedByOnly = false;

  for (const pub of publications) {
    if ((pub as any).retractionStatus === true || (pub as any).retractionStatus === "RETRACTED") {
      continue;
    }

    if (allowedDocTypes.length > 0 && !allowedDocTypes.includes(String((pub as any).publicationType || "").toUpperCase())) {
      continue;
    }

    const dedupeKey = String(
      (pub as any).documentId ||
      (pub as any).normalizedDoi ||
      (pub as any).doi ||
      (pub as any)._id
    ).toLowerCase();

    const isInWindow = isPublicationInWindow((pub as any).publicationYear, rpWindow);
    if (isInWindow) {
      if (seenInWindowKeys.has(dedupeKey)) continue;
      seenInWindowKeys.add(dedupeKey);
      inWindowPublicationsCount++;
    }

    const idx = (pub.indexing || "").toUpperCase();
    if (idx.includes("SCOPUS") || (pub as any).indexingList?.some((il: any) => il.sourceName === "SCOPUS")) {
      hasScopusSource = true;
    }
    if (idx.includes("WEB_OF_SCIENCE") || (pub as any).indexingList?.some((il: any) => il.sourceName === "WEB_OF_SCIENCE")) {
      hasWosSource = true;
    }
    if ((pub as any).citationWindow === "LIFETIME_CITED_BY_NOT_WINDOWED") {
      hasLifetimeCitedByOnly = true;
    }
    const hasIndexedSource =
      idx.includes("SCOPUS") ||
      idx.includes("WEB_OF_SCIENCE") ||
      idx.includes("UGC_CARE") ||
      (pub as any).indexingList?.some((il: any) =>
        ["SCOPUS", "WEB_OF_SCIENCE", "UGC_CARE"].includes(il.sourceName)
      );

    if (hasIndexedSource) {
      verifiedPublicationsCount++;
    }
    if (pub.doi || (pub as any).normalizedDoi || (pub as any).indexingList?.length > 0) {
      hasThirdPartySource = true;
    }

    // Citation aggregation — only for in-window pubs with explicit citationCount (null = unknown)
    if (isInWindow) {
      const cc = (pub as any).citationCount;
      if (cc !== null && cc !== undefined && typeof cc === "number") {
        actualCitationsTotal += cc;
        citationCoveredCount++;
      }

      // Quartile tracking — count pub once if it has any Q1/Q2 quartile entry
      const pubIdStr = String((pub as any)._id || "");
      const quartileEntries: any[] = (pub as any).quartiles || [];
      if (quartileEntries.length > 0) {
        quartileCoveredCount++;
        const hasQ1Q2 = quartileEntries.some((q: any) =>
          q.quartile === "Q1" || q.quartile === "Q2"
        );
        if (hasQ1Q2 && pubIdStr) {
          distinctQ1Q2PubIds.add(pubIdStr);
        }
      }
    }
  }

  const distinctQ1Q2Count = distinctQ1Q2PubIds.size;
  const hasCitationData = citationCoveredCount > 0;
  const citationCoveragePercent = inWindowPublicationsCount > 0
    ? (citationCoveredCount / inWindowPublicationsCount) * 100
    : 0;
  const hasQuartileData = quartileCoveredCount > 0;
  const quartileCoveragePercent = inWindowPublicationsCount > 0
    ? (quartileCoveredCount / inWindowPublicationsCount) * 100
    : 0;

  // Zero declaration conflict check for publications
  const pubZeroDeclared = zeroDeclarations.has("PUBLICATIONS");
  const pubConflictWithZero = pubZeroDeclared && inWindowPublicationsCount > 0;

  // —— Patents ——
  const totalApprovedPatents = patents.length;
  let patentsGranted3Y = 0;
  let patentsPublished3Y = 0;

  // Deduplicate by (jurisdiction, normalizedApplicationNumber) — same app# in different jurisdictions = distinct
  const countedGrantedKeys = new Set<string>();
  const countedPublishedKeys = new Set<string>();

  for (const p of patents) {
    const appNum = ((p as any).normalizedApplicationNumber || p.applicationNumber || "").toLowerCase().trim();
    const jurisdiction = ((p as any).jurisdiction || "UNKNOWN").toUpperCase();
    const dedupeKey = `${jurisdiction}::${appNum}`;

    // 1. PG: Patents Granted
    // Evaluates grant event: grantDate in window, or if status is GRANTED and no date specified
    const hasGrantDate = !!(p as any).grantDate;
    const isGrantedStatus = (p as any).legalStatus === "GRANTED" || p.patentStatus === "GRANTED";
    const qualifiesPG = (hasGrantDate && isDateInWindow((p as any).grantDate, rpWindow)) ||
      (!hasGrantDate && isGrantedStatus);

    if (qualifiesPG && !countedGrantedKeys.has(dedupeKey)) {
      countedGrantedKeys.add(dedupeKey);
      patentsGranted3Y++;
    }

    // 2. PP: Patents Published
    // Evaluates publication event: publicationDate in window, or status PUBLISHED (without date)
    // CRITICAL: Filed-only patents (legalStatus === 'FILED' or filingDate only) MUST NOT contribute to PP!
    const hasPubDate = !!(p as any).publicationDate;
    const isPublishedStatus = (p as any).legalStatus === "PUBLISHED" || p.patentStatus === "PUBLISHED";
    const qualifiesPP = (hasPubDate && isDateInWindow((p as any).publicationDate, rpWindow)) ||
      (!hasPubDate && isPublishedStatus);

    if (qualifiesPP && !countedPublishedKeys.has(dedupeKey)) {
      countedPublishedKeys.add(dedupeKey);
      patentsPublished3Y++;
    }
  }

  const isZeroGrantedDeclared = zeroDeclarations.has("PATENTS_GRANTED");
  const isZeroPublishedDeclared = zeroDeclarations.has("PATENTS_PUBLISHED");
  const patentConflictWithZero =
    (isZeroGrantedDeclared && patentsGranted3Y > 0) ||
    (isZeroPublishedDeclared && patentsPublished3Y > 0);

  // —— Projects & Consultancy ——
  const totalApprovedProjects = projects.length;
  let researchFundingTotal = 0;
  let consultancyTotal = 0;
  let legacyUnassignedCount = 0;

  for (const prj of projects) {
    // Aggregate only receipt-confirmed amounts, never fall back to sanctionedAmount
    const receipts: any[] = (prj as any).receipts || [];
    let prjReceived = 0;
    let hasReceiptData = receipts.length > 0;

    if (hasReceiptData) {
      for (const r of receipts) {
        const inWindow =
          (r.receiptDate && isDateInWindow(r.receiptDate, rpWindow)) ||
          (r.financialYear && isFinancialYearInWindow(r.financialYear, rpWindow));
        if (inWindow) {
          const alloc = typeof r.mcaAllocationPercentage === "number" ? r.mcaAllocationPercentage / 100 : 1.0;
          prjReceived += (r.amount || 0) * alloc;
        }
      }
    } else {
      // Legacy record: use receivedAmount if set (never sanctionedAmount fallback)
      const legacyFY: string | undefined = (prj as any).legacyReceiptYear;
      const legacyInWindow = legacyFY
        ? isFinancialYearInWindow(legacyFY, rpWindow)
        : false; // Cannot determine window without date — flag as legacy unassigned
      if (legacyInWindow && prj.receivedAmount) {
        prjReceived = prj.receivedAmount;
      } else if (!legacyFY && prj.receivedAmount && prj.receivedAmount > 0) {
        // Legacy with receivedAmount but no year info — cannot window-filter, count conservatively
        legacyUnassignedCount++;
        prjReceived = prj.receivedAmount;
      }
    }

    if (prj.type === "SPONSORED_PROJECT") {
      researchFundingTotal += prjReceived;
    } else if (prj.type === "CONSULTANCY") {
      consultancyTotal += prjReceived;
    }
  }

  const facultyDenominator = Math.max(1, regularFacultyCount);
  const facultyDenominatorMissing = regularFacultyCount <= 0;
  const N = rpWindow.yearsCount; // 3

  // Annual per-faculty figures (divide by N=3 and faculty count F)
  const researchFundingAnnualPerFaculty = researchFundingTotal / N / facultyDenominator;
  const consultancyAnnualPerFaculty = consultancyTotal / N / facultyDenominator;

  // Keep backward-compatible names for existing rawSnapshot usage
  const researchFundingPerFaculty = researchFundingAnnualPerFaculty;
  const consultancyPerFaculty = consultancyAnnualPerFaculty;

  const isZeroResearchDeclared = zeroDeclarations.has("RESEARCH_FUNDING");
  const isZeroConsultancyDeclared = zeroDeclarations.has("CONSULTANCY");
  const projectConflictWithZero =
    (isZeroResearchDeclared && researchFundingTotal > 0) ||
    (isZeroConsultancyDeclared && consultancyTotal > 0);

  // 6. Graduation & Placement Analytics (GPH, GUE, GMS, GPHD)
  const goWindow = getGOReportingWindow(academicYear);
  const totalApprovedGradOutcomes = gradOutcomes.length;

  // Filter graduation outcomes to GO window cohorts (provisional uses scoreYearConfig.goGraduationYears)
  const effectiveGradYears = scoreYearConfig.isProvisional
    ? scoreYearConfig.goGraduationYears
    : goWindow.graduatingYears;
  const effectiveCohortBatches = effectiveGradYears.map((yr) => `${yr - 2}-${yr}`);
  const goWindowBatchSet = new Set(effectiveCohortBatches);
  const goWindowGradYearSet = new Set(effectiveGradYears);

  const windowedGradOutcomes = gradOutcomes.filter((go) => {
    if (go.batch && goWindowBatchSet.has(go.batch.trim())) return true;
    const gy = (go as any).graduationYear;
    if (gy && goWindowGradYearSet.has(gy)) return true;
    return false;
  });

  let totalEligibleGraduates = 0;
  let totalGraduatesInStipulatedTime = 0;
  let aggregateHigherStudies = 0;
  const cohortsCoveredSet = new Set<string>();

  for (const go of windowedGradOutcomes) {
    totalEligibleGraduates += go.eligibleGraduates || 0;
    totalGraduatesInStipulatedTime += go.graduatesInStipulatedTime || 0;
    if (go.higherStudiesCount) aggregateHigherStudies += go.higherStudiesCount;
    if (go.batch) cohortsCoveredSet.add(go.batch);
  }

  const stipulatedGraduationRate =
    totalEligibleGraduates > 0
      ? (totalGraduatesInStipulatedTime / totalEligibleGraduates) * 100
      : 0;

  // Placements & Higher Studies Deduplication
  // Each student must be uniquely counted in positive outcomes
  // Filter placements to GO window graduating cohorts
  const totalApprovedPlacements = placements.length;
  const windowedPlacements = placements.filter((pl) => {
    const batch = ((pl as any).batch || "").trim();
    if (batch && goWindowBatchSet.has(batch)) return true;
    const gy = (pl as any).graduationYear;
    if (gy && goWindowGradYearSet.has(gy)) return true;
    return false;
  });
  const studentOutcomeMap = new Map<
    string,
    {
      placed: boolean;
      higherStudies: boolean;
      highestCtc: number;
      offersCount: number;
    }
  >();

  for (const pl of windowedPlacements) {
    const studentRef = (pl.studentReference || pl._id.toString()).trim();
    if (!studentOutcomeMap.has(studentRef)) {
      studentOutcomeMap.set(studentRef, {
        placed: false,
        higherStudies: false,
        highestCtc: 0,
        offersCount: 0,
      });
    }
    const student = studentOutcomeMap.get(studentRef)!;

    // Check if placement offer is valid (accepted/joined and positive CTC)
    const isAcceptedOffer = pl.joiningStatus !== "DECLINED";
    if (isAcceptedOffer && pl.ctc && pl.ctc > 0) {
      student.placed = true;
      student.highestCtc = Math.max(student.highestCtc, pl.ctc);
      student.offersCount++;
    }

    // Check higher studies flag on placement record
    const hsStatus = (pl.higherStudiesStatus || "").toUpperCase();
    if (hsStatus === "ADMITTED" || hsStatus === "PURSUING" || hsStatus === "YES") {
      student.higherStudies = true;
    }
  }

  let placedCount = 0;
  let higherStudiesCount = 0;
  let uniquePositiveOutcomesCount = 0;
  const qualifyingSalaries: number[] = [];

  for (const [, student] of studentOutcomeMap.entries()) {
    if (student.placed) {
      placedCount++;
      if (student.highestCtc > 0) {
        qualifyingSalaries.push(student.highestCtc);
      }
    }
    if (student.higherStudies) {
      higherStudiesCount++;
    }
    if (student.placed || student.higherStudies) {
      uniquePositiveOutcomesCount++;
    }
  }

  // If higher studies were only entered via aggregate GraduationOutcome:
  if (higherStudiesCount === 0 && aggregateHigherStudies > 0) {
    higherStudiesCount = aggregateHigherStudies;
    uniquePositiveOutcomesCount += aggregateHigherStudies;
  }

  const placementEligible = totalEligibleGraduates > 0 ? totalEligibleGraduates : Math.max(1, uniquePositiveOutcomesCount);
  const placementPercentage =
    placementEligible > 0 ? (placedCount / placementEligible) * 100 : 0;
  const higherStudiesPercentage =
    placementEligible > 0 ? (higherStudiesCount / placementEligible) * 100 : 0;
  const positiveOutcomeRate =
    placementEligible > 0 ? (uniquePositiveOutcomesCount / placementEligible) * 100 : 0;

  // True median salary
  let medianSalary = 0;
  if (qualifyingSalaries.length > 0) {
    qualifyingSalaries.sort((a, b) => a - b);
    const mid = Math.floor(qualifyingSalaries.length / 2);
    medianSalary =
      qualifyingSalaries.length % 2 !== 0
        ? qualifyingSalaries[mid]
        : (qualifyingSalaries[mid - 1] + qualifyingSalaries[mid]) / 2;
  }

  // Doctoral Awards (GPHD)
  const totalApprovedDoctoralAwards = doctoralAwards.length;
  let doctoralAwardsInWindow = 0;
  for (const doc of doctoralAwards) {
    const yr = doc.awardYear || (doc.awardDate ? new Date(doc.awardDate).getFullYear() : null);
    if (yr && yr >= rpWindow.startCalendarYear && yr <= rpWindow.endCalendarYear) {
      doctoralAwardsInWindow++;
    } else if (doc.awardDate && isDateInWindow(doc.awardDate, rpWindow)) {
      doctoralAwardsInWindow++;
    }
  }
  const avgDoctoralAwardsPerYear = doctoralAwardsInWindow / 3;

  // Zero Declarations for GO
  const isZeroPlacementsDeclared = zeroDeclarations.has("PLACEMENTS");
  const isZeroHigherStudiesDeclared = zeroDeclarations.has("HIGHER_STUDIES");
  const isZeroDoctoralDeclared = zeroDeclarations.has("DOCTORAL_AWARDS");

  const hasZeroPlacementsConflict = isZeroPlacementsDeclared && placedCount > 0;
  const hasZeroHigherStudiesConflict = isZeroHigherStudiesDeclared && higherStudiesCount > 0;
  const hasZeroDoctoralConflict = isZeroDoctoralDeclared && doctoralAwardsInWindow > 0;

  // 7. Outreach Diversity (ESCS, PCS)
  const fullTuitionStudents = new Set<string>();
  let aggregateFeeSupportCount = 0;

  // Map both studentId and prn to a single canonical student key
  const studentCanonicalMap = new Map<string, string>();
  for (const s of students) {
    const canonical = (s.studentId || (s as any).prn || s._id.toString()).toString().trim().toUpperCase();
    if (s.studentId) studentCanonicalMap.set(s.studentId.toString().trim().toUpperCase(), canonical);
    if ((s as any).prn) studentCanonicalMap.set((s as any).prn.toString().trim().toUpperCase(), canonical);
  }
  const resolveCanonicalStudent = (ref: string) => {
    const norm = ref.trim().toUpperCase();
    return studentCanonicalMap.get(norm) || norm;
  };

  for (const s of students) {
    if ((s as any).tuitionFeeReimbursed === true) {
      const rawKey = (s.studentId || (s as any).prn || s._id.toString()).toString();
      fullTuitionStudents.add(resolveCanonicalStudent(rawKey));
    }
  }

  for (const o of outreach) {
    if (o.recordType === "FEE_SUPPORT") {
      if (o.studentReference && o.isFullTuitionSupport !== false) {
        fullTuitionStudents.add(resolveCanonicalStudent(o.studentReference));
      } else if (!o.studentReference && o.isFullTuitionSupport !== false && o.aggregateCount > 0) {
        aggregateFeeSupportCount += o.aggregateCount;
      }
    }
  }

  // Authoritative deduplication: Individual student records (from Student entity or Outreach studentReference)
  // are the primary authoritative source. Aggregate Outreach records are used only if individual count is 0.
  const fullTuitionSupportedStudentsCount =
    fullTuitionStudents.size > 0 ? fullTuitionStudents.size : aggregateFeeSupportCount;
  const economicallyChallengedCount = fullTuitionSupportedStudentsCount;
  const feeReimbursementPercentage =
    totalApprovedStudents > 0
      ? (fullTuitionSupportedStudentsCount / totalApprovedStudents) * 100
      : 0;

  // PCS Campus Accessibility Checklist: resolved for the cycle's reference academicYear
  let hasFacilityChecklist = false;
  let availableFacilitiesCount = 0;
  let notApplicableFacilitiesCount = 0;
  const standardFacilityKeys = [
    "ramps_walkways",
    "lifts_elevators",
    "accessible_toilets",
    "assistive_tech_labs",
    "directional_signage",
  ];

  const yearAccessibilityRecords = outreach.filter(
    (o) => o.recordType === "ACCESSIBILITY" && (o.academicYear === academicYear || !(o as any).academicYear)
  );
  const accessibilityRecords =
    yearAccessibilityRecords.length > 0
      ? yearAccessibilityRecords
      : outreach.filter((o) => o.recordType === "ACCESSIBILITY");

  if (accessibilityRecords.length > 0) {
    hasFacilityChecklist = true;
    const facilityStatusMap = new Map<string, string>();
    const sortedAccessibility = [...accessibilityRecords].sort((a: any, b: any) => {
      const ta = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tb = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return ta - tb;
    });

    for (const rec of sortedAccessibility) {
      const fId = (rec as any).facilityId;
      if (fId && standardFacilityKeys.includes(fId)) {
        const explicitStatus = rec.facilityStatus;
        if (explicitStatus === "AVAILABLE" || explicitStatus === "NOT_AVAILABLE" || explicitStatus === "NOT_APPLICABLE") {
          facilityStatusMap.set(fId, explicitStatus);
        } else {
          facilityStatusMap.set(fId, rec.aggregateCount && rec.aggregateCount > 0 ? "AVAILABLE" : "NOT_AVAILABLE");
        }
      }
    }

    if (facilityStatusMap.size > 0) {
      for (const [, status] of facilityStatusMap.entries()) {
        if (status === "AVAILABLE") {
          availableFacilitiesCount++;
        } else if (status === "NOT_APPLICABLE") {
          notApplicableFacilitiesCount++;
        }
      }
    } else {
      for (const rec of sortedAccessibility) {
        if ((rec as any).facilityId && !standardFacilityKeys.includes((rec as any).facilityId)) {
          continue;
        }
        if (rec.facilityStatus === "AVAILABLE") {
          availableFacilitiesCount++;
        } else if (rec.facilityStatus === "NOT_APPLICABLE") {
          notApplicableFacilitiesCount++;
        } else if (rec.facilityStatus === "NOT_AVAILABLE") {
          // Explicit NOT_AVAILABLE: do not infer availability from aggregateCount
        } else if (rec.aggregateCount && rec.aggregateCount > 0) {
          availableFacilitiesCount++;
        }
      }
      if (
        sortedAccessibility.some(
          (r) =>
            (!((r as any).facilityId) || standardFacilityKeys.includes((r as any).facilityId)) &&
            !r.facilityStatus &&
            r.aggregateCount &&
            r.aggregateCount >= 20
        )
      ) {
        availableFacilitiesCount = 5;
      }
      availableFacilitiesCount = Math.min(5, availableFacilitiesCount);
    }
  } else if (deptConfig?.facilityChecklist) {
    const chk = deptConfig.facilityChecklist;
    const hasAnyTrue = standardFacilityKeys.some((k) => Boolean((chk as any)[k]));
    if (hasAnyTrue) {
      hasFacilityChecklist = true;
      availableFacilitiesCount = standardFacilityKeys.filter((k) => Boolean((chk as any)[k])).length;
    }
  }

  const applicableFacilitiesCount = Math.max(1, 5 - notApplicableFacilitiesCount);
  const physicallyChallengedFacilityScore = hasFacilityChecklist
    ? (availableFacilitiesCount / applicableFacilitiesCount) * 20
    : 0;
  const physicallyChallengedFacilitiesVerified = hasFacilityChecklist && availableFacilitiesCount > 0;

  // 8. Perception (PR)
  let hasOfficialScore = false;
  let officialScore: number | null = null;
  const surveyRatings: number[] = [];
  const configuredPerceptionModel: string | undefined =
    (deptConfig as any)?.prSettings?.perceptionModel || (deptConfig as any)?.perceptionModel || undefined;

  const matchesScorePeriod = (val?: string | null): boolean => {
    if (!val) return false;
    const trimmed = val.trim();
    return (
      trimmed === academicYear ||
      trimmed.includes(academicYear) ||
      trimmed.includes(String(scoreYearConfig.scoringYear))
    );
  };

  for (const pr of perceptions) {
    if (pr.sourceType === "OFFICIAL_SCORE") {
      const refPeriod = (pr.surveyOrReferencePeriod || "").trim();
      const prAy = ((pr as any).academicYear || "").trim();
      if ((refPeriod || prAy) && !matchesScorePeriod(refPeriod) && !matchesScorePeriod(prAy)) {
        continue;
      }
      if (pr.score !== undefined && pr.score !== null) {
        hasOfficialScore = true;
        officialScore = pr.score;
      }
    } else {
      const cycleVal = (pr.surveyCycle || "").trim();
      const refPeriod = (pr.surveyOrReferencePeriod || "").trim();
      const prAy = ((pr as any).academicYear || "").trim();
      if (
        (cycleVal || refPeriod || prAy) &&
        !matchesScorePeriod(cycleVal) &&
        !matchesScorePeriod(refPeriod) &&
        !matchesScorePeriod(prAy)
      ) {
        continue;
      }
      if (pr.rating !== undefined && pr.rating !== null && pr.rating >= 1 && pr.rating <= 5) {
        surveyRatings.push(pr.rating);
      } else if (pr.sourceType === "DEPARTMENT_SURVEY" && pr.score !== undefined && pr.score >= 1 && pr.score <= 5) {
        surveyRatings.push(pr.score);
      } else if (pr.sourceType === "INTERNAL_FEEDBACK" && pr.score !== undefined && pr.score >= 1 && pr.score <= 5) {
        surveyRatings.push(pr.score);
      }
    }
  }

  const hasSurveyResponses = surveyRatings.length > 0;
  const surveyResponseCount = surveyRatings.length;
  const surveyMeanRating = hasSurveyResponses
    ? surveyRatings.reduce((a, b) => a + b, 0) / surveyRatings.length
    : 0;

  const maxUpdatedAt = (docs: any[]): string | null => {
    let maxMs = 0;
    for (const d of docs) {
      if (d?.updatedAt) {
        const ms = new Date(d.updatedAt).getTime();
        if (ms > maxMs) maxMs = ms;
      }
    }
    return maxMs > 0 ? new Date(maxMs).toISOString() : null;
  };

  // Build immutable snapshot object
  const rawSnapshot = {
    academicYear,
    department: "MCA",
    snapshotTimestamp: new Date().toISOString(),
    inputReadBoundary,
    sourceUpdatedAt: {
      intake: maxUpdatedAt(sanctionedIntakeRecords),
      outreach: maxUpdatedAt(outreach),
      perception: maxUpdatedAt(perceptions),
    },
    scoreYearConfig,
    counts: {
      approvedStudents: totalApprovedStudents,
      approvedFaculty: totalApprovedFaculty,
      approvedFinance: totalApprovedFinance,
      approvedPublications: totalApprovedPublications,
      approvedPatents: totalApprovedPatents,
      approvedProjects: totalApprovedProjects,
      approvedGradOutcomes: totalApprovedGradOutcomes,
      approvedPlacements: totalApprovedPlacements,
      approvedOutreach: outreach.length,
      approvedPerception: perceptions.length,
    },
    metricsData: {
      enrolledStudents,
      approvedIntake,
      phdEnrolled,
      regularFacultyCount,
      phdFacultyCount,
      womenFacultyCount,
      womenStudentsCount,
      womenStudentsPercentage,
      otherStatesCount,
      internationalCount,
      capitalExpenditurePerStudent,
      operationalExpenditurePerStudent,
      patentsGranted3Y,
      patentsPublished3Y,
      inWindowPublicationsCount,
      actualCitationsTotal,
      distinctQ1Q2Count,
      researchFundingAnnualPerFaculty,
      consultancyAnnualPerFaculty,
      stipulatedGraduationRate,
      placementPercentage,
      higherStudiesPercentage,
      medianSalary,
      feeReimbursementPercentage,
      physicallyChallengedFacilityScore,
      hasOfficialScore,
      officialScore,
    },
  };

  const out: ResolvedMetricInputs = {
    academicYear,
    department: "MCA",
    dcsAggregateMetrics: [],
    rawSnapshot,
    studentStats: {
      totalApproved: totalApprovedStudents,
      approvedIntake,
      enrolledStudents,
      phdEnrolled,
      isExplicitZeroDeclared,
      intakeSource,
      pendingStudentsCount,
      blockers: studentBlockers,
    },
    facultyStats: {
      totalApproved: totalApprovedFaculty,
      regularFacultyCount,
      totalFacultyCount: faculty.length,
      phdFacultyCount,
      expUpTo8,
      exp8To15,
      expAbove15,
      womenFacultyCount,
      ineligibleFacultyCount,
      pendingFacultyCount,
      blockers: facultyBlockers,
    },
    financeStats: {
      totalApproved: totalApprovedFinance,
      capitalExpenditureTotal,
      operationalExpenditureTotal,
      capitalExpenditurePerStudent,
      operationalExpenditurePerStudent,
      reportingYearsCount,
      reportingYears,
      excludedExpensesTotal,
      pendingFinanceCount,
      blockers: financeBlockers,
    },
    publicationStats: {
      totalApproved: totalApprovedPublications,
      inWindowPublicationsCount,
      verifiedPublicationsCount,
      hasThirdPartySource,
      actualCitationsTotal,
      hasCitationData,
      citationCoveragePercent,
      distinctQ1Q2Count,
      hasQuartileData,
      quartileCoveragePercent,
      isZeroDeclared: pubZeroDeclared,
      conflictWithZeroDeclaration: pubConflictWithZero,
      reportingWindowDescription: rpWindow.description,
      configuredPubTargetPerFaculty: deptConfig?.rpSettings?.pubTargetPerFacultyPerYear ?? 1.0,
      configuredCitationTargetWindow: deptConfig?.rpSettings?.citationTargetPerFacultyWindow ?? 5.0,
      configuredQpModel: deptConfig?.rpSettings?.qpModel ?? "QP_CITATIONS_AND_QUARTILE_V1",
      isScopusOnlyEstimate: hasScopusSource && !hasWosSource,
      hasLifetimeCitedByOnly,
      scopusMissingReason:
        inWindowPublicationsCount === 0 && !process.env.SCOPUS_API_KEY
          ? "Missing SCOPUS_API_KEY or institutional entitlement"
          : undefined,
    },
    patentStats: {
      totalApproved: totalApprovedPatents,
      patentsGranted3Y,
      patentsPublished3Y,
      isZeroGrantedDeclared,
      isZeroPublishedDeclared,
      conflictWithZeroDeclaration: patentConflictWithZero,
      reportingWindowDescription: rpWindow.description,
      configuredPatentsPublishedTarget: deptConfig?.rpSettings?.patentsPublishedTarget ?? 6,
      configuredPatentsGrantedTarget: deptConfig?.rpSettings?.patentsGrantedTarget ?? 3,
    },
    projectStats: {
      totalApproved: totalApprovedProjects,
      researchFundingTotal,
      consultancyTotal,
      researchFundingAnnualPerFaculty,
      consultancyAnnualPerFaculty,
      legacyUnassignedCount,
      isZeroResearchDeclared,
      isZeroConsultancyDeclared,
      conflictWithZeroDeclaration: projectConflictWithZero,
      reportingWindowDescription: rpWindow.description,
      facultyDenominator,
      facultyDenominatorMissing,
      configuredResearchTargetPerFacultyYear: deptConfig?.rpSettings?.researchFundingTargetPerFacultyYear ?? 50000,
      configuredConsultancyTargetPerFacultyYear: deptConfig?.rpSettings?.consultancyTargetPerFacultyYear ?? 25000,
    },
    graduationStats: {
      totalApproved: totalApprovedGradOutcomes,
      eligibleGraduates: totalEligibleGraduates,
      graduatesInStipulatedTime: totalGraduatesInStipulatedTime,
      stipulatedGraduationRate,
      cohortsCovered: Array.from(cohortsCoveredSet),
    },
    placementStats: {
      totalApproved: totalApprovedPlacements,
      placedCount,
      higherStudiesCount,
      uniquePositiveOutcomesCount,
      eligibleGraduates: placementEligible,
      placementPercentage,
      higherStudiesPercentage,
      positiveOutcomeRate,
      medianSalary,
      qualifyingSalariesCount: qualifyingSalaries.length,
      isZeroPlacementsDeclared,
      isZeroHigherStudiesDeclared,
      hasZeroPlacementsConflict,
      hasZeroHigherStudiesConflict,
      configuredSalaryTarget: deptConfig?.goSettings?.salaryTarget ?? 800000,
      configuredGphModel: deptConfig?.goSettings?.gphModel ?? "GPH_UNIQUE_OUTCOMES_V1",
    },
    doctoralAwardStats: {
      totalApproved: totalApprovedDoctoralAwards,
      totalAwardsInWindow: doctoralAwardsInWindow,
      avgAwardsPerYear: avgDoctoralAwardsPerYear,
      isZeroDoctoralDeclared,
      hasZeroDoctoralConflict,
      configuredPhdTargetPerYear: deptConfig?.goSettings?.phdAwardTargetPerYear ?? 1.0,
    },
    diversityStats: {
      totalStudents: totalApprovedStudents,
      homeStateCount,
      otherStatesCount,
      internationalCount,
      unknownDomicileCount,
      womenStudentsCount,
      menStudentsCount,
      unknownGenderStudentsCount,
      womenStudentsPercentage,
      economicallyChallengedCount,
      feeReimbursementPercentage,
      fullTuitionSupportedStudentsCount,
      hasFacilityChecklist,
      availableFacilitiesCount,
      applicableFacilitiesCount,
      physicallyChallengedFacilitiesVerified,
      physicallyChallengedFacilityScore,
    },
    perceptionStats: {
      hasOfficialScore,
      officialScore,
      hasSurveyResponses,
      surveyResponseCount,
      surveyMeanRating,
      configuredModel: configuredPerceptionModel,
    },
  };

  // Institution-mode DCS Aggregate Fallback (strictly cycle-scoped; never combined with row-level data for the same metric)
  const dcsCycleId = `cycle-${Number(academicYear.slice(0, 4)) + 2}`;
  const approvedDcs = await DcsSubmission.findOne({
    cycleId: dcsCycleId,
    status: "APPROVED",
  })
    .sort({ createdAt: -1 })
    .lean();

  if (approvedDcs && Array.isArray(approvedDcs.sections)) {
    const secMap = new Map<string, any>();
    for (const s of approvedDcs.sections) {
      if (s.approvalStatus === "APPROVED") {
        secMap.set(s.key, s.value || {});
      }
    }

    // 0. Sanctioned Intake (NT = sum of ALL listed sanctioned intake years UG + PG in DCS) & PhD Pursuing (Np)
    const intakeSec = secMap.get("sanctionedIntake");
    if (intakeSec && intakeSec.byYear) {
      const allYearsSum = Object.values(intakeSec.byYear as Record<string, number>).reduce(
        (acc, v) => acc + Number(v || 0),
        0
      );
      if (allYearsSum > 0) {
        out.studentStats.approvedIntake = allYearsSum;
        out.dcsAggregateMetrics!.push("NT");
      }
    }

    const phdPursuingSec = secMap.get("phdDetails");
    if (out.studentStats.phdEnrolled === 0 && phdPursuingSec?.pursuing) {
      const np = Number(phdPursuingSec.pursuing.fullTime || 0) + Number(phdPursuingSec.pursuing.partTime || 0);
      if (np > 0) {
        out.studentStats.phdEnrolled = np;
      }
    }

    // 1. Student Strength -> SS, FSR, FRU, RD, WD, ESCS (only when Student row-level collection is empty)
    const stuSec = secMap.get("studentStrength");
    if (out.studentStats.totalApproved === 0 && stuSec && Number(stuSec.total || 0) > 0) {
      const total = Number(stuSec.total || 0);
      const male = Number(stuSec.male || 0);
      const female = Number(stuSec.female || 0);
      const withinState = Number(stuSec.withinState || 0);
      const outsideState = Number(stuSec.outsideState || 0);
      const outsideCountry = Number(stuSec.outsideCountry || 0);
      const eb = Number(stuSec.economicallyBackward || 0);
      const sc = Number(stuSec.sociallyChallenged || 0);
      const feeInst = Number(stuSec.feeInst || 0);

      out.studentStats.totalApproved = total;
      out.studentStats.enrolledStudents = total;
      out.diversityStats.totalStudents = total;
      out.diversityStats.homeStateCount = withinState;
      out.diversityStats.otherStatesCount = outsideState;
      out.diversityStats.internationalCount = outsideCountry;
      out.diversityStats.unknownDomicileCount = 0;
      out.diversityStats.womenStudentsCount = female;
      out.diversityStats.menStudentsCount = male;
      out.diversityStats.unknownGenderStudentsCount = 0;
      out.diversityStats.womenStudentsPercentage = total > 0 ? (female / total) * 100 : 0;
      out.diversityStats.economicallyChallengedCount = eb + sc;
      out.diversityStats.fullTuitionSupportedStudentsCount = feeInst;
      out.diversityStats.feeReimbursementPercentage = total > 0 ? (feeInst / total) * 100 : 0;

      const totalBody = total + out.studentStats.phdEnrolled;
      if (out.financeStats.totalApproved > 0 && totalBody > 0) {
        const yrs = Math.max(1, out.financeStats.reportingYearsCount || 3);
        out.financeStats.capitalExpenditurePerStudent = (out.financeStats.capitalExpenditureTotal / yrs) / totalBody;
        out.financeStats.operationalExpenditurePerStudent = (out.financeStats.operationalExpenditureTotal / yrs) / totalBody;
      }

      out.dcsAggregateMetrics!.push("SS", "FSR", "FRU", "RD", "WD", "ESCS");
    }

    // 2. Placement & Higher Studies -> GPH, GUE, GMS (only when GraduationOutcome & PlacementRecord are empty)
    const plSec = secMap.get("placementHigherStudies");
    if (
      out.graduationStats.totalApproved === 0 &&
      out.placementStats.totalApproved === 0 &&
      plSec &&
      plSec.byYear
    ) {
      const years = Object.entries(plSec.byYear as Record<string, any>);
      let totalGrad = 0;
      let totalPlaced = 0;
      let totalHs = 0;
      const ugRates: number[] = [];
      const salaries: number[] = [];

      for (const [yr, row] of years) {
        const grad = Number(row.graduating || 0);
        const fyIntake = Number(row.firstYearIntake || 0);
        totalGrad += grad;
        totalPlaced += Number(row.placed || 0);
        totalHs += Number(row.higherStudies || 0);
        // GUE uses UG + PG (same cohort scope as GPH)
        if (fyIntake > 0) {
          ugRates.push((grad / fyIntake) * 100);
        }
        if (Number(row.medianSalary || 0) > 0) {
          salaries.push(Number(row.medianSalary));
        }
        out.graduationStats.cohortsCovered.push(yr);
      }

      if (totalGrad > 0) {
        out.graduationStats.totalApproved = years.length;
        out.graduationStats.eligibleGraduates = totalGrad;
        out.graduationStats.graduatesInStipulatedTime = totalGrad;
        out.graduationStats.stipulatedGraduationRate =
          ugRates.length > 0 ? ugRates.reduce((a, b) => a + b, 0) / ugRates.length : 0;

        out.placementStats.totalApproved = years.length;
        out.placementStats.eligibleGraduates = totalGrad;
        out.placementStats.placedCount = totalPlaced;
        out.placementStats.higherStudiesCount = totalHs;
        out.placementStats.uniquePositiveOutcomesCount = totalPlaced + totalHs;
        out.placementStats.placementPercentage = (totalPlaced / totalGrad) * 100;
        out.placementStats.higherStudiesPercentage = (totalHs / totalGrad) * 100;
        out.placementStats.positiveOutcomeRate = ((totalPlaced + totalHs) / totalGrad) * 100;

        if (salaries.length > 0) {
          salaries.sort((a, b) => a - b);
          const mid = Math.floor(salaries.length / 2);
          out.placementStats.medianSalary =
            salaries.length % 2 === 0 ? (salaries[mid - 1] + salaries[mid]) / 2 : salaries[mid];
          out.placementStats.qualifyingSalariesCount = salaries.length;
        }

        out.dcsAggregateMetrics!.push("GPH", "GUE", "GMS");
      }
    }

    // 3. PhD Graduated -> GPHD (only when DoctoralAward row-level records are empty)
    const phdSec = secMap.get("phdDetails");
    if (out.doctoralAwardStats.totalApproved === 0 && phdSec && phdSec.graduated) {
      const ft = Object.values((phdSec.graduated.fullTime || {}) as Record<string, number>);
      const pt = Object.values((phdSec.graduated.partTime || {}) as Record<string, number>);
      const totalAwards = [...ft, ...pt].reduce((a, b) => a + Number(b || 0), 0);
      if (totalAwards > 0) {
        out.doctoralAwardStats.totalApproved = totalAwards;
        out.doctoralAwardStats.totalAwardsInWindow = totalAwards;
        out.doctoralAwardStats.avgAwardsPerYear = totalAwards / 3;
        out.dcsAggregateMetrics!.push("GPHD");
      }
    }

    // 4. Patents -> IPR (only when Patent row-level collection is empty)
    const patSec = secMap.get("patents");
    if (out.patentStats.totalApproved === 0 && patSec) {
      const pubSum = Object.values((patSec.published || {}) as Record<string, number>).reduce(
        (a, b) => a + Number(b || 0),
        0
      );
      const grantSum = Object.values((patSec.granted || {}) as Record<string, number>).reduce(
        (a, b) => a + Number(b || 0),
        0
      );
      if (pubSum > 0 || grantSum > 0) {
        out.patentStats.totalApproved = pubSum + grantSum;
        out.patentStats.patentsPublished3Y = pubSum;
        out.patentStats.patentsGranted3Y = grantSum;
        out.dcsAggregateMetrics!.push("IPR");
      }
    }

    // 5. Sponsored Research & Consultancy -> FPPP (only when ProjectConsultancy is empty)
    const spSec = secMap.get("sponsoredResearch");
    const conSec = secMap.get("consultancy");
    if (out.projectStats.totalApproved === 0 && (spSec || conSec)) {
      let spTotal = 0;
      let conTotal = 0;
      let projCount = 0;
      for (const row of Object.values((spSec?.byYear || {}) as Record<string, any>)) {
        spTotal += Number(row.amountReceived || 0);
        projCount += Number(row.projects || 0);
      }
      for (const row of Object.values((conSec?.byYear || {}) as Record<string, any>)) {
        conTotal += Number(row.amountReceived || 0);
        projCount += Number(row.projects || 0);
      }
      if (projCount > 0 || spTotal > 0 || conTotal > 0) {
        const denom = Math.max(1, out.projectStats.facultyDenominator || out.facultyStats.regularFacultyCount || 1);
        out.projectStats.totalApproved = Math.max(1, projCount);
        out.projectStats.researchFundingTotal = spTotal;
        out.projectStats.consultancyTotal = conTotal;
        out.projectStats.researchFundingAnnualPerFaculty = (spTotal / 3) / denom;
        out.projectStats.consultancyAnnualPerFaculty = (conTotal / 3) / denom;
        out.dcsAggregateMetrics!.push("FPPP");
      }
    }
  }

  return out;
}

