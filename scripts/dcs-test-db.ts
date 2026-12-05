/**
 * Guarded helper for mca_nirf_dcs_test database management.
 * Refuses to run unless the target database name ends with "_dcs_test".
 */
import fs from "node:fs";
import path from "node:path";
import { execSync } from "node:child_process";
import { MongoClient } from "mongodb";
import bcrypt from "bcryptjs";

const TARGET_URI = "mongodb://127.0.0.1:27017/mca_nirf_dcs_test";

function extractDbName(uri: string): string {
  const clean = uri.split("?")[0];
  return clean.substring(clean.lastIndexOf("/") + 1);
}

async function main() {
  const dbName = extractDbName(TARGET_URI);
  if (!dbName.endsWith("_dcs_test")) {
    throw new Error(`SAFETY GUARD: Refusing to operate on database '${dbName}'. Name must end with '_dcs_test'.`);
  }

  const dumpDir = path.resolve(process.cwd(), "dumps", `${dbName}_${Date.now()}`);
  fs.mkdirSync(dumpDir, { recursive: true });

  // Attempt mongodump if available; otherwise dump all collections to JSON
  let usedMongodump = false;
  try {
    execSync(`mongodump --uri="${TARGET_URI}" --out="${dumpDir}"`, { stdio: "pipe" });
    usedMongodump = true;
    console.log(`✓ mongodump saved to ${dumpDir}`);
  } catch {
    console.log("ℹ mongodump binary not found; taking JSON collection backup instead.");
  }

  const client = new MongoClient(TARGET_URI, { serverSelectionTimeoutMS: 5000 });
  await client.connect();
  const db = client.db(dbName);

  const collections = await db.listCollections().toArray();
  if (!usedMongodump) {
    for (const c of collections) {
      const docs = await db.collection(c.name).find({}).toArray();
      fs.writeFileSync(path.join(dumpDir, `${c.name}.json`), JSON.stringify(docs, null, 2));
    }
    console.log(`✓ JSON backup of ${collections.length} collection(s) saved to ${dumpDir}`);
  }

  // Clear only the _dcs_test database
  await db.dropDatabase();
  console.log(`✓ Cleared database '${dbName}'`);

  // Seed initial test admin user & DepartmentConfig for UI testing
  const passwordHash = await bcrypt.hash("Admin@1234", 12);
  await db.collection("users").insertOne({
    name: "DCS Test Admin",
    email: "admin@dsatm.edu",
    passwordHash,
    role: "DEPARTMENT_ADMIN",
    department: "MCA",
    employeeId: "MCA-DCS-001",
    status: "ACTIVE",
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  await db.collection("departmentconfigs").insertOne({
    institutionName: "Dayananda Sagar Academy of Technology & Management",
    department: "MCA",
    programmeName: "Master of Computer Applications",
    homeState: "Karnataka",
    selectedAcademicYear: "2024-25",
    scoringYear: 2026,
    simulationPolicy: "COMPLETED_BASELINE",
    provisionalCutoffDate: "2026-02-28",
    surveyScale: "1-5",
    facilityChecklist: {
      ramps_walkways: false,
      lifts_elevators: false,
      accessible_toilets: false,
      assistive_tech_labs: false,
      directional_signage: false,
    },
    reportingPeriod: "ANNUAL",
    cycleStartDate: "2025-11-01",
    cycleEndDate: "2026-02-28",
    referenceDate: "2024-12-31",
    sanctionedIntake: 120,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  console.log(`✓ Seeded test admin (admin@dsatm.edu) and DepartmentConfig in '${dbName}'`);
  await client.close();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
