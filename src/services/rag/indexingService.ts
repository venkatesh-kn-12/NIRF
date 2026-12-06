import { connectDB } from "@/lib/db";
import { RagChunk, IRagChunk, RagSourceType, RagAccessLevel } from "@/models/RagChunk";
import { generateEmbedding, EmbeddingError } from "@/services/rag/embeddingService";
import { MetricResult } from "@/models/MetricResult";
import { Publication } from "@/models/Publication";
import { Patent } from "@/models/Patent";
import { ProjectConsultancy } from "@/models/ProjectConsultancy";
import { FinanceRecord } from "@/models/FinanceRecord";
import { GraduationOutcome } from "@/models/GraduationOutcome";
import { PlacementRecord } from "@/models/PlacementRecord";
import { SanctionedIntake } from "@/models/SanctionedIntake";
import { Faculty } from "@/models/Faculty";
import { DepartmentConfig } from "@/models/DepartmentConfig";
import { DcsSubmission } from "@/models/DcsSubmission";
import { NIRF_CYCLES, getRPReportingWindow, getScoreYearConfig } from "@/lib/reportingWindow";

export interface IndexChunkDraft {
  cycleId: string;
  sourceType: RagSourceType;
  sourceId: string;
  accessLevel: RagAccessLevel;
  chunkText: string;
  metadata: Record<string, any>;
}

/**
 * Marks existing chunks matching a source or cycle as stale.
 */
export async function markChunksStale(
  filter: { cycleId?: string; sourceType?: RagSourceType; sourceId?: string }
): Promise<number> {
  await connectDB();
  const query: Record<string, any> = { isStale: false };
  if (filter.cycleId) query.cycleId = filter.cycleId;
  if (filter.sourceType) query.sourceType = filter.sourceType;
  if (filter.sourceId) query.sourceId = filter.sourceId;

  const result = await RagChunk.updateMany(query, { isStale: true });
  return result.modifiedCount;
}

/**
 * Embeds and writes a list of draft chunks to the rag_chunks collection.
 */
export async function saveChunks(drafts: IndexChunkDraft[]): Promise<number> {
  if (!drafts.length) return 0;
  await connectDB();

  let insertedCount = 0;
  for (const draft of drafts) {
    try {
      const { embedding, dimensions, model } = await generateEmbedding(draft.chunkText, {
        taskType: "RETRIEVAL_DOCUMENT",
      });

      // Mark any identical source chunk as stale first
      await RagChunk.updateMany(
        {
          cycleId: draft.cycleId,
          sourceType: draft.sourceType,
          sourceId: draft.sourceId,
          accessLevel: draft.accessLevel,
          isStale: false,
        },
        { isStale: true }
      );

      await RagChunk.create({
        cycleId: draft.cycleId,
        sourceType: draft.sourceType,
        sourceId: draft.sourceId,
        accessLevel: draft.accessLevel,
        chunkText: draft.chunkText,
        metadata: draft.metadata,
        embedding,
        embeddingModel: model,
        embeddingDimensions: dimensions,
        isStale: false,
      });

      insertedCount++;
    } catch (err: any) {
      console.warn(`[RAG Indexing] Failed to embed draft ${draft.sourceId}:`, err.message);
    }
  }

  return insertedCount;
}

/**
 * Builds all draft chunks for a given cycle.
 */
