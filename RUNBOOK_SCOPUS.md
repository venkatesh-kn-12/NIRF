# Scopus Integration Runbook (Campus Wi-Fi & Local Execution)

## 1. Environment Variables (`.env.local` only — NEVER commit)
Verify `.env.local` is ignored by git (`git check-ignore -v .env.local`) and configure:

```env
SCOPUS_API_KEY=<your-elsevier-api-key>
SCOPUS_INSTTOKEN=<optional-institutional-token>
SCOPUS_AFIDS=<comma-separated-affiliation-ids>
GROQ_API_KEY=<optional-groq-key>
```

Never log, print, or commit API keys or InstTokens.

---

## 2. Elsevier API Terms & Data Minimization
- **Minimal metadata only:** Store only `eid`, `doi`, `title`, `year`, `doctype`, `sourceTitle`, `issn`, `citedByCount`, `snapshotDate`, `query`, and `authMode`.
- **No external redistribution:** Do not expose Scopus metadata outside the institution or commit fetched records to public repositories.
- **Rate limits & quota safety:**
  - `scopusClient.ts` enforces a `<= 5 req/s` rate limiter (below Elsevier's 9 req/s cap).
  - Exponential backoff retries on `429` and `5xx`.
  - Stops safely (`QUOTA_LOW_STOP`) when `X-RateLimit-Remaining <= 25`, saving a resumable cursor checkpoint in `scopuscheckpoints`.

---

## 3. Running on Campus Wi-Fi
1. Connect your laptop to the **DSATM Campus Wi-Fi** (institutional IP whitelist for Elsevier Scopus).
2. Run the preflight CLI:
   ```bash
   npm run scopus:preflight
   ```
   - Confirms `SCOPUS_API_KEY` validity, `COMPLETE` view entitlement (`count=1`), AF-ID document counts, `authMode` (`INSTTOKEN` or `IP_OR_APIKEY`), and `X-RateLimit-Remaining`.
   - `401 Unauthorized` → invalid/inactive `SCOPUS_API_KEY`.
   - `403 Forbidden` → not on campus IP whitelist and `SCOPUS_INSTTOKEN` is missing/unentitled.
3. Check MongoDB Atlas connectivity from campus Wi-Fi (campus firewalls sometimes block port `27017` / SRV DNS):
   - Test DNS/TCP to Atlas (`Resolve-DnsName` / `Test-NetConnection` on `cluster0.w3b8zex.mongodb.net:27017`).
   - If campus Wi-Fi blocks outbound `27017` to Atlas, run locally against local MongoDB (`mongodb://127.0.0.1:27017/mca_nirf_dcs_test`) while on campus Wi-Fi to stage & snapshot Scopus data, then sync when off campus.
4. Start the app locally (`npm run dev`), log in as `DEPARTMENT_ADMIN`, open `/scopus`, verify **Preflight Status**, click **Run Scopus Fetch**, review staged records, and click **Approve All Pending** to promote into `Publication`.

---

## 4. Metric Interpretation Labels
- **`SCOPUS_ONLY_ESTIMATE`:** `PU` and `QP` reflect Scopus-only data; official NIRF also uses Web of Science.
- **`LIFETIME_CITED_BY_NOT_WINDOWED`:** `citedby-count` from Scopus `STANDARD` view is lifetime cumulative citations, not 3-year windowed citations.
- **`TOP25P` and `Pret`:** Remain `PENDING_INPUT` unless verified quartile and retraction data are supplied.
- **Missing Key / Entitlement:** `PU` and `QP` remain `PENDING_INPUT` with an explicit reason and are never filled with `0`.
