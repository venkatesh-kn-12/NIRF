import { connectDB } from "@/lib/db";
import { RagChunk, IRagChunk, RagAccessLevel, RagSourceType } from "@/models/RagChunk";
import { generateEmbedding } from "@/services/rag/embeddingService";

export interface RetrievedChunk {
  _id: string;
  chunkText: string;
  sourceType: RagSourceType;
  sourceId: string;
  accessLevel: RagAccessLevel;
  cycleId: string;
  metadata: Record<string, any>;
  score: number;
}

export interface RetrieveOptions {
  question: string;
  role: string;
  cycleId: string;
  sourceType?: RagSourceType;
  limit?: number;
  minScore?: number;
}

/**
 * Resolves permitted chunk access levels for a given user role.
 */
export function getAllowedAccessLevels(role: string): RagAccessLevel[] {
  const normRole = (role || "").toUpperCase();
  if (normRole === "DEPARTMENT_ADMIN" || normRole === "ADMIN") {
    return ["ALL_ROLES", "FACULTY_AND_ABOVE", "ADMIN_ONLY"];
  }
  if (normRole === "FACULTY_CONTRIBUTOR" || normRole === "FACULTY" || normRole === "REVIEWER") {
    return ["ALL_ROLES", "FACULTY_AND_ABOVE"];
  }
  // Default to Viewer
  return ["ALL_ROLES"];
}

/**
 * Computes exact cosine similarity between two vectors.
 */
export function cosineSimilarity(vecA: number[], vecB: number[]): number {
  if (!vecA || !vecB || vecA.length === 0 || vecB.length === 0) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  const len = Math.min(vecA.length, vecB.length);
  for (let i = 0; i < len; i++) {
    dot += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  if (normA === 0 || normB === 0) return 0;
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

/**
 * Retrieves permitted RAG chunks using Atlas Vector Search with graceful fallback.
 */
export async function retrieveChunks(options: RetrieveOptions): Promise<{
  chunks: RetrievedChunk[];
  queryEmbedding: number[];
  model: string;
}> {
  const { question, role, cycleId, sourceType, limit = 8, minScore = 0.3 } = options;

  if (!question || !question.trim()) {
    return { chunks: [], queryEmbedding: [], model: "" };
  }

  await connectDB();

  // 1. Generate query embedding with RETRIEVAL_QUERY task type
  const { embedding, model } = await generateEmbedding(question, {
    taskType: "RETRIEVAL_QUERY",
  });

  const allowedLevels = getAllowedAccessLevels(role);

  // 2. Try Atlas Vector Search ($vectorSearch stage)
  try {
    const vectorFilter: Record<string, any> = {
      cycleId: { $eq: cycleId },
      accessLevel: { $in: allowedLevels },
    };
    if (sourceType) {
      vectorFilter.sourceType = { $eq: sourceType };
    }

    const pipeline: any[] = [
      {
        $vectorSearch: {
          index: "rag_chunks_vector_index",
          path: "embedding",
          queryVector: embedding,
          numCandidates: Math.max(50, limit * 5),
          limit: limit * 2,
          filter: vectorFilter,
        },
      },
      {
        $match: {
          isStale: false,
        },
      },
      {
        $project: {
          _id: 1,
          chunkText: 1,
          sourceType: 1,
          sourceId: 1,
          accessLevel: 1,
          cycleId: 1,
          metadata: 1,
          score: { $meta: "vectorSearchScore" },
        },
      },
      {
        $limit: limit,
      },
    ];

    const atlasResults = await RagChunk.aggregate(pipeline);
    if (atlasResults && atlasResults.length > 0) {
      const formatted: RetrievedChunk[] = atlasResults
        .filter((r) => (r.score ?? 0) >= minScore)
        .map((r) => ({
          _id: String(r._id),
          chunkText: r.chunkText,
          sourceType: r.sourceType,
          sourceId: r.sourceId,
          accessLevel: r.accessLevel,
          cycleId: r.cycleId,
          metadata: r.metadata || {},
          score: Number(r.score) || 0,
        }));

      return { chunks: formatted, queryEmbedding: embedding, model };
    }
  } catch (err: any) {
    // If $vectorSearch is not supported (e.g. on test runner or non-Atlas local environment),
    // fall through to in-memory cosine ranking
  }

  // 3. Fallback: Query non-stale permitted chunks from MongoDB and rank via cosine similarity
  const query: Record<string, any> = {
    cycleId,
    accessLevel: { $in: allowedLevels },
    isStale: false,
  };
  if (sourceType) {
    query.sourceType = sourceType;
  }

  const candidates = await RagChunk.find(query).lean();
  const scoredCandidates: RetrievedChunk[] = [];

  for (const item of candidates) {
    if (item.embedding && item.embedding.length > 0) {
      const sim = cosineSimilarity(embedding, item.embedding);
      if (sim >= minScore) {
        scoredCandidates.push({
          _id: String(item._id),
          chunkText: item.chunkText,
          sourceType: item.sourceType,
          sourceId: item.sourceId,
          accessLevel: item.accessLevel,
          cycleId: item.cycleId,
          metadata: item.metadata || {},
          score: Math.round(sim * 10000) / 10000,
        });
      }
    }
  }

  scoredCandidates.sort((a, b) => b.score - a.score);
  const topChunks = scoredCandidates.slice(0, limit);

  return { chunks: topChunks, queryEmbedding: embedding, model };
}
