import mongoose, { Schema, Document, Model, Types } from "mongoose";

export interface IDcsSectionState {
  key: string;
  title: string;
  value: Record<string, unknown>;
  sourcePages: number[];
  rawText: string;
  extractedBy: "RULES" | "LLM";
  llmProviderUsed?: "GEMINI" | "OPENAI_COMPAT_FALLBACK";
  validationFlags: Array<{
    code: string;
    severity: "ERROR" | "WARNING";
    message: string;
    field?: string;
  }>;
  failedRules: boolean;
  approvalStatus: "PENDING" | "APPROVED" | "REJECTED";
  approvedBy?: Types.ObjectId | null;
  approvedAt?: Date | null;
  rejectionReason?: string;
}

export interface IDcsSubmission extends Document {
  fileHash: string;
  fileName: string;
  department: string;
  instituteName: string;
  irId: string;
  category: string;
  nirfYear: number | null;
  cycleId: string;
  academicYear: string;
  pageCount: number;
  scannedPages: number[];
  sections: IDcsSectionState[];
  validationFlags: Array<{
    code: string;
    severity: "ERROR" | "WARNING";
    message: string;
    field?: string;
  }>;
  missingDataReport: Array<{
    field: string;
    status: "MISSING_REQUIRED" | "NOT_IN_DCS_BY_DESIGN";
    reason: string;
  }>;
  mappingGaps: Array<{
    dcsSection: string;
    dcsField: string;
    targetModel: string;
    status: "MAPPED" | "AGGREGATE_STORED_IN_DCS" | "UNMAPPED_GAP";
    notes: string;
  }>;
  status: "STAGED" | "PARTIALLY_APPROVED" | "APPROVED" | "REJECTED";
  importBatchId?: Types.ObjectId | null;
  uploadedBy: Types.ObjectId;
  reviewedBy?: Types.ObjectId | null;
  reviewedAt?: Date | null;
  adminNotification?: {
    message: string;
    createdAt: Date;
    acknowledged: boolean;
  };
  createdAt: Date;
  updatedAt: Date;
}

const DcsSectionStateSchema = new Schema<IDcsSectionState>(
  {
    key: { type: String, required: true },
    title: { type: String, required: true },
    value: { type: Schema.Types.Mixed, required: true },
    sourcePages: [{ type: Number }],
    rawText: { type: String, default: "" },
    extractedBy: { type: String, enum: ["RULES", "LLM"], default: "RULES" },
    llmProviderUsed: { type: String, enum: ["GEMINI", "OPENAI_COMPAT_FALLBACK"] },
    validationFlags: [
      {
        code: { type: String, required: true },
        severity: { type: String, enum: ["ERROR", "WARNING"], required: true },
        message: { type: String, required: true },
        field: { type: String },
      },
    ],
    failedRules: { type: Boolean, default: false },
    approvalStatus: {
      type: String,
      enum: ["PENDING", "APPROVED", "REJECTED"],
      default: "PENDING",
    },
    approvedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    approvedAt: { type: Date, default: null },
    rejectionReason: { type: String },
  },
  { _id: false }
);

const DcsSubmissionSchema = new Schema<IDcsSubmission>(
  {
    fileHash: { type: String, required: true },
    fileName: { type: String, required: true },
    department: { type: String, required: true, default: "MCA" },
    instituteName: { type: String, required: true },
    irId: { type: String, required: true },
    category: { type: String, required: true, default: "ENGINEERING" },
    nirfYear: { type: Number, default: null },
    cycleId: { type: String, required: true, index: true },
    academicYear: { type: String, required: true },
    pageCount: { type: Number, default: 0 },
    scannedPages: [{ type: Number }],
    sections: { type: [DcsSectionStateSchema], default: [] },
    validationFlags: [
      {
        code: { type: String, required: true },
        severity: { type: String, enum: ["ERROR", "WARNING"], required: true },
        message: { type: String, required: true },
        field: { type: String },
      },
    ],
    missingDataReport: [
      {
        field: { type: String, required: true },
        status: {
          type: String,
          enum: ["MISSING_REQUIRED", "NOT_IN_DCS_BY_DESIGN"],
          required: true,
        },
        reason: { type: String, required: true },
      },
    ],
    mappingGaps: [
      {
        dcsSection: { type: String, required: true },
        dcsField: { type: String, required: true },
        targetModel: { type: String, required: true },
        status: {
          type: String,
          enum: ["MAPPED", "AGGREGATE_STORED_IN_DCS", "UNMAPPED_GAP"],
          required: true,
        },
        notes: { type: String, required: true },
      },
    ],
    status: {
      type: String,
      enum: ["STAGED", "PARTIALLY_APPROVED", "APPROVED", "REJECTED"],
      default: "STAGED",
    },
    importBatchId: { type: Schema.Types.ObjectId, ref: "ImportBatch", default: null },
    uploadedBy: { type: Schema.Types.ObjectId, ref: "User", required: true },
    reviewedBy: { type: Schema.Types.ObjectId, ref: "User", default: null },
    reviewedAt: { type: Date, default: null },
    adminNotification: {
      message: { type: String },
      createdAt: { type: Date },
      acknowledged: { type: Boolean, default: false },
    },
  },
  { timestamps: true }
);

DcsSubmissionSchema.index({ fileHash: 1, cycleId: 1 }, { unique: true });

export const DcsSubmission: Model<IDcsSubmission> =
  mongoose.models.DcsSubmission ||
  mongoose.model<IDcsSubmission>("DcsSubmission", DcsSubmissionSchema);
