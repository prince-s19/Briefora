import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

/**
 * Security & Privacy check (AGENTS.md §2.8, §4.2, BP §18):
 * Ensures no VITE_-prefixed secret names or known API key formats appear in client code or built dist/.
 */
const FORBIDDEN_PATTERNS = [
  /VITE_(?:GEMINI|GROQ|LAYA|JEV|API_KEY|SECRET|TOKEN)/,
  /GEMINI_API_KEY/,
  /GROQ_API_KEY/,
  /LAYA_API_KEY/,
  /JEV_API_KEY/,
  /AIza[0-9A-Za-z_-]{35}/,
  /gsk_[0-9A-Za-z]{20,}/,
  /lsk_live_[0-9A-Za-z_-]{15,}/,
];

const TARGET_DIRS = ['src', 'dist'];
const TARGET_FILES = ['index.html'];

function scanFile(filePath, findings) {
  const content = readFileSync(filePath, 'utf8');
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(content)) {
      findings.push(`${filePath}: matched forbidden pattern ${pattern}`);
    }
  }
}

function walkDir(dir, findings) {
  let entries;
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walkDir(full, findings);
    } else if (/\.(ts|tsx|js|mjs|css|html|json)$/.test(entry)) {
      scanFile(full, findings);
    }
  }
}

const findings = [];
for (const dir of TARGET_DIRS) {
  walkDir(dir, findings);
}
for (const file of TARGET_FILES) {
  try {
    scanFile(file, findings);
  } catch {
    // ignore missing optional files
  }
}

if (findings.length > 0) {
  console.error('Secret scan failed:');
  for (const f of findings) {
    console.error(' -', f);
  }
  process.exit(1);
}

console.log('Secret scan passed: no client-side secrets or forbidden patterns found.');
