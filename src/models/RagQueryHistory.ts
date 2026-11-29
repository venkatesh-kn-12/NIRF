import mongoose, { Schema, Document, Model } from "mongoose";

export interface IRagCitation {
  sourceType: string;
  sourceId: string;
  title?: string;
  score?: number;
}

export interface IRagQueryHistory extends Document {
  userId: string;
  userEmail: string;
  userRole: string;
  cycleId: string;
  question: string;
  answer: string;
  citations: IRagCitation[];
  retrievedSourceIds: string[];
  limitations?: string;
  createdAt: Date;
}

const RagQueryHistorySchema = new Schema<IRagQueryHistory>(
  {
    userId: {
      type: String,
      required: true,
      index: true,
    },
    userEmail: {
      type: String,
      required: true,
    },
    userRole: {
      type: String,
      required: true,
    },
    cycleId: {
      type: String,
      required: true,
      index: true,
    },
    question: {
      type: String,
      required: true,
      trim: true,
    },
    answer: {
      type: String,
      required: true,
    },
    citations: [
      {
        sourceType: String,
        sourceId: String,
        title: String,
        score: Number,
      },
    ],
    retrievedSourceIds: {
      type: [String],
      default: [],
    },
    limitations: {
      type: String,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: "rag_query_histories",
  }
);

RagQueryHistorySchema.index({ userId: 1, createdAt: -1 });

export const RagQueryHistory: Model<IRagQueryHistory> =
  mongoose.models.RagQueryHistory ||
  mongoose.model<IRagQueryHistory>("RagQueryHistory", RagQueryHistorySchema);
