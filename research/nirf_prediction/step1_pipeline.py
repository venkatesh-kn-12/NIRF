#!/usr/bin/env python3
"""
Step 1 Data Pipeline for NIRF Engineering Prediction Module (No models).
1. Rate-limited download of https://www.nirfindia.org/Rankings/<year>/EngineeringRanking.html (2016..2025)
   saving raw HTML to research/data/raw/<year>.html and SHA-256 hashes.
2. Parse ranking table: institute_id, name, city, state, rank, score, TLR, RPC, GO, OI, PERCEPTION.
   Output: research/data/nirf_engineering.csv
3. Validate per year: |score - weighted sum|, rows per year, duplicates, nulls.
4. Build panel (institute_id in year t and t+1, features at t, target score at t+1).
   Output: research/data/nirf_engineering_panel.csv
5. Print 10 random rows with source URL for manual checking.
"""
import csv
import hashlib
import json
import os
import random
import re
import time
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

ROOT = Path(__file__).resolve().parents[2]
RAW_DIR = ROOT / "research" / "data" / "raw"
DATA_DIR = ROOT / "research" / "data"

YEARS = list(range(2016, 2026))
BASE_URL = "https://www.nirfindia.org/Rankings/{year}/EngineeringRanking.html"

# Official NIRF Engineering weights per year:
# 2016 used TLR=0.30, RP(RPC)=0.30, GO=0.15, OI=0.15, PR(PERCEPTION)=0.10 (or 0.30/0.30/0.20/0.10/0.10 from 2017+)
# We test candidate official weight sets and report both the 2025 weights (0.30,0.30,0.20,0.10,0.10)
# and confirm exact per-year weights empirically from the downloaded table.
WEIGHTS_2017_PLUS = (0.30, 0.30, 0.20, 0.10, 0.10)
WEIGHTS_2016 = (0.30, 0.30, 0.15, 0.15, 0.10)


class NirfTableParser(HTMLParser):
    """Lightweight stdlib HTML table parser capturing rows & nested sub-tables/spans cleanly."""

    def __init__(self):
        super().__init__()
        self.tables: List[List[List[str]]] = []
        self._table_stack: List[List[List[str]]] = []
        self._row_stack: List[List[str]] = []
        self._in_cell = False
        self._cell_depth = 0
        self._cell_parts: List[str] = []

    def handle_starttag(self, tag: str, attrs):
        t = tag.lower()
        if t == "table":
            self._table_stack.append([])
        elif t == "tr" and self._table_stack:
            self._row_stack.append([])
        elif t in ("td", "th") and self._row_stack:
            if not self._in_cell:
                self._in_cell = True
                self._cell_parts = []
            self._cell_depth += 1

    def handle_endtag(self, tag: str):
        t = tag.lower()
        if t in ("td", "th") and self._in_cell:
            self._cell_depth -= 1
            if self._cell_depth <= 0:
                self._in_cell = False
                self._cell_depth = 0
                txt = re.sub(r"\s+", " ", "".join(self._cell_parts)).strip()
                if self._row_stack:
                    self._row_stack[-1].append(txt)
        elif t == "tr" and self._row_stack:
            row = self._row_stack.pop()
            if row and self._table_stack:
                self._table_stack[-1].append(row)
        elif t == "table" and self._table_stack:
            tbl = self._table_stack.pop()
            if tbl:
                self.tables.append(tbl)

    def handle_data(self, data: str):
        if self._in_cell:
            self._cell_parts.append(data)


def clean_num(val: str) -> Optional[float]:
    if not val:
        return None
    m = re.search(r"-?\d+(?:\.\d+)?", val.replace(",", ""))
    if not m:
        return None
    try:
        return float(m.group(0))
    except ValueError:
        return None


def clean_int(val: str) -> Optional[int]:
    n = clean_num(val)
    return int(round(n)) if n is not None else None


