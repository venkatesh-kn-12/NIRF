import mongoose, { Schema, Document, Model } from "mongoose";

export interface IScopusCheckpoint extends Document {
  cycleId: string;
  afid: string;
  yearFrom: number;
  yearTo: number;
  query: string;
  nextCursor: string | null;
  fetchedCount: number;
  totalResults: number;
  status: "IN_PROGRESS" | "COMPLETED" | "PAUSED_QUOTA" | "FAILED";
  quotaRemaining: number | null;
  quotaResetAt: string | null;
  lastError?: string;
  snapshotDate: Date;
  createdAt: Date;
  updatedAt: Date;
}

const ScopusCheckpointSchema = new Schema<IScopusCheckpoint>(
  {
    cycleId: { type: String, required: true, index: true },
    afid: { type: String, required: true },
    yearFrom: { type: Number, required: true },
    yearTo: { type: Number, required: true },
    query: { type: String, required: true },
    nextCursor: { type: String, default: null },
    fetchedCount: { type: Number, default: 0 },
    totalResults: { type: Number, default: 0 },
    status: {
      type: String,
      enum: ["IN_PROGRESS", "COMPLETED", "PAUSED_QUOTA", "FAILED"],
      default: "IN_PROGRESS",
    },
    quotaRemaining: { type: Number, default: null },
    quotaResetAt: { type: String, default: null },
    lastError: { type: String },
    snapshotDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

ScopusCheckpointSchema.index({ cycleId: 1, query: 1 }, { unique: true });

export const ScopusCheckpoint: Model<IScopusCheckpoint> =
  mongoose.models.ScopusCheckpoint ||
  mongoose.model<IScopusCheckpoint>("ScopusCheckpoint", ScopusCheckpointSchema);
