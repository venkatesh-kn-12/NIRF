import { NextRequest, NextResponse } from "next/server";
import { connectDB } from "@/lib/db";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { ScopusStaging } from "@/models/ScopusStaging";
import { ScopusCheckpoint } from "@/models/ScopusCheckpoint";
import { approveScopusStaging } from "@/services/scopus/scopusFetchService";

export async function GET(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const auth = await getSessionUser(token);
    if (!auth) return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });

    if (!hasRole(auth.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden: Only Department Admin can view Scopus staging." },
        { status: 403 }
      );
    }

    await connectDB();
    const cycleId = req.nextUrl.searchParams.get("cycleId") || "cycle-2025";

    const [items, checkpoints, counts] = await Promise.all([
      ScopusStaging.find({ cycleId }).sort({ year: -1, createdAt: -1 }).limit(200).lean(),
      ScopusCheckpoint.find({ cycleId }).sort({ updatedAt: -1 }).lean(),
      ScopusStaging.aggregate([
        { $match: { cycleId } },
        { $group: { _id: "$approvalStatus", count: { $sum: 1 } } },
      ]),
    ]);

    return NextResponse.json({
      ok: true,
      cycleId,
      items,
      checkpoints,
      counts: Object.fromEntries(counts.map((c) => [c._id, c.count])),
    });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to load Scopus staging" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const auth = await getSessionUser(token);
    if (!auth) return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });

    if (!hasRole(auth.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden: Only Department Admin can approve or reject Scopus staging." },
        { status: 403 }
      );
    }

    const body = (await req.json()) as {
      cycleId?: string;
      action?: "APPROVE" | "REJECT";
      ids?: string[];
      approveAll?: boolean;
    };

    const result = await approveScopusStaging({
      cycleId: body.cycleId || "cycle-2025",
      action: body.action || "APPROVE",
      ids: body.ids,
      approveAll: Boolean(body.approveAll),
      adminUserId: String(auth.user._id),
      adminEmail: auth.user.email,
      department: auth.user.department || "MCA",
    });

    return NextResponse.json({ ok: true, ...result });
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Failed to process Scopus approval" },
      { status: 500 }
    );
  }
}
