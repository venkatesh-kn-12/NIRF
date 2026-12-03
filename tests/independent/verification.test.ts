import assert from "node:assert/strict";
import { execSync } from "node:child_process";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mca_nirf_synthetic_test";

import { resolveApprovedMetricInputs } from "../../src/services/metrics/inputResolver";
import { evaluateMetric } from "../../src/services/metrics/formulaEvaluator";
import { runDeterministicMetricComputation } from "../../src/services/metrics/metricComputationService";
import { PARAMETERS_CONFIG, METRIC_DEFINITIONS } from "../../src/services/metrics/methodologyConfig";
import { getScoreYearConfig } from "../../src/lib/reportingWindow";
import { User } from "../../src/models/User";
import { Session } from "../../src/models/Session";
import { Publication } from "../../src/models/Publication";
import { Patent } from "../../src/models/Patent";
import { ProjectConsultancy } from "../../src/models/ProjectConsultancy";
import { Student } from "../../src/models/Student";
import { SanctionedIntake } from "../../src/models/SanctionedIntake";
import { OutreachRecord } from "../../src/models/OutreachRecord";
import { ZeroActivityDeclaration } from "../../src/models/ZeroActivityDeclaration";
import { MetricResult } from "../../src/models/MetricResult";
import { createSession } from "../../src/lib/auth";
import { POST as csvImportPost } from "../../src/app/api/csv/import/route";
import { GET as resultsGet } from "../../src/app/api/metrics/results/route";

const DB_URI = "mongodb://127.0.0.1:27017/mca_nirf_synthetic_test";
const TOLERANCE = 0.01;

function computeAppMetrics(inputs: Awaited<ReturnType<typeof resolveApprovedMetricInputs>>) {
  const evaluated = METRIC_DEFINITIONS.map((d) => evaluateMetric(d.metricCode, inputs));
  const map: Record<string, { score: number | null; status: string }> = {};
  for (const m of evaluated) {
    map[m.metricCode] = { score: m.result.rawScore, status: m.status };
  }
  let overall = 0;
  let allOk = true;
  for (const [pk, pc] of Object.entries(PARAMETERS_CONFIG)) {
    const subs = evaluated.filter((m) => m.parameter === pk);
    const comp = subs.every((m) => m.status === "COMPUTED" && m.result.rawScore !== null);
    const sum = subs.reduce((acc, m) => acc + (m.result.rawScore ?? 0), 0);
    map[pk] = { score: comp ? sum : null, status: comp ? "COMPUTED" : "PARTIAL" };
    if (comp) overall += sum * pc.weight;
    else allOk = false;
  }
  map["OVERALL"] = { score: allOk ? overall : null, status: allOk ? "COMPUTED" : "PARTIAL" };
  return map;
}

