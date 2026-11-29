import mongoose, { Schema, Document, Model } from "mongoose";

export type RagSourceType =
  | "STUDENT"
  | "FACULTY"
  | "FINANCE"
  | "PUBLICATION"
  | "PATENT"
  | "PROJECT"
  | "GRADUATION_OUTCOME"
  | "PLACEMENT"
  | "OUTREACH"
  | "PERCEPTION"
  | "METRIC_RESULT"
  | "INTAKE"
  | "DEPARTMENT_CONFIG"
  | "DOCUMENT"
  | "OTHER";

export type RagAccessLevel =
  | "ALL_ROLES"
  | "FACULTY_AND_ABOVE"
  | "ADMIN_ONLY"
  | "PUBLIC"
  | "INTERNAL"
  | "RESTRICTED";

export interface IRagChunk extends Document {
  cycleId: string;
  sourceType: RagSourceType;
  sourceId: string;
  accessLevel: RagAccessLevel;
  chunkText: string;
  metadata: Record<string, any>;
  embedding: number[];
  embeddingModel: string;
  embeddingDimensions: number;
  isStale: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const RagChunkSchema = new Schema<IRagChunk>(
  {
    cycleId: {
      type: String,
      required: [true, "cycleId is required for RAG chunk temporal scoping"],
      trim: true,
      index: true,
    },
    sourceType: {
      type: String,
      required: [true, "sourceType is required"],
      enum: [
        "STUDENT",
        "FACULTY",
        "FINANCE",
        "PUBLICATION",
        "PATENT",
        "PROJECT",
        "GRADUATION_OUTCOME",
        "PLACEMENT",
        "OUTREACH",
        "PERCEPTION",
        "METRIC_RESULT",
        "INTAKE",
        "DEPARTMENT_CONFIG",
        "DOCUMENT",
        "OTHER",
      ],
      index: true,
    },
    sourceId: {
      type: String,
      required: [true, "sourceId is required to trace chunk to originating entity"],
      trim: true,
      index: true,
    },
    accessLevel: {
      type: String,
      enum: ["ALL_ROLES", "FACULTY_AND_ABOVE", "ADMIN_ONLY", "PUBLIC", "INTERNAL", "RESTRICTED"],
      default: "ALL_ROLES",
      index: true,
    },
    chunkText: {
      type: String,
      required: [true, "chunkText content is required"],
      trim: true,
    },
    metadata: {
      type: Schema.Types.Mixed,
      default: {},
    },
    embedding: {
      type: [Number],
      default: [],
    },
    embeddingModel: {
      type: String,
      required: [true, "embeddingModel name is required"],
      trim: true,
      default: "text-embedding-004",
    },
    embeddingDimensions: {
      type: Number,
      required: [true, "embeddingDimensions count is required"],
      default: 768,
    },
    isStale: {
      type: Boolean,
      default: false,
      index: true,
    },
  },
  {
    timestamps: true,
    collection: "rag_chunks",
  }
);

// Standard compound indexes for scoped query filtering (No vector search index created here)
RagChunkSchema.index({ cycleId: 1, accessLevel: 1, isStale: 1 });
RagChunkSchema.index({ sourceType: 1, sourceId: 1 });

export const RagChunk: Model<IRagChunk> =
  mongoose.models.RagChunk || mongoose.model<IRagChunk>("RagChunk", RagChunkSchema);
