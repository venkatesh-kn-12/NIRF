/**
 * Gemini AI & RAG Configuration
 * Manages API keys, model selections, and fallback chains for RAG & Generation.
 */

export interface GeminiConfig {
  apiKey: string;
  model: string;
  fallbackModel: string;
  embeddingModel: string;
  fallbackEmbeddingModel: string;
  embeddingDimensions: number;
}

export function getGeminiConfig(): GeminiConfig {
  const apiKey = (process.env.GEMINI_API_KEY || "").trim();
  const model = (process.env.GEMINI_MODEL || "gemini-3.5-flash-lite").trim();
  const fallbackModel = "gemini-3.1-flash-lite";
  const embeddingModel = (process.env.GEMINI_EMBEDDING_MODEL || "gemini-embedding-001").trim();
  const fallbackEmbeddingModel = "gemini-embedding-001";
  // gemini-embedding-001 produces 3072 dimensions, text-embedding-004 produces 768
  const embeddingDimensions = embeddingModel.includes("gemini-embedding") ? 3072 : 768;

  return {
    apiKey,
    model,
    fallbackModel,
    embeddingModel,
    fallbackEmbeddingModel,
    embeddingDimensions,
  };
}

export function isGeminiConfigured(): boolean {
  const { apiKey } = getGeminiConfig();
  return Boolean(apiKey && apiKey.length > 5);
}