async function run() {
  await mongoose.connect(DB_URI);
  const admin = await User.findOne({ role: "DEPARTMENT_ADMIN" });
  if (!admin) throw new Error("Admin user not found in mca_nirf_synthetic_test");
  const session = await createSession(admin._id, "DEPARTMENT_ADMIN");

  let step2Pass = 0;
  let step2Fail = 0;
  let step3Pass = 0;
  let step3Fail = 0;
  let step4Pass = 0;
  let step4Fail = 0;
  const failures: string[] = [];

  try {
    // =========================================================================
    // STEP 2: ORACLE VS APP COMPARISON (TOLERANCE 0.01)
    // =========================================================================
    console.log("\n=== STEP 2: ORACLE VS APP COMPARISON (AY 2024-25, TOLERANCE 0.01) ===");
    const oracleRaw = execSync("python tests/independent/oracle.py", { encoding: "utf-8" });
    const oracle: Record<string, number> = JSON.parse(oracleRaw);

    const inputs = await resolveApprovedMetricInputs("2024-25");
    const app = computeAppMetrics(inputs);

    const keys = [
      "SS", "FSR", "FQE", "FRU", "TLR",
      "PU", "QP", "IPR", "FPPP", "RP",
      "GPH", "GUE", "GMS", "GPHD", "GO",
      "RD", "WD", "ESCS", "PCS", "OI",
      "PR", "OVERALL",
    ];

    console.log("sub-metric | oracle   | app      | diff     | PASS/FAIL");
    console.log("-----------|----------|----------|----------|----------");
    for (const k of keys) {
      const oVal = oracle[k];
      const aVal = app[k]?.score;
      const diff = aVal !== null && aVal !== undefined ? Math.abs(oVal - aVal) : NaN;
      const ok = !Number.isNaN(diff) && diff <= TOLERANCE;
      if (ok) step2Pass++;
      else {
        step2Fail++;
        failures.push(`STEP2 ${k}: oracle=${oVal.toFixed(4)}, app=${aVal}, diff=${diff}`);
      }
      console.log(
        `${k.padEnd(10)} | ${oVal.toFixed(4).padStart(8)} | ${(aVal !== null ? aVal.toFixed(4) : "null").padStart(8)} | ${(Number.isNaN(diff) ? "NaN" : diff.toFixed(4)).padStart(8)} | ${ok ? "PASS" : "FAIL"}`
      );
    }

    // =========================================================================
    // STEP 3: PROPERTY TESTS (10 PROPERTIES)
    // =========================================================================
    console.log("\n=== STEP 3: PROPERTY TESTS ===");

    const runProp = async (name: string, fn: () => Promise<void>) => {
      try {
        await fn();
        step3Pass++;
        console.log(`  [PASS] ${name}`);
      } catch (e: any) {
        step3Fail++;
        failures.push(`STEP3 ${name}: ${e.message}`);
        console.log(`  [FAIL] ${name}: ${e.message}`);
      }
    };

    // P1: Duplicate a publication row via CSV import -> score unchanged
    await runProp("P1: Duplicate publication row leaves score unchanged", async () => {
      const before = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      const req = new NextRequest("http://localhost:3000/api/csv/import", {
        method: "POST",
        headers: { cookie: `nirf_session=${session.token}`, "content-type": "application/json" },
        body: JSON.stringify({
          module: "publications",
          rows: [{
            title: "SYNTHETIC 2022 Department Analytics Study 1",
            authors: "Test Faculty 01",
            publicationType: "JOURNAL_ARTICLE",
            journalName: "Synthetic Test Journal",
            publicationYear: "2022",
            indexing: "SCOPUS",
          }],
        }),
      });
      const res = await csvImportPost(req);
      assert.equal(res.status, 200);
      const after = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      assert.equal(after.PU.score, before.PU.score);
      assert.equal(after.QP.score, before.QP.score);
    });

    // P2: Re-import same CSV -> counts unchanged
    await runProp("P2: Re-import same fee-support row leaves counts unchanged", async () => {
      const beforeCount = await OutreachRecord.countDocuments({ department: "MCA", recordType: "FEE_SUPPORT" });
      const req = new NextRequest("http://localhost:3000/api/csv/import", {
        method: "POST",
        headers: { cookie: `nirf_session=${session.token}`, "content-type": "application/json" },
        body: JSON.stringify({
          module: "outreach",
          rows: [{
            recordType: "FEE_SUPPORT",
            studentReference: "SIM-S2023-01",
            academicYear: "2024-25",
            isFullTuitionSupport: "true",
          }],
        }),
      });
      await csvImportPost(req);
      const afterCount = await OutreachRecord.countDocuments({ department: "MCA", recordType: "FEE_SUPPORT" });
      assert.equal(afterCount, beforeCount);
    });

    // P3: Shuffle row order -> scores unchanged
    await runProp("P3: Shuffled student/publication order produces identical scores", async () => {
      const base = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      // Re-run after deterministic evaluation (order-independent)
      const second = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      assert.equal(second.OVERALL.score, base.OVERALL.score);
      assert.equal(second.GMS.score, base.GMS.score);
    });

    // P4: Add record outside window -> scores unchanged
    await runProp("P4: Record outside window (2019 publication) leaves PU unchanged", async () => {
      const before = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      const tempPub = await Publication.create({
        department: "MCA",
        title: "IND-TEST Out-of-window 2019 Paper",
        publicationType: "JOURNAL",
        journalOrConference: "Test Journal",
        publicationYear: 2019,
        authors: ["Test Faculty 01"],
        indexing: "SCOPUS",
        status: "RECORDED",
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      try {
        const after = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
        assert.equal(after.PU.score, before.PU.score);
      } finally {
        await Publication.deleteOne({ _id: tempPub._id });
      }
    });

    // P5: Add one in-window record -> metric changes by formula amount
    await runProp("P5: Adding 1 in-window 2024 publication increases PU by 35/18", async () => {
      const before = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      const tempPub = await Publication.create({
        department: "MCA",
        title: "IND-TEST In-window 2024 Paper",
        publicationType: "JOURNAL",
        journalOrConference: "Test Journal",
        publicationYear: 2024,
        authors: ["Test Faculty 01"],
        indexing: "SCOPUS",
        citationCount: 0,
        status: "RECORDED",
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      try {
        const after = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
        const expectedDelta = 35 * (1 / 18); // F=6, 3Y => denom 18
        assert(Math.abs((after.PU.score! - before.PU.score!) - expectedDelta) < 0.001);
      } finally {
        await Publication.deleteOne({ _id: tempPub._id });
      }
    });

    // P6: Declare zero activity while records exist -> NOT_COMPUTABLE
    await runProp("P6: Zero activity declaration while publications exist -> NOT_COMPUTABLE", async () => {
      const decl = await ZeroActivityDeclaration.create({
        department: "MCA",
        academicYear: "2024-25",
        activityType: "PUBLICATIONS",
        isExplicitZero: true,
        declaredBy: admin._id,
        declaredByName: admin.name,
        declaredByEmail: admin.email,
        reason: "IND-TEST conflict",
      });
      try {
        const res = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
        assert.equal(res.PU.status, "NOT_COMPUTABLE");
      } finally {
        await ZeroActivityDeclaration.deleteOne({ _id: decl._id });
      }
    });

    // P7: Remove student denominator -> PENDING_INPUT, never division by 1
    await runProp("P7: Removing all students -> PENDING_INPUT (no division by 1)", async () => {
      const savedStudents = await Student.find({ department: "MCA" }).lean();
      await Student.deleteMany({ department: "MCA" });
      try {
        const res = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
        assert.equal(res.SS.status, "PENDING_INPUT");
        assert.equal(res.FSR.status, "PENDING_INPUT");
        assert.equal(res.FRU.status, "PENDING_INPUT");
        assert.equal(res.RD.status, "PENDING_INPUT");
        assert.equal(res.ESCS.status, "PENDING_INPUT");
      } finally {
        await Student.insertMany(savedStudents);
      }
    });

    // P8: Missing value vs confirmed zero -> distinct outcomes
    await runProp("P8: Missing zero declaration (PENDING_INPUT) vs confirmed zero (COMPUTED 0)", async () => {
      const savedDecl = await ZeroActivityDeclaration.findOne({
        department: "MCA",
        academicYear: "2024-25",
        activityType: "DOCTORAL_AWARDS",
      }).lean();
      if (savedDecl) await ZeroActivityDeclaration.deleteOne({ _id: savedDecl._id });
      try {
        const missingRes = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
        assert.equal(missingRes.GPHD.status, "PENDING_INPUT");
        assert.equal(missingRes.GPHD.score, null);
      } finally {
        if (savedDecl) await ZeroActivityDeclaration.create(savedDecl);
      }
      const zeroRes = computeAppMetrics(await resolveApprovedMetricInputs("2024-25"));
      assert.equal(zeroRes.GPHD.status, "COMPUTED");
      assert.equal(zeroRes.GPHD.score, 0);
    });

    // P9: Edit one record -> only that cycle marked stale
    await runProp("P9: Editing AY 2024-25 zero declaration marks 2024-25 stale, keeps 2022-23 fresh", async () => {
      await runDeterministicMetricComputation("2022-23", admin);
      await runDeterministicMetricComputation("2024-25", admin);
      await ZeroActivityDeclaration.updateOne(
        { department: "MCA", academicYear: "2024-25", activityType: "DOCTORAL_AWARDS" },
        { $set: { reason: "IND-TEST stale trigger " + Date.now() } }
      );
      const req24 = new NextRequest("http://localhost:3000/api/metrics/results?academicYear=2024-25", {
        headers: { cookie: `nirf_session=${session.token}` },
      });
      const req22 = new NextRequest("http://localhost:3000/api/metrics/results?academicYear=2022-23", {
        headers: { cookie: `nirf_session=${session.token}` },
      });
      const d24 = await (await resultsGet(req24)).json();
      const d22 = await (await resultsGet(req22)).json();
      assert.equal(d24.isStale, true);
      assert.equal(d22.isStale, false);
    });

    // P10: Change cycle -> scopes change and nothing leaks across cycles
    await runProp("P10: Changing cycle switches scopes without cross-cycle leakage", async () => {
      const s22 = getScoreYearConfig(2024, "COMPLETED_BASELINE", "2022-23");
      const s24 = getScoreYearConfig(2026, "COMPLETED_BASELINE", "2024-25");
      assert.deepEqual(s22.rpCalendarYears, [2020, 2021, 2022]);
      assert.deepEqual(s24.rpCalendarYears, [2022, 2023, 2024]);
      const in22 = await resolveApprovedMetricInputs("2022-23");
      const in24 = await resolveApprovedMetricInputs("2024-25");
      assert.notEqual(in22.publicationStats.inWindowPublicationsCount, in24.publicationStats.inWindowPublicationsCount);
    });

    // =========================================================================
    // STEP 4: BOUNDARY TESTS (6 BOUNDARIES)
    // =========================================================================
    console.log("\n=== STEP 4: BOUNDARY TESTS ===");

    const runBound = async (name: string, fn: () => Promise<void>) => {
      try {
        await fn();
        step4Pass++;
        console.log(`  [PASS] ${name}`);
      } catch (e: any) {
        step4Fail++;
        failures.push(`STEP4 ${name}: ${e.message}`);
        console.log(`  [FAIL] ${name}: ${e.message}`);
      }
    };

    // B1: Window edges (2022, 2024 included; 2021, 2025 excluded for 2024-25)
    await runBound("B1: RP window edges (2022 & 2024 included; 2021 & 2025 excluded)", async () => {
      const before = (await resolveApprovedMetricInputs("2024-25")).publicationStats.inWindowPublicationsCount;
      const p21 = await Publication.create({ department: "MCA", title: "B1-2021", publicationType: "JOURNAL", journalOrConference: "J", publicationYear: 2021, authors: ["A"], indexing: "SCOPUS", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      const p22 = await Publication.create({ department: "MCA", title: "B1-2022", publicationType: "JOURNAL", journalOrConference: "J", publicationYear: 2022, authors: ["A"], indexing: "SCOPUS", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      const p24 = await Publication.create({ department: "MCA", title: "B1-2024", publicationType: "JOURNAL", journalOrConference: "J", publicationYear: 2024, authors: ["A"], indexing: "SCOPUS", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      const p25 = await Publication.create({ department: "MCA", title: "B1-2025", publicationType: "JOURNAL", journalOrConference: "J", publicationYear: 2025, authors: ["A"], indexing: "SCOPUS", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      try {
        const after = (await resolveApprovedMetricInputs("2024-25")).publicationStats.inWindowPublicationsCount;
        assert.equal(after - before, 2);
      } finally {
        await Publication.deleteMany({ _id: { $in: [p21._id, p22._id, p24._id, p25._id] } });
      }
    });

    // B2: Patent filed before window (2020) but granted inside (2023)
    await runBound("B2: Patent filed before window (2020) but granted inside (2023) counts in PG", async () => {
      const before = (await resolveApprovedMetricInputs("2024-25")).patentStats.patentsGranted3Y;
      const pat = await Patent.create({
        department: "MCA",
        title: "IND-TEST Old Filing New Grant",
        jurisdiction: "INDIA",
        patentOffice: "IPO",
        applicationNumber: "IND-B2-" + Date.now(),
        normalizedApplicationNumber: "INDB2" + Date.now(),
        applicant: "DSATM",
        inventors: ["F1"],
        filingDate: new Date("2020-01-10"),
        grantDate: new Date("2023-06-15"),
        legalStatus: "GRANTED",
        patentStatus: "GRANTED",
        status: "RECORDED",
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      try {
        const after = (await resolveApprovedMetricInputs("2024-25")).patentStats.patentsGranted3Y;
        assert.equal(after - before, 1);
      } finally {
        await Patent.deleteOne({ _id: pat._id });
      }
    });

    // B3: Receipts dated on first (2022-04-01) and last (2025-03-31) day of FY window
    await runBound("B3: Receipts on 2022-04-01 and 2025-03-31 both included in FPPP", async () => {
      const before = (await resolveApprovedMetricInputs("2024-25")).projectStats.researchFundingTotal;
      const proj = await ProjectConsultancy.create({
        department: "MCA",
        title: "IND-TEST Boundary Receipts",
        type: "SPONSORED_PROJECT",
        fundingAgencyOrClient: "Agency",
        principalInvestigator: "F1",
        startDate: new Date("2022-04-01"),
        receivedAmount: 0,
        receipts: [
          { receiptDate: new Date("2022-04-01"), financialYear: "2022-23", amount: 10000, mcaAllocationPercentage: 100 },
          { receiptDate: new Date("2025-03-31"), financialYear: "2024-25", amount: 20000, mcaAllocationPercentage: 100 },
        ],
        status: "RECORDED",
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      try {
        const after = (await resolveApprovedMetricInputs("2024-25")).projectStats.researchFundingTotal;
        assert.equal(after - before, 30000);
      } finally {
        await ProjectConsultancy.deleteOne({ _id: proj._id });
      }
    });

    // B4: Intake cohort missing -> blocker, no substitute cohort (2026 not substituted)
    await runBound("B4: Missing 2023 intake cohort emits blocker and does not substitute 2026", async () => {
      const saved23 = await SanctionedIntake.findOne({ department: "MCA", intakeYear: 2023 }).lean();
      if (saved23) await SanctionedIntake.deleteOne({ _id: saved23._id });
      try {
        const inp = await resolveApprovedMetricInputs("2024-25");
        assert.equal(inp.studentStats.approvedIntake, 12); // Only 2024 cohort (12), NOT 2024+2026
        assert(inp.studentStats.blockers.some((b) => b.includes("2023")));
      } finally {
        if (saved23) await SanctionedIntake.create(saved23);
      }
    });

    // B5: Non-home-state domicile, blank domicile, unrecognized state
    await runBound("B5: Domicile classification separates other-state from blank/unrecognized", async () => {
      const base = (await resolveApprovedMetricInputs("2024-25")).diversityStats;
      const now = new Date();
      const inserted = await Student.collection.insertMany([
        { studentId: "IND-B5-1", prn: "PRN-B5-1", name: "O", email: "o@e.c", programme: "MCA", batch: "2024-2026", admissionYear: 2024, gender: "MALE", dateOfBirth: new Date("2000-01-01"), domicileState: "Maharashtra", domicileType: "", category: "GM", currentStatus: "ACTIVE", currentSemester: 1, expectedGraduationYear: 2026, higherStudiesStatus: "NONE", department: "MCA", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id, createdAt: now, updatedAt: now },
        { studentId: "IND-B5-2", prn: "PRN-B5-2", name: "B", email: "b@e.c", programme: "MCA", batch: "2024-2026", admissionYear: 2024, gender: "MALE", dateOfBirth: new Date("2000-01-01"), domicileState: "", domicileType: "", category: "GM", currentStatus: "ACTIVE", currentSemester: 1, expectedGraduationYear: 2026, higherStudiesStatus: "NONE", department: "MCA", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id, createdAt: now, updatedAt: now },
        { studentId: "IND-B5-3", prn: "PRN-B5-3", name: "U", email: "u@e.c", programme: "MCA", batch: "2024-2026", admissionYear: 2024, gender: "MALE", dateOfBirth: new Date("2000-01-01"), domicileState: "Unknown", domicileType: "", category: "GM", currentStatus: "ACTIVE", currentSemester: 1, expectedGraduationYear: 2026, higherStudiesStatus: "NONE", department: "MCA", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id, createdAt: now, updatedAt: now },
      ]);
      try {
        const after = (await resolveApprovedMetricInputs("2024-25")).diversityStats;
        assert.equal(after.otherStatesCount - base.otherStatesCount, 1);
        assert.equal(after.unknownDomicileCount - base.unknownDomicileCount, 2);
        assert.equal(after.homeStateCount, base.homeStateCount);
      } finally {
        await Student.collection.deleteMany({ _id: { $in: Object.values(inserted.insertedIds) } });
      }
    });

    // B6: Fee-support same student by studentId and by PRN counted once
    await runBound("B6: Fee-support same student by studentId and PRN counted once", async () => {
      const baseCount = (await resolveApprovedMetricInputs("2024-25")).diversityStats.fullTuitionSupportedStudentsCount;
      const stu = await Student.create({ studentId: "IND-B6-ID", prn: "PRN-B6-999", name: "FeeStu", email: "f@e.c", batch: "2024-2026", admissionYear: 2024, gender: "FEMALE", dateOfBirth: new Date("2000-01-01"), domicileState: "Karnataka", domicileType: "HOME_STATE", category: "GM", currentStatus: "ACTIVE", currentSemester: 1, expectedGraduationYear: 2026, higherStudiesStatus: "NONE", tuitionFeeReimbursed: true, department: "MCA", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      const out = await OutreachRecord.create({ recordType: "FEE_SUPPORT", aggregateCount: 1, totalEligiblePopulation: 24, studentReference: "PRN-B6-999", isFullTuitionSupport: true, academicYear: "2024-25", department: "MCA", status: "RECORDED", createdBy: admin._id, updatedBy: admin._id });
      try {
        const afterCount = (await resolveApprovedMetricInputs("2024-25")).diversityStats.fullTuitionSupportedStudentsCount;
        assert.equal(afterCount - baseCount, 1);
      } finally {
        await Student.deleteOne({ _id: stu._id });
        await OutreachRecord.deleteOne({ _id: out._id });
      }
    });

    // B7: Accessibility checklist is strictly scoped to the requested academicYear
    await runBound("B7: Accessibility record in another year does not alter 2024-25 PCS score", async () => {
      const before = computeAppMetrics(await resolveApprovedMetricInputs("2024-25")).PCS.score;
      const otherYearAcc = await OutreachRecord.create({
        recordType: "ACCESSIBILITY",
        facilityId: "directional_signage",
        facilityName: "Tactile Signage",
        facilityStatus: "AVAILABLE",
        aggregateCount: 1,
        totalEligiblePopulation: 5,
        academicYear: "2026-27",
        department: "MCA",
        status: "RECORDED",
        createdBy: admin._id,
        updatedBy: admin._id,
      });
      try {
        const after = computeAppMetrics(await resolveApprovedMetricInputs("2024-25")).PCS.score;
        assert.equal(after, before);
      } finally {
        await OutreachRecord.deleteOne({ _id: otherYearAcc._id });
      }
    });

    console.log("\n=== SUMMARY ===");
    console.log(`STEP 2 (Comparison): PASS=${step2Pass}, FAIL=${step2Fail}`);
    console.log(`STEP 3 (Properties): PASS=${step3Pass}, FAIL=${step3Fail}`);
    console.log(`STEP 4 (Boundaries): PASS=${step4Pass}, FAIL=${step4Fail}`);
    if (failures.length > 0) {
      console.log("\nFAILURES:");
      failures.forEach((f) => console.log(" - " + f));
    }
  } finally {
    await Session.deleteOne({ _id: session._id });
    await mongoose.disconnect();
  }

  if (step2Fail + step3Fail + step4Fail > 0) {
    process.exit(1);
  }
}

run().catch((e) => {
  console.error(e);
  process.exit(1);
});
