#!/usr/bin/env python3
"""
Rule-based NIRF Data Capturing System (DCS) PDF parser using pdfplumber.
Outputs structured JSON to stdout.
"""
import json
import re
import sys
from typing import Any, Dict, List, Optional, Tuple

import pdfplumber


INDIAN_UNITS = {
    "hundred": 100,
    "thousand": 1000,
    "lakh": 100000,
    "lakhs": 100000,
    "lac": 100000,
    "lacs": 100000,
    "crore": 10000000,
    "crores": 10000000,
}

NUMBER_WORDS = {
    "zero": 0, "one": 1, "two": 2, "three": 3, "four": 4, "five": 5,
    "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10,
    "eleven": 11, "twelve": 12, "thirteen": 13, "fourteen": 14, "fifteen": 15,
    "sixteen": 16, "seventeen": 17, "eighteen": 18, "nineteen": 19,
    "twenty": 20, "thirty": 30, "forty": 40, "fourty": 40, "fifty": 50,
    "sixty": 60, "seventy": 70, "eighty": 80, "ninety": 90,
}


def parse_indian_words_to_number(text: str) -> Optional[int]:
    """Convert Indian English number words (or digit strings) to an integer."""
    if not text:
        return None
    cleaned = re.sub(r"\b(rupees|rs\.?|inr|only|and)\b", " ", text.lower())
    cleaned = re.sub(r"[^a-z0-9,\.\s-]", " ", cleaned).strip()
    if not cleaned:
        return None

    # If the words field actually contains a numeric literal like "10,060,500"
    if re.fullmatch(r"[\d,]+(?:\.\d+)?", cleaned):
        try:
            return int(round(float(cleaned.replace(",", ""))))
        except ValueError:
            return None

    tokens = [t for t in re.split(r"[\s-]+", cleaned) if t]
    if not tokens:
        return None

    # Check if any number word exists
    if not any(t in NUMBER_WORDS or t in INDIAN_UNITS or t.isdigit() for t in tokens):
        return None

    total = 0
    current = 0
    for tok in tokens:
        if tok in NUMBER_WORDS:
            current += NUMBER_WORDS[tok]
        elif tok.isdigit():
            current += int(tok)
        elif tok == "hundred":
            current = (current or 1) * 100
        elif tok in ("thousand", "lakh", "lakhs", "lac", "lacs", "crore", "crores"):
            unit = INDIAN_UNITS[tok]
            total += (current or 1) * unit
            current = 0
    return total + current


def extract_number_and_words(cell: str) -> Tuple[Optional[int], Optional[str]]:
    """
    In NIRF DCS expenditure cells, numbers are often followed by words in parentheses
    or on the next line, e.g. '117964553 (Eleven Crore ...)' or '117964553\n(Eleven ...)'.
    """
    if not cell:
        return None, None
    s = str(cell).strip()
    if not s or s == "-":
        return None, None

    m = re.match(r"^\s*([\d,]+(?:\.\d+)?)\s*(?:\(([^)]+)\)|(.+))?$", s, re.DOTALL)
    if not m:
        return None, None
    num_str = m.group(1).replace(",", "")
    try:
        num_val = int(round(float(num_str)))
    except ValueError:
        return None, None
    words = (m.group(2) or m.group(3) or "").strip() or None
    return num_val, words


def safe_int(val: Any) -> Optional[int]:
    if val is None:
        return None
    s = re.sub(r"[^\d.-]", "", str(val).strip())
    if not s or s in ("-", "."):
        return None
    try:
        return int(round(float(s)))
    except ValueError:
        return None


def normalize_ws(s: str) -> str:
    return re.sub(r"\s+", " ", (s or "")).strip()


def make_section(
    key: str,
    title: str,
    value: Any,
    source_pages: List[int],
    raw_text: str,
    validation_flags: Optional[List[Dict[str, Any]]] = None,
    extracted_by: str = "RULES",
    failed_rules: bool = False,
) -> Dict[str, Any]:
    return {
        "key": key,
        "title": title,
        "value": value,
        "sourcePages": sorted(list(set(source_pages))),
        "rawText": raw_text[:4000],
        "extractedBy": extracted_by,
        "validationFlags": validation_flags or [],
        "failedRules": failed_rules,
    }


