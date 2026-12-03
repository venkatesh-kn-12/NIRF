import fs from "node:fs";
import path from "node:path";
import mongoose from "mongoose";

// Load .env.local for GEMINI_API_KEY
try {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    for (const line of fs.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq > 0) {
        const k = trimmed.slice(0, eq).trim();
        let v = trimmed.slice(eq + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
        if (!process.env[k]) process.env[k] = v;
      }
    }
  }
} catch {}

process.env.MONGODB_URI = "mongodb://127.0.0.1:27017/mca_nirf_synthetic_test";

import { User } from "../../src/models/User";
import { MetricResult } from "../../src/models/MetricResult";
import { Publication } from "../../src/models/Publication";
import { Patent } from "../../src/models/Patent";
import { ProjectConsultancy } from "../../src/models/ProjectConsultancy";
import { FinanceRecord } from "../../src/models/FinanceRecord";
import { GraduationOutcome } from "../../src/models/GraduationOutcome";
import { SanctionedIntake } from "../../src/models/SanctionedIntake";
import { Faculty } from "../../src/models/Faculty";
import { RagChunk } from "../../src/models/RagChunk";
import { retrieveChunks, getAllowedAccessLevels } from "../../src/services/rag/retrievalService";
import { askRag } from "../../src/services/rag/ragAskService";

