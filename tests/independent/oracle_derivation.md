# Independent NIRF Oracle Derivation (AY 2024-25)

Computed directly from raw CSVs (`01_intake.csv` .. `19_zero_activity_INTENT.csv`) without importing app code or reading expected-result files.

## Scope & Departmental Targets
- **Academic Year:** `2024-25`
- **Active Student / Intake Cohorts:** `['2023-2025', '2024-2026']` (Intake Years: `[2023, 2024]`)
- **RP Calendar Years (3Y):** `[2022, 2023, 2024]`
- **Financial Years (3Y):** `['2022-23', '2023-24', '2024-25']`
- **GO Graduating Cohorts (3Y):** `['2020-2022', '2021-2023', '2022-2024']`
- **Departmental Targets (used where NIRF leaves scaling functions open):**
  - FRU Capital/Student Target = INR 25,000; Operational/Student Target = INR 75,000
  - PU Target = 1.0/faculty/yr; QP Citation Target = 5.0/faculty (3Y window)
  - IPR Targets (3Y): Published = 6, Granted = 3
  - FPPP Annual Targets: Sponsored Research = INR 50,000/faculty/yr; Consultancy = INR 25,000/faculty/yr
  - GMS Median Salary Target = INR 800,000; GPHD Target = 1.0/yr; SS Doctoral Target = 5

## 1. Teaching, Learning & Resources (TLR — Weight 0.30, Max 100)
- **SS (20):** `NT = 24`, `NE = 24`, `NP = 0`
  - Formula: `min(15, 15 * (NE/NT)) + min(5, 5 * (NP/5))` = `min(15, 15 * (24/24)) + 0` = **`15.0000`**
- **FSR (30):** `F = 6`, `N = NE + NP = 24`, `F/N = 0.250000`
  - Formula: `min(30, 30 * 15 * (F/N))` = `min(30, 450 * 6/24)` = **`30.0000`**
- **FQE (20):** `PhD = 4/6` (`FRA = 66.6667%`), Experience brackets: `F1(<=8)=2, F2(8-15]=2, F3(>15)=2`
  - `FQ = 10 * min(1, 66.6667/95) = 7.0175`; `FE = 3*min(1,3*2/6) + 3*min(1,3*2/6) + 4*min(1,3*2/6) = 10.0000`
  - `FQE = FQ + FE` = **`17.0175`**
- **FRU (30):** 3Y Capital = INR `900,000`, 3Y Operational = INR `3,240,000`
  - `BC = 900000/3/24 = 12500.0000`, `BO = 3240000/3/24 = 45000.0000`
  - `FRU = 7.5*min(1, 12500.0000/25000) + 22.5*min(1, 45000.0000/75000)` = `3.7500 + 13.5000` = **`17.2500`**
- **TLR Total:** **`79.2675`**

## 2. Research & Professional Practice (RP — Weight 0.30, Max 100)
- **PU (35):** `P = 9` publications in `[2022, 2023, 2024]`
  - Formula: `35 * min(1, 9 / (6 * 3 * 1.0))` = **`17.5000`**
- **QP (40):** `CC = 54` (`CC/F = 9.0000`), `TOP25P (Q1/Q2) = 6/9`
  - `20 * min(1, 9.0000/5.0) + 20 * (6/9)` = `20.0000 + 13.3333` = **`33.3333`**
- **IPR (15):** `PP = 6` published, `PG = 3` granted in `[2022, 2023, 2024]`
  - `5 * min(1, 6/6) + 10 * min(1, 3/3)` = `5.0000 + 10.0000` = **`15.0000`**
- **FPPP (10):** 3Y Sponsored = INR `540,000` (`RF = 30000.0000`/fac/yr), 3Y Consultancy = INR `270,000` (`CF = 15000.0000`/fac/yr)
  - `7.5 * min(1, 30000.0000/50000) + 2.5 * min(1, 15000.0000/25000)` = `4.5000 + 1.5000` = **`6.0000`**
- **RP Total:** **`71.8333`**

## 3. Graduation Outcomes (GO — Weight 0.20, Max 100)
- **GPH (40):** Eligible Graduates (3 cohorts) = `36`, Placed = `24`, Higher Studies = `9`, Unique Union = `30` (`83.3333%`)
  - Formula: `40 * min(1, 83.3333/100)` = **`33.3333`**
- **GUE (15):** Graduated in Stipulated Time = `30/36` (`Ng = 83.3333%`)
  - Formula: `15 * min(1, 83.3333/80)` = **`15.0000`**
- **GMS (25):** Median Salary `MS = INR 750,000` (from `24` placed graduates)
  - Formula: `25 * min(1, 750000/800000)` = **`23.4375`**
- **GPHD (20):** 0 doctoral awards (`DOCTORAL_AWARDS` zero declared) -> **`0.0000`**
- **GO Total:** **`71.7708`**

## 4. Outreach & Inclusivity (OI — Weight 0.10, Max 100)
- **RD (30):** Other State = `6/24`, International = `2/24`
  - `25 * (6/24) + 5 * (2/24)` = **`6.6667`**
- **WD (30):** Women Students = `12/24` (`NWS = 50.0000%`), Women Faculty = `2/6` (`NWF = 33.3333%`)
  - `15 * min(1, 50.0000/50) + 15 * min(1, 33.3333/20)` = **`30.0000`**
- **ESCS (20):** Deduplicated Full-Tuition Supported Students = `21/24` (`87.5000%`)
  - Formula: `20 * min(1, 87.5000/50)` = **`20.0000`**
- **PCS (20):** `4/5` facilities `AVAILABLE` in AY `2024-25`
  - Formula: `(4/5) * 20` = **`16.0000`**
- **OI Total:** **`72.6667`**

## 5. Peer Perception (PR — Weight 0.10, Max 100)
- **PR (100):** `60` survey responses, Mean Rating `r_bar = 4.0000` (1-5 scale)
  - Formula (`DEPARTMENT_SURVEY_V1`): `100 * (r_bar - 1) / 4` = **`75.0000`**

## 6. Overall Weighted Score
- Formula: `(TLR * 0.30) + (RP * 0.30) + (GO * 0.20) + (OI * 0.10) + (PR * 0.10)`
- Arithmetic: `(79.2675 * 0.30) + (71.8333 * 0.30) + (71.7708 * 0.20) + (72.6667 * 0.10) + (75.0000 * 0.10)` = **`74.4511`**
