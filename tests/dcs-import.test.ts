import assert from "node:assert/strict";
import fsSync from "node:fs";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";

for (const line of fsSync.readFileSync(".env.local", "utf-8").split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
}

import { connectDB } from "../src/lib/db";
import { User } from "../src/models/User";
import { Session } from "../src/models/Session";
import { DcsSubmission } from "../src/models/DcsSubmission";
import { ImportBatch } from "../src/models/ImportBatch";
import { SanctionedIntake } from "../src/models/SanctionedIntake";
import { AuditLog } from "../src/models/AuditLog";
import { hashPassword } from "../src/lib/auth";
import { POST as uploadDcsPost } from "../src/app/api/dcs/upload/route";
import { GET as listDcsGet } from "../src/app/api/dcs/submissions/route";
import { POST as approveDcsPost } from "../src/app/api/dcs/submissions/[id]/approve/route";
import { extractDcsSectionWithLlmFallback } from "../src/services/dcs/dcsLlmFallback";
import { NextRequest } from "next/server";

const FIXTURE_DIR =
  process.env.DCS_TEST_FIXTURE_DIR ||
  "C:\\Users\\vamsh\\.gemini\\antigravity\\brain\\62f5bd5e-c831-4625-ad63-3bd49997266e\\scratch";
const DCS_PDF_PATH = process.env.DCS_TEST_PDF || path.join(FIXTURE_DIR, "dsatm_dcs_2026_fixture.pdf");
const NON_DCS_PDF_PATH = path.join(FIXTURE_DIR, "non_dcs_fixture.pdf");
const CORRUPT_PDF_PATH = path.join(FIXTURE_DIR, "corrupt_fixture.pdf");

function makeAuthReq(url: string, token: string, init: { method: string; body?: BodyInit; headers?: Record<string, string> }) {
  return new NextRequest(url, {
    method: init.method,
    body: init.body,
    headers: {
      cookie: `nirf_session=${token}`,
      ...(init.headers || {}),
    },
  });
}

async function createTempUserAndSession(role: "DEPARTMENT_ADMIN" | "FACULTY_CONTRIBUTOR" | "VIEWER", email: string) {
  let user = await User.findOne({ email });
  if (!user) {
    user = await User.create({
      name: `Test ${role}`,
      email,
      passwordHash: await hashPassword("TestPass@123"),
      role,
      department: "MCA",
      employeeId: `DCS-TEST-${role}`,
      isActive: true,
    });
  }
  const token = crypto.randomBytes(24).toString("hex");
  await Session.create({
    userId: user._id,
    token,
    role,
    department: "MCA",
    expiresAt: new Date(Date.now() + 3600_000),
    ipAddress: "127.0.0.1",
    userAgent: "dcs-import-test",
  });
  return { user, token };
}

