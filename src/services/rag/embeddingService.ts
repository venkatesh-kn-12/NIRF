import { getGeminiConfig } from "@/lib/geminiConfig";

export class EmbeddingError extends Error {
  public statusCode?: number;
  public errorCode: string;

  constructor(message: string, errorCode = "EMBEDDING_FAILED", statusCode?: number) {
    super(message);
    this.name = "EmbeddingError";
    this.errorCode = errorCode;
    this.statusCode = statusCode;
  }
}

export interface EmbeddingResult {
  embedding: number[];
  dimensions: number;
  model: string;
}

export interface GenerateEmbeddingOptions {
  apiKey?: string;
  model?: string;
  taskType?: "RETRIEVAL_DOCUMENT" | "RETRIEVAL_QUERY" | "SEMANTIC_SIMILARITY";
}

/**
 * Generates vector embeddings for a given text using the configured Gemini embedding model.
 * Logs output dimensions and safely handles API errors, quotas, and invalid keys.
 */
export async function generateEmbedding(
  text: string,
  options?: GenerateEmbeddingOptions
): Promise<EmbeddingResult> {
  const trimmedText = (text || "").trim();
  if (!trimmedText) {
    throw new EmbeddingError("Text to embed cannot be empty", "INVALID_INPUT", 400);
  }

  const config = getGeminiConfig();
  const apiKey = (options?.apiKey || config.apiKey || "").trim();
  const primaryModel = (options?.model || config.embeddingModel || "gemini-embedding-001").trim();
  const fallbackModel = config.fallbackEmbeddingModel;

  if (!apiKey) {
    throw new EmbeddingError(
      "Gemini API key is not configured. Please set GEMINI_API_KEY in your environment.",
      "MISSING_API_KEY",
      401
    );
  }

  // Helper to execute single embed call
  async function callEmbed(modelToUse: string): Promise<EmbeddingResult> {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
      modelToUse
    )}:embedContent?key=${encodeURIComponent(apiKey)}`;

    const payload: Record<string, any> = {
      content: {
        parts: [{ text: trimmedText }],
      },
    };

    if (options?.taskType) {
      payload.taskType = options.taskType;
    }

    let response: Response;
    try {
      response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify(payload),
      });
    } catch (netErr: any) {
      throw new EmbeddingError(
        `Network connection to Gemini API failed: ${netErr.message || "Unknown network error"}`,
        "NETWORK_ERROR",
        503
      );
    }

    if (!response.ok) {
      let errorDetail = "";
      let errorCode = "API_ERROR";

      try {
        const errJson = await response.json();
        const apiMsg = errJson?.error?.message || "";
        const apiStatus = errJson?.error?.status || "";
        errorDetail = apiMsg || JSON.stringify(errJson);

        if (response.status === 400 || response.status === 403 || apiStatus === "INVALID_ARGUMENT") {
          if (apiMsg.toLowerCase().includes("api key") || apiMsg.toLowerCase().includes("invalid")) {
            errorCode = "INVALID_API_KEY";
            errorDetail = "The provided Gemini API key is invalid or unauthorized.";
          }
        } else if (response.status === 429 || apiStatus === "RESOURCE_EXHAUSTED") {
          errorCode = "QUOTA_EXCEEDED";
          errorDetail = "Gemini API rate limit or quota exceeded. Please retry later.";
        } else if (response.status === 404 || apiStatus === "NOT_FOUND") {
          errorCode = "MODEL_NOT_FOUND";
          errorDetail = `Gemini embedding model '${modelToUse}' was not found or is unavailable.`;
        }
      } catch {
        errorDetail = await response.text().catch(() => `HTTP ${response.status}`);
      }

      throw new EmbeddingError(
        `Gemini Embedding API failed (${response.status}): ${errorDetail}`,
        errorCode,
        response.status
      );
    }

    const data = await response.json();
    const values: number[] = data?.embedding?.values || [];

    if (!Array.isArray(values) || values.length === 0) {
      throw new EmbeddingError(
        "Gemini API returned an empty or invalid embedding vector",
        "EMPTY_EMBEDDING_RESPONSE",
        502
      );
    }

    const dimensions = values.length;
    console.log(
      `[RAG Embedding] Generated ${dimensions}-dimensional embedding vector using model '${modelToUse}' (text length: ${trimmedText.length})`
    );

    return {
      embedding: values,
      dimensions,
      model: modelToUse,
    };
  }

  try {
    return await callEmbed(primaryModel);
  } catch (err: any) {
    // If primary model returned 404/NOT_FOUND and a distinct fallback exists, try fallback
    if (
      err instanceof EmbeddingError &&
      err.errorCode === "MODEL_NOT_FOUND" &&
      fallbackModel &&
      fallbackModel !== primaryModel &&
      !options?.model
    ) {
      console.warn(`[RAG Embedding] Model '${primaryModel}' unavailable (404), trying fallback '${fallbackModel}'...`);
      return await callEmbed(fallbackModel);
    }
    throw err;
  }
}

/**
 * Batch generates embeddings for multiple chunks of text.
 */
export async function generateBatchEmbeddings(
  texts: string[],
  options?: GenerateEmbeddingOptions
): Promise<EmbeddingResult[]> {
  if (!Array.isArray(texts) || texts.length === 0) {
    return [];
  }

  const results: EmbeddingResult[] = [];
  for (const text of texts) {
    const res = await generateEmbedding(text, options);
    results.push(res);
  }

  return results;
}
