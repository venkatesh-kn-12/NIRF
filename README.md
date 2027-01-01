# MCA NIRF Assist

**Evidence-first institutional reporting and analytics** · Academic project

A full-stack portal for collecting, reviewing and compiling institutional data against the NIRF Engineering methodology. The project separates data extraction and AI-assisted questions from deterministic metric calculations, so missing evidence need not become a fabricated score.

| Stack | Next.js · TypeScript · React · MongoDB / Mongoose · Python · pdfplumber |
| --- | --- |
| Focus | Data pipelines, review workflows, formula evaluation and retrieval-augmented Q&A |
| Status | Development / academic prototype; not an official NIRF ranking service |

## What the project demonstrates

- Evidence ingestion: CSV and DCS PDF imports, structured extraction, validation and review.
- Role-based contribution and approval flows for student, faculty, research and other records.
- Deterministic metric evaluation with traceable inputs and explicit unavailable-data states.
- Cycle-scoped retrieval-augmented Q&A over indexed records and methodology.
- Reports, exports, audit logs and optional Scopus-assisted research data workflows.

## Architecture

```mermaid
flowchart LR
  A[CSV and PDF evidence] --> B[Validation and extraction]
  B --> C[Reviewer approval]
  C --> D[(MongoDB)]
  D --> E[Deterministic metrics]
  D --> F[Cycle scoped retrieval]
  F --> G[AI assisted answers]
  E --> H[Reports and exports]
```

Next.js route handlers expose the application APIs. Python's pdfplumber extracts text and tables from machine-generated DCS PDFs. A configured model can assist with selected extraction failures when text is available; imported sections still go through review.

## Explore locally

Prerequisites: a supported Node.js release, pnpm, Python 3 with pdfplumber for PDF extraction, and a local MongoDB instance or dedicated development database.

```bash
git clone https://github.com/venkatesh-kn-12/NIRF.git
cd NIRF
pnpm install
```

Copy `.env.example` to `.env.local`, set your own development database URI and a unique session secret. Configure Gemini only if using the AI features. Never commit secrets or real institutional records.

```bash
python -m pip install pdfplumber
pnpm run dev
```

Open http://localhost:3000. On a fresh development database, use the initial admin setup flow. Try the workflow with synthetic records or already-public methodology documents.

## Verification

```bash
pnpm exec tsx tests/metric-formulas.test.ts
pnpm exec tsx tests/models-validators.test.ts
pnpm run build
```

Integration and DCS benchmark tests require their documented dedicated test database. Do not run them against a live institutional database. See [peer testing guide](PEER_TESTING_GUIDE.md).

## Repository guide

| Path | Purpose |
| --- | --- |
| `src/app/` | Pages and API route handlers |
| `src/services/` | Calculation, review, DCS, RAG and reporting services |
| `scripts/` | Python PDF parser and operational scripts |
| `tests/` | Formula, API, access-control and evaluation tests |
| `research/` | Separate experimental historical-ranking pipeline |

## Further reading

- [Metric reference notes](docs/metric-reference.md) — existing methodology notes; verify against official publications.
- [Scopus runbook](RUNBOOK_SCOPUS.md)
- [Historical prediction module](docs/PREDICTION_MODULE.md) — data preparation only; model training is not presented as complete.

This prototype is designed to assist reporting and auditability. Results are conditional on validated source coverage; incomplete data, missing external metrics and official perception scores must not be fabricated.