def add_flag(flags: List[Dict[str, Any]], code: str, severity: str, message: str, field: Optional[str] = None):
    flags.append({
        "code": code,
        "severity": severity,  # ERROR | WARNING
        "message": message,
        **({"field": field} if field else {}),
    })


def check_yoy_jumps(series: Dict[str, Optional[int]], label: str, flags: List[Dict[str, Any]]):
    years = sorted(series.keys())
    for i in range(1, len(years)):
        prev_y, curr_y = years[i - 1], years[i]
        prev_v, curr_v = series[prev_y], series[curr_y]
        if prev_v and curr_v and prev_v > 0:
            ratio = curr_v / prev_v
            if ratio > 5.0:
                add_flag(
                    flags,
                    "YOY_JUMP_GT_5X",
                    "WARNING",
                    f"{label} jumped {ratio:.2f}x from {prev_y} ({prev_v}) to {curr_y} ({curr_v}) (>5x threshold).",
                    field=f"{label}.{curr_y}",
                )


def parse_header(pages_text: List[str]) -> Dict[str, Any]:
    first_pages = "\n".join(pages_text[:2])
    norm = normalize_ws(first_pages)

    is_dcs = (
        "welcome to data capturing system" in norm.lower()
        and "submitted institute data for nirf" in norm.lower()
    )
    if not is_dcs:
        return {"isDcs": False}

    cat_match = re.search(r"Welcome to Data Capturing System:\s*([A-Za-z &/-]+?)(?:\s+Submitted|\n|$)", norm, re.IGNORECASE)
    category = cat_match.group(1).strip().upper() if cat_match else "ENGINEERING"

    year_match = re.search(r"Submitted Institute Data for NIRF['’]?\s*(\d{4})", norm, re.IGNORECASE)
    nirf_year = int(year_match.group(1)) if year_match else None

    inst_match = re.search(r"Institute Name:\s*(.+?)\s*\[([^\]]+)\]", norm, re.IGNORECASE)
    if inst_match:
        institute_name = inst_match.group(1).strip()
        ir_id = inst_match.group(2).strip()
    else:
        name_m = re.search(r"Institute Name:\s*(.+?)(?:Institute Code|IR-[A-Z0-9-]+|\n|$)", first_pages, re.IGNORECASE)
        ir_m = re.search(r"\b(IR-[A-Z]-\w-\d+)\b", first_pages)
        institute_name = name_m.group(1).strip() if name_m else "Unknown Institute"
        ir_id = ir_m.group(1).strip() if ir_m else "UNKNOWN"

    cycle_id = f"cycle-{nirf_year}" if nirf_year else "cycle-2026"
    academic_year = f"AY {nirf_year - 2}-{str(nirf_year - 1)[-2:]}" if nirf_year else "AY 2024-25"

    return {
        "isDcs": True,
        "category": category,
        "nirfYear": nirf_year,
        "cycleId": cycle_id,
        "academicYear": academic_year,
        "instituteName": institute_name,
        "irId": ir_id,
    }


def collect_tables_with_context(pdf: pdfplumber.PDF) -> List[Dict[str, Any]]:
    """Extract all tables with their page number and preceding heading text."""
    results = []
    for p_idx, page in enumerate(pdf.pages):
        page_num = p_idx + 1
        words = page.extract_words() or []
        tables = page.find_tables() or []
        for t in tables:
            top_y = t.bbox[1]
            # Words immediately above this table (within 40pt) for heading detection
            above_words = [w for w in words if w["bottom"] <= top_y + 2 and w["top"] >= max(0, top_y - 40)]
            above_words.sort(key=lambda w: (round(w["top"], 1), w["x0"]))
            heading_text = " ".join(w["text"] for w in above_words)
            rows = t.extract() or []
            cleaned_rows = [
                [normalize_ws(c or "") for c in row]
                for row in rows
                if any((c or "").strip() for c in row)
            ]
            if cleaned_rows:
                results.append({
                    "page": page_num,
                    "bbox": t.bbox,
                    "heading": heading_text,
                    "rows": cleaned_rows,
                })
    return results


