import fs from "node:fs";
import path from "node:path";
import {
  DataSourceType,
  importMatchesFromCsv,
  importMatchesFromJson,
} from "../lib/bulk-import";

function getArg(name: string): string | undefined {
  const idx = process.argv.indexOf(name);
  if (idx !== -1 && idx + 1 < process.argv.length) {
    return process.argv[idx + 1];
  }
  return undefined;
}

const inputPath = getArg("--input");
const outDir = getArg("--out") ?? path.resolve(process.cwd(), "..", "volleyrate-data");
const sourceArg = getArg("--source") as DataSourceType | undefined;
const allowInRepo = process.argv.includes("--allow-in-repo");

if (!inputPath) {
  console.error(
    "Usage: npx tsx scripts/bulk-import.ts --input <matches.csv|matches.json> [--out <external-dir>] [--source volleystation_format_a|vblineup|csv|json]"
  );
  process.exit(1);
}

const resolvedOut = path.resolve(outDir);
const repoRoot = path.resolve(process.cwd());
if (!allowInRepo && resolvedOut.startsWith(repoRoot)) {
  console.error(
    `Refusing to write imported match data inside the public repository (${resolvedOut}).\nUse an external folder (default: ../volleyrate-data).`
  );
  process.exit(1);
}

const raw = fs.readFileSync(path.resolve(inputPath), "utf8");
const isCsv = inputPath.toLowerCase().endsWith(".csv");
const report = isCsv
  ? importMatchesFromCsv(raw, sourceArg ?? "csv")
  : importMatchesFromJson(raw, sourceArg ?? "json");

fs.mkdirSync(resolvedOut, { recursive: true });
const outFile = path.join(
  resolvedOut,
  `imported-${new Date().toISOString().replace(/[:.]/g, "-")}.json`
);
fs.writeFileSync(outFile, JSON.stringify(report, null, 2), "utf8");

console.log(`Imported ${report.totalRecords} match record(s) -> ${outFile}`);
console.log(
  `  Complete: ${report.completeRecords} | Incomplete: ${report.incompleteRecords} | With discrepancies: ${report.recordsWithDiscrepancies}`
);
for (const rec of report.records) {
  if (rec.discrepancies.length > 0) {
    console.log(`  [!] ${rec.id} (${rec.source}):`);
    for (const d of rec.discrepancies) {
      console.log(`      - ${d}`);
    }
  }
}
