import mongoose, { Schema, Document, Model, Types } from "mongoose";

export interface IScopusStaging extends Document {
  eid: string;
  doi?: string;
  title: string;
  year: number | null;
  doctype: string;
  sourceTitle: string;
  issn?: string;
  citedByCount: number | null;
  snapshotDate: Date;
  query: string;
  authMode: "INSTTOKEN" | "IP_OR_APIKEY" | "SYNTHETIC";
  source: "SCOPUS" | "SYNTHETIC";
  cycleId: string;
  department: string;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  approvedBy?: Types.ObjectId | null;
  approvedAt?: Date | null;
  uploadedBy?: Types.ObjectId | null;
  createdAt: Date;
  updatedAt: Date;
}

const ScopusStagingSchema = new Schema<IScopusStaging>(
  {
    eid: { type: String, required: true, trim: true },
    doi: { type: String, trim: true },
    title: { type: String, required: true, trim: true },
    year: { type: Number, default: null },
    doctype: { type: String, default: "UNKNOWN" },
    sourceTitle: { type: String, default: "" },
    issn: { type: String, trim: true },
    citedByCount: { type: Number, default: null },
    snapshotDate: { type: Date, required: true, default: Date.now },
    query: { type: String, required: true },
    authMode: {
      type: String,
      enum: ["INSTTOKEN", "IP_OR_APIKEY", "SYNTHETIC"],
      required: true,
    },
    source: {
      type: String,
      enum: ["SCOPUS", "SYNTHETIC"],
      default: "SCOPUS",
    },
    cycleId: { type: String, required: true, index: true },
    department: { type: String, required: true, default: "MCA" },
    approvalStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
      index: true,
    },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
  },
  { timestamps: true }
);

ScopusStagingSchema.index({ eid: 1, cycleId: 1 }, { unique: true });

export const ScopusStaging: Model<IScopusStaging> =
  mongoose.models.ScopusStaging ||
  mongoose.model<IScopusStaging>("ScopusStaging", ScopusStagingSchema);