def parse_sanctioned_intake(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    by_year: Dict[str, int] = {}
    programs: List[Dict[str, Any]] = []

    for t in tables:
        h = t["heading"].lower()
        flat_head = " ".join(t["rows"][0]).lower() if t["rows"] else ""
        if "sanctioned" in h and "intake" in h:
            if "placed" in flat_head or "graduating" in flat_head or "expenditure" in h:
                continue
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            headers = t["rows"][0]
            year_cols = {idx: col for idx, col in enumerate(headers) if re.match(r"20\d{2}-\d{2}", col)}
            for row in t["rows"][1:]:
                prog_name = row[0] if row else "Program"
                prog_entry = {"program": prog_name, "years": {}}
                for idx, yr in year_cols.items():
                    if idx < len(row):
                        v = safe_int(row[idx])
                        if v is not None:
                            prog_entry["years"][yr] = v
                            by_year[yr] = by_year.get(yr, 0) + v
                if prog_entry["years"]:
                    programs.append(prog_entry)

    if not by_year:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "ERROR", "Sanctioned intake section not found or empty.")
        return make_section("sanctionedIntake", "Sanctioned (Approved) Intake", {"byYear": {}, "programs": []}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section("sanctionedIntake", "Sanctioned (Approved) Intake", {"byYear": by_year, "programs": programs}, pages, "\n".join(raw_chunks), flags)


def parse_student_strength(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []

    totals = {
        "male": 0, "female": 0, "total": 0,
        "withinState": 0, "outsideState": 0, "outsideCountry": 0,
        "economicallyBackward": 0, "sociallyChallenged": 0,
        "feeGov": 0, "feeInst": 0, "feePrivate": 0, "feeNotReceiving": 0,
    }
    found = False

    for t in tables:
        h = t["heading"].lower()
        header_text = " ".join(" ".join(r) for r in t["rows"][:2]).lower()
        if "student strength" in h or ("no. of male" in header_text and "within state" in header_text):
            found = True
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))

            # Find header row with column names
            col_map: Dict[str, int] = {}
            data_start = 1
            for r_idx, row in enumerate(t["rows"][:3]):
                row_l = [c.lower() for c in row]
                for c_idx, c in enumerate(row_l):
                    if "within state" in c:
                        col_map["withinState"] = c_idx
                    elif "outside state" in c:
                        col_map["outsideState"] = c_idx
                    elif "outside country" in c:
                        col_map["outsideCountry"] = c_idx
                    elif "economically" in c:
                        col_map["economicallyBackward"] = c_idx
                    elif "socially" in c:
                        col_map["sociallyChallenged"] = c_idx
                    elif "state and central" in c or "central government" in c or "state/central" in c:
                        col_map["feeGov"] = c_idx
                    elif "institution funds" in c:
                        col_map["feeInst"] = c_idx
                    elif "private bodies" in c:
                        col_map["feePrivate"] = c_idx
                    elif "not receiving" in c:
                        col_map["feeNotReceiving"] = c_idx
                    elif "no. of male" in c or (c == "male"):
                        col_map["male"] = c_idx
                    elif "no. of female" in c or (c == "female"):
                        col_map["female"] = c_idx
                    elif "total students" in c or c == "total":
                        col_map["total"] = c_idx
                if len(col_map) >= 6:
                    data_start = r_idx + 1
                    break

            for row in t["rows"][data_start:]:
                if not row or row[0].lower().startswith("total"):
                    continue
                for k, idx in col_map.items():
                    if idx < len(row):
                        v = safe_int(row[idx])
                        if v is not None:
                            totals[k] += v

    if not found:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "ERROR", "Total Actual Student Strength section not found.")
        return make_section("studentStrength", "Total Actual Student Strength", totals, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    if totals["male"] + totals["female"] != totals["total"]:
        add_flag(flags, "GENDER_SUM_MISMATCH", "ERROR", f"male ({totals['male']}) + female ({totals['female']}) != total ({totals['total']}).")
    if totals["withinState"] + totals["outsideState"] + totals["outsideCountry"] != totals["total"]:
        add_flag(flags, "DOMICILE_SUM_MISMATCH", "ERROR", f"withinState + outsideState + outsideCountry != total ({totals['total']}).")
    fee_sum = totals["feeGov"] + totals["feeInst"] + totals["feePrivate"] + totals["feeNotReceiving"]
    if totals["economicallyBackward"] + totals["sociallyChallenged"] != fee_sum:
        add_flag(flags, "FEE_SUPPORT_SUM_MISMATCH", "ERROR", f"economicallyBackward + sociallyChallenged ({totals['economicallyBackward'] + totals['sociallyChallenged']}) != sum of fee categories ({fee_sum}).")

    totals["feeCategories"] = [totals["feeGov"], totals["feeInst"], totals["feePrivate"], totals["feeNotReceiving"]]
    totals["feeCategoriesSum"] = fee_sum
    return make_section("studentStrength", "Total Actual Student Strength", totals, pages, "\n".join(raw_chunks), flags)


def parse_placement_blocks(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    """
    NIRF DCS Placement & Higher Studies tables interleave intake, lateral entry,
    graduating in minimum stipulated time, placed, median salary, and higher studies.
    We locate columns by header text/position and aggregate per graduating academic year.
    """
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    by_year: Dict[str, Dict[str, Any]] = {}

    for t in tables:
        h = t["heading"].lower()
        all_text = " ".join(" ".join(r) for r in t["rows"][:2]).lower()
        if "placement" in h or ("students graduating in minimum stipulated time" in all_text and "median salary" in all_text):
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            headers = [c.lower() for c in t["rows"][0]]

            col_intake = next((i for i, c in enumerate(headers) if "intake" in c), None)
            is_ug_table = "ug" in h or any("lateral" in c for c in headers)
            col_grad = next((i for i, c in enumerate(headers) if "graduating" in c), None)
            col_placed = next((i for i, c in enumerate(headers) if "placed" in c and "salary" not in c), None)
            col_salary = next((i for i, c in enumerate(headers) if "median salary" in c), None)
            col_hs = next((i for i, c in enumerate(headers) if "higher studies" in c), None)
            col_grad_year = (
                max((i for i, c in enumerate(headers) if "academic year" in c and i < col_grad), default=0)
                if col_grad is not None
                else 0
            )

            if col_grad is None or col_placed is None:
                continue

            for row in t["rows"][1:]:
                # Find academic year in the graduating year column or fallback to last year token before col_grad
                yr = None
                if col_grad_year is not None and col_grad_year < len(row):
                    m = re.search(r"(20\d{2}-\d{2})", row[col_grad_year])
                    if m:
                        yr = m.group(1)
                if not yr:
                    for idx in range(min(col_grad, len(row)) - 1, -1, -1):
                        m = re.search(r"(20\d{2}-\d{2})", row[idx])
                        if m:
                            yr = m.group(1)
                            break
                if not yr:
                    continue

                intake_val = safe_int(row[col_intake]) if col_intake is not None and col_intake < len(row) else 0
                grad = safe_int(row[col_grad]) if col_grad < len(row) else 0
                placed = safe_int(row[col_placed]) if col_placed < len(row) else 0
                salary = safe_int(row[col_salary]) if col_salary is not None and col_salary < len(row) else 0
                hs = safe_int(row[col_hs]) if col_hs is not None and col_hs < len(row) else 0

                entry = by_year.setdefault(yr, {
                    "firstYearIntake": 0,
                    "ugFirstYearIntake": 0,
                    "ugGraduating": 0,
                    "graduating": 0,
                    "placed": 0,
                    "medianSalaries": [],
                    "medianSalary": 0,
                    "higherStudies": 0,
                })
                entry["firstYearIntake"] += intake_val or 0
                if is_ug_table:
                    entry["ugFirstYearIntake"] += intake_val or 0
                    entry["ugGraduating"] += grad or 0
                entry["graduating"] += grad or 0
                entry["placed"] += placed or 0
                if salary:
                    entry["medianSalaries"].append(salary)
                    entry["medianSalary"] = salary if len(entry["medianSalaries"]) == 1 else max(entry["medianSalaries"])
                entry["higherStudies"] += hs or 0

    if not by_year:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "ERROR", "Placement & Higher Studies section not found.")
        return make_section("placementHigherStudies", "Placement & Higher Studies", {"byYear": {}}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section("placementHigherStudies", "Placement & Higher Studies", {"byYear": by_year}, pages, "\n".join(raw_chunks), flags)


def parse_phd_details(tables: List[Dict[str, Any]], pages_text: List[str]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    pursuing = {"fullTime": 0, "partTime": 0}
    graduated = {"fullTime": {}, "partTime": {}}

    for t in tables:
        h = t["heading"].lower()
        body = " ".join(" ".join(r) for r in t["rows"]).lower()
        if "ph.d" in h or "doctoral program" in body or "students graduated" in body and "part time" in body:
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            year_cols: Dict[int, str] = {}

            for row in t["rows"]:
                row_str = " ".join(row).lower()
                found_years = {
                    i: re.search(r"(20\d{2}-\d{2})", c.lower()).group(1)
                    for i, c in enumerate(row)
                    if i > 0 and re.search(r"20\d{2}-\d{2}", c)
                }
                if len(found_years) >= 2:
                    year_cols = found_years
                    continue
                if "full time" in row_str and not year_cols:
                    nums = [safe_int(c) for c in row if safe_int(c) is not None]
                    if nums:
                        pursuing["fullTime"] = nums[-1]
                elif "part time" in row_str and not year_cols:
                    nums = [safe_int(c) for c in row if safe_int(c) is not None]
                    if nums:
                        pursuing["partTime"] = nums[-1]
                elif "full time" in row_str and year_cols:
                    for idx, yr in year_cols.items():
                        if idx < len(row) and safe_int(row[idx]) is not None:
                            graduated["fullTime"][yr] = safe_int(row[idx])
                elif "part time" in row_str and year_cols:
                    for idx, yr in year_cols.items():
                        if idx < len(row) and safe_int(row[idx]) is not None:
                            graduated["partTime"][yr] = safe_int(row[idx])

    if not pages:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "WARNING", "Ph.D Student Details section not found.")
        return make_section("phdDetails", "Ph.D Student Details", {"pursuing": pursuing, "graduated": graduated}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section("phdDetails", "Ph.D Student Details", {"pursuing": pursuing, "graduated": graduated}, pages, "\n".join(raw_chunks), flags)


def parse_expenditure(tables: List[Dict[str, Any]], kind: str) -> Dict[str, Any]:
    """kind: 'capital' or 'operational'"""
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    heads: List[Dict[str, Any]] = []
    totals_by_year: Dict[str, int] = {}

    keyword = "capital expenditure" if kind == "capital" else "operational expenditure"

    for t in tables:
        h = t["heading"].lower()
        body = " ".join(" ".join(r) for r in t["rows"][:2]).lower()
        if keyword in h or keyword in body:
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            headers = t["rows"][0]
            year_cols = {i: re.search(r"(20\d{2}-\d{2})", c).group(1) for i, c in enumerate(headers) if i > 0 and re.search(r"20\d{2}-\d{2}", c)}

            for row in t["rows"][1:]:
                head_name = row[0] if row else ""
                if not head_name or head_name.lower().startswith("total"):
                    continue
                head_years: Dict[str, int] = {}
                for idx, yr in year_cols.items():
                    if idx >= len(row):
                        continue
                    num_val, words = extract_number_and_words(row[idx])
                    if num_val is not None:
                        head_years[yr] = num_val
                        totals_by_year[yr] = totals_by_year.get(yr, 0) + num_val
                        if words:
                            parsed_w = parse_indian_words_to_number(words)
                            if parsed_w is not None and parsed_w != num_val:
                                add_flag(
                                    flags,
                                    "AMOUNT_WORDS_MISMATCH",
                                    "ERROR",
                                    f"{head_name} ({yr}): numeric {num_val} does not match words '{words}' (parsed {parsed_w}).",
                                    field=f"{kind}.{head_name}.{yr}",
                                )
                if head_years:
                    heads.append({"head": head_name, "byYear": head_years})
                    check_yoy_jumps(head_years, f"{kind}.{head_name}", flags)

    check_yoy_jumps(totals_by_year, f"{kind}.total", flags)

    key = "capitalExpenditure" if kind == "capital" else "operationalExpenditure"
    title = "Capital Expenditure" if kind == "capital" else "Operational Expenditure"
    if not heads:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "ERROR", f"{title} section not found.")
        return make_section(key, title, {"heads": heads, "totalsByYear": totals_by_year}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section(key, title, {"heads": heads, "totalsByYear": totals_by_year}, pages, "\n".join(raw_chunks), flags)


def parse_patents(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    published: Dict[str, int] = {}
    granted: Dict[str, int] = {}

    for t in tables:
        h = t["heading"].lower()
        body = " ".join(" ".join(r) for r in t["rows"]).lower()
        if "ipr" in h or "patents published" in body or "patents granted" in body:
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            headers = t["rows"][0]
            year_cols = {i: re.search(r"(20\d{2})", c).group(1) for i, c in enumerate(headers) if re.search(r"\b20\d{2}\b", c)}
            for row in t["rows"][1:]:
                label = row[0].lower()
                for idx, yr in year_cols.items():
                    if idx < len(row):
                        v = safe_int(row[idx])
                        if v is not None:
                            if "published" in label:
                                published[yr] = v
                            elif "granted" in label:
                                granted[yr] = v

    if not published and not granted:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "WARNING", "Patents (IPR) section not found.")
        return make_section("patents", "Patents (IPR)", {"published": published, "granted": granted}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section("patents", "Patents (IPR)", {"published": published, "granted": granted}, pages, "\n".join(raw_chunks), flags)


def parse_projects_or_consultancy(tables: List[Dict[str, Any]], kind: str) -> Dict[str, Any]:
    """kind: 'sponsoredResearch' or 'consultancy'"""
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    by_year: Dict[str, Dict[str, Any]] = {}

    heading_kw = "sponsored research" if kind == "sponsoredResearch" else "consultancy project"
    row_kw = "sponsored projects" if kind == "sponsoredResearch" else "consultancy projects"

    for t in tables:
        h = t["heading"].lower()
        body = " ".join(" ".join(r) for r in t["rows"]).lower()
        if heading_kw in h or row_kw in body:
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            headers = t["rows"][0]
            year_cols = {i: re.search(r"(20\d{2}-\d{2})", c).group(1) for i, c in enumerate(headers) if i > 0 and re.search(r"20\d{2}-\d{2}", c)}
            for yr in year_cols.values():
                by_year.setdefault(yr, {})

            for row in t["rows"][1:]:
                label = row[0].lower()
                for idx, yr in year_cols.items():
                    if idx >= len(row):
                        continue
                    cell = row[idx]
                    if "total no. of" in label and "project" in label:
                        by_year[yr]["projects"] = safe_int(cell) or 0
                    elif "funding agencies" in label or "client organizations" in label:
                        by_year[yr]["agencies"] = safe_int(cell) or 0
                    elif "amount received in words" in label:
                        by_year[yr]["amountInWords"] = cell
                    elif "amount received" in label:
                        by_year[yr]["amountReceived"] = safe_int(cell) or 0

            # Compare amountReceived vs amountInWords
            for yr, data in by_year.items():
                amt = data.get("amountReceived")
                words = data.get("amountInWords")
                if amt is not None and words:
                    parsed_w = parse_indian_words_to_number(words)
                    if parsed_w is not None and parsed_w != amt:
                        add_flag(
                            flags,
                            "AMOUNT_WORDS_MISMATCH",
                            "ERROR",
                            f"{kind} ({yr}): numeric {amt} does not match words '{words}' (parsed {parsed_w}).",
                            field=f"{kind}.{yr}",
                        )

    title = "Sponsored Research Details" if kind == "sponsoredResearch" else "Consultancy Project Details"
    if not by_year:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "WARNING", f"{title} section not found.")
        return make_section(kind, title, {"byYear": by_year}, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section(kind, title, {"byYear": by_year}, pages, "\n".join(raw_chunks), flags)


def parse_pcs(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    answers: List[Dict[str, str]] = []

    for t in tables:
        h = t["heading"].lower()
        body = " ".join(" ".join(r) for r in t["rows"]).lower()
        if "pcs facilities" in h or "physically challenged" in h or "lifts/ramps" in body or "walking aids" in body:
            pages.append(t["page"])
            raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"]]))
            for row in t["rows"]:
                if len(row) >= 2 and row[0] and not row[0].lower().startswith("pcs"):
                    answers.append({"question": row[0], "answer": row[-1]})

    if len(answers) < 3:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "WARNING", f"Expected 3 PCS answers, found {len(answers)}.")
        return make_section("pcsFacilities", "PCS Facilities", {"answers": answers}, pages, "\n".join(raw_chunks), flags, failed_rules=(len(answers) == 0))

    return make_section("pcsFacilities", "PCS Facilities", {"answers": answers}, pages, "\n".join(raw_chunks), flags)


def parse_faculty_table(tables: List[Dict[str, Any]]) -> Dict[str, Any]:
    flags: List[Dict[str, Any]] = []
    pages: List[int] = []
    raw_chunks: List[str] = []
    rows_out: List[Dict[str, Any]] = []
    seen_keys = set()
    duplicates = 0

    for t in tables:
        h = t["heading"].lower()
        headers_l = [c.lower() for c in t["rows"][0]] if t["rows"] else []
        is_faculty = "faculty details" in h or (
            any("designation" in c for c in headers_l) and any("association" in c for c in headers_l)
        )
        # Also catch continuation tables on later pages that start with an integer Srno and have 10-12 columns
        if not is_faculty and len(t["rows"][0]) >= 9 and safe_int(t["rows"][0][0]) is not None and pages:
            is_faculty = True

        if not is_faculty:
            continue

        pages.append(t["page"])
        raw_chunks.append("\n".join([" | ".join(r) for r in t["rows"][:5]]))
        start_idx = 1 if any("name" in c or "designation" in c for c in headers_l) else 0

        for row in t["rows"][start_idx:]:
            if len(row) < 9:
                continue
            sr_no = safe_int(row[0])
            if sr_no is None:
                continue
            name = row[1].strip()
            age = safe_int(row[2])
            designation = row[3].strip()
            gender = row[4].strip()
            qualification = row[5].strip()
            exp_months = safe_int(row[6]) or 0
            currently_working = row[7].strip()
            joining_date = row[8].strip()
            leaving_date = row[9].strip() if len(row) > 9 else ""
            association_type = row[10].strip() if len(row) > 10 else row[-1].strip()

            dup_key = (name.lower(), designation.lower(), joining_date.lower())
            if dup_key in seen_keys:
                duplicates += 1
                add_flag(flags, "DUPLICATE_FACULTY_ROW", "WARNING", f"Duplicate faculty row detected at Sr.No {sr_no}.")
            seen_keys.add(dup_key)

            rows_out.append({
                "srNo": sr_no,
                "name": name,
                "age": age,
                "designation": designation,
                "gender": gender,
                "qualification": qualification,
                "experienceMonths": exp_months,
                "currentlyWorking": currently_working,
                "joiningDate": joining_date,
                "leavingDate": leaving_date,
                "associationType": association_type,
                "sourcePage": t["page"],
            })

    regular = [r for r in rows_out if "regular" in r["associationType"].lower()]
    adhoc = [r for r in rows_out if "adhoc" in r["associationType"].lower() or "contract" in r["associationType"].lower()]
    reg_working = [r for r in regular if r["currentlyWorking"].lower() in ("yes", "y", "true")]
    reg_working_phd = [r for r in reg_working if "ph.d" in r["qualification"].lower() or "phd" in r["qualification"].lower()]

    summary = {
        "totalRows": len(rows_out),
        "regularCount": len(regular),
        "adhocCount": len(adhoc),
        "regularCurrentlyWorking": len(reg_working),
        "regularCurrentlyWorkingPhd": len(reg_working_phd),
        "duplicateCount": duplicates,
        "rows": rows_out,
    }

    if not rows_out:
        add_flag(flags, "MISSING_REQUIRED_FIELD", "ERROR", "Faculty Details table not found.")
        return make_section("facultyDetails", "Faculty Details", summary, pages, "\n".join(raw_chunks), flags, failed_rules=True)

    return make_section("facultyDetails", "Faculty Details", summary, pages, "\n".join(raw_chunks), flags)


def parse_dcs_pdf(pdf_path: str) -> Dict[str, Any]:
    try:
        pdf = pdfplumber.open(pdf_path)
    except Exception as exc:
        return {
            "ok": False,
            "errorCode": "CORRUPTED_PDF",
            "error": f"Unable to open PDF file: {exc}",
        }

    with pdf:
        if len(pdf.pages) == 0:
            return {
                "ok": False,
                "errorCode": "CORRUPTED_PDF",
                "error": "PDF has 0 pages.",
            }

        pages_text: List[str] = []
        scanned_pages: List[int] = []
        for idx, page in enumerate(pdf.pages):
            txt = page.extract_text() or ""
            pages_text.append(txt)
            if len(txt.strip()) < 30 and len(page.images or []) > 0:
                scanned_pages.append(idx + 1)

        header = parse_header(pages_text)
        if not header.get("isDcs"):
            return {
                "ok": False,
                "errorCode": "NOT_DCS_PDF",
                "error": "Uploaded PDF does not match the NIRF Data Capturing System (DCS) header.",
            }

        tables = collect_tables_with_context(pdf)

        sections = {
            "sanctionedIntake": parse_sanctioned_intake(tables),
            "studentStrength": parse_student_strength(tables),
            "placementHigherStudies": parse_placement_blocks(tables),
            "phdDetails": parse_phd_details(tables, pages_text),
            "capitalExpenditure": parse_expenditure(tables, "capital"),
            "operationalExpenditure": parse_expenditure(tables, "operational"),
            "patents": parse_patents(tables),
            "sponsoredResearch": parse_projects_or_consultancy(tables, "sponsoredResearch"),
            "consultancy": parse_projects_or_consultancy(tables, "consultancy"),
            "pcsFacilities": parse_pcs(tables),
            "facultyDetails": parse_faculty_table(tables),
        }

        all_flags: List[Dict[str, Any]] = []
        for sec in sections.values():
            all_flags.extend(sec["validationFlags"])

        missing_data_report = [
            {
                "field": "publications",
                "status": "NOT_IN_DCS_BY_DESIGN",
                "reason": "Research publications & citations (PU/QP) are fetched from Scopus/WoS by NIRF, not included in DCS PDF.",
            },
            {
                "field": "citations",
                "status": "NOT_IN_DCS_BY_DESIGN",
                "reason": "Citation metrics (QP) are not part of the NIRF DCS PDF.",
            },
            {
                "field": "perception",
                "status": "NOT_IN_DCS_BY_DESIGN",
                "reason": "Peer & Employer Perception (PR) is collected via NIRF survey, not included in DCS PDF.",
            },
        ]
        for sec_key, sec in sections.items():
            if sec["failedRules"]:
                missing_data_report.append({
                    "field": sec_key,
                    "status": "MISSING_REQUIRED",
                    "reason": f"Section '{sec['title']}' failed rule extraction or is missing required fields.",
                })

        return {
            "ok": True,
            "pageCount": len(pdf.pages),
            "scannedPages": scanned_pages,
            "header": header,
            "sections": sections,
            "validationFlags": all_flags,
            "missingDataReport": missing_data_report,
            "pageTexts": {str(i + 1): pages_text[i] for i in range(len(pages_text))},
        }


if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"ok": False, "errorCode": "INVALID_ARGS", "error": "Usage: parse_dcs_pdf.py <pdf_path>"}))
        sys.exit(1)
    result = parse_dcs_pdf(sys.argv[1])
    print(json.dumps(result, ensure_ascii=False))
