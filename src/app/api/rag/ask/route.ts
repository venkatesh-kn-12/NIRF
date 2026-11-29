import { NextRequest, NextResponse } from "next/server";
import { verifyAuth } from "@/lib/auth";
import { askRag } from "@/services/rag/ragAskService";

// In-memory rate limiting: 20 requests per minute per user
const rateLimitMap = new Map<string, number[]>();
const WINDOW_MS = 60 * 1000;
const MAX_PER_WINDOW = 20;

function isRateLimited(userId: string): boolean {
  const now = Date.now();
  const times = rateLimitMap.get(userId) || [];
  const activeTimes = times.filter((t) => now - t < WINDOW_MS);
  if (activeTimes.length >= MAX_PER_WINDOW) {
    return true;
  }
  activeTimes.push(now);
  rateLimitMap.set(userId, activeTimes);
  return false;
}

export async function POST(req: NextRequest) {
  try {
    const auth = await verifyAuth(req);
    if (!auth) {
      return NextResponse.json({ error: "Unauthorized access" }, { status: 401 });
    }

    const userId = String(auth.user._id);

    if (isRateLimited(userId)) {
      return NextResponse.json(
        { error: "Too many requests. Please wait a minute before asking more questions." },
        { status: 429 }
      );
    }

    const body = await req.json();
    const { question, cycleId = "cycle-2026", sourceType } = body;

    if (!question || typeof question !== "string" || !question.trim()) {
      return NextResponse.json({ error: "A valid question string is required." }, { status: 400 });
    }

    const response = await askRag({
      question: question.trim(),
      userId,
      userEmail: auth.user.email,
      userRole: auth.user.role,
      cycleId,
      sourceType,
    });

    return NextResponse.json(response);
  } catch (error: any) {
    console.error("[API RAG Ask] Error processing question:", error);
    return NextResponse.json(
      { error: "Internal server error occurred while answering question." },
      { status: 500 }
    );
  }
}
