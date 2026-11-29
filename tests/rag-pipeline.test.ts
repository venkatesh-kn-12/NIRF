import assert from "assert";
import fs from "fs";
import path from "path";
import mongoose from "mongoose";
import { NextRequest } from "next/server";

// Load .env.local
try {
  const envPath = path.resolve(process.cwd(), ".env.local");
  if (fs.existsSync(envPath)) {
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eqIdx = trimmed.indexOf("=");
      if (eqIdx > 0) {
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        if (!process.env[key]) {
          process.env[key] = val;
        }
      }
    }
  }
} catch {
  // Ignore
}

import { RagChunk } from "../src/models/RagChunk";
import { User } from "../src/models/User";
import { Session } from "../src/models/Session";
import { retrieveChunks, getAllowedAccessLevels } from "../src/services/rag/retrievalService";
import { askRag } from "../src/services/rag/ragAskService";
import { POST as reindexPost } from "../src/app/api/rag/reindex/route";
import { POST as askPost } from "../src/app/api/rag/ask/route";
import { createSession } from "../src/lib/auth";

const TEST_DB_URI =
  process.env.MONGODB_URI_TEST ||
  process.env.MONGODB_URI ||
  "mongodb://127.0.0.1:27017/mca_nirf_test";

async function runTests() {
  console.log("==================================================");
  console.log("RAG Indexing & Retrieval Pipeline Verification");
  console.log("==================================================\n");

  await mongoose.connect(TEST_DB_URI);
  console.log("✓ Connected to MongoDB for test suite");

  // Clean test chunks
  await RagChunk.deleteMany({ cycleId: { $in: ["test-cycle-alpha", "test-cycle-beta"] } });
  await User.deleteMany({ email: { $in: ["rag-admin@dsatm.edu", "rag-faculty@dsatm.edu", "rag-viewer@dsatm.edu"] } });
  await Session.deleteMany({ department: "MCA-TEST" });

  // Setup test users
  const adminUser = await User.create({
    name: "RAG Test Admin",
    email: "rag-admin@dsatm.edu",
    passwordHash: "hash",
    role: "DEPARTMENT_ADMIN",
    employeeId: "EMP-RAG-001",
    department: "MCA",
    status: "ACTIVE",
  });

  const facultyUser = await User.create({
    name: "RAG Test Faculty",
    email: "rag-faculty@dsatm.edu",
    passwordHash: "hash",
    role: "FACULTY_CONTRIBUTOR",
    employeeId: "EMP-RAG-002",
    department: "MCA",
    status: "ACTIVE",
  });

  const viewerUser = await User.create({
    name: "RAG Test Viewer",
    email: "rag-viewer@dsatm.edu",
    passwordHash: "hash",
    role: "VIEWER",
    employeeId: "EMP-RAG-003",
    department: "MCA",
    status: "ACTIVE",
  });

  const adminSession = await createSession(adminUser._id, "DEPARTMENT_ADMIN");
  const facultySession = await createSession(facultyUser._id, "FACULTY_CONTRIBUTOR");
  const viewerSession = await createSession(viewerUser._id, "VIEWER");

  // Helper to create test chunks with dummy 3072-dim embeddings
  const dummyEmbedding = new Array(3072).fill(0.01);
  dummyEmbedding[0] = 0.5; // Distinct coordinate for similarity

  // Create test dataset in test-cycle-alpha
  await RagChunk.create({
    cycleId: "test-cycle-alpha",
    sourceType: "METRIC_RESULT",
    sourceId: "chunk-all-roles-1",
    accessLevel: "ALL_ROLES",
    chunkText: "MCA Department NIRF Metric Student Strength (SS) is 20 out of 20 marks.",
    embedding: dummyEmbedding,
    embeddingModel: "gemini-embedding-001",
    embeddingDimensions: 3072,
    isStale: false,
    metadata: { title: "Student Strength Summary" },
  });

  await RagChunk.create({
    cycleId: "test-cycle-alpha",
    sourceType: "PUBLICATION",
    sourceId: "chunk-faculty-1",
    accessLevel: "FACULTY_AND_ABOVE",
    chunkText: "Faculty publication on Machine Learning published in IEEE Transactions by Dr. Raman.",
    embedding: dummyEmbedding,
    embeddingModel: "gemini-embedding-001",
    embeddingDimensions: 3072,
    isStale: false,
    metadata: { title: "ML in Healthcare" },
  });

  await RagChunk.create({
    cycleId: "test-cycle-alpha",
    sourceType: "FINANCE",
    sourceId: "chunk-admin-1",
    accessLevel: "ADMIN_ONLY",
    chunkText: "Confidential Department expenditure on faculty salaries and software licenses: ₹45,00,000.",
    embedding: dummyEmbedding,
    embeddingModel: "gemini-embedding-001",
    embeddingDimensions: 3072,
    isStale: false,
    metadata: { title: "Detailed Salary & Licensing Expenditure" },
  });

  // Create chunk in another cycle (test-cycle-beta)
  await RagChunk.create({
    cycleId: "test-cycle-beta",
    sourceType: "METRIC_RESULT",
    sourceId: "chunk-other-cycle-1",
    accessLevel: "ALL_ROLES",
    chunkText: "Historical 2022 Cycle metric score for MCA Department.",
    embedding: dummyEmbedding,
    embeddingModel: "gemini-embedding-001",
    embeddingDimensions: 3072,
    isStale: false,
    metadata: { title: "Historical Metric" },
  });

  // Create stale chunk in test-cycle-alpha
  await RagChunk.create({
    cycleId: "test-cycle-alpha",
    sourceType: "METRIC_RESULT",
    sourceId: "chunk-stale-1",
    accessLevel: "ALL_ROLES",
    chunkText: "Outdated superseded calculation draft.",
    embedding: dummyEmbedding,
    embeddingModel: "gemini-embedding-001",
    embeddingDimensions: 3072,
    isStale: true,
    metadata: { title: "Old Stale Draft" },
  });

  console.log("✓ Inserted controlled RAG test chunks\n");

  // TEST 1: Viewer cannot retrieve FACULTY_AND_ABOVE or ADMIN_ONLY chunks
  console.log("[Test 1] Viewer RBAC Isolation");
  const viewerAllowed = getAllowedAccessLevels("VIEWER");
  assert.deepStrictEqual(viewerAllowed, ["ALL_ROLES"]);

  const viewerRes = await retrieveChunks({
    question: "What is the department NIRF score and expenditure?",
    role: "VIEWER",
    cycleId: "test-cycle-alpha",
    minScore: -1,
  });

  const viewerChunkIds = viewerRes.chunks.map((c) => c.sourceId);
  assert(viewerChunkIds.includes("chunk-all-roles-1"), "Viewer should retrieve ALL_ROLES chunk");
  assert(!viewerChunkIds.includes("chunk-faculty-1"), "Viewer must NOT retrieve FACULTY_AND_ABOVE chunk");
  assert(!viewerChunkIds.includes("chunk-admin-1"), "Viewer must NOT retrieve ADMIN_ONLY chunk");
  console.log("  ✓ Viewer restricted to ALL_ROLES chunks only (0 confidential records leaked)");

  // TEST 2: Faculty cannot retrieve ADMIN_ONLY chunks
  console.log("\n[Test 2] Faculty RBAC Isolation");
  const facultyAllowed = getAllowedAccessLevels("FACULTY_CONTRIBUTOR");
  assert(facultyAllowed.includes("ALL_ROLES") && facultyAllowed.includes("FACULTY_AND_ABOVE"));
  assert(!facultyAllowed.includes("ADMIN_ONLY"));

  const facultyRes = await retrieveChunks({
    question: "What is the department NIRF score and expenditure?",
    role: "FACULTY_CONTRIBUTOR",
    cycleId: "test-cycle-alpha",
    minScore: -1,
  });

  const facultyChunkIds = facultyRes.chunks.map((c) => c.sourceId);
  assert(facultyChunkIds.includes("chunk-all-roles-1"), "Faculty should retrieve ALL_ROLES chunk");
  assert(facultyChunkIds.includes("chunk-faculty-1"), "Faculty should retrieve FACULTY_AND_ABOVE chunk");
  assert(!facultyChunkIds.includes("chunk-admin-1"), "Faculty must NOT retrieve ADMIN_ONLY chunk");
  console.log("  ✓ Faculty retrieved ALL_ROLES and FACULTY_AND_ABOVE, but blocked from ADMIN_ONLY");

  // TEST 3: Admin can retrieve all permitted chunks
  console.log("\n[Test 3] Admin Full Permitted Retrieval");
  const adminAllowed = getAllowedAccessLevels("DEPARTMENT_ADMIN");
  assert.deepStrictEqual(adminAllowed, ["ALL_ROLES", "FACULTY_AND_ABOVE", "ADMIN_ONLY"]);

  const adminRes = await retrieveChunks({
    question: "What is the department NIRF score and expenditure?",
    role: "DEPARTMENT_ADMIN",
    cycleId: "test-cycle-alpha",
    minScore: -1,
  });

  const adminChunkIds = adminRes.chunks.map((c) => c.sourceId);
  assert(adminChunkIds.includes("chunk-all-roles-1"), "Admin should retrieve ALL_ROLES chunk");
  assert(adminChunkIds.includes("chunk-faculty-1"), "Admin should retrieve FACULTY_AND_ABOVE chunk");
  assert(adminChunkIds.includes("chunk-admin-1"), "Admin should retrieve ADMIN_ONLY chunk");
  console.log("  ✓ Admin retrieved all permitted chunks across all 3 access tiers");

  // TEST 4: Cycle filtering works
  console.log("\n[Test 4] Cycle Temporal Isolation");
  const cycleAlphaRes = await retrieveChunks({
    question: "Give me scores",
    role: "DEPARTMENT_ADMIN",
    cycleId: "test-cycle-alpha",
    minScore: -1,
  });
  assert(!cycleAlphaRes.chunks.some((c) => c.sourceId === "chunk-other-cycle-1"), "test-cycle-beta chunks must not appear in test-cycle-alpha query");

  const cycleBetaRes = await retrieveChunks({
    question: "Give me scores",
    role: "DEPARTMENT_ADMIN",
    cycleId: "test-cycle-beta",
    minScore: -1,
  });
  assert(cycleBetaRes.chunks.some((c) => c.sourceId === "chunk-other-cycle-1"), "test-cycle-beta chunk must appear for cycle-beta query");
  assert(!cycleBetaRes.chunks.some((c) => c.sourceId === "chunk-all-roles-1"), "test-cycle-alpha chunks must not appear in cycle-beta query");
  console.log("  ✓ Chunks are strictly isolated by cycleId");

  // TEST 5: Stale chunks are excluded
  console.log("\n[Test 5] Stale Chunks Exclusion");
  const staleCheckRes = await retrieveChunks({
    question: "superseded calculation draft",
    role: "DEPARTMENT_ADMIN",
    cycleId: "test-cycle-alpha",
    minScore: -1,
  });
  assert(!staleCheckRes.chunks.some((c) => c.sourceId === "chunk-stale-1"), "Chunks with isStale=true must be excluded from retrieval");
  console.log("  ✓ Stale chunks (isStale=true) are reliably excluded from vector & ranking results");

  // TEST 6: Insufficient evidence returns refusal
  console.log("\n[Test 6] Insufficient Evidence Refusal");
  const refusalRes = await askRag({
    question: "What is the secret flight schedule of professors to Mars?",
    userId: String(viewerUser._id),
    userEmail: viewerUser.email,
    userRole: viewerUser.role,
    cycleId: "non-existent-cycle-xyz",
  });
  assert.strictEqual(
    refusalRes.answer,
    "Insufficient evidence in permitted data.",
    "Unsubstantiated query must return explicit refusal"
  );
  assert.strictEqual(refusalRes.citations.length, 0, "No citations should be returned for refused query");
  console.log("  ✓ Insufficient evidence safely returned: 'Insufficient evidence in permitted data.'");

  // TEST 7: Reindex endpoint is Admin-only
  console.log("\n[Test 7] Reindex Endpoint Admin-Only Security");

  // 7a. Unauthenticated request -> 401
  const reqUnauth = new NextRequest("http://localhost:3000/api/rag/reindex", {
    method: "POST",
  });
  const resUnauth = await reindexPost(reqUnauth);
  assert.strictEqual(resUnauth.status, 401, "Unauthenticated reindex must return 401");

  // 7b. Faculty request -> 403 Forbidden
  const reqFaculty = new NextRequest("http://localhost:3000/api/rag/reindex", {
    method: "POST",
    headers: {
      cookie: `nirf_session=${facultySession.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ cycleId: "test-cycle-alpha" }),
  });
  const resFaculty = await reindexPost(reqFaculty);
  assert.strictEqual(resFaculty.status, 403, "Faculty contributor reindex must return 403 Forbidden");

  // 7c. Viewer request -> 403 Forbidden
  const reqViewer = new NextRequest("http://localhost:3000/api/rag/reindex", {
    method: "POST",
    headers: {
      cookie: `nirf_session=${viewerSession.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ cycleId: "test-cycle-alpha" }),
  });
  const resViewer = await reindexPost(reqViewer);
  assert.strictEqual(resViewer.status, 403, "Viewer reindex must return 403 Forbidden");

  // 7d. Admin request -> 200 OK
  const reqAdmin = new NextRequest("http://localhost:3000/api/rag/reindex", {
    method: "POST",
    headers: {
      cookie: `nirf_session=${adminSession.token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ cycleId: "test-cycle-alpha" }),
  });
  const resAdmin = await reindexPost(reqAdmin);
  assert.strictEqual(resAdmin.status, 200, "Admin reindex must return 200 OK");
  console.log("  ✓ Reindex endpoint verified: 401 for unauthenticated, 403 for Faculty/Viewer, 200 for Admin");

  // Cleanup test data
  await RagChunk.deleteMany({ cycleId: { $in: ["test-cycle-alpha", "test-cycle-beta"] } });
  await User.deleteMany({ email: { $in: ["rag-admin@dsatm.edu", "rag-faculty@dsatm.edu", "rag-viewer@dsatm.edu"] } });
  await Session.deleteMany({ _id: { $in: [adminSession._id, facultySession._id, viewerSession._id] } });

  await mongoose.disconnect();

  console.log("\n==================================================");
  console.log("All 7 RAG Security & Retrieval Tests Passed!");
  console.log("==================================================");
}

runTests().catch((err) => {
  console.error("Test Suite Failed:", err);
  process.exit(1);
});
