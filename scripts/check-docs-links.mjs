import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/**
 * Checks relative markdown links in active docs and verifies ASK_USER.md Q-ID references exist
 * (Round 3 WP-12).
 */
const DOC_FILES = [
  'AGENTS.md',
  'ASK_USER.md',
  'README.md',
  'CHANGELOG.md',
  'docs/decisions.md',
  'docs/operations.md',
  'docs/labelling-guide.md',
  'docs/data-consent.md',
  'docs/plans/stage2-plan.md',
  'docs/architecture.md',
  'docs/api-reference.md',
  'docs/data-model.md',
  'docs/testing-guide.md',
  'reports/stage0-baseline.md',
  'tests/device/dictation-checklist.md',
  'tests/manual/verification-checklist.md',
  'tests/usability/usability-script.md',
];

const OPTIONAL_DOC_FILES = ['reports/reliability-matrix.md'];

const askUserText = existsSync('ASK_USER.md') ? readFileSync('ASK_USER.md', 'utf8') : '';
const definedQIds = new Set([...askUserText.matchAll(/^Q-(\d{3})\b/gm)].map((m) => `Q-${m[1]}`));

const errors = [];
const filesToCheck = [...DOC_FILES, ...OPTIONAL_DOC_FILES.filter((file) => existsSync(file))];

for (const file of filesToCheck) {
  if (!existsSync(file)) {
    errors.push(`Missing doc file: ${file}`);
    continue;
  }
  const content = readFileSync(file, 'utf8');
  const dir = path.dirname(file);

  // Check relative markdown links like [text](./foo.md) or [text](docs/bar.md)
  for (const match of content.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)) {
    const rawTarget = match[1].trim();
    if (
      rawTarget.startsWith('http://') ||
      rawTarget.startsWith('https://') ||
      rawTarget.startsWith('mailto:') ||
      rawTarget.startsWith('#')
    ) {
      continue;
    }
    const cleanTarget = rawTarget.split('#')[0];
    if (!cleanTarget) continue;
    const resolved = path.resolve(dir, cleanTarget);
    if (!existsSync(resolved)) {
      errors.push(`${file}: broken relative link -> ${rawTarget}`);
    }
  }

  // Check Q-NNN references point to real entries in ASK_USER.md
  for (const qMatch of content.matchAll(/\bQ-(\d{3})\b/g)) {
    const qId = `Q-${qMatch[1]}`;
    if (!definedQIds.has(qId)) {
      errors.push(`${file}: references undefined ASK_USER id ${qId}`);
    }
  }
}

if (errors.length > 0) {
  console.error('Docs link/reference check failed:');
  for (const err of errors) {
    console.error(' -', err);
  }
  process.exit(1);
}

console.log(
  `Docs link/reference check passed (${String(filesToCheck.length)} files, ${String(definedQIds.size)} Q-IDs).`,
);
