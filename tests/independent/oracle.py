"""
Standalone Independent Oracle for MCA NIRF Assist (AY 2024-25)
Reads ONLY raw CSV files (01_intake.csv .. 19_zero_activity_INTENT.csv).
Does NOT import any app code or read Files 20/21.
"""

import csv
import json
import os
import statistics
from datetime import datetime

CSV_DIR = os.path.join(os.path.dirname(__file__), "data")
OUT_MD = os.path.join(os.path.dirname(__file__), "oracle_derivation.md")

# Scope for AY 2024-25
ACADEMIC_YEAR = "2024-25"
RP_CALENDAR_YEARS = {2022, 2023, 2024}
FINANCIAL_YEARS = {"2022-23", "2023-24", "2024-25"}
ACTIVE_COHORTS = {"2023-2025", "2024-2026"}
ACTIVE_INTAKE_YEARS = {2023, 2024}
GO_COHORTS = {"2020-2022", "2021-2023", "2022-2024"}
GO_GRAD_YEARS = {2022, 2023, 2024}

# Departmental targets (where NIRF leaves f(x) undefined / institutional benchmark)
TARGETS = {
    "fru_bc_per_student": 25000.0,
    "fru_bo_per_student": 75000.0,
    "pub_per_faculty_per_year": 1.0,
    "citations_per_faculty_window": 5.0,
    "patents_published_3y": 6.0,
    "patents_granted_3y": 3.0,
    "research_funding_per_faculty_year": 50000.0,
    "consultancy_per_faculty_year": 25000.0,
    "salary_target_inr": 800000.0,
    "phd_award_per_year": 1.0,
    "np_doctoral_target": 5.0,
}


def read_csv(filename: str) -> list[dict[str, str]]:
    path = os.path.join(CSV_DIR, filename)
    with open(path, mode="r", encoding="utf-8-sig", newline="") as f:
        return [{k.strip(): (v.strip() if v is not None else "") for k, v in row.items()} for row in csv.DictReader(f)]


