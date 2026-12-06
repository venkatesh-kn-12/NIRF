import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { logAuditEvent } from "@/lib/audit";
import { DcsSubmission, IDcsSectionState } from "@/models/DcsSubmission";
import { ImportBatch } from "@/models/ImportBatch";
import { SanctionedIntake } from "@/models/SanctionedIntake";
import { Faculty } from "@/models/Faculty";
import { FinanceRecord } from "@/models/FinanceRecord";
import { DoctoralEnrolmentStatement } from "@/models/DoctoralEnrolmentStatement";
import { OutreachRecord } from "@/models/OutreachRecord";

function parseDcsDate(raw: unknown): Date {
  if (typeof raw === "string" && raw.trim() && raw.trim() !== "-") {
    const parts = raw.trim().split(/[-/]/);
    if (parts.length === 3 && parts[2].length === 4) {
      const d = new Date(`${parts[2]}-${parts[1]}-${parts[0]}T00:00:00Z`);
      if (!Number.isNaN(d.getTime())) return d;
    }
    const d = new Date(raw);
    if (!Number.isNaN(d.getTime())) return d;
  }
  return new Date("2020-01-01T00:00:00Z");
}

async function applySectionToModels(
  sec: IDcsSectionState,
  submission: { cycleId: string; academicYear: string; department: string; irId: string },
  adminUserId: string
): Promise<{ created: number; updated: number }> {
  let created = 0;
  let updated = 0;
  const { cycleId, department, irId } = submission;
  const val = (sec.value || {}) as Record<string, unknown>;

  if (sec.key === "sanctionedIntake") {
    const byYear = (val.byYear || {}) as Record<string, number>;
    for (const [yr, intake] of Object.entries(byYear)) {
      const intakeYear = Number(yr.slice(0, 4)) || 2024;
      const existing = await SanctionedIntake.findOne({
        department,
        programme: "ENGINEERING_INSTITUTE",
        intakeYear,
        effectiveAcademicYear: yr,
      });
      if (existing) {
        existing.approvedIntake = Number(intake);
        existing.status = "APPROVED";
        existing.updatedBy = adminUserId as any;
        await existing.save();
        updated++;
      } else {
        await SanctionedIntake.create({
          programme: "ENGINEERING_INSTITUTE",
          cohortYear: yr,
          intakeYear,
          approvedIntake: Number(intake),
          approvalAuthority: "AICTE",
          approvalOrderNumber: `DCS-${irId}-${yr}`,
          effectiveAcademicYear: yr,
          scope: "INSTITUTION",
          academicYear: yr,
          cycleId,
          department,
          createdBy: adminUserId,
          updatedBy: adminUserId,
          status: "APPROVED",
        });
        created++;
      }
    }
  } else if (sec.key === "facultyDetails") {
    const rows = Array.isArray(val.rows) ? (val.rows as Array<Record<string, unknown>>) : [];
    for (const row of rows) {
      const srNo = Number(row.srNo ?? 0);
      if (!srNo) continue;
      const facultyId = `DCS-${irId}-${srNo}`;
      const assoc = String(row.associationType || "").toLowerCase();
      const employmentType = assoc.includes("visiting")
        ? "VISITING"
        : assoc.includes("adjunct")
        ? "ADJUNCT"
        : assoc.includes("regular")
        ? "PERMANENT"
        : "CONTRACT";
      const qual = String(row.qualification || "");
      const phdStatus = /\bph\.?\s*d\b/i.test(qual) ? "AWARDED" : "NOT_APPLICABLE";
      const expYears = Number(((Number(row.experienceMonths || 0)) / 12).toFixed(2));
      const leavingRaw = String(row.leavingDate || "").trim();
      const leavingDate = leavingRaw && leavingRaw !== "-" ? parseDcsDate(leavingRaw) : null;

      const existing = await Faculty.findOne({ facultyId });
      if (existing) {
        existing.designation = String(row.designation || "Faculty");
        existing.employmentType = employmentType;
        existing.highestQualification = qual || "M.Tech";
        existing.phdStatus = phdStatus;
        existing.experienceYears = expYears;
        existing.leavingDate = leavingDate;
        existing.set("cycleId", cycleId);
        existing.status = "APPROVED";
        existing.updatedBy = adminUserId as any;
        await existing.save();
        updated++;
      } else {
        await Faculty.create({
          facultyId,
          name: String(row.name || `Faculty ${srNo}`),
          email: `dcs.faculty.${srNo}@${irId.toLowerCase().replace(/[^a-z0-9]/g, "")}.local`,
          gender: String(row.gender || "OTHER").toUpperCase(),
          designation: String(row.designation || "Faculty"),
          employmentType,
          highestQualification: qual || "M.Tech",
          phdStatus,
          experienceYears: expYears,
          joiningDate: parseDcsDate(row.joiningDate),
          leavingDate,
          researchDomains: ["DCS Import"],
          academicYear: submission.academicYear,
          cycleId,
          department,
          createdBy: adminUserId,
          updatedBy: adminUserId,
          status: "APPROVED",
        });
        created++;
      }
    }
  } else if (sec.key === "capitalExpenditure" || sec.key === "operationalExpenditure") {
    const expenditureType = sec.key === "capitalExpenditure" ? "CAPITAL" : "OPERATIONAL";
    const heads = Array.isArray(val.heads) ? (val.heads as Array<Record<string, unknown>>) : [];
    for (const h of heads) {
      const headName = String(h.head || "DCS Head");
      const byYear = (h.byYear || {}) as Record<string, number>;
      for (const [yr, amount] of Object.entries(byYear)) {
        const numAmt = Number(amount || 0);
        const existing = await FinanceRecord.findOne({
          cycleId,
          department,
          financialYear: yr,
          expenditureHead: headName,
          expenditureType,
        });
        if (existing) {
          existing.amount = numAmt;
          existing.amountInINR = numAmt;
          existing.amountPaise = Math.round(numAmt * 100);
          existing.status = "APPROVED";
          existing.updatedBy = adminUserId as any;
          await existing.save();
          updated++;
        } else {
          await FinanceRecord.create({
            financialYear: yr,
            expenditureHead: headName,
            granularity: "ANNUAL_AGGREGATE",
            amount: numAmt,
            currency: "INR",
            unit: "INR",
            amountInINR: numAmt,
            amountPaise: Math.round(numAmt * 100),
            allocationPercentage: 100,
            allocationBasis: "DCS_INSTITUTE_IMPORT",
            expenditureType,
            purpose: `NIRF DCS ${expenditureType} import (${headName})`,
            isExcluded: false,
            academicYear: yr,
            cycleId,
            department,
            createdBy: adminUserId,
            updatedBy: adminUserId,
            status: "APPROVED",
          });
          created++;
        }
      }
    }
  } else if (sec.key === "phdDetails") {
    const pursuing = (val.pursuing || {}) as Record<string, number>;
    const totalPursuing = Number(pursuing.fullTime || 0) + Number(pursuing.partTime || 0);
    const existing = await DoctoralEnrolmentStatement.findOne({
      cycleId,
      department,
      programme: "ENGINEERING_INSTITUTE",
    });
    if (existing) {
      existing.enrolledDoctoralCount = totalPursuing;
      existing.isExplicitZero = totalPursuing === 0;
      existing.status = "APPROVED";
      existing.updatedBy = adminUserId as any;
      await existing.save();
      updated++;
    } else {
      await DoctoralEnrolmentStatement.create({
        programme: "ENGINEERING_INSTITUTE",
        enrolledDoctoralCount: totalPursuing,
        isExplicitZero: totalPursuing === 0,
        scholars: [],
        certifiedByHOD: true,
        certificationReference: `DCS-${irId}`,
        academicYear: submission.academicYear,
        cycleId,
        department,
        createdBy: adminUserId,
        updatedBy: adminUserId,
        status: "APPROVED",
      });
      created++;
    }
  } else if (sec.key === "pcsFacilities") {
    const answers = Array.isArray(val.answers) ? (val.answers as Array<{ question: string; answer: string }>) : [];
    for (let i = 0; i < answers.length; i++) {
      const item = answers[i];
      const facilityId = `DCS-PCS-${i + 1}`;
      const ansLower = String(item.answer || "").toLowerCase();
      const facilityStatus = ansLower.includes("yes") || ansLower.includes("more than") || ansLower.includes("100%")
        ? "AVAILABLE"
        : "NOT_AVAILABLE";
      const existing = await OutreachRecord.findOne({
        cycleId,
        department,
        recordType: "ACCESSIBILITY",
        facilityId,
      });
      if (existing) {
        existing.facilityName = item.question;
        existing.facilityStatus = facilityStatus;
        existing.notes = `source=DCS; answer=${item.answer}`;
        existing.status = "APPROVED";
        existing.updatedBy = adminUserId as any;
        await existing.save();
        updated++;
      } else {
        await OutreachRecord.create({
          recordType: "ACCESSIBILITY",
          aggregateCount: facilityStatus === "AVAILABLE" ? 1 : 0,
          totalEligiblePopulation: 1,
          facilityId,
          facilityName: item.question,
          facilityStatus,
          notes: `source=DCS; answer=${item.answer}`,
          academicYear: submission.academicYear,
          cycleId,
          department,
          createdBy: adminUserId,
          updatedBy: adminUserId,
          status: "APPROVED",
        });
        created++;
      }
    }
  }

  return { created, updated };
}

