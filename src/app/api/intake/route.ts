import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { SanctionedIntake } from "@/models/SanctionedIntake";
import { sanctionedIntakeSchema } from "@/validators";
import { listRecords, createRecord, RecordServiceError } from "@/services/departmentRecordService";
import { extractTokenFromRequest, getSessionUser, getClientIp, getClientUserAgent } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { logAuditEvent } from "@/lib/audit";

export async function GET(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const authData = await getSessionUser(token);
    if (!authData) return NextResponse.json({ error: "Invalid session" }, { status: 401 });

    const searchParams = req.nextUrl.searchParams;
    const result = await listRecords(
      SanctionedIntake,
      authData.user,
      searchParams,
      ["programme", "cohortYear", "approvalOrderNumber", "approvalAuthority"]
    );

    return NextResponse.json({ success: true, ...result });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to list sanctioned intake records" },
      { status: error.statusCode || 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
    const authData = await getSessionUser(token);
    if (!authData) return NextResponse.json({ error: "Invalid session" }, { status: 401 });

    if (!hasRole(authData.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden. Only Department Admin can create sanctioned intake records." },
        { status: 403 }
      );
    }

    const body = await req.json();
    const parsed = sanctionedIntakeSchema.safeParse(body);
    if (!parsed.success) {
      return NextResponse.json(
        { error: "Validation failed", details: parsed.error.format() },
        { status: 400 }
      );
    }

    await connectDB();

    const existingIntake = await SanctionedIntake.findOne({
      department: "MCA",
      programme: parsed.data.programme,
      intakeYear: parsed.data.intakeYear,
    });

    if (existingIntake) {
      const isUnchanged =
        existingIntake.approvedIntake === parsed.data.approvedIntake &&
        existingIntake.approvalAuthority === parsed.data.approvalAuthority &&
        existingIntake.approvalOrderNumber === parsed.data.approvalOrderNumber &&
        existingIntake.effectiveAcademicYear === parsed.data.effectiveAcademicYear;

      if (!isUnchanged) {
        existingIntake.revisions.push({
          approvedIntake: existingIntake.approvedIntake,
          approvalOrderNumber: existingIntake.approvalOrderNumber,
          revisedAt: new Date(),
          revisedBy: authData.user._id as any,
          reason: typeof body.reason === "string" && body.reason.trim()
            ? body.reason.trim()
            : "Sanctioned intake revised",
        });
        existingIntake.approvedIntake = parsed.data.approvedIntake;
        existingIntake.approvalAuthority = parsed.data.approvalAuthority;
        existingIntake.approvalOrderNumber = parsed.data.approvalOrderNumber;
        if (parsed.data.approvalDate) existingIntake.approvalDate = parsed.data.approvalDate;
        existingIntake.effectiveAcademicYear = parsed.data.effectiveAcademicYear;
        existingIntake.cohortYear = parsed.data.cohortYear;
        existingIntake.scope = parsed.data.scope;
        existingIntake.updatedBy = authData.user._id;
        await existingIntake.save();

        await logAuditEvent({
          action: "record update",
          userId: authData.user._id,
          userEmail: authData.user.email,
          userRole: authData.user.role,
          department: "MCA",
          resourceType: "SanctionedIntake",
          resourceId: existingIntake._id.toString(),
          details: { intakeYear: existingIntake.intakeYear, approvedIntake: existingIntake.approvedIntake },
          status: "SUCCESS",
          ipAddress: getClientIp(req),
          userAgent: getClientUserAgent(req),
        });
      }

      return NextResponse.json(
        { success: true, message: "Sanctioned intake record revised", record: existingIntake, revised: true },
        { status: 200 }
      );
    }

    const newRecord = await createRecord(
      SanctionedIntake,
      "SanctionedIntake",
      body,
      sanctionedIntakeSchema,
      authData.user,
      req
    );

    return NextResponse.json(
      { success: true, message: "Sanctioned intake record created", record: newRecord },
      { status: 201 }
    );
  } catch (error: any) {
    if (error instanceof RecordServiceError) {
      return NextResponse.json({ error: error.message, details: error.details }, { status: error.statusCode });
    }
    return NextResponse.json({ error: error.message || "Failed to create intake record" }, { status: 500 });
  }
}
