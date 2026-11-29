import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { RagQueryHistory } from "@/models/RagQueryHistory";
import { connectDB } from "@/lib/db";

export async function GET(req: NextRequest) {
  try {
    const auth = await verifyAuth(req);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    await connectDB();
    const userId = String(auth.user._id);

    const history = await RagQueryHistory.find({ userId })
      .sort({ createdAt: -1 })
      .limit(20)
      .lean();

    return NextResponse.json({ history });
  } catch (error: any) {
    console.error("[API RAG History] Error fetching history:", error);
    return NextResponse.json(
      { error: "Failed to fetch question history" },
      { status: 500 }
    );
  }
}