async function run() {
  const uri = process.env.MONGODB_URI || "";
  if (!uri.endsWith("_dcs_test")) {
    throw new Error(`Safety abort: MONGODB_URI must end with _dcs_test (got ${uri})`);
  }

  await connectDB();
  console.log("[1/7] Connected to test DB:", uri);

  const admin = await createTempUserAndSession("DEPARTMENT_ADMIN", "admin@dsatm.edu");
  const faculty = await createTempUserAndSession("FACULTY_CONTRIBUTOR", "dcs.test.faculty@dsatm.local");
  const viewer = await createTempUserAndSession("VIEWER", "dcs.test.viewer@dsatm.local");

  try {
    // 1. RBAC: Faculty and Viewer cannot upload
    const pdfBuf = await fs.readFile(DCS_PDF_PATH);
    for (const [label, actor] of [
      ["FACULTY_CONTRIBUTOR", faculty],
      ["VIEWER", viewer],
    ] as const) {
      const fd = new FormData();
      fd.append("file", new File([pdfBuf], "dcs_2026.pdf", { type: "application/pdf" }));
      const res = await uploadDcsPost(makeAuthReq("http://localhost:3000/api/dcs/upload", actor.token, { method: "POST", body: fd }));
      assert.equal(res.status, 403, `${label} must get 403 on DCS upload`);
    }
    console.log("[2/7] RBAC check PASS (Faculty & Viewer blocked with 403)");

    // 2. Corrupted & non-DCS PDFs give clear errors
    const corruptBuf = await fs.readFile(CORRUPT_PDF_PATH);
    const corruptFd = new FormData();
    corruptFd.append("file", new File([corruptBuf], "corrupt.pdf", { type: "application/pdf" }));
    const corruptRes = await uploadDcsPost(makeAuthReq("http://localhost:3000/api/dcs/upload", admin.token, { method: "POST", body: corruptFd }));
    assert.equal(corruptRes.status, 400);
    const corruptJson = await corruptRes.json();
    assert.equal(corruptJson.errorCode, "CORRUPTED_PDF");

    const nonDcsBuf = await fs.readFile(NON_DCS_PDF_PATH);
    const nonDcsFd = new FormData();
    nonDcsFd.append("file", new File([nonDcsBuf], "random.pdf", { type: "application/pdf" }));
    const nonDcsRes = await uploadDcsPost(makeAuthReq("http://localhost:3000/api/dcs/upload", admin.token, { method: "POST", body: nonDcsFd }));
    assert.equal(nonDcsRes.status, 400);
    const nonDcsJson = await nonDcsRes.json();
    assert.equal(nonDcsJson.errorCode, "NOT_DCS_PDF");
    console.log("[3/7] Corrupted & non-DCS PDF rejection PASS");

    // 3. Clean previous staging for this hash, then upload & verify all acceptance values
    const fileHash = crypto.createHash("sha256").update(pdfBuf).digest("hex");
    await DcsSubmission.deleteMany({ fileHash });
    await ImportBatch.deleteMany({ fileHash });

    const fd1 = new FormData();
    fd1.append("file", new File([pdfBuf], "dsatm_nirf_2026.pdf", { type: "application/pdf" }));
    const upRes1 = await uploadDcsPost(makeAuthReq("http://localhost:3000/api/dcs/upload", admin.token, { method: "POST", body: fd1 }));
    assert.equal(upRes1.status, 201);
    const upJson1 = await upRes1.json();
    assert.equal(upJson1.ok, true);
    assert.equal(upJson1.idempotent, false);

    const sub = upJson1.submission;
    assert.equal(sub.cycleId, "cycle-2026");
    assert.equal(sub.nirfYear, 2026);
    assert.equal(sub.status, "STAGED");

    const byKey = Object.fromEntries(sub.sections.map((s: any) => [s.key, s]));

    // Assert Faculty
    const fac = byKey.facultyDetails.value;
    assert.equal(fac.totalRows, 218);
    assert.equal(fac.regularCount, 205);
    assert.equal(fac.adhocCount, 13);
    assert.equal(fac.regularCurrentlyWorking, 186);
    assert.equal(fac.regularCurrentlyWorkingPhd, 78);

    // Assert Students
    const stu = byKey.studentStrength.value;
    assert.equal(stu.male, 2449);
    assert.equal(stu.female, 1489);
    assert.equal(stu.total, 3938);
    assert.equal(stu.withinState, 3405);
    assert.equal(stu.outsideState, 533);
    assert.equal(stu.outsideCountry, 0);
    assert.equal(stu.economicallyBackward, 31);
    assert.equal(stu.sociallyChallenged, 1527);
    assert.deepEqual(stu.feeCategories, [411, 7, 129, 1011]);
    assert.equal(stu.feeCategoriesSum, 1558);

    // Assert Sanctioned Intake
    assert.deepEqual(byKey.sanctionedIntake.value.byYear, {
      "2024-25": 1140,
      "2023-24": 1020,
      "2022-23": 960,
      "2021-22": 780,
    });

    // Assert Placement Blocks
    const pl = byKey.placementHigherStudies.value.byYear;
    assert.equal(pl["2022-23"].graduating, 626);
    assert.equal(pl["2022-23"].placed, 415);
    assert.equal(pl["2022-23"].medianSalary, 550000);
    assert.equal(pl["2022-23"].higherStudies, 22);
    assert.equal(pl["2023-24"].graduating, 535);
    assert.equal(pl["2023-24"].placed, 478);
    assert.equal(pl["2023-24"].medianSalary, 550000);
    assert.equal(pl["2023-24"].higherStudies, 31);
    assert.equal(pl["2024-25"].graduating, 695);
    assert.equal(pl["2024-25"].placed, 672);
    assert.equal(pl["2024-25"].medianSalary, 555000);
    assert.equal(pl["2024-25"].higherStudies, 21);

    // Assert Patents
    assert.deepEqual(byKey.patents.value.published, { "2024": 83, "2023": 27, "2022": 17 });
    assert.deepEqual(byKey.patents.value.granted, { "2024": 43, "2023": 17, "2022": 4 });

    // Assert Sponsored Research & 2024-25 mismatch flag
    const sp = byKey.sponsoredResearch.value.byYear;
    assert.equal(sp["2024-25"].amountReceived, 10600500);
    assert.equal(sp["2023-24"].amountReceived, 2130500);
    assert.equal(sp["2022-23"].amountReceived, 407500);
    assert.ok(
      byKey.sponsoredResearch.validationFlags.some((f: any) => f.code === "AMOUNT_WORDS_MISMATCH"),
      "Sponsored 2024-25 words mismatch must be flagged"
    );

    // Assert Consultancy
    const con = byKey.consultancy.value.byYear;
    assert.equal(con["2024-25"].amountReceived, 1039416);
    assert.equal(con["2023-24"].amountReceived, 92715);
    assert.equal(con["2022-23"].amountReceived, 28000);

    // Assert Capital jump >5x flagged
    assert.ok(
      byKey.capitalExpenditure.validationFlags.some((f: any) => f.code === "YOY_JUMP_GT_5X"),
      "Capital 2024-25 >5x jump must be flagged"
    );

    // Assert PhD & PCS
    assert.equal(byKey.phdDetails.value.pursuing.fullTime, 2);
    assert.equal(byKey.phdDetails.value.pursuing.partTime, 67);
    assert.deepEqual(byKey.phdDetails.value.graduated.partTime, { "2024-25": 13, "2023-24": 7, "2022-23": 8 });
    assert.equal(byKey.pcsFacilities.value.answers.length, 3);

    // Never auto-approved
    for (const s of sub.sections) {
      assert.equal(s.approvalStatus, "PENDING");
    }
    console.log("[4/7] All DCS acceptance values & validation flags PASS");

    // 4. Idempotent re-upload
    const fd2 = new FormData();
    fd2.append("file", new File([pdfBuf], "dsatm_nirf_2026.pdf", { type: "application/pdf" }));
    const upRes2 = await uploadDcsPost(makeAuthReq("http://localhost:3000/api/dcs/upload", admin.token, { method: "POST", body: fd2 }));
    assert.equal(upRes2.status, 200);
    const upJson2 = await upRes2.json();
    assert.equal(upJson2.idempotent, true);
    assert.equal(await DcsSubmission.countDocuments({ fileHash, cycleId: "cycle-2026" }), 1);
    console.log("[5/7] Idempotent re-upload PASS");

    // 5. Mocked Gemini failure -> OpenAI-compatible gpt-oss-120b fallback
    process.env.GEMINI_API_KEY = "test-gemini-key";
    process.env.LLM_FALLBACK_BASE_URL = "https://mock-llm.local/v1";
    process.env.LLM_FALLBACK_API_KEY = "test-fallback-key";
    process.env.LLM_FALLBACK_MODEL = "gpt-oss-120b";

    const mockFetch: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("generativelanguage.googleapis.com")) {
        return new Response(JSON.stringify({ error: "rate limited" }), { status: 429 });
      }
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: JSON.stringify({ male: 10, female: 5, total: 15 }) } }],
        }),
        { status: 200, headers: { "Content-Type": "application/json" } }
      );
    };

    const llmRes = await extractDcsSectionWithLlmFallback("studentStrength", "Male 10 Female 5 Total 15", mockFetch);
    assert.equal(llmRes.ok, true);
    assert.equal(llmRes.provider, "OPENAI_COMPAT_FALLBACK");
    assert.deepEqual(llmRes.parsedJson, { male: 10, female: 5, total: 15 });
    console.log("[6/7] Mocked Gemini 429 -> gpt-oss-120b fallback PASS");

    // 6. Admin list & approve sanctionedIntake (Faculty/Viewer blocked)
    const listRes = await listDcsGet(makeAuthReq("http://localhost:3000/api/dcs/submissions", admin.token, { method: "GET" }));
    assert.equal(listRes.status, 200);

    const facApproveRes = await approveDcsPost(
      makeAuthReq(`http://localhost:3000/api/dcs/submissions/${sub._id}/approve`, faculty.token, {
        method: "POST",
        body: JSON.stringify({ action: "APPROVE", sectionKey: "sanctionedIntake" }),
        headers: { "Content-Type": "application/json" },
      }),
      { params: Promise.resolve({ id: String(sub._id) }) }
    );
    assert.equal(facApproveRes.status, 403);

    const admApproveRes = await approveDcsPost(
      makeAuthReq(`http://localhost:3000/api/dcs/submissions/${sub._id}/approve`, admin.token, {
        method: "POST",
        body: JSON.stringify({ action: "APPROVE", sectionKey: "sanctionedIntake" }),
        headers: { "Content-Type": "application/json" },
      }),
      { params: Promise.resolve({ id: String(sub._id) }) }
    );
    assert.equal(admApproveRes.status, 200);
    const admApproveJson = await admApproveRes.json();
    assert.ok(admApproveJson.recordsCreated + admApproveJson.recordsUpdated > 0, "Approval must create/update records");
    const intakeDoc = await SanctionedIntake.findOne({ programme: "ENGINEERING_INSTITUTE", effectiveAcademicYear: "2024-25" });
    assert.equal(intakeDoc?.approvedIntake, 1140);

    const auditDoc = await AuditLog.findOne({ resourceType: "DcsSubmission", resourceId: String(sub._id), action: "approval" });
    assert.ok(auditDoc, "AuditLog approval entry must be written");
    console.log("[7/7] Admin approval mapping & AuditLog PASS");
  } finally {
    await Session.deleteMany({ userAgent: "dcs-import-test" });
    await User.deleteMany({ email: { $in: ["dcs.test.faculty@dsatm.local", "dcs.test.viewer@dsatm.local"] } });
  }

  console.log("ALL DCS IMPORT ACCEPTANCE TESTS PASSED.");
  process.exit(0);
}

run().catch((err) => {
  console.error("DCS IMPORT TEST FAILED:", err);
  process.exit(1);
});