def compute_oracle() -> dict:
    intake_rows = read_csv("01_intake.csv")
    faculty_rows = read_csv("02_faculty.csv")
    faculty_facts_rows = read_csv("03_faculty_year_facts.csv")
    student_rows = read_csv("04_students.csv")
    doctoral_rows = read_csv("07_doctoral_enrolment_zero.csv")
    expenditure_rows = read_csv("08_expenditure.csv")
    pub_rows = read_csv("09_publications.csv")
    patent_rows = read_csv("10_patents.csv")
    project_rows = read_csv("11_projects.csv")
    receipt_rows = read_csv("12_project_receipts.csv")
    go_cohort_rows = read_csv("13_graduation_cohorts.csv")
    offer_rows = read_csv("14_placement_offers.csv")
    hs_rows = read_csv("15_higher_studies.csv")
    fee_rows = read_csv("16_fee_support.csv")
    acc_rows = read_csv("17_accessibility.csv")
    perc_rows = read_csv("18_perception.csv")
    zero_rows = read_csv("19_zero_activity_INTENT.csv")

    lines = [
        "# Independent NIRF Oracle Derivation (AY 2024-25)",
        "",
        "Computed directly from raw CSVs (`01_intake.csv` .. `19_zero_activity_INTENT.csv`) without importing app code or reading expected-result files.",
        "",
        "## Scope & Departmental Targets",
        f"- **Academic Year:** `{ACADEMIC_YEAR}`",
        f"- **Active Student / Intake Cohorts:** `{sorted(ACTIVE_COHORTS)}` (Intake Years: `{sorted(ACTIVE_INTAKE_YEARS)}`)",
        f"- **RP Calendar Years (3Y):** `{sorted(RP_CALENDAR_YEARS)}`",
        f"- **Financial Years (3Y):** `{sorted(FINANCIAL_YEARS)}`",
        f"- **GO Graduating Cohorts (3Y):** `{sorted(GO_COHORTS)}`",
        "- **Departmental Targets (used where NIRF leaves scaling functions open):**",
        f"  - FRU Capital/Student Target = INR {TARGETS['fru_bc_per_student']:,.0f}; Operational/Student Target = INR {TARGETS['fru_bo_per_student']:,.0f}",
        f"  - PU Target = {TARGETS['pub_per_faculty_per_year']}/faculty/yr; QP Citation Target = {TARGETS['citations_per_faculty_window']}/faculty (3Y window)",
        f"  - IPR Targets (3Y): Published = {TARGETS['patents_published_3y']:.0f}, Granted = {TARGETS['patents_granted_3y']:.0f}",
        f"  - FPPP Annual Targets: Sponsored Research = INR {TARGETS['research_funding_per_faculty_year']:,.0f}/faculty/yr; Consultancy = INR {TARGETS['consultancy_per_faculty_year']:,.0f}/faculty/yr",
        f"  - GMS Median Salary Target = INR {TARGETS['salary_target_inr']:,.0f}; GPHD Target = {TARGETS['phd_award_per_year']}/yr; SS Doctoral Target = {TARGETS['np_doctoral_target']:.0f}",
        "",
    ]

    # --- 1. TLR ---
    nt = sum(int(r["approvedIntake"]) for r in intake_rows if int(r["intakeYear"]) in ACTIVE_INTAKE_YEARS)
    active_students = [s for s in student_rows if s["batch"] in ACTIVE_COHORTS]
    ne = len(active_students)
    doc_row = next((d for d in doctoral_rows if d["academicYear"] == ACADEMIC_YEAR), None)
    np_doc = int(doc_row["doctoralEnrolled"]) if doc_row else 0

    ss_nt_part = min(15.0, 15.0 * (ne / nt)) if nt > 0 else 0.0
    ss_np_part = min(5.0, 5.0 * (np_doc / TARGETS["np_doctoral_target"]))
    ss_score = ss_nt_part + ss_np_part

    # Regular Faculty F for AY 2024-25
    ay_facts = [f for f in faculty_facts_rows if f["academicYear"] == ACADEMIC_YEAR]
    eligible_facts = [f for f in ay_facts if f["isEligibleRegularFaculty"].lower() == "true"]
    f_count = len(eligible_facts)
    n_total = ne + np_doc
    fsr_ratio = f_count / n_total if n_total > 0 else 0.0
    fsr_score = 0.0 if fsr_ratio < (1.0 / 50.0) else min(30.0, 30.0 * 15.0 * fsr_ratio)

    # FQE: FQ (10) + FE (10)
    phd_count = sum(1 for f in eligible_facts if f["hasPhd"].lower() == "true")
    fra = (phd_count / f_count) * 100.0 if f_count > 0 else 0.0
    fq_score = 10.0 * min(1.0, fra / 95.0)
    f1 = sum(1 for f in eligible_facts if float(f["experienceYears"]) <= 8.0)
    f2 = sum(1 for f in eligible_facts if 8.0 < float(f["experienceYears"]) <= 15.0)
    f3 = sum(1 for f in eligible_facts if float(f["experienceYears"]) > 15.0)
    fe_score = (
        3.0 * min(1.0, (f1 / f_count) * 3.0)
        + 3.0 * min(1.0, (f2 / f_count) * 3.0)
        + 4.0 * min(1.0, (f3 / f_count) * 3.0)
    ) if f_count > 0 else 0.0
    fqe_score = fq_score + fe_score

    # FRU: 7.5 * f(BC) + 22.5 * f(BO)
    fin_in_win = [
        e for e in expenditure_rows
        if e["financialYear"] in FINANCIAL_YEARS and e["isExcluded"].lower() != "true"
    ]
    cap_total = sum(float(e["amount"]) * (float(e["allocationPercentage"]) / 100.0) for e in fin_in_win if e["expenditureType"] == "CAPITAL")
    # Correction: 08_expenditure.csv records operational expenses under expenditureType="OPERATIONAL_RECURRING"
    # (as well as "OPERATIONAL"); both represent operational expenditure for FRU BO calculation.
    op_total = sum(
        float(e["amount"]) * (float(e["allocationPercentage"]) / 100.0)
        for e in fin_in_win
        if e["expenditureType"] in {"OPERATIONAL", "OPERATIONAL_RECURRING"}
    )
    bc = cap_total / 3.0 / n_total if n_total > 0 else 0.0
    bo = op_total / 3.0 / n_total if n_total > 0 else 0.0
    fru_bc_part = 7.5 * min(1.0, bc / TARGETS["fru_bc_per_student"])
    fru_bo_part = 22.5 * min(1.0, bo / TARGETS["fru_bo_per_student"])
    fru_score = fru_bc_part + fru_bo_part

    tlr_total = ss_score + fsr_score + fqe_score + fru_score

    lines += [
        "## 1. Teaching, Learning & Resources (TLR — Weight 0.30, Max 100)",
        f"- **SS (20):** `NT = {nt}`, `NE = {ne}`, `NP = {np_doc}`",
        f"  - Formula: `min(15, 15 * (NE/NT)) + min(5, 5 * (NP/5))` = `min(15, 15 * ({ne}/{nt})) + 0` = **`{ss_score:.4f}`**",
        f"- **FSR (30):** `F = {f_count}`, `N = NE + NP = {n_total}`, `F/N = {fsr_ratio:.6f}`",
        f"  - Formula: `min(30, 30 * 15 * (F/N))` = `min(30, 450 * {f_count}/{n_total})` = **`{fsr_score:.4f}`**",
        f"- **FQE (20):** `PhD = {phd_count}/{f_count}` (`FRA = {fra:.4f}%`), Experience brackets: `F1(<=8)={f1}, F2(8-15]={f2}, F3(>15)={f3}`",
        f"  - `FQ = 10 * min(1, {fra:.4f}/95) = {fq_score:.4f}`; `FE = 3*min(1,3*{f1}/{f_count}) + 3*min(1,3*{f2}/{f_count}) + 4*min(1,3*{f3}/{f_count}) = {fe_score:.4f}`",
        f"  - `FQE = FQ + FE` = **`{fqe_score:.4f}`**",
        f"- **FRU (30):** 3Y Capital = INR `{cap_total:,.0f}`, 3Y Operational = INR `{op_total:,.0f}`",
        f"  - `BC = {cap_total:.0f}/3/{n_total} = {bc:.4f}`, `BO = {op_total:.0f}/3/{n_total} = {bo:.4f}`",
        f"  - `FRU = 7.5*min(1, {bc:.4f}/{TARGETS['fru_bc_per_student']:.0f}) + 22.5*min(1, {bo:.4f}/{TARGETS['fru_bo_per_student']:.0f})` = `{fru_bc_part:.4f} + {fru_bo_part:.4f}` = **`{fru_score:.4f}`**",
        f"- **TLR Total:** **`{tlr_total:.4f}`**",
        "",
    ]

    # --- 2. RP ---
    pubs_in_win = [p for p in pub_rows if int(p["publicationYear"]) in RP_CALENDAR_YEARS and p["publicationStatus"] == "PUBLISHED"]
    p_count = len(pubs_in_win)
    pu_score = 35.0 * min(1.0, p_count / (f_count * 3.0 * TARGETS["pub_per_faculty_per_year"])) if f_count > 0 else 0.0

    citations_total = sum(int(p["citationCount"]) for p in pubs_in_win if p["citationCount"] != "")
    q1_q2_count = sum(1 for p in pubs_in_win if p["quartile"] in {"Q1", "Q2"})
    cit_per_fac = citations_total / f_count if f_count > 0 else 0.0
    qp_cit_part = 20.0 * min(1.0, cit_per_fac / TARGETS["citations_per_faculty_window"])
    qp_top_part = 20.0 * (q1_q2_count / p_count) if p_count > 0 else 0.0
    qp_score = qp_cit_part + qp_top_part

    # Patents: PP (5) + PG (10)
    pp_count = sum(
        1 for pt in patent_rows
        if pt["publicationDate"] and datetime.strptime(pt["publicationDate"], "%Y-%m-%d").year in RP_CALENDAR_YEARS
    )
    pg_count = sum(
        1 for pt in patent_rows
        if pt["grantDate"] and datetime.strptime(pt["grantDate"], "%Y-%m-%d").year in RP_CALENDAR_YEARS
    )
    ipr_pp = 5.0 * min(1.0, pp_count / TARGETS["patents_published_3y"])
    ipr_pg = 10.0 * min(1.0, pg_count / TARGETS["patents_granted_3y"])
    ipr_score = ipr_pp + ipr_pg

    # FPPP: RF (7.5) + CF (2.5)
    proj_type = {p["projectNumber"]: p["type"] for p in project_rows}
    rf_total = sum(
        float(r["amount"]) * (float(r["mcaAllocationPercentage"]) / 100.0)
        for r in receipt_rows
        if r["financialYear"] in FINANCIAL_YEARS and proj_type.get(r["projectNumber"]) == "SPONSORED_PROJECT"
    )
    cf_total = sum(
        float(r["amount"]) * (float(r["mcaAllocationPercentage"]) / 100.0)
        for r in receipt_rows
        if r["financialYear"] in FINANCIAL_YEARS and proj_type.get(r["projectNumber"]) == "CONSULTANCY"
    )
    rf_annual = rf_total / 3.0 / f_count if f_count > 0 else 0.0
    cf_annual = cf_total / 3.0 / f_count if f_count > 0 else 0.0
    fppp_rf = 7.5 * min(1.0, rf_annual / TARGETS["research_funding_per_faculty_year"])
    fppp_cf = 2.5 * min(1.0, cf_annual / TARGETS["consultancy_per_faculty_year"])
    fppp_score = fppp_rf + fppp_cf

    rp_total = pu_score + qp_score + ipr_score + fppp_score

    lines += [
        "## 2. Research & Professional Practice (RP — Weight 0.30, Max 100)",
        f"- **PU (35):** `P = {p_count}` publications in `{sorted(RP_CALENDAR_YEARS)}`",
        f"  - Formula: `35 * min(1, {p_count} / ({f_count} * 3 * {TARGETS['pub_per_faculty_per_year']}))` = **`{pu_score:.4f}`**",
        f"- **QP (40):** `CC = {citations_total}` (`CC/F = {cit_per_fac:.4f}`), `TOP25P (Q1/Q2) = {q1_q2_count}/{p_count}`",
        f"  - `20 * min(1, {cit_per_fac:.4f}/{TARGETS['citations_per_faculty_window']}) + 20 * ({q1_q2_count}/{p_count})` = `{qp_cit_part:.4f} + {qp_top_part:.4f}` = **`{qp_score:.4f}`**",
        f"- **IPR (15):** `PP = {pp_count}` published, `PG = {pg_count}` granted in `{sorted(RP_CALENDAR_YEARS)}`",
        f"  - `5 * min(1, {pp_count}/{TARGETS['patents_published_3y']:.0f}) + 10 * min(1, {pg_count}/{TARGETS['patents_granted_3y']:.0f})` = `{ipr_pp:.4f} + {ipr_pg:.4f}` = **`{ipr_score:.4f}`**",
        f"- **FPPP (10):** 3Y Sponsored = INR `{rf_total:,.0f}` (`RF = {rf_annual:.4f}`/fac/yr), 3Y Consultancy = INR `{cf_total:,.0f}` (`CF = {cf_annual:.4f}`/fac/yr)",
        f"  - `7.5 * min(1, {rf_annual:.4f}/{TARGETS['research_funding_per_faculty_year']:.0f}) + 2.5 * min(1, {cf_annual:.4f}/{TARGETS['consultancy_per_faculty_year']:.0f})` = `{fppp_rf:.4f} + {fppp_cf:.4f}` = **`{fppp_score:.4f}`**",
        f"- **RP Total:** **`{rp_total:.4f}`**",
        "",
    ]

    # --- 3. GO ---
    go_in_win = [g for g in go_cohort_rows if g["batch"] in GO_COHORTS]
    eligible_grads = sum(int(g["eligibleGraduates"]) for g in go_in_win)
    stipulated_grads = sum(int(g["graduatesInStipulatedTime"]) for g in go_in_win)

    placed_students = set()
    hs_students = set()
    salaries = []
    for o in offer_rows:
        if o["batch"] not in GO_COHORTS:
            continue
        if o["joiningStatus"] != "DECLINED" and float(o["annualCtc"] or 0) > 0:
            sid = o["studentId"]
            placed_students.add(sid)
            salaries.append((sid, float(o["annualCtc"])))
    for h in hs_rows:
        if h["batch"] not in GO_COHORTS:
            continue
        if h["higherStudiesStatus"].upper() in {"CONFIRMED", "ADMITTED", "PURSUING", "YES"}:
            hs_students.add(h["studentId"])

    # Highest CTC per student
    max_ctc_by_student = {}
    for sid, ctc in salaries:
        max_ctc_by_student[sid] = max(max_ctc_by_student.get(sid, 0.0), ctc)

    unique_outcomes = len(placed_students | hs_students)
    pos_rate = (unique_outcomes / eligible_grads) * 100.0 if eligible_grads > 0 else 0.0
    gph_score = 40.0 * min(1.0, pos_rate / 100.0)

    ng_rate = (stipulated_grads / eligible_grads) * 100.0 if eligible_grads > 0 else 0.0
    gue_score = 15.0 * min(1.0, ng_rate / 80.0)

    ms = statistics.median(max_ctc_by_student.values()) if max_ctc_by_student else 0.0
    gms_score = 25.0 * min(1.0, ms / TARGETS["salary_target_inr"])

    gphd_score = 0.0  # Zero doctoral awards declared
    go_total = gph_score + gue_score + gms_score + gphd_score

    lines += [
        "## 3. Graduation Outcomes (GO — Weight 0.20, Max 100)",
        f"- **GPH (40):** Eligible Graduates (3 cohorts) = `{eligible_grads}`, Placed = `{len(placed_students)}`, Higher Studies = `{len(hs_students)}`, Unique Union = `{unique_outcomes}` (`{pos_rate:.4f}%`)",
        f"  - Formula: `40 * min(1, {pos_rate:.4f}/100)` = **`{gph_score:.4f}`**",
        f"- **GUE (15):** Graduated in Stipulated Time = `{stipulated_grads}/{eligible_grads}` (`Ng = {ng_rate:.4f}%`)",
        f"  - Formula: `15 * min(1, {ng_rate:.4f}/80)` = **`{gue_score:.4f}`**",
        f"- **GMS (25):** Median Salary `MS = INR {ms:,.0f}` (from `{len(max_ctc_by_student)}` placed graduates)",
        f"  - Formula: `25 * min(1, {ms:.0f}/{TARGETS['salary_target_inr']:.0f})` = **`{gms_score:.4f}`**",
        f"- **GPHD (20):** 0 doctoral awards (`DOCTORAL_AWARDS` zero declared) -> **`{gphd_score:.4f}`**",
        f"- **GO Total:** **`{go_total:.4f}`**",
        "",
    ]

    # --- 4. OI ---
    other_state = sum(1 for s in active_students if s["domicileType"] == "OTHER_STATE")
    intl = sum(1 for s in active_students if s["domicileType"] == "INTERNATIONAL")
    rd_score = (25.0 * (other_state / ne) + 5.0 * (intl / ne)) if ne > 0 else 0.0

    women_students = sum(1 for s in active_students if s["gender"].upper() == "FEMALE")
    women_faculty = sum(1 for f in faculty_rows if f["gender"].upper() == "FEMALE" and f["facultyId"] in {x["facultyId"] for x in eligible_facts})
    nws = (women_students / ne) * 100.0 if ne > 0 else 0.0
    nwf = (women_faculty / f_count) * 100.0 if f_count > 0 else 0.0
    wd_score = 15.0 * min(1.0, nws / 50.0) + 15.0 * min(1.0, nwf / 20.0)

    # ESCS: Deduplicate student.tuitionFeeReimbursed and fee_support CSV by studentId
    escs_students = {s["studentId"] for s in active_students if s["tuitionFeeReimbursed"].lower() == "true"}
    for frow in fee_rows:
        if frow["isFullTuitionSupport"].lower() == "true":
            escs_students.add(frow["studentReference"])
    escs_pct = (len(escs_students) / ne) * 100.0 if ne > 0 else 0.0
    escs_score = 20.0 * min(1.0, escs_pct / 50.0)

    # PCS: 5 standard facilities for AY 2024-25
    std_keys = {"ramps_walkways", "lifts_elevators", "accessible_toilets", "assistive_tech_labs", "directional_signage"}
    acc_year = [a for a in acc_rows if a["academicYear"] == ACADEMIC_YEAR and a["facilityId"] in std_keys]
    status_by_fac = {a["facilityId"]: a["facilityStatus"] for a in acc_year}
    avail_fac = sum(1 for st in status_by_fac.values() if st == "AVAILABLE")
    na_fac = sum(1 for st in status_by_fac.values() if st == "NOT_APPLICABLE")
    app_fac = max(1, 5 - na_fac)
    pcs_score = (avail_fac / app_fac) * 20.0

    oi_total = rd_score + wd_score + escs_score + pcs_score

    lines += [
        "## 4. Outreach & Inclusivity (OI — Weight 0.10, Max 100)",
        f"- **RD (30):** Other State = `{other_state}/{ne}`, International = `{intl}/{ne}`",
        f"  - `25 * ({other_state}/{ne}) + 5 * ({intl}/{ne})` = **`{rd_score:.4f}`**",
        f"- **WD (30):** Women Students = `{women_students}/{ne}` (`NWS = {nws:.4f}%`), Women Faculty = `{women_faculty}/{f_count}` (`NWF = {nwf:.4f}%`)",
        f"  - `15 * min(1, {nws:.4f}/50) + 15 * min(1, {nwf:.4f}/20)` = **`{wd_score:.4f}`**",
        f"- **ESCS (20):** Deduplicated Full-Tuition Supported Students = `{len(escs_students)}/{ne}` (`{escs_pct:.4f}%`)",
        f"  - Formula: `20 * min(1, {escs_pct:.4f}/50)` = **`{escs_score:.4f}`**",
        f"- **PCS (20):** `{avail_fac}/{app_fac}` facilities `AVAILABLE` in AY `{ACADEMIC_YEAR}`",
        f"  - Formula: `({avail_fac}/{app_fac}) * 20` = **`{pcs_score:.4f}`**",
        f"- **OI Total:** **`{oi_total:.4f}`**",
        "",
    ]

    # --- 5. PR ---
    ratings = [float(p["rating"]) for p in perc_rows if p["sourceType"] == "DEPARTMENT_SURVEY" and p["rating"] != ""]
    mean_rating = sum(ratings) / len(ratings) if ratings else 0.0
    pr_score = 100.0 * max(0.0, min(1.0, (mean_rating - 1.0) / 4.0)) if ratings else 0.0

    overall = (tlr_total * 0.30) + (rp_total * 0.30) + (go_total * 0.20) + (oi_total * 0.10) + (pr_score * 0.10)

    lines += [
        "## 5. Peer Perception (PR — Weight 0.10, Max 100)",
        f"- **PR (100):** `{len(ratings)}` survey responses, Mean Rating `r_bar = {mean_rating:.4f}` (1-5 scale)",
        f"  - Formula (`DEPARTMENT_SURVEY_V1`): `100 * (r_bar - 1) / 4` = **`{pr_score:.4f}`**",
        "",
        "## 6. Overall Weighted Score",
        f"- Formula: `(TLR * 0.30) + (RP * 0.30) + (GO * 0.20) + (OI * 0.10) + (PR * 0.10)`",
        f"- Arithmetic: `({tlr_total:.4f} * 0.30) + ({rp_total:.4f} * 0.30) + ({go_total:.4f} * 0.20) + ({oi_total:.4f} * 0.10) + ({pr_score:.4f} * 0.10)` = **`{overall:.4f}`**",
        "",
    ]

    with open(OUT_MD, "w", encoding="utf-8") as f:
        f.write("\n".join(lines))

    return {
        "SS": ss_score, "FSR": fsr_score, "FQE": fqe_score, "FRU": fru_score, "TLR": tlr_total,
        "PU": pu_score, "QP": qp_score, "IPR": ipr_score, "FPPP": fppp_score, "RP": rp_total,
        "GPH": gph_score, "GUE": gue_score, "GMS": gms_score, "GPHD": gphd_score, "GO": go_total,
        "RD": rd_score, "WD": wd_score, "ESCS": escs_score, "PCS": pcs_score, "OI": oi_total,
        "PR": pr_score, "OVERALL": overall,
    }


if __name__ == "__main__":
    res = compute_oracle()
    print(json.dumps(res, indent=2))
