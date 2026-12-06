import fsSync from "node:fs";
import path from "node:path";

const envPath = path.join(process.cwd(), ".env.local");
if (fsSync.existsSync(envPath)) {
  for (const line of fsSync.readFileSync(envPath, "utf-8").split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^['"]|['"]$/g, "");
  }
}

import { runScopusPreflight } from "../src/services/scopus/scopusClient";

async function main() {
  const result = await runScopusPreflight();
  // Never print raw API keys or InstTokens
  console.log("=== SCOPUS PREFLIGHT ===");
  console.log("Key Configured:", result.keyConfigured);
  console.log("Auth Mode:     ", result.authMode);
  console.log("COMPLETE View: ", result.entitledCompleteView);
  console.log("Quota Rem.:    ", result.quotaRemaining ?? "unknown");
  console.log("Quota Reset:   ", result.quotaResetAt ?? "unknown");
  console.log("AF-IDs:        ", JSON.stringify(result.afidResults));
  console.log("Message:       ", result.message);

  if (!result.ok) {
    process.exit(1);
  }
}

main().catch((err) => {
  console.error("Preflight error:", err instanceof Error ? err.message : err);
  process.exit(1);
});