export async function POST(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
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
        { error: "Forbidden: Only Department Admin can approve or reject DCS sections." },
        { status: 403 }
      );
    }

    const { id } = await context.params;
    const body = (await req.json()) as {
      action?: "APPROVE" | "REJECT";
      sectionKey?: string;
      approveAll?: boolean;
      reason?: string;
    };

    const action = body.action || "APPROVE";
    await connectDB();

    const submission = await DcsSubmission.findById(id);
    if (!submission) {
      return NextResponse.json({ error: "DCS Submission not found" }, { status: 404 });
    }

    const targets = body.approveAll
      ? submission.sections
      : submission.sections.filter((s) => s.key === body.sectionKey);

    if (targets.length === 0) {
      return NextResponse.json({ error: "No matching DCS section found" }, { status: 400 });
    }

    let totalCreated = 0;
    let totalUpdated = 0;

    for (const sec of targets) {
      if (action === "APPROVE") {
        const res = await applySectionToModels(sec, submission, String(auth.user._id));
        totalCreated += res.created;
        totalUpdated += res.updated;
        sec.approvalStatus = "APPROVED";
        sec.approvedBy = auth.user._id;
        sec.approvedAt = new Date();
        sec.rejectionReason = undefined;
      } else {
        sec.approvalStatus = "REJECTED";
        sec.approvedBy = auth.user._id;
        sec.approvedAt = new Date();
        sec.rejectionReason = body.reason || "Rejected by Admin";
      }
    }

    const allApproved = submission.sections.every((s) => s.approvalStatus === "APPROVED");
    const allRejected = submission.sections.every((s) => s.approvalStatus === "REJECTED");
    submission.status = allApproved
      ? "APPROVED"
      : allRejected
      ? "REJECTED"
      : "PARTIALLY_APPROVED";
    submission.reviewedBy = auth.user._id;
    submission.reviewedAt = new Date();
    if (submission.adminNotification) {
      submission.adminNotification.acknowledged = true;
    }

    await submission.save();

    if (submission.importBatchId) {
      await ImportBatch.findByIdAndUpdate(submission.importBatchId, {
        $inc: { recordsCreated: totalCreated, recordsUpdated: totalUpdated },
        status: allApproved ? "COMPLETED" : "STAGED",
      });
    }

    await logAuditEvent({
      action: action === "APPROVE" ? "approval" : "rejection",
      userId: String(auth.user._id),
      userEmail: auth.user.email,
      userRole: auth.user.role,
      department: submission.department,
      resourceType: "DcsSubmission",
      resourceId: String(submission._id),
      details: {
        sectionKey: body.sectionKey || "ALL",
        approveAll: Boolean(body.approveAll),
        recordsCreated: totalCreated,
        recordsUpdated: totalUpdated,
      },
      status: "SUCCESS",
    });

    return NextResponse.json({
      ok: true,
      recordsCreated: totalCreated,
      recordsUpdated: totalUpdated,
      submission,
    });
  } catch (err) {
    console.error("[DCS Approve Error]", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to process DCS approval" },
      { status: 500 }
    );
  }
}
