# NIRF Prediction Module

## Status Table

| Step | Scope | Status | Notes |
| --- | --- | --- | --- |
| **Step 1** | Data Pipeline (`research/nirf_prediction/`, download 2016–2025 HTML, parse CSV, validate weights, build panel) | `DONE` | 1,400 rows (2016–2025), 0 nulls, 0 dups; 912 panel rows (`nirf_engineering_panel.csv`). No models. |
| **Step 2** | Modeling & Evaluation (Gate — awaits user approval after Step 1) | `GATE` | Stopped at Step 1 gate. |

## Change Log
- **2026-12-06:** Initialized `docs/PREDICTION_MODULE.md` and started Step 1 (Data Pipeline).
- **2026-12-06:** Completed Step 1: downloaded 2016–2025 NIRF Engineering HTMLs (`research/data/raw/` + SHA-256 `manifest.json`), parsed 1,400 rows to `research/data/nirf_engineering.csv`, validated per-year weights (`0.30/0.30/0.20/0.10/0.10`), built 912-row `t -> t+1` panel (`research/data/nirf_engineering_panel.csv`), and stopped at Step 1 gate.
