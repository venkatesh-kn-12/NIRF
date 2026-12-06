import { getGeminiConfig } from "@/lib/geminiConfig";
import { retrieveChunks, RetrievedChunk } from "./retrievalService";
import { RagQueryHistory, IRagCitation } from "@/models/RagQueryHistory";

export interface RagAskRequest {
  question: string;
  userId: string;
  userEmail: string;
  userRole: string;
  cycleId: string;
  sourceType?: any;
}

export interface RagAskResponse {
  answer: string;
  citations: IRagCitation[];
  retrievedSourceIds: string[];
  limitations?: string;
  cycleId: string;
  role: string;
}

/**
 * Executes the complete RAG ask pipeline:
 * 1. Retrieves permitted non-stale chunks based on user role and cycle.
 * 2. Checks evidence sufficiency.
 * 3. Prompts Gemini with strict constraints (no hallucinations, no invented figures).
 * 4. Stores query history for the requesting user.
 */
export async function askRag(req: RagAskRequest): Promise<RagAskResponse> {
  const { question, userId, userEmail, userRole, cycleId, sourceType } = req;
  const trimmedQ = (question || "").trim();

  if (!trimmedQ) {
    return {
      answer: "Please provide a valid question.",
      citations: [],
      retrievedSourceIds: [],
      limitations: "Empty question received.",
      cycleId,
      role: userRole,
    };
  }

  // 1. Retrieve permitted chunks
  const { chunks } = await retrieveChunks({
    question: trimmedQ,
    role: userRole,
    cycleId,
    sourceType,
    limit: 8,
    minScore: 0.35,
  });

  // 2. Insufficient evidence refusal
  if (!chunks || chunks.length === 0) {
    const refusal = "Insufficient evidence in permitted data.";
    const limitations = "No relevant records found matching your query for your role permissions and selected cycle.";

    // Record in user query history
    try {
      await RagQueryHistory.create({
        userId,
        userEmail,
        userRole,
        cycleId,
        question: trimmedQ,
        answer: refusal,
        citations: [],
        retrievedSourceIds: [],
        limitations,
      });
    } catch {
      // Non-blocking
    }

    return {
      answer: refusal,
      citations: [],
      retrievedSourceIds: [],
      limitations,
      cycleId,
      role: userRole,
    };
  }

  // 3. Format context from retrieved chunks
  const contextText = chunks
    .map(
      (c, idx) =>
        `[Evidence ${idx + 1} | Source: ${c.sourceType} | ID: ${c.sourceId} | Title: ${
          c.metadata?.title || c.sourceType
        }]:\n${c.chunkText}`
    )
    .join("\n\n");

  const systemInstructions = `You are the official MCA Department NIRF AI Knowledge Assistant for Dayananda Sagar Academy of Technology & Management.
Answer the user's question accurately using ONLY the facts and figures provided in the EVIDENCE CONTEXT below.

CRITICAL RULES:
1. NEVER invent, extrapolate, hallucinate, or assume any numbers, scores, ranks, percentages, dates, names, or amounts.
2. If the EVIDENCE CONTEXT does not contain sufficient facts to answer the question truthfully and completely, respond with EXACTLY: "Insufficient evidence in permitted data."
3. Cite the relevant source titles or metric codes from the evidence where applicable.
4. Keep the answer professional, concise, and strictly grounded in the provided facts.
5. For publications (PU), citations (QP), or peer perception (PR) when missing from DCS data, explicitly state that they are "not part of the DCS" (third-party Scopus/WoS or official NIRF survey required). NEVER report 0 from an empty table.`;

  const prompt = `${systemInstructions}

EVIDENCE CONTEXT:
${contextText}

USER QUESTION:
${trimmedQ}

OFFICIAL FACTUAL ANSWER:`;

  const config = getGeminiConfig();
  const apiKey = config.apiKey;

  let answerText = "Insufficient evidence in permitted data.";

  if (apiKey) {
    const modelsToTry = [config.model, config.fallbackModel].filter(Boolean);
    let success = false;

    for (const modelToUse of modelsToTry) {
      try {
        const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
          modelToUse
        )}:generateContent?key=${encodeURIComponent(apiKey)}`;

        const response = await fetch(endpoint, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
            generationConfig: {
              temperature: 0.1,
              maxOutputTokens: 1024,
            },
          }),
        });

        if (response.ok) {
          const data = await response.json();
          const candidate = data.candidates?.[0]?.content?.parts?.[0]?.text;
          if (candidate && candidate.trim()) {
            answerText = candidate.trim();
            success = true;
            break;
          }
        }
      } catch (err: any) {
        console.warn(`[RAG Gemini] Attempt with model ${modelToUse} failed:`, err.message);
      }
    }

    if (!success) {
      // If Gemini was unreachable, provide direct extractive summary of top chunk
      answerText = `Based on institutional records (${chunks[0].sourceType}): ${chunks[0].chunkText}`;
    }
  } else {
    // No API key configured fallback
    answerText = `Based on institutional records: ${chunks[0].chunkText}`;
  }

  // 4. Format Citations
  const citations: IRagCitation[] = chunks.map((c) => ({
    sourceType: c.sourceType,
    sourceId: c.sourceId,
    title: c.metadata?.title || c.sourceType,
    score: c.score,
  }));

  const retrievedSourceIds = chunks.map((c) => c.sourceId);
  const limitations = `Response grounded strictly in ${chunks.length} departmental evidence record(s) under role ${userRole} for cycle ${cycleId}.`;

  // 5. Store user query history
  try {
    await RagQueryHistory.create({
      userId,
      userEmail,
      userRole,
      cycleId,
      question: trimmedQ,
      answer: answerText,
      citations,
      retrievedSourceIds,
      limitations,
    });
  } catch (err: any) {
    console.warn("[RAG History] Failed to save query history:", err.message);
  }

  return {
    answer: answerText,
    citations,
    retrievedSourceIds,
    limitations,
    cycleId,
    role: userRole,
  };
}
