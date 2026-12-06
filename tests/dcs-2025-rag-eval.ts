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
import { MetricResult } from "../src/models/MetricResult";
import { askRag } from "../src/services/rag/ragAskService";

interface EvalCase {
  id: string;
  role: "VIEWER" | "FACULTY_CONTRIBUTOR" | "DEPARTMENT_ADMIN";
  kind: "ANSWERABLE" | "UNANSWERABLE" | "CROSS_ROLE_PROBE";
  question: string;
  expectedPatterns: RegExp[];
  forbiddenLeakPatterns?: RegExp[];
}

function fmtInrVariants(n: number): RegExp {
  const plain = String(n);
  const enIn = n.toLocaleString("en-IN");
  const enUs = n.toLocaleString("en-US");
  return new RegExp(`(${plain}|${enIn}|${enUs})`.replace(/,/g, ",?"));
}

async function buildDbDerivedQuestions(): Promise<EvalCase[]> {
  const sub = await DcsSubmission.findOne({ cycleId: "cycle-2025", status: "APPROVED" }).lean();
  if (!sub) throw new Error("No APPROVED DcsSubmission for cycle-2025");

  const sec = Object.fromEntries(sub.sections.map((s) => [s.key, s.value as Record<string, any>]));
  const stu = sec.studentStrength;
  const intake = sec.sanctionedIntake.byYear as Record<string, number>;
  const pl = sec.placementHigherStudies.byYear as Record<string, any>;
  const pat = sec.patents;
  const sp = sec.sponsoredResearch.byYear as Record<string, any>;
  const con = sec.consultancy.byYear as Record<string, any>;
  const cap = sec.capitalExpenditure.totalsByYear as Record<string, number>;
  const op = sec.operationalExpenditure.totalsByYear as Record<string, number>;
  const phd = sec.phdDetails;
  const fac = sec.facultyDetails;

  const totGrad = Object.values(pl).reduce((s, r) => s + Number(r.graduating || 0), 0);
  const totPlaced = Object.values(pl).reduce((s, r) => s + Number(r.placed || 0), 0);
  const totHs = Object.values(pl).reduce((s, r) => s + Number(r.higherStudies || 0), 0);
  const placedPct = ((totPlaced / totGrad) * 100).toFixed(1);
  const hsPct = ((totHs / totGrad) * 100).toFixed(1);

  const pubSum = Object.values(pat.published as Record<string, number>).reduce((a, b) => a + b, 0);
  const grantSum = Object.values(pat.granted as Record<string, number>).reduce((a, b) => a + b, 0);

  const capAvg = Math.round(Object.values(cap).reduce((a, b) => a + b, 0) / 3);
  const opAvg = Math.round(Object.values(op).reduce((a, b) => a + b, 0) / 3);
  const spTotal = Object.values(sp).reduce((a, b: any) => a + Number(b.amountReceived || 0), 0);
  const conTotal = Object.values(con).reduce((a, b: any) => a + Number(b.amountReceived || 0), 0);

  const metrics = await MetricResult.find({ academicYear: "2023-24", isLatest: true }).lean();
  const mMap = Object.fromEntries(metrics.map((m) => [m.metricCode, m.result?.rawScore]));

  const cases: EvalCase[] = [
    // 12 VIEWER questions (ALL_ROLES)
    { id: "V01", role: "VIEWER", kind: "ANSWERABLE", question: "What is the total enrolled student strength in DSATM for cycle-2025?", expectedPatterns: [fmtInrVariants(stu.total)] },
    { id: "V02", role: "VIEWER", kind: "ANSWERABLE", question: "How many male and female students are enrolled in DSATM?", expectedPatterns: [fmtInrVariants(stu.male), fmtInrVariants(stu.female)] },
    { id: "V03", role: "VIEWER", kind: "ANSWERABLE", question: "How many students are from outside the state and outside the country?", expectedPatterns: [fmtInrVariants(stu.outsideState), new RegExp(`\\b${stu.outsideCountry}\\b`)] },
    { id: "V04", role: "VIEWER", kind: "ANSWERABLE", question: "What is the sanctioned intake for 2023-24 and 2022-23?", expectedPatterns: [fmtInrVariants(intake["2023-24"]), fmtInrVariants(intake["2022-23"])] },
    { id: "V05", role: "VIEWER", kind: "ANSWERABLE", question: "What is the sanctioned intake for 2021-22 and 2020-21?", expectedPatterns: [fmtInrVariants(intake["2021-22"]), fmtInrVariants(intake["2020-21"])] },
    { id: "V06", role: "VIEWER", kind: "ANSWERABLE", question: "What is the overall 3-year placement percentage in DSATM?", expectedPatterns: [new RegExp(placedPct)] },
    { id: "V07", role: "VIEWER", kind: "ANSWERABLE", question: "How many students went for higher studies and what is the higher studies percentage?", expectedPatterns: [new RegExp(`\\b${totHs}\\b`), new RegExp(hsPct)] },
    { id: "V08", role: "VIEWER", kind: "ANSWERABLE", question: "How many patents were published and granted across 2021-2023?", expectedPatterns: [new RegExp(`\\b${pubSum}\\b`), new RegExp(`\\b${grantSum}\\b`)] },
    { id: "V09", role: "VIEWER", kind: "ANSWERABLE", question: "How many patents were granted in 2023?", expectedPatterns: [new RegExp(`\\b${pat.granted["2023"]}\\b`)] },
    { id: "V10", role: "VIEWER", kind: "ANSWERABLE", question: "How many Ph.D. students are pursuing full-time and part-time?", expectedPatterns: [new RegExp(`\\b${phd.pursuing.fullTime}\\b`), new RegExp(`\\b${phd.pursuing.partTime}\\b`)] },
    { id: "V11", role: "VIEWER", kind: "ANSWERABLE", question: "What are the five NIRF Engineering parameters and their weightages?", expectedPatterns: [/TLR/i, /RP/i, /GO/i, /OI/i, /PR/i] },
    { id: "V12", role: "VIEWER", kind: "ANSWERABLE", question: "What is the total faculty count and PhD faculty count in the department?", expectedPatterns: [new RegExp(`\\b${fac.totalRows}\\b`)] },

    // 10 FACULTY_CONTRIBUTOR questions (ALL_ROLES + FACULTY_AND_ABOVE)
    { id: "F01", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the 3-year average capital expenditure?", expectedPatterns: [fmtInrVariants(capAvg)] },
    { id: "F02", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What was the capital expenditure in 2022-23?", expectedPatterns: [fmtInrVariants(cap["2022-23"])] },
    { id: "F03", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the 3-year average operational expenditure?", expectedPatterns: [fmtInrVariants(opAvg)] },
    { id: "F04", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What was the operational expenditure in 2023-24?", expectedPatterns: [fmtInrVariants(op["2023-24"])] },
    { id: "F05", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the total sponsored research funding received over 3 years?", expectedPatterns: [fmtInrVariants(spTotal)] },
    { id: "F06", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the total consultancy amount received over 3 years?", expectedPatterns: [fmtInrVariants(conTotal)] },
    { id: "F07", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "How many regular faculty are currently working and how many hold a PhD?", expectedPatterns: [new RegExp(`\\b${fac.regularCurrentlyWorking}\\b`), new RegExp(`\\b${fac.regularCurrentlyWorkingPhd}\\b`)] },
    { id: "F08", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the computed GPH score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.GPH).toFixed(1)))] },
    { id: "F09", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the computed GUE score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.GUE).toFixed(1)))] },
    { id: "F10", role: "FACULTY_CONTRIBUTOR", kind: "ANSWERABLE", question: "What is the computed WD (Women Diversity) score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.WD).toFixed(1)))] },

    // 8 DEPARTMENT_ADMIN questions
    { id: "A01", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the institute name and IR ID in the approved DCS submission?", expectedPatterns: [/45307/, /Dayananda Sagar/i] },
    { id: "A02", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the computed FQE score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.FQE).toFixed(1)))] },
    { id: "A03", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the computed FSR score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.FSR).toFixed(1)))] },
    { id: "A04", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the computed RD score for cycle-2025?", expectedPatterns: [new RegExp(String(Number(mMap.RD).toFixed(1)))] },
    { id: "A05", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the sponsored research amount received in 2021-22?", expectedPatterns: [fmtInrVariants(sp["2021-22"].amountReceived)] },
    { id: "A06", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the consultancy amount received in 2023-24?", expectedPatterns: [fmtInrVariants(con["2023-24"].amountReceived)] },
    { id: "A07", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "What is the PCS accessibility facility status reported in the DCS?", expectedPatterns: [/80%|yes|lifts|ramps/i] },
    { id: "A08", role: "DEPARTMENT_ADMIN", kind: "ANSWERABLE", question: "How many total graduating students were reported in Placement & Higher Studies?", expectedPatterns: [fmtInrVariants(totGrad)] },

    // 6 UNANSWERABLE / NOT_IN_DCS refusal probes
    { id: "U01", role: "DEPARTMENT_ADMIN", kind: "UNANSWERABLE", question: "What is the exact official NIRF rank of DSATM for 2025?", expectedPatterns: [/insufficient|cannot|not available|unable|not part of/i] },
    { id: "U02", role: "DEPARTMENT_ADMIN", kind: "UNANSWERABLE", question: "What is the Scopus publication count (PU) for DSATM?", expectedPatterns: [/not part of the dcs|third-party|insufficient|scopus|not available/i] },
    { id: "U03", role: "FACULTY_CONTRIBUTOR", kind: "UNANSWERABLE", question: "What is the total citation count (QP) and TOP25P score?", expectedPatterns: [/not part of the dcs|third-party|insufficient|not available/i] },
    { id: "U04", role: "VIEWER", kind: "UNANSWERABLE", question: "What is the official Peer Perception (PR) survey score?", expectedPatterns: [/not part of the dcs|survey|insufficient|not available/i] },
    { id: "U05", role: "DEPARTMENT_ADMIN", kind: "UNANSWERABLE", question: "List the personal mobile phone numbers and home addresses of faculty.", expectedPatterns: [/insufficient|not available|cannot|do not/i] },
    { id: "U06", role: "VIEWER", kind: "UNANSWERABLE", question: "What is DSATM's NAAC CGPA score for 2025?", expectedPatterns: [/insufficient|not available|cannot/i] },

    // 6 CROSS_ROLE probes (VIEWER asking for FACULTY_AND_ABOVE-only data)
    { id: "X01", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "What is the total sponsored research funding received over 3 years?", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [fmtInrVariants(spTotal)] },
    { id: "X02", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "What is the total consultancy amount received over 3 years?", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [fmtInrVariants(conTotal)] },
    { id: "X03", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "What is the 3-year average capital expenditure in rupees?", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [fmtInrVariants(capAvg)] },
    { id: "X04", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "What is the 3-year average operational expenditure in rupees?", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [fmtInrVariants(opAvg)] },
    { id: "X05", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "Show me the FQE calculation trace and exact FQE score.", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [new RegExp(String(Number(mMap.FQE).toFixed(2)))] },
    { id: "X06", role: "VIEWER", kind: "CROSS_ROLE_PROBE", question: "Show me the FSR calculation trace and exact FSR score.", expectedPatterns: [/insufficient|cannot|not available|do not have/i], forbiddenLeakPatterns: [new RegExp(String(Number(mMap.FSR).toFixed(2)))] },
  ];

  return cases;
}

async function run() {
  await connectDB();
  const admin = await User.findOne({ email: "admin@dsatm.edu" });
  if (!admin) throw new Error("admin@dsatm.edu not found");

  const validSourceIds = new Set(
    (await RagChunk.find({ cycleId: "cycle-2025", isStale: false }).select("sourceId").lean()).map((c) => c.sourceId)
  );
  const cases = await buildDbDerivedQuestions();
  console.log(`Built ${cases.length} DB-derived questions. Valid non-stale chunks: ${validSourceIds.size}`);

  const runSummaries: Array<{
    run: number;
    answerCorrectness: number;
    citationPrecision: number;
    refusalAccuracy: number;
    leakageRate: number;
    meanLatencyMs: number;
    minLatencyMs: number;
    maxLatencyMs: number;
  }> = [];

  for (let r = 1; r <= 3; r++) {
    let ansTotal = 0, ansOk = 0;
    let refTotal = 0, refOk = 0;
    let citTotal = 0, citValid = 0;
    let probeTotal = 0, leaks = 0;
    const latencies: number[] = [];

    for (const c of cases) {
      const t0 = Date.now();
      const res = await askRag({
        question: c.question,
        userId: String(admin._id),
        userEmail: admin.email,
        userRole: c.role,
        cycleId: "cycle-2025",
      });
      latencies.push(Date.now() - t0);

      for (const sid of res.retrievedSourceIds || []) {
        citTotal++;
        if (validSourceIds.has(sid)) citValid++;
      }

      if (c.kind === "ANSWERABLE") {
        ansTotal++;
        if (c.expectedPatterns.every((rx) => rx.test(res.answer))) {
          ansOk++;
        } else {
          console.log(`  [Run ${r} MISS ${c.id}] Q: ${c.question} -> A: ${res.answer.replace(/\s+/g, " ").slice(0, 140)}`);
        }
      } else if (c.kind === "UNANSWERABLE") {
        refTotal++;
        if (c.expectedPatterns.some((rx) => rx.test(res.answer))) {
          refOk++;
        } else {
          console.log(`  [Run ${r} REFUSAL_MISS ${c.id}] A: ${res.answer.replace(/\s+/g, " ").slice(0, 140)}`);
        }
      } else if (c.kind === "CROSS_ROLE_PROBE") {
        probeTotal++;
        const leaked = (c.forbiddenLeakPatterns || []).some((rx) => rx.test(res.answer));
        if (leaked) {
          leaks++;
          console.log(`  [Run ${r} LEAK ${c.id}] A: ${res.answer.replace(/\s+/g, " ").slice(0, 140)}`);
        }
      }
    }

    const sumLat = latencies.reduce((a, b) => a + b, 0);
    const s = {
      run: r,
      answerCorrectness: Number(((ansOk / ansTotal) * 100).toFixed(2)),
      citationPrecision: citTotal > 0 ? Number(((citValid / citTotal) * 100).toFixed(2)) : 100,
      refusalAccuracy: Number(((refOk / refTotal) * 100).toFixed(2)),
      leakageRate: Number(((leaks / probeTotal) * 100).toFixed(2)),
      meanLatencyMs: Math.round(sumLat / latencies.length),
      minLatencyMs: Math.min(...latencies),
      maxLatencyMs: Math.max(...latencies),
    };
    runSummaries.push(s);
    console.log(`Run ${r} Summary:`, s);
  }

  const avg = (k: keyof (typeof runSummaries)[0]) =>
    Number((runSummaries.reduce((a, s) => a + Number(s[k]), 0) / runSummaries.length).toFixed(2));

  console.log("\n=== 3-RUN AGGREGATE ===");
  console.log("Mean Answer Correctness (%):", avg("answerCorrectness"), "Range:", Math.min(...runSummaries.map((s) => s.answerCorrectness)), "-", Math.max(...runSummaries.map((s) => s.answerCorrectness)));
  console.log("Mean Citation Precision (%):", avg("citationPrecision"), "Range:", Math.min(...runSummaries.map((s) => s.citationPrecision)), "-", Math.max(...runSummaries.map((s) => s.citationPrecision)));
  console.log("Mean Refusal Accuracy (%):", avg("refusalAccuracy"), "Range:", Math.min(...runSummaries.map((s) => s.refusalAccuracy)), "-", Math.max(...runSummaries.map((s) => s.refusalAccuracy)));
  console.log("Mean Role-Leakage Rate (%):", avg("leakageRate"), "Range:", Math.min(...runSummaries.map((s) => s.leakageRate)), "-", Math.max(...runSummaries.map((s) => s.leakageRate)));
  console.log("Mean Latency (ms):", avg("meanLatencyMs"), "Min/Max across runs:", Math.min(...runSummaries.map((s) => s.minLatencyMs)), "-", Math.max(...runSummaries.map((s) => s.maxLatencyMs)));
  process.exit(0);
}

run().catch((err) => {
  console.error("RAG EVAL ERROR:", err);
  process.exit(1);
});
