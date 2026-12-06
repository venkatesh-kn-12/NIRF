import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { runScopusPreflight } from "@/services/scopus/scopusClient";

export async function GET(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const auth = await getSessionUser(token);
    if (!auth) return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });

    if (!hasRole(auth.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden: Only Department Admin can access Scopus preflight." },
        { status: 403 }
      );
    }

    const result = await runScopusPreflight();
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Preflight failed" },
      { status: 500 }
    );
  }
}
