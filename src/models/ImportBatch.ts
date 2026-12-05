import mongoose, { Schema, Document, Model, Types } from "mongoose";

export interface IImportBatch extends Document {
  sourceType: "NIRF_DCS_PDF" | "EVIDENCE_UPLOAD" | "CSV_IMPORT";
  fileHash: string;
  fileName: string;
  cycleId: string;
  department: string;
  uploadedBy: Types.ObjectId;
  status: "STAGED" | "PROCESSING" | "COMPLETED" | "FAILED";
  recordsCreated: number;
  recordsUpdated: number;
  notes?: string;
  createdAt: Date;
  updatedAt: Date;
}

const ImportBatchSchema = new Schema<IImportBatch>(
  {
    sourceType: {
      type: String,
      enum: ["NIRF_DCS_PDF", "EVIDENCE_UPLOAD", "CSV_IMPORT"],
      required: true,
    },
    fileHash: { type: String, required: true, index: true },
    fileName: { type: String, required: true },
    cycleId: { type: String, required: true, index: true },
    department: { type: String, required: true, default: "MCA" },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    status: {
      type: String,
      enum: ["STAGED", "PROCESSING", "COMPLETED", "FAILED"],
      default: "STAGED",
    },
    recordsCreated: { type: Number, default: 0 },
    recordsUpdated: { type: Number, default: 0 },
    notes: { type: String },
  },
  { timestamps: true }
);

ImportBatchSchema.index({ fileHash: 1, cycleId: 1, sourceType: 1 }, { unique: true });

export const ImportBatch: Model<IImportBatch> =
  mongoose.models.ImportBatch ||
  mongoose.model<IImportBatch>("ImportBatch", ImportBatchSchema);
