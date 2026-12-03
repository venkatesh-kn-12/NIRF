import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { OutreachRecord } from "@/models/OutreachRecord";
import { outreachSchema } from "@/validators";
import {
  listRecords,
  createRecord,
  RecordServiceError,
} from "@/services/departmentRecordService";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";

export async function GET(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const authData = await getSessionUser(token);
    if (!authData) return NextResponse.json({ error: "Invalid session" }, { status: 401 });

    const searchParams = req.nextUrl.searchParams;
    const result = await listRecords(
      OutreachRecord,
      authData.user,
      searchParams,
      ["recordType", "academicYear"]
    );

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    return NextResponse.json({ error: error.message || "Failed to list outreach records" }, { status: error.statusCode || 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const authData = await getSessionUser(token);
    if (!authData) return NextResponse.json({ error: "Invalid session" }, { status: 401 });

    const body = await req.json();
    if (!hasRole(authData.user.role, ["DEPARTMENT_ADMIN", "FACULTY_CONTRIBUTOR"])) {
      return NextResponse.json(
        { error: `Forbidden. Role ${authData.user.role} is not permitted to create OutreachRecord records.` },
        { status: 403 }
      );
    }

    if (body?.recordType === "ACCESSIBILITY" && body?.facilityId) {
      const parsed = outreachSchema.safeParse(body);
      if (!parsed.success) {
        return NextResponse.json(
          { error: "Validation failed", details: parsed.error.format() },
          { status: 400 }
        );
      }

      await connectDB();
      const existing = await OutreachRecord.findOne({
        department: "MCA",
        recordType: "ACCESSIBILITY",
        facilityId: parsed.data.facilityId,
        academicYear: parsed.data.academicYear,
      });

      if (existing) {
        existing.facilityStatus = parsed.data.facilityStatus;
        if (parsed.data.facilityName) existing.facilityName = parsed.data.facilityName;
        if (parsed.data.notes !== undefined) existing.notes = parsed.data.notes;
        existing.aggregateCount = parsed.data.aggregateCount;
        existing.totalEligiblePopulation = parsed.data.totalEligiblePopulation;
        existing.updatedBy = authData.user._id;
        await existing.save();
        return NextResponse.json(
          { success: true, message: "Outreach accessibility record updated", record: existing },
          { status: 200 }
        );
      }
    }

    const newRecord = await createRecord(
      OutreachRecord,
      "OutreachRecord",
      body,
      outreachSchema,
      authData.user,
      req
    );

    return NextResponse.json({ success: true, message: "Outreach record created", record: newRecord }, { status: 201 });
  } catch (error: any) {
    if (error instanceof RecordServiceError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message || "Failed to create outreach record" }, { status: 500 });
  }
}