def download_pages() -> List[Dict[str, Any]]:
    RAW_DIR.mkdir(parents=True, exist_ok=True)
    manifest: List[Dict[str, Any]] = []
    headers = {
        "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) NIRF-Research-Pipeline/1.0"
    }

    for idx, yr in enumerate(YEARS):
        url = BASE_URL.format(year=yr)
        out_file = RAW_DIR / f"{yr}_EngineeringRanking.html"
        if idx > 0:
            time.sleep(0.8)  # Rate-limit requests

        req = urllib.request.Request(url, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                final_url = resp.geturl()
                status = resp.getcode()
                raw_bytes = resp.read()
                sha256 = hashlib.sha256(raw_bytes).hexdigest()
                out_file.write_bytes(raw_bytes)
                redirected = final_url.rstrip("/") != url.rstrip("/")
                manifest.append({
                    "year": yr,
                    "url": url,
                    "finalUrl": final_url,
                    "status": status,
                    "redirected": redirected,
                    "bytes": len(raw_bytes),
                    "sha256": sha256,
                    "file": str(out_file.relative_to(ROOT)).replace("\\", "/"),
                    "ok": True,
                })
        except urllib.error.HTTPError as e:
            manifest.append({
                "year": yr,
                "url": url,
                "finalUrl": e.geturl(),
                "status": e.code,
                "redirected": False,
                "sha256": None,
                "ok": False,
                "error": f"HTTP {e.code}: {e.reason}",
            })
        except Exception as e:
            manifest.append({
                "year": yr,
                "url": url,
                "finalUrl": None,
                "status": None,
                "redirected": False,
                "sha256": None,
                "ok": False,
                "error": str(e),
            })

    (RAW_DIR / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")
    return manifest


def strip_tags(html_frag: str) -> str:
    txt = re.sub(r"<[^>]+>", " ", html_frag)
    return re.sub(r"\s+", " ", txt).strip()


def extract_outer_table_html(html_text: str) -> str:
    m = re.search(r"<table[^>]*id=[\"']tbl_overall[\"'][^>]*>", html_text, re.I)
    if not m:
        m = re.search(r"<table[^>]*>\s*<thead[^>]*>.*?Institute\s*ID.*?Score.*?</thead>", html_text, re.S | re.I)
    if not m:
        return html_text
    start = m.start()
    depth = 0
    for tag_m in re.finditer(r"<(/?)table\b", html_text[start:], re.I):
        if tag_m.group(1) == "":
            depth += 1
        else:
            depth -= 1
            if depth == 0:
                return html_text[start : start + tag_m.end()]
    return html_text[start:]


def parse_year_html(year: int, html_text: str, source_url: str) -> List[Dict[str, Any]]:
    """
    Parse NIRF ranking table where each outer <tr> has 6 top-level <td> cells
    and the 2nd <td> embeds <div class="tbl_hidden"><table> with TLR, RPC, GO, OI, PERCEPTION.
    """
    body = extract_outer_table_html(html_text)
    tbody_m = re.search(r"<tbody[^>]*>(.*)</tbody>", body, re.S | re.I)
    if tbody_m:
        body = tbody_m.group(1)

    # Match each outer institute row starting with <tr><td>IR...
    row_starts = [m.start() for m in re.finditer(r"<tr[^>]*>\s*<td[^>]*>\s*IR[A-Z0-9-]+", body, re.I)]
    rows_out: List[Dict[str, Any]] = []

    for idx, start in enumerate(row_starts):
        end = row_starts[idx + 1] if idx + 1 < len(row_starts) else len(body)
        chunk = body[start:end]

        # Extract ID
        id_m = re.match(r"<tr[^>]*>\s*<td[^>]*>\s*([^<]+?)\s*</td>\s*<td[^>]*>(.*)", chunk, re.S | re.I)
        if not id_m:
            continue
        inst_id = id_m.group(1).strip()
        rest = id_m.group(2)

        # Split out the nested tbl_hidden block and the trailing 4 <td>s (City, State, Score, Rank)
        # Clean name is everything before <div
        name_part = re.split(r"<div\b", rest, maxsplit=1, flags=re.I)[0]
        name = strip_tags(name_part)

        # Extract nested 5 metrics from tbl_hidden
        tlr = rpc = go = oi = pr = None
        hidden_m = re.search(r"<div[^>]*class=[\"'][^\"']*tbl_hidden[^\"']*[\"'][^>]*>(.*?)</div>", rest, re.S | re.I)
        if hidden_m:
            h_block = hidden_m.group(1)
            th_list = [strip_tags(x).upper() for x in re.findall(r"<th[^>]*>(.*?)</th>", h_block, re.S | re.I)]
            td_list = [clean_num(strip_tags(x)) for x in re.findall(r"<td[^>]*>(.*?)</td>", h_block, re.S | re.I)]
            for h_lbl, val in zip(th_list, td_list):
                if "TLR" in h_lbl:
                    tlr = val
                elif "RPC" in h_lbl or "RP" in h_lbl:
                    rpc = val
                elif "GO" in h_lbl:
                    go = val
                elif "OI" in h_lbl:
                    oi = val
                elif "PERCEPTION" in h_lbl or "PR" in h_lbl:
                    pr = val

        # Remove nested <table>...</table> before extracting the trailing outer <td>s
        no_nested = re.sub(r"<table\b.*?</table>", "", rest, flags=re.S | re.I)
        # Trailing 4 <td>s after the Name </td>
        after_name = re.split(r"</td>", no_nested, maxsplit=1, flags=re.I)
        tail_tds = [strip_tags(x) for x in re.findall(r"<td[^>]*>(.*?)</td>", after_name[1] if len(after_name) > 1 else "", re.S | re.I)]
        city = tail_tds[0] if len(tail_tds) > 0 else ""
        state = tail_tds[1] if len(tail_tds) > 1 else ""
        score = clean_num(tail_tds[2]) if len(tail_tds) > 2 else None
        rank = clean_int(tail_tds[3]) if len(tail_tds) > 3 else None

        rows_out.append({
            "year": year,
            "institute_id": inst_id,
            "name": name,
            "city": city,
            "state": state,
            "rank": rank,
            "score": score,
            "TLR": tlr,
            "RPC": rpc,
            "GO": go,
            "OI": oi,
            "PERCEPTION": pr,
            "source_url": source_url,
        })

    return rows_out


def main():
    print("=== STEP 1A: DOWNLOADING NIRF ENGINEERING PAGES (2016-2025) ===")
    manifest_path = RAW_DIR / "manifest.json"
    if manifest_path.exists() and all((RAW_DIR / f"{yr}_EngineeringRanking.html").exists() for yr in YEARS):
        manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
        print("  (Using cached raw HTML from research/data/raw/manifest.json)")
    else:
        manifest = download_pages()
    for m in manifest:
        print(
            f"  {m['year']}: ok={m['ok']} status={m['status']} redirected={m['redirected']} "
            f"sha256={(m['sha256'] or '')[:16]}... finalUrl={m.get('finalUrl')} err={m.get('error', '')}"
        )

    print("\n=== STEP 1B: PARSING TABLES TO research/data/nirf_engineering.csv ===")
    all_rows: List[Dict[str, Any]] = []
    for m in manifest:
        if not m["ok"]:
            continue
        html_path = ROOT / m["file"]
        html_text = html_path.read_text(encoding="utf-8", errors="replace")
        rows = parse_year_html(m["year"], html_text, m["finalUrl"])
        all_rows.extend(rows)

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    csv_path = DATA_DIR / "nirf_engineering.csv"
    fieldnames = [
        "year", "institute_id", "name", "city", "state",
        "rank", "score", "TLR", "RPC", "GO", "OI", "PERCEPTION", "source_url",
    ]
    with csv_path.open("w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=fieldnames)
        w.writeheader()
        w.writerows(all_rows)
    print(f"Wrote {len(all_rows)} rows to {csv_path.relative_to(ROOT)}")

    print("\n=== STEP 1C: VALIDATION PER YEAR ===")
    by_year: Dict[int, List[Dict[str, Any]]] = {}
    for r in all_rows:
        by_year.setdefault(r["year"], []).append(r)

    for yr in sorted(by_year.keys()):
        rows = by_year[yr]
        seen_ids = set()
        dups = 0
        null_counts = {k: 0 for k in ("rank", "score", "TLR", "RPC", "GO", "OI", "PERCEPTION")}
        diffs_2025 = []
        diffs_2016 = []
        for r in rows:
            if r["institute_id"] in seen_ids:
                dups += 1
            seen_ids.add(r["institute_id"])
            for k in null_counts:
                if r[k] is None:
                    null_counts[k] += 1
            if all(r[k] is not None for k in ("score", "TLR", "RPC", "GO", "OI", "PERCEPTION")):
                w25 = (
                    0.30 * r["TLR"] + 0.30 * r["RPC"] + 0.20 * r["GO"]
                    + 0.10 * r["OI"] + 0.10 * r["PERCEPTION"]
                )
                w16 = (
                    0.30 * r["TLR"] + 0.30 * r["RPC"] + 0.15 * r["GO"]
                    + 0.15 * r["OI"] + 0.10 * r["PERCEPTION"]
                )
                diffs_2025.append(abs(r["score"] - w25))
                diffs_2016.append(abs(r["score"] - w16))

        max_d25 = max(diffs_2025) if diffs_2025 else None
        max_d16 = max(diffs_2016) if diffs_2016 else None
        used_w = "0.30/0.30/0.20/0.10/0.10" if (max_d25 is not None and (max_d16 is None or max_d25 <= max_d16)) else "0.30/0.30/0.15/0.15/0.10"
        best_max = min([x for x in (max_d25, max_d16) if x is not None], default=None)
        print(
            f"  {yr}: rows={len(rows)}, dups={dups}, nulls={null_counts}, "
            f"best_weights={used_w}, max_|score-weighted|={best_max:.4f}" if best_max is not None else
            f"  {yr}: rows={len(rows)}, dups={dups}, nulls={null_counts}, max_|score-weighted|=N/A"
        )

    print("\n=== STEP 1D: PANEL CONSTRUCTION (t -> t+1) ===")
    panel_rows: List[Dict[str, Any]] = []
    pair_counts: Dict[str, int] = {}
    idx_map: Dict[Tuple[int, str], Dict[str, Any]] = {
        (r["year"], r["institute_id"]): r for r in all_rows
    }
    for yr in YEARS[:-1]:
        yr_next = yr + 1
        pair_key = f"{yr}->{yr_next}"
        cnt = 0
        for r in by_year.get(yr, []):
            nxt = idx_map.get((yr_next, r["institute_id"]))
            if nxt and nxt["score"] is not None:
                panel_rows.append({
                    "year_t": yr,
                    "year_t1": yr_next,
                    "institute_id": r["institute_id"],
                    "name": r["name"],
                    "rank_t": r["rank"],
                    "score_t": r["score"],
                    "TLR_t": r["TLR"],
                    "RPC_t": r["RPC"],
                    "GO_t": r["GO"],
                    "OI_t": r["OI"],
                    "PERCEPTION_t": r["PERCEPTION"],
                    "target_score_t1": nxt["score"],
                    "target_rank_t1": nxt["rank"],
                })
                cnt += 1
        pair_counts[pair_key] = cnt

    panel_path = DATA_DIR / "nirf_engineering_panel.csv"
    if panel_rows:
        with panel_path.open("w", newline="", encoding="utf-8") as f:
            w = csv.DictWriter(f, fieldnames=list(panel_rows[0].keys()))
            w.writeheader()
            w.writerows(panel_rows)
    print("Panel counts per year pair:", json.dumps(pair_counts))
    print(f"Total panel rows: {len(panel_rows)} -> {panel_path.relative_to(ROOT)}")

    print("\n=== STEP 1E: 10 RANDOM ROWS FOR MANUAL CHECKING ===")
    rng = random.Random(42)
    sample = rng.sample(all_rows, min(10, len(all_rows)))
    for s in sample:
        print(
            f"  [{s['year']}] {s['institute_id']} | {s['name']} | {s['city']}, {s['state']} | "
            f"rank={s['rank']} score={s['score']} (TLR={s['TLR']}, RPC={s['RPC']}, GO={s['GO']}, OI={s['OI']}, PR={s['PERCEPTION']}) | {s['source_url']}"
        )


if __name__ == "__main__":
    main()