export async function buildDraftsForCycle(cycleId: string): Promise<IndexChunkDraft[]> {
  await connectDB();
  const drafts: IndexChunkDraft[] = [];

  const cycleDef = NIRF_CYCLES.find((c) => c.id === cycleId) || NIRF_CYCLES[2]; // Default to Cycle 3
  const academicYear = cycleDef.academicYear;
  const scoreConfig = getScoreYearConfig(cycleDef.nirfYear, cycleDef.policy, academicYear);
  const rpWindow = getRPReportingWindow(academicYear);

  // 1. METRIC SNAPSHOTS & EXPLANATIONS
  const metrics = await MetricResult.find({
    academicYear,
    isLatest: true,
  });

  for (const m of metrics) {
    // Summary Chunk (ALL_ROLES)
    drafts.push({
      cycleId,
      sourceType: "METRIC_RESULT",
      sourceId: `metric-${m.metricCode}-${academicYear}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Department of MCA NIRF Metric: ${m.name} (${m.metricCode}), Parameter: ${m.parameter}. Academic Year: ${m.academicYear}. Score: ${m.result?.weightedScore ?? 0} out of ${m.result?.maxMarks ?? 0} marks (Status: ${m.status}). Normalized Score: ${m.result?.normalisedScore ?? "N/A"}.`,
      metadata: {
        title: `${m.name} (${m.metricCode})`,
        metricCode: m.metricCode,
        parameter: m.parameter,
        academicYear: m.academicYear,
        score: m.result?.weightedScore,
        maxMarks: m.result?.maxMarks,
      },
    });

    // Trace & Formula Chunk (FACULTY_AND_ABOVE)
    if (m.result?.trace) {
      const stepLines = (m.result.trace.steps || [])
        .map((s) => `${s.step}: ${s.expression} = ${s.value}`)
        .join("; ");
      drafts.push({
        cycleId,
        sourceType: "METRIC_RESULT",
        sourceId: `metric-trace-${m.metricCode}-${academicYear}`,
        accessLevel: "FACULTY_AND_ABOVE",
        chunkText: `Calculation Formula and Trace for ${m.name} (${m.metricCode}): Formula: ${m.result.trace.formula}. Steps: ${stepLines}. Notes: ${m.result.trace.notes || "None"}.`,
        metadata: {
          title: `${m.metricCode} Calculation Trace`,
          metricCode: m.metricCode,
          parameter: m.parameter,
          academicYear: m.academicYear,
        },
      });
    }
  }

  // 2. RESEARCH PUBLICATIONS
  const pubs = await Publication.find({
    publicationYear: { $in: rpWindow.calendarYears },
  });

  for (const p of pubs) {
    const authorNames = (p.authors || []).join(", ");
    const quartileStr = p.quartiles && p.quartiles.length > 0 ? p.quartiles[0].quartile : "N/A";
    drafts.push({
      cycleId,
      sourceType: "PUBLICATION",
      sourceId: `pub-${p._id}`,
      accessLevel: "FACULTY_AND_ABOVE",
      chunkText: `Research Publication: "${p.title}". Published in ${p.publicationYear} (${p.journalOrConference || "Journal"}). Authors: ${authorNames || "MCA Faculty"}. Quartile: ${quartileStr}. Citations: ${p.citationCount ?? 0}. Indexing: ${p.indexing || "Indexed"}.`,
      metadata: {
        title: p.title,
        year: p.publicationYear,
        citations: p.citationCount,
        quartile: quartileStr,
      },
    });
  }

  // 3. PATENTS & IPR
  const patents = await Patent.find({
    $or: [
      { publicationDate: { $gte: rpWindow.startDate, $lte: rpWindow.endDate } },
      { grantDate: { $gte: rpWindow.startDate, $lte: rpWindow.endDate } },
    ],
  });

  for (const pt of patents) {
    const pubYr = pt.publicationDate ? pt.publicationDate.getFullYear() : "N/A";
    const grantYr = pt.grantDate ? pt.grantDate.getFullYear() : "N/A";
    const status = pt.patentStatus || pt.legalStatus;
    drafts.push({
      cycleId,
      sourceType: "PATENT",
      sourceId: `patent-${pt._id}`,
      accessLevel: "FACULTY_AND_ABOVE",
      chunkText: `Patent: "${pt.title}". Status: ${status} (Publication Year: ${pubYr}, Grant Year: ${grantYr}). Inventors: ${(pt.inventors || []).join(", ")}. Office: ${pt.patentOffice || "Indian Patent Office"}.`,
      metadata: {
        title: pt.title,
        status,
        publicationYear: pubYr,
        grantYear: grantYr,
      },
    });
  }

  // 4. PROJECTS & CONSULTANCY
  const projects = await ProjectConsultancy.find();

  for (const pr of projects) {
    const matchingReceipts = (pr.receipts || []).filter((r: any) =>
      rpWindow.financialYears.includes(r.financialYear)
    );
    const amount =
      matchingReceipts.reduce((sum: number, r: any) => sum + (r.amount || 0), 0) ||
      pr.receivedAmount ||
      0;
    const typeLabel = pr.type === "CONSULTANCY" ? "Consultancy Project" : "Sponsored Research Project";
    drafts.push({
      cycleId,
      sourceType: "PROJECT",
      sourceId: `project-${pr._id}`,
      accessLevel: "FACULTY_AND_ABOVE",
      chunkText: `${typeLabel}: "${pr.title}". Funding Agency: ${pr.fundingAgencyOrClient}. Amount Received: ₹${amount.toLocaleString("en-IN")}. Principal Investigator: ${pr.principalInvestigator || "Department Faculty"}.`,
      metadata: {
        title: pr.title,
        type: pr.type,
        agency: pr.fundingAgencyOrClient,
        amount,
      },
    });
  }

  // 5. FINANCE SUMMARIES (NO VENDOR OR VOUCHER SECRETS)
  const financeRecords = await FinanceRecord.find({
    financialYear: { $in: rpWindow.financialYears },
    isExcluded: false,
  });

  // Group finance by financial year
  const financeByYear = new Map<string, { opTotal: number; capTotal: number; heads: Record<string, number> }>();
  for (const f of financeRecords) {
    const fy = f.financialYear;
    if (!financeByYear.has(fy)) {
      financeByYear.set(fy, { opTotal: 0, capTotal: 0, heads: {} });
    }
    const entry = financeByYear.get(fy)!;
    const amt = f.amountInINR || f.amount || 0;
    if (f.expenditureType === "OPERATIONAL") {
      entry.opTotal += amt;
    } else {
      entry.capTotal += amt;
    }
    const head = f.category || f.expenditureHead || "General";
    entry.heads[head] = (entry.heads[head] || 0) + amt;
  }

  for (const [fy, totals] of financeByYear.entries()) {
    // High-level Summary (ALL_ROLES)
    drafts.push({
      cycleId,
      sourceType: "FINANCE",
      sourceId: `finance-summary-${fy}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Financial Expenditure Summary for FY ${fy}: Total Operational Expenditure (Maintenance, Salaries, Consumables): ₹${totals.opTotal.toLocaleString("en-IN")}. Total Capital Expenditure (Equipment, Hardware, Library): ₹${totals.capTotal.toLocaleString("en-IN")}. Total Utilised: ₹${(totals.opTotal + totals.capTotal).toLocaleString("en-IN")}.`,
      metadata: {
        title: `Financial Summary FY ${fy}`,
        financialYear: fy,
        operationalTotal: totals.opTotal,
        capitalTotal: totals.capTotal,
      },
    });

    // Breakdown Chunk (ADMIN_ONLY, omitting voucher/vendor numbers)
    const breakdown = Object.entries(totals.heads)
      .map(([head, val]) => `${head}: ₹${val.toLocaleString("en-IN")}`)
      .join(", ");
    drafts.push({
      cycleId,
      sourceType: "FINANCE",
      sourceId: `finance-detail-${fy}`,
      accessLevel: "ADMIN_ONLY",
      chunkText: `Detailed Financial Heads Breakdown for FY ${fy}: ${breakdown}. Total Operational: ₹${totals.opTotal.toLocaleString("en-IN")}, Total Capital: ₹${totals.capTotal.toLocaleString("en-IN")}.`,
      metadata: {
        title: `Finance Heads Breakdown FY ${fy}`,
        financialYear: fy,
      },
    });
  }

  // 6. GRADUATION & PLACEMENT SUMMARIES (NO STUDENT CONTACT/EMAIL)
  const outcomes = await GraduationOutcome.find();
  for (const o of outcomes) {
    drafts.push({
      cycleId,
      sourceType: "GRADUATION_OUTCOME",
      sourceId: `go-${o._id}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Graduation Outcomes for MCA Batch ${o.batch}: Eligible Graduates: ${o.eligibleGraduates}, Graduated in Stipulated Time: ${o.graduatesInStipulatedTime}, Examination Pass Count: ${o.examinationPassCount}, Higher Studies: ${o.higherStudiesCount}, Ph.D Completions: ${o.phdCompletionCount}.`,
      metadata: {
        title: `Graduation Outcomes Batch ${o.batch}`,
        batch: o.batch,
        stipulatedCount: o.graduatesInStipulatedTime,
      },
    });
  }

  const placements = await PlacementRecord.find();
  if (placements.length > 0) {
    const totalPlaced = placements.filter((p) => p.joiningStatus === "JOINED" || p.ctc > 0).length;
    const ctcs = placements.map((p) => p.ctc).filter((c) => c > 0).sort((a, b) => a - b);
    const medianCtc = ctcs.length ? ctcs[Math.floor(ctcs.length / 2)] : 0;
    const maxCtc = ctcs.length ? ctcs[ctcs.length - 1] : 0;
    const employers = Array.from(new Set(placements.map((p) => p.employer))).slice(0, 15);

    drafts.push({
      cycleId,
      sourceType: "PLACEMENT",
      sourceId: `placement-summary-${cycleId}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Placement Overview for MCA Department: Total Recorded Placements: ${totalPlaced} students. Median Package (CTC): ₹${medianCtc.toLocaleString("en-IN")}. Highest Package: ₹${maxCtc.toLocaleString("en-IN")}. Key Recruiting Companies: ${employers.join(", ")}.`,
      metadata: {
        title: "Department Placement Overview",
        medianCtc,
        maxCtc,
        totalPlaced,
      },
    });
  }

  // 7. OUTREACH & PERCEPTION (OI/PR, PCS CHECKLIST)
  const deptConfig = await DepartmentConfig.findOne({ department: "MCA" });
  if (deptConfig) {
    const fc = deptConfig.facilityChecklist;
    drafts.push({
      cycleId,
      sourceType: "OUTREACH",
      sourceId: `dept-outreach-${cycleId}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Facilities & Accessibility (PCS) for MCA Department at ${deptConfig.institutionName}: Ramps & Walkways: ${fc?.ramps_walkways ? "Available" : "Not Reported"}; Lifts & Elevators: ${fc?.lifts_elevators ? "Available" : "Not Reported"}; Accessible Toilets: ${fc?.accessible_toilets ? "Available" : "Not Reported"}; Assistive Tech Labs: ${fc?.assistive_tech_labs ? "Available" : "Not Reported"}; Directional Signage: ${fc?.directional_signage ? "Available" : "Not Reported"}. Programme: ${deptConfig.programmeName}, Home State: ${deptConfig.homeState}.`,
      metadata: {
        title: "Department Facilities & Accessibility (PCS)",
        institution: deptConfig.institutionName,
      },
    });
  }

  // 8. SANCTIONED INTAKE & FACULTY AGGREGATES
  const intakes = await SanctionedIntake.find();
  for (const i of intakes) {
    drafts.push({
      cycleId,
      sourceType: "INTAKE",
      sourceId: `intake-${i._id}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Sanctioned Intake for MCA Programme: Academic Year ${i.effectiveAcademicYear || i.cohortYear}: Approved Intake Capacity = ${i.approvedIntake} seats (Programme: ${i.programme || "MCA"}).`,
      metadata: {
        title: `Sanctioned Intake ${i.effectiveAcademicYear || i.cohortYear}`,
        academicYear: i.effectiveAcademicYear || i.cohortYear,
        intake: i.approvedIntake,
      },
    });
  }

  const faculties = await Faculty.find();
  if (faculties.length > 0) {
    const phdCount = faculties.filter((f) => f.phdStatus === "AWARDED" || f.highestQualification?.toUpperCase().includes("PHD")).length;
    const femaleCount = faculties.filter((f) => f.gender === "FEMALE").length;
    const maleCount = faculties.filter((f) => f.gender === "MALE").length;

    drafts.push({
      cycleId,
      sourceType: "FACULTY",
      sourceId: `faculty-aggregate-${cycleId}`,
      accessLevel: "ALL_ROLES",
      chunkText: `Faculty Aggregate for Department of MCA: Total Faculty: ${faculties.length}. Faculty with Ph.D.: ${phdCount}. Female Faculty: ${femaleCount}. Male Faculty: ${maleCount}.`,
      metadata: {
        title: "MCA Faculty Aggregate",
        totalFaculty: faculties.length,
        phdCount,
        femaleCount,
      },
    });

    // Faculty individual summaries (FACULTY_AND_ABOVE; capped to avoid embedding rate limits on large institute DCS imports)
    if (faculties.length <= 30) {
      for (const f of faculties) {
        const isPhd = f.phdStatus === "AWARDED" || f.highestQualification?.toUpperCase().includes("PHD");
        const spec = (f.researchDomains || []).join(", ") || "Computer Science / Applications";
        drafts.push({
          cycleId,
          sourceType: "FACULTY",
          sourceId: `faculty-${f._id}`,
          accessLevel: "FACULTY_AND_ABOVE",
          chunkText: `Faculty Profile: ${f.name}, Designation: ${f.designation}, Highest Qualification: ${f.highestQualification} (Ph.D: ${isPhd ? "Yes" : "No"}), Department: MCA. Research Domains: ${spec}.`,
          metadata: {
            title: `Faculty Profile: ${f.name}`,
            name: f.name,
            designation: f.designation,
            isPhd,
          },
        });
      }
    }
  }

  // 9. STATIC NIRF METHODOLOGY CHUNKS (version & source cited)
  drafts.push({
    cycleId,
    sourceType: "DOCUMENT",
    sourceId: `methodology-weights-${cycleId}`,
    accessLevel: "ALL_ROLES",
    chunkText: `NIRF India Rankings 2025 Engineering Methodology (Version: NIRF_ENGINEERING_2025, Source: NIRF Engineering Methodology PDF): Five ranking parameters and weights: 1. Teaching, Learning & Resources (TLR): 100 marks, weight 0.30 (SS 20, FSR 30, FQE 20, FRU 30); 2. Research and Professional Practice (RP): 100 marks, weight 0.30 (PU 35, QP 40, IPR 15, FPPP 10); 3. Graduation Outcomes (GO): 100 marks, weight 0.20 (GPH 40, GUE 15, GMS 25, GPHD 20); 4. Outreach and Inclusivity (OI): 100 marks, weight 0.10 (RD 30, WD 30, ESCS 20, PCS 20); 5. Perception (PR): 100 marks, weight 0.10. Overall Score = 0.30*TLR + 0.30*RP + 0.20*GO + 0.10*OI + 0.10*PR.`,
    metadata: {
      title: "NIRF Engineering 2025 Parameters & Weights",
      version: "NIRF_ENGINEERING_2025",
      source: "NIRF Engineering Methodology PDF",
    },
  });

  drafts.push({
    cycleId,
    sourceType: "DOCUMENT",
    sourceId: `methodology-dcs-scope-${cycleId}`,
    accessLevel: "ALL_ROLES",
    chunkText: `NIRF Methodology & DCS Scope (Version: NIRF_ENGINEERING_2025, Source: NIRF Engineering Methodology PDF): Publications (PU, 35 marks), Quality of Publications / Citations (QP, 40 marks), and Peer & Employer Perception (PR, 100 marks) are NOT part of the NIRF DCS PDF — they are sourced from third-party databases (Scopus/Web of Science) and official NIRF surveys. Without those third-party inputs and official NIRF scoring functions f(x), an exact official NIRF overall score or official NIRF rank cannot be computed or determined from DCS data alone.`,
    metadata: {
      title: "NIRF DCS Scope & Missing External Inputs",
      version: "NIRF_ENGINEERING_2025",
      source: "NIRF Engineering Methodology PDF",
    },
  });

  // 10. APPROVED DCS SUBMISSION SECTIONS (institution-mode aggregates with access levels)
  const approvedDcs = await DcsSubmission.findOne({ cycleId, status: "APPROVED" }).sort({ createdAt: -1 }).lean();
  if (approvedDcs && Array.isArray(approvedDcs.sections)) {
    const publicSections = new Set(["studentStrength", "placementHigherStudies", "patents", "sanctionedIntake", "phdDetails", "pcsFacilities"]);
    for (const sec of approvedDcs.sections) {
      if (sec.approvalStatus !== "APPROVED") continue;
      const accessLevel: RagAccessLevel = publicSections.has(sec.key) ? "ALL_ROLES" : "FACULTY_AND_ABOVE";
      let summaryText = "";
      const v = (sec.value || {}) as Record<string, any>;

      if (sec.key === "studentStrength") {
        summaryText = `Approved DCS Student Strength for ${approvedDcs.instituteName} (${approvedDcs.irId}, ${cycleId}): Total Enrolled Students = ${v.total} (Male: ${v.male}, Female: ${v.female}, Women %: ${v.total ? ((v.female / v.total) * 100).toFixed(2) : 0}%). Domicile: Within State = ${v.withinState}, Outside State = ${v.outsideState}, Outside Country = ${v.outsideCountry}. Economically Backward = ${v.economicallyBackward}, Socially Challenged = ${v.sociallyChallenged}. Fee reimbursement (Gov/Inst/Private/None): ${v.feeGov}/${v.feeInst}/${v.feePrivate}/${v.feeNotReceiving}.`;
      } else if (sec.key === "placementHigherStudies") {
        const rows = Object.entries((v.byYear || {}) as Record<string, any>);
        const totGrad = rows.reduce((s, [, r]) => s + Number(r.graduating || 0), 0);
        const totPlaced = rows.reduce((s, [, r]) => s + Number(r.placed || 0), 0);
        const totHs = rows.reduce((s, [, r]) => s + Number(r.higherStudies || 0), 0);
        const pctPlaced = totGrad > 0 ? ((totPlaced / totGrad) * 100).toFixed(2) : "0.00";
        const pctHs = totGrad > 0 ? ((totHs / totGrad) * 100).toFixed(2) : "0.00";
        summaryText = `Approved DCS Placement & Higher Studies for ${approvedDcs.instituteName} (${cycleId}): 3-Year Total Graduating = ${totGrad}, Total Placed = ${totPlaced} (${pctPlaced}%), Higher Studies = ${totHs} (${pctHs}%). Per-year: ${rows.map(([yr, r]) => `${yr}: grad=${r.graduating}, placed=${r.placed}, medianSalary=₹${r.medianSalary}, hs=${r.higherStudies}`).join("; ")}.`;
      } else if (sec.key === "patents") {
        const pub = Object.entries((v.published || {}) as Record<string, number>);
        const gr = Object.entries((v.granted || {}) as Record<string, number>);
        const pubSum = pub.reduce((s, [, n]) => s + Number(n || 0), 0);
        const grSum = gr.reduce((s, [, n]) => s + Number(n || 0), 0);
        summaryText = `Approved DCS Patents (IPR) for ${approvedDcs.instituteName} (${cycleId}): Total Patents Published (3Y) = ${pubSum} (${pub.map(([y, n]) => `${y}:${n}`).join(", ")}). Total Patents Granted (3Y) = ${grSum} (${gr.map(([y, n]) => `${y}:${n}`).join(", ")}).`;
      } else if (sec.key === "capitalExpenditure" || sec.key === "operationalExpenditure") {
        const totals = Object.entries((v.totalsByYear || {}) as Record<string, number>);
        const sum3 = totals.reduce((s, [, n]) => s + Number(n || 0), 0);
        const avg3 = totals.length > 0 ? Math.round(sum3 / totals.length) : 0;
        summaryText = `Approved DCS ${sec.title} for ${approvedDcs.instituteName} (${cycleId}): 3-Year Total = ₹${sum3.toLocaleString("en-IN")}, 3-Year Average = ₹${avg3.toLocaleString("en-IN")}. Breakdown: ${totals.map(([y, n]) => `${y}=₹${Number(n).toLocaleString("en-IN")}`).join(", ")}.`;
      } else if (sec.key === "sponsoredResearch" || sec.key === "consultancy") {
        const rows = Object.entries((v.byYear || {}) as Record<string, any>);
        const totAmt = rows.reduce((s, [, r]) => s + Number(r.amountReceived || 0), 0);
        summaryText = `Approved DCS ${sec.title} for ${approvedDcs.instituteName} (${cycleId}): 3-Year Total Received = ₹${totAmt.toLocaleString("en-IN")}. Breakdown: ${rows.map(([y, r]) => `${y}: projects=${r.projects}, amount=₹${Number(r.amountReceived || 0).toLocaleString("en-IN")}`).join("; ")}.`;
      } else if (sec.key === "facultyDetails") {
        summaryText = `Approved DCS Faculty Summary for ${approvedDcs.instituteName} (${cycleId}): Total Rows = ${v.totalRows}, Regular = ${v.regularCount}, Adhoc/Visiting = ${v.adhocCount}, Regular Currently Working = ${v.regularCurrentlyWorking}, Regular Currently Working Ph.D. = ${v.regularCurrentlyWorkingPhd}.`;
      } else {
        const preview = JSON.stringify(v).slice(0, 600);
        summaryText = `Approved DCS ${sec.title} for ${approvedDcs.instituteName} (${cycleId}): ${preview}`;
      }

      drafts.push({
        cycleId,
        sourceType: "DOCUMENT",
        sourceId: `dcs-${approvedDcs._id}-${sec.key}`,
        accessLevel,
        chunkText: summaryText,
        metadata: {
          title: `DCS ${sec.title} (${approvedDcs.nirfYear})`,
          sectionKey: sec.key,
          sourcePages: sec.sourcePages,
          source: "DCS_APPROVED",
        },
      });
    }
  }

  return drafts;
}

/**
 * Indexes all permitted departmental records for a given cycle.
 */
export async function indexCycle(cycleId: string): Promise<{ indexed: number; cycleId: string }> {
  const drafts = await buildDraftsForCycle(cycleId);
  const count = await saveChunks(drafts);
  return { indexed: count, cycleId };
}

/**
 * Indexes records for all available cycles.
 */
export async function indexAll(): Promise<{ indexed: number; cycles: string[] }> {
  let total = 0;
  const cycleIds = NIRF_CYCLES.map((c) => c.id);
  for (const cId of cycleIds) {
    const { indexed } = await indexCycle(cId);
    total += indexed;
  }
  return { indexed: total, cycles: cycleIds };
}
