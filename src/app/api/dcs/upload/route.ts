import { NextRequest, NextResponse } from "next/server";
import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import { connectDB } from "@/lib/db";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { logAuditEvent } from "@/lib/audit";
import { parseDcsPdfFile } from "@/services/dcs/dcsParserService";
import { DcsSubmission } from "@/models/DcsSubmission";
import { ImportBatch } from "@/models/ImportBatch";

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) {
      return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
    }
    const auth = await getSessionUser(token);
    if (!auth) {
      return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });
    }

    if (!hasRole(auth.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden: Only Department Admin can upload NIRF DCS PDFs." },
        { status: 403 }
      );
    }

    const contentType = req.headers.get("content-type") || "";
    if (!contentType.includes("multipart/form-data")) {
      return NextResponse.json(
        { error: "Content-Type must be multipart/form-data with a PDF file." },
        { status: 400 }
      );
    }

    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) {
      return NextResponse.json({ error: "Missing PDF file in form field 'file'." }, { status: 400 });
    }

    const buffer = Buffer.from(await file.arrayBuffer());
    if (buffer.length === 0) {
      return NextResponse.json({ error: "Uploaded file is empty." }, { status: 400 });
    }

    const fileHash = crypto.createHash("sha256").update(buffer).digest("hex");
    const storageDir = path.join(process.cwd(), "storage", "dcs");
    await fs.mkdir(storageDir, { recursive: true });
    const tmpPath = path.join(storageDir, `${fileHash}.pdf`);
    await fs.writeFile(tmpPath, buffer);

    const parsed = await parseDcsPdfFile(tmpPath);
    if (!parsed.ok || !parsed.header || !parsed.sections) {
      await fs.unlink(tmpPath).catch(() => {});
      return NextResponse.json(
        {
          ok: false,
          errorCode: parsed.errorCode || "DCS_PARSE_FAILED",
          error: parsed.error || "Failed to parse NIRF DCS PDF.",
        },
        { status: 400 }
      );
    }

    await connectDB();

    const cycleOverride = formData.get("cycleId");
    const cycleId =
      typeof cycleOverride === "string" && cycleOverride.trim()
        ? cycleOverride.trim()
        : parsed.header.cycleId;

    // Idempotent check: re-uploading same fileHash for same cycleId returns existing submission
    const existing = await DcsSubmission.findOne({ fileHash, cycleId });
    if (existing) {
      return NextResponse.json({
        ok: true,
        idempotent: true,
        message: "This NIRF DCS PDF has already been staged for this cycle.",
        submission: existing,
      });
    }

    const department = auth.user.department || "MCA";
    let batch = await ImportBatch.findOne({
      fileHash,
      cycleId,
      sourceType: "NIRF_DCS_PDF",
    });
    if (!batch) {
      batch = await ImportBatch.create({
        sourceType: "NIRF_DCS_PDF",
        fileHash,
        fileName: file.name,
        cycleId,
        department,
        uploadedBy: auth.user._id,
        status: "STAGED",
        notes: `NIRF ${parsed.header.nirfYear || ""} ${parsed.header.category} DCS PDF`,
      });
    }

    const sectionList = Object.values(parsed.sections).map((sec) => ({
      key: sec.key,
      title: sec.title,
      value: sec.value,
      sourcePages: sec.sourcePages,
      rawText: sec.rawText,
      extractedBy: sec.extractedBy,
      llmProviderUsed: sec.llmProviderUsed,
      validationFlags: sec.validationFlags,
      failedRules: sec.failedRules,
      approvalStatus: "PENDING" as const, // Never auto-approved
    }));

    const submission = await DcsSubmission.create({
      fileHash,
      fileName: file.name,
      department,
      instituteName: parsed.header.instituteName,
      irId: parsed.header.irId,
      category: parsed.header.category,
      nirfYear: parsed.header.nirfYear,
      cycleId,
      academicYear: parsed.header.academicYear,
      pageCount: parsed.pageCount || 0,
      scannedPages: parsed.scannedPages || [],
      sections: sectionList,
      validationFlags: parsed.validationFlags || [],
      missingDataReport: parsed.missingDataReport || [],
      mappingGaps: parsed.mappingGaps || [],
      status: "STAGED",
      importBatchId: batch._id,
      uploadedBy: auth.user._id,
      adminNotification: {
        message: `NIRF ${parsed.header.nirfYear ?? ""} DCS PDF (${file.name}) staged with ${sectionList.length} sections and ${(parsed.validationFlags || []).length} validation flags.`,
        createdAt: new Date(),
        acknowledged: false,
      },
    });

    await logAuditEvent({
      action: "file upload",
      userId: String(auth.user._id),
      userEmail: auth.user.email,
      userRole: auth.user.role,
      department,
      resourceType: "DcsSubmission",
      resourceId: String(submission._id),
      details: {
        fileHash,
        fileName: file.name,
        cycleId,
        nirfYear: parsed.header.nirfYear,
        flagCount: (parsed.validationFlags || []).length,
      },
      status: "SUCCESS",
    });

    return NextResponse.json(
      {
        ok: true,
        idempotent: false,
        submission,
      },
      { status: 201 }
    );
  } catch (err) {
    console.error("[DCS Upload Error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Internal server error" },
      { status: 500 }
    );
  }
}
