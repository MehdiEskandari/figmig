import { readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

const [reportDirectory, outputPath] = process.argv.slice(2);

if (!reportDirectory || !outputPath) {
  console.error('Usage: node merge-gitleaks-reports.mjs <batch-directory> <output-path>');
  process.exit(2);
}

const reportNames = (await readdir(reportDirectory))
  .filter((name) => /^batch-\d+\.json$/.test(name))
  .sort();

if (reportNames.length === 0) {
  throw new Error(`No Gitleaks batch reports found in ${reportDirectory}`);
}

const findings = [];
for (const reportName of reportNames) {
  const reportPath = path.join(reportDirectory, reportName);
  const report = JSON.parse(await readFile(reportPath, 'utf8'));
  if (!Array.isArray(report)) {
    throw new Error(`Expected ${reportPath} to contain a JSON array`);
  }
  findings.push(...report);
}

await writeFile(outputPath, `${JSON.stringify(findings, null, 2)}\n`, { mode: 0o600 });
console.log(`Merged ${reportNames.length} Gitleaks batches (${findings.length} findings).`);
