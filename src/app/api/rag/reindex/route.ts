import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { indexCycle, indexAll } from "@/services/rag/indexingService";

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyAuth(req);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    if (auth.user.role !== "DEPARTMENT_ADMIN") {
      return NextResponse.json(
        { error: "Forbidden: Admin authorization required to trigger RAG reindexing." },
        { status: 403 }
      );
    }

    let cycleId: string | undefined;
    try {
      const body = await req.json();
      cycleId = body?.cycleId;
    } catch {
      // Body is optional
    }

    if (cycleId) {
      const result = await indexCycle(cycleId);
      return NextResponse.json({
        success: true,
        message: `Successfully reindexed cycle ${cycleId}`,
        indexedCount: result.indexed,
        cycleId: result.cycleId,
      });
    } else {
      const result = await indexAll();
      return NextResponse.json({
        success: true,
        message: "Successfully reindexed all cycles",
        indexedCount: result.indexed,
        cycles: result.cycles,
      });
    }
  } catch (error: any) {
    console.error("[API RAG Reindex] Error during reindexing:", error);
    return NextResponse.json(
      { error: error.message || "Failed to reindex RAG chunks" },
      { status: 500 }
    );
  }
}
