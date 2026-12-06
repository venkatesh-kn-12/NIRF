import { NextRequest, NextResponse } from "next/server";
import { extractTokenFromRequest, getSessionUser } from "@/lib/auth";
import { hasRole } from "@/lib/rbac";
import { loadScopusConfigFromEnv, ScopusApiError } from "@/services/scopus/scopusClient";
import { fetchPublications } from "@/services/scopus/scopusFetchService";

export async function POST(req: NextRequest) {
  try {
    const token = extractTokenFromRequest(req);
    if (!token) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

    const auth = await getSessionUser(token);
    if (!auth) return NextResponse.json({ error: "Invalid or expired session" }, { status: 401 });

    if (!hasRole(auth.user.role, ["DEPARTMENT_ADMIN"])) {
      return NextResponse.json(
        { error: "Forbidden: Only Department Admin can trigger Scopus fetch." },
        { status: 403 }
      );
    }

    const body = (await req.json().catch(() => ({}))) as {
      cycleId?: string;
      yearFrom?: number;
      yearTo?: number;
      afids?: string[];
      resetCheckpoint?: boolean;
    };

    const config = loadScopusConfigFromEnv();
    const afids = Array.isArray(body.afids) && body.afids.length > 0 ? body.afids : config.afids;
    if (afids.length === 0) {
      return NextResponse.json(
        { ok: false, error: "No AF-IDs provided or configured in SCOPUS_AFIDS." },
        { status: 400 }
      );
    }

    const cycleId = body.cycleId || "cycle-2025";
    const nirfYear = Number(cycleId.replace(/\D/g, "")) || 2025;
    const yearTo = Number(body.yearTo) || nirfYear - 2;
    const yearFrom = Number(body.yearFrom) || yearTo - 2;

    const summary = await fetchPublications(afids, yearFrom, yearTo, {
      cycleId,
      department: auth.user.department || "MCA",
      userId: String(auth.user._id),
      config,
      resetCheckpoint: Boolean(body.resetCheckpoint),
    });

    return NextResponse.json(summary, { status: summary.ok ? 200 : 400 });
  } catch (err) {
    if (err instanceof ScopusApiError) {
      return NextResponse.json(
        { ok: false, errorCode: err.code, error: err.message },
        { status: err.status }
      );
    }
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : "Scopus fetch failed" },
      { status: 500 }
    );
  }
}
