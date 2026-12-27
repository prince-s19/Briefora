import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * Security & Privacy check (AGENTS.md §2.8, §4.2, BP §18; Round 3 WP-11):
 * Ensures no client-prefixed secret names, server env var names, or known API key formats
 * appear in client code or built dist/.
 */
export const FORBIDDEN_PATTERNS = [
  /VITE_(?:GEMINI|GROQ|LAYA|JEV|UPSTASH|KV_REST|API_KEY|SECRET|TOKEN)/,
  /GEMINI_API_KEY/,
  /GROQ_API_KEY/,
  /LAYA_API_KEY/,
  /JEV_API_KEY/,
  /UPSTASH_REDIS_REST_TOKEN/,
  /KV_REST_API_TOKEN/,
  /AIza[0-9A-Za-z_-]{35}/,
  /gsk_[0-9A-Za-z]{20,}/,
  /lsk_live_[0-9A-Za-z_-]{15,}/,
  /(?:UPSTASH|KV_REST)[^\n]{0,40}AX[A-Za-z0-9_-]{24,}={0,2}|Bearer\s+AX[A-Za-z0-9_-]{24,}={0,2}/,
];

const TARGET_DIRS = ['src', 'dist'];
const TARGET_FILES = ['index.html'];

export function scanContent(filePath, content) {
  const findings = [];
  for (const pattern of FORBIDDEN_PATTERNS) {
    if (pattern.test(content)) {
      findings.push(`${filePath}: matched forbidden pattern ${pattern}`);
    }
  }
  return findings;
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
      const content = readFileSync(full, 'utf8');
      findings.push(...scanContent(full, content));
    }
  }
}

export function runSecretScan(targetDirs = TARGET_DIRS, targetFiles = TARGET_FILES) {
  const findings = [];
  for (const dir of targetDirs) {
    walkDir(dir, findings);
  }
  for (const file of targetFiles) {
    try {
      const content = readFileSync(file, 'utf8');
      findings.push(...scanContent(file, content));
    } catch {
      // ignore missing optional files
    }
  }
  return findings;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];

if (isMain) {
  const findings = runSecretScan();
  if (findings.length > 0) {
    console.error('Secret scan failed:');
    for (const f of findings) {
      console.error(' -', f);
    }
    process.exit(1);
  }
  console.log('Secret scan passed: no client-side secrets or forbidden patterns found.');
}