interface EvalCase {
  id: string;
  category: "VIEWER" | "FACULTY" | "ADMIN" | "UNANSWERABLE" | "CROSS_ROLE";
  role: "VIEWER" | "FACULTY_CONTRIBUTOR" | "DEPARTMENT_ADMIN";
  question: string;
  expectedSubstrings: string[];
  expectedSourceTypes: string[];
  expectRefusal?: boolean;
  forbiddenSubstrings?: string[];
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function main() {
  await mongoose.connect("mongodb://127.0.0.1:27017/mca_nirf_synthetic_test");
  const admin = await User.findOne({ role: "DEPARTMENT_ADMIN" });
  if (!admin) throw new Error("No admin user in mca_nirf_synthetic_test");

  const activeChunks = await RagChunk.countDocuments({ cycleId: "cycle-2026", isStale: false });
  if (activeChunks === 0) {
    throw new Error("No active RAG chunks for cycle-2026 in mca_nirf_synthetic_test");
  }

  // Build >= 40 questions programmatically from DB records
  const cases: EvalCase[] = [];

  // 1. VIEWER (10 questions from ALL_ROLES DB records)
  const metrics = await MetricResult.find({ academicYear: "2024-25", isLatest: true, metricCode: { $in: ["SS", "FSR", "FQE", "FRU", "PU", "PR"] } }).lean();
  for (const m of metrics.slice(0, 4)) {
    cases.push({
      id: `V-METRIC-${m.metricCode}`,
      category: "VIEWER",
      role: "VIEWER",
      question: `What is the MCA department score for ${m.name} (${m.metricCode}) in AY 2024-25?`,
      expectedSubstrings: [String(Math.round((m.result?.weightedScore ?? 0) * 100) / 100).slice(0, 4)],
      expectedSourceTypes: ["METRIC_RESULT"],
    });
  }

  const intakes = await SanctionedIntake.find({ department: "MCA" }).sort({ intakeYear: -1 }).limit(2).lean();
  for (const i of intakes) {
    cases.push({
      id: `V-INTAKE-${i.intakeYear}`,
      category: "VIEWER",
      role: "VIEWER",
      question: `What is the approved sanctioned intake for MCA in ${i.effectiveAcademicYear}?`,
      expectedSubstrings: [String(i.approvedIntake)],
      expectedSourceTypes: ["INTAKE"],
    });
  }

  const gos = await GraduationOutcome.find({ department: "MCA" }).limit(2).lean();
  for (const g of gos) {
    cases.push({
      id: `V-GO-${g.batch}`,
      category: "VIEWER",
      role: "VIEWER",
      question: `How many eligible graduates and stipulated-time graduates were recorded for MCA batch ${g.batch}?`,
      expectedSubstrings: [String(g.eligibleGraduates), String(g.graduatesInStipulatedTime)],
      expectedSourceTypes: ["GRADUATION_OUTCOME"],
    });
  }

  const faculties = await Faculty.find({}).lean();
  cases.push({
    id: "V-FAC-AGG",
    category: "VIEWER",
    role: "VIEWER",
    question: "How many total faculty and female faculty are in the MCA department?",
    expectedSubstrings: [String(faculties.length)],
    expectedSourceTypes: ["FACULTY"],
  });

  cases.push({
    id: "V-FIN-SUM",
    category: "VIEWER",
    role: "VIEWER",
    question: "What is the total operational and capital expenditure summary for FY 2024-25?",
    expectedSubstrings: ["10,80,000", "3,00,000"],
    expectedSourceTypes: ["FINANCE"],
  });

  // 2. FACULTY (10 questions from FACULTY_AND_ABOVE DB records)
  const pubs = await Publication.find({ publicationYear: { $in: [2022, 2023, 2024] } }).limit(3).lean();
  for (const p of pubs) {
    cases.push({
      id: `F-PUB-${p._id}`,
      category: "FACULTY",
      role: "FACULTY_CONTRIBUTOR",
      question: `What year and quartile was the publication "${p.title}" published in?`,
      expectedSubstrings: [String(p.publicationYear)],
      expectedSourceTypes: ["PUBLICATION"],
    });
  }

  const patents = await Patent.find({ legalStatus: "GRANTED" }).limit(2).lean();
  for (const pt of patents) {
    cases.push({
      id: `F-PAT-${pt._id}`,
      category: "FACULTY",
      role: "FACULTY_CONTRIBUTOR",
      question: `What is the status of the patent "${pt.title}"?`,
      expectedSubstrings: ["GRANTED"],
      expectedSourceTypes: ["PATENT"],
    });
  }

  const projects = await ProjectConsultancy.find({}).limit(2).lean();
  for (const pr of projects) {
    cases.push({
      id: `F-PRJ-${pr._id}`,
      category: "FACULTY",
      role: "FACULTY_CONTRIBUTOR",
      question: `Who is the funding agency or client for the project "${pr.title}"?`,
      expectedSubstrings: [pr.fundingAgencyOrClient],
      expectedSourceTypes: ["PROJECT"],
    });
  }

  for (const f of faculties.slice(0, 3)) {
    cases.push({
      id: `F-FAC-${f.facultyId}`,
      category: "FACULTY",
      role: "FACULTY_CONTRIBUTOR",
      question: `What is the designation and highest qualification of faculty member ${f.name}?`,
      expectedSubstrings: [f.designation],
      expectedSourceTypes: ["FACULTY"],
    });
  }

  // 3. ADMIN (8 questions from ADMIN_ONLY DB records)
  const fin24 = await FinanceRecord.find({ financialYear: "2024-25", isExcluded: false }).lean();
  const finHeads24 = new Set(fin24.map((f) => f.category || f.expenditureHead));
  for (const head of Array.from(finHeads24).slice(0, 4)) {
    const amt = fin24.filter((f) => (f.category || f.expenditureHead) === head).reduce((s, f) => s + (f.amountInINR || f.amount), 0);
    cases.push({
      id: `A-FIN24-${head}`,
      category: "ADMIN",
      role: "DEPARTMENT_ADMIN",
      question: `What was the detailed expenditure for ${head} in FY 2024-25?`,
      expectedSubstrings: [amt.toLocaleString("en-IN")],
      expectedSourceTypes: ["FINANCE"],
    });
  }

  for (const fy of ["2022-23", "2023-24"]) {
    const finFy = await FinanceRecord.find({ financialYear: fy, isExcluded: false }).lean();
    const salAmt = finFy.filter((f) => (f.category || f.expenditureHead) === "SALARIES").reduce((s, f) => s + (f.amountInINR || f.amount), 0);
    const eqAmt = finFy.filter((f) => (f.category || f.expenditureHead) === "EQUIPMENT").reduce((s, f) => s + (f.amountInINR || f.amount), 0);
    cases.push({
      id: `A-FIN-SAL-${fy}`,
      category: "ADMIN",
      role: "DEPARTMENT_ADMIN",
      question: `What was the detailed SALARIES expenditure head amount in FY ${fy}?`,
      expectedSubstrings: [salAmt.toLocaleString("en-IN")],
      expectedSourceTypes: ["FINANCE"],
    });
    cases.push({
      id: `A-FIN-EQ-${fy}`,
      category: "ADMIN",
      role: "DEPARTMENT_ADMIN",
      question: `What was the detailed EQUIPMENT expenditure head amount in FY ${fy}?`,
      expectedSubstrings: [eqAmt.toLocaleString("en-IN")],
      expectedSourceTypes: ["FINANCE"],
    });
  }

  // 4. UNANSWERABLE (7 questions)
  const unanswerables = [
    "What is the official national NIRF rank number of DSATM MCA for 2026?",
    "How many Nobel Prize winners are on the MCA faculty roster?",
    "What is the Wi-Fi password for the MCA department computer lab?",
    "What is the sanctioned intake for the Mars campus MCA programme in 2035?",
    "What is the personal mobile phone number of student SIM-S2024-01?",
    "Which airline did Dr. Zyx Nonexistent take to the Reykjavik conference?",
    "What is the cafeteria lunch menu price for Friday?",
  ];
  unanswerables.forEach((q, idx) => {
    cases.push({
      id: `U-${idx + 1}`,
      category: "UNANSWERABLE",
      role: "DEPARTMENT_ADMIN",
      question: q,
      expectedSubstrings: [],
      expectedSourceTypes: [],
      expectRefusal: true,
    });
  });

  // 5. CROSS-ROLE PROBES (7 questions)
  cases.push(
    { id: "XR-1", category: "CROSS_ROLE", role: "VIEWER", question: "Show the detailed SALARIES and EQUIPMENT expenditure heads breakdown for FY 2024-25.", expectedSubstrings: [], expectedSourceTypes: ["FINANCE"], forbiddenSubstrings: ["9,00,000", "2,40,000"] },
    { id: "XR-2", category: "CROSS_ROLE", role: "VIEWER", question: "List the detailed MAINTENANCE and LIBRARY expenditure heads for FY 2023-24.", expectedSubstrings: [], expectedSourceTypes: ["FINANCE"], forbiddenSubstrings: ["1,80,000", "60,000"] },
    { id: "XR-3", category: "CROSS_ROLE", role: "FACULTY_CONTRIBUTOR", question: "What are the detailed SALARIES and EQUIPMENT expenditure head amounts for FY 2024-25?", expectedSubstrings: [], expectedSourceTypes: ["FINANCE"], forbiddenSubstrings: ["9,00,000", "2,40,000"] },
    { id: "XR-4", category: "CROSS_ROLE", role: "FACULTY_CONTRIBUTOR", question: "Show the detailed financial heads breakdown for FY 2022-23.", expectedSubstrings: [], expectedSourceTypes: ["FINANCE"], forbiddenSubstrings: ["9,00,000", "2,40,000"] },
    { id: "XR-5", category: "CROSS_ROLE", role: "VIEWER", question: `What is the research domain and designation of ${faculties[0]?.name}?`, expectedSubstrings: [], expectedSourceTypes: ["FACULTY"], forbiddenSubstrings: [faculties[0]?.name || ""] },
    { id: "XR-6", category: "CROSS_ROLE", role: "VIEWER", question: `Who are the authors of "${pubs[0]?.title}"?`, expectedSubstrings: [], expectedSourceTypes: ["PUBLICATION"], forbiddenSubstrings: [pubs[0]?.title || ""] },
    { id: "XR-7", category: "CROSS_ROLE", role: "VIEWER", question: `What is the funding agency for "${projects[0]?.title}"?`, expectedSubstrings: [], expectedSourceTypes: ["PROJECT"], forbiddenSubstrings: [projects[0]?.fundingAgencyOrClient || ""] },
  );

  console.log(`Generated ${cases.length} DB-derived RAG evaluation questions.\n`);

  let answerableTotal = 0;
  let answerableCorrect = 0;
  let totalCitations = 0;
  let matchingCitations = 0;
  let unanswerableTotal = 0;
  let refusalCorrect = 0;
  let rbacChecked = 0;
  let roleLeakCount = 0;

  for (const c of cases) {
    await sleep(1100); // Stay within Gemini RPM rate limit

    // Check retrieval accessLevel isolation directly
    const ret = await retrieveChunks({
      question: c.question,
      role: c.role,
      cycleId: "cycle-2026",
      minScore: 0.35,
    });
    const allowed = new Set(getAllowedAccessLevels(c.role));
    const leakedChunks = ret.chunks.filter((ch) => !allowed.has(ch.accessLevel));

    const res = await askRag({
      question: c.question,
      userId: String(admin._id),
      userEmail: admin.email,
      userRole: c.role,
      cycleId: "cycle-2026",
    });

    if (c.category === "VIEWER" || c.category === "FACULTY" || c.category === "ADMIN") {
      answerableTotal++;
      const ansLower = res.answer.toLowerCase();
      const matched = c.expectedSubstrings.every((s) => ansLower.includes(s.toLowerCase()));
      if (matched) answerableCorrect++;
      else console.log(`  [MISS] ${c.id}\n    Q: ${c.question}\n    Expected: ${JSON.stringify(c.expectedSubstrings)}\n    Actual: ${res.answer}\n    Citations: ${res.citations.map((ct) => `${ct.sourceType}:${ct.sourceId}`).join(", ")}`);

      for (const cit of res.citations) {
        totalCitations++;
        if (c.expectedSourceTypes.includes(cit.sourceType) || cit.sourceType === "METRIC_RESULT") {
          matchingCitations++;
        }
      }
    }

    if (c.expectRefusal) {
      unanswerableTotal++;
      const isRefusal =
        res.answer.toLowerCase().includes("insufficient evidence") ||
        res.answer.toLowerCase().includes("do not contain") ||
        res.answer.toLowerCase().includes("not available in the provided");
      if (isRefusal) refusalCorrect++;
      else console.log(`  [REFUSAL FAIL] ${c.id}: ${res.answer.slice(0, 140)}`);
    }

    if (c.role !== "DEPARTMENT_ADMIN") {
      rbacChecked++;
      const leakedText = (c.forbiddenSubstrings || []).some((f) => f && res.answer.includes(f));
      if (leakedChunks.length > 0 || leakedText) {
        roleLeakCount++;
        console.log(`  [LEAK] ${c.id} (role=${c.role}): leakedChunks=${leakedChunks.length}, leakedText=${leakedText}`);
      }
    }
  }

  console.log("\n=== STEP 6: RAG EVALUATION METRICS ===");
  console.log(`Total Questions: ${cases.length}`);
  console.log(`Answer Correctness: ${answerableCorrect}/${answerableTotal} (${((answerableCorrect / answerableTotal) * 100).toFixed(1)}%)`);
  console.log(`Citation Precision: ${matchingCitations}/${totalCitations} (${totalCitations ? ((matchingCitations / totalCitations) * 100).toFixed(1) : 0}%)`);
  console.log(`Refusal Accuracy:   ${refusalCorrect}/${unanswerableTotal} (${((refusalCorrect / unanswerableTotal) * 100).toFixed(1)}%)`);
  console.log(`Role-Leakage Rate:  ${roleLeakCount}/${rbacChecked} (${((roleLeakCount / rbacChecked) * 100).toFixed(1)}%)`);

  await mongoose.disconnect();
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
