import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { DcsSubmission } from "@/models/DcsSubmission";

export async function GET(req: NextRequest) {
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
        { error: "Forbidden: Only Department Admin can review DCS submissions." },
        { status: 403 }
      );
    }

    await connectDB();
    const submissions = await DcsSubmission.find({})
      .sort({ createdAt: -1 })
      .limit(50)
      .lean();

    return NextResponse.json({ ok: true, submissions });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to fetch DCS submissions" },
      { status: 500 }
    );
  }
}
