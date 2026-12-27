import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/**
 * Computes percent agreement and Cohen's kappa (unweighted) between two independent
 * annotator label files (Round 3 WP-6; BP §24).
 *
 * Input format (JSON array):
 *   [{ "id": "en-01", "slot": "deadline", "label": "Unclear" }, ...]
 *
 * Metric choice: Cohen's kappa adjusts for chance agreement across the 3-class
 * label space (Confirmed, Unclear, Missing) and is reported alongside raw percent agreement.
 */
export function computeAgreement(annotationsA, annotationsB) {
  const keyOf = (row) => `${row.id}::${row.slot ?? '_'}`;
  const mapA = new Map(annotationsA.map((r) => [keyOf(r), r.label]));
  const mapB = new Map(annotationsB.map((r) => [keyOf(r), r.label]));

  const sharedKeys = [...mapA.keys()].filter((k) => mapB.has(k)).sort();
  const total = sharedKeys.length;
  if (total === 0) {
    return { total: 0, agreed: 0, percentAgreement: 0, cohensKappa: 0, disagreements: [] };
  }

  const labels = [...new Set([...mapA.values(), ...mapB.values()])];
  const countsA = new Map(labels.map((l) => [l, 0]));
  const countsB = new Map(labels.map((l) => [l, 0]));
  const disagreements = [];
  let agreed = 0;

  for (const k of sharedKeys) {
    const a = mapA.get(k);
    const b = mapB.get(k);
    countsA.set(a, (countsA.get(a) ?? 0) + 1);
    countsB.set(b, (countsB.get(b) ?? 0) + 1);
    if (a === b) {
      agreed += 1;
    } else {
      disagreements.push({ key: k, annotatorA: a, annotatorB: b });
    }
  }

  const po = agreed / total;
  let pe = 0;
  for (const l of labels) {
    pe += ((countsA.get(l) ?? 0) / total) * ((countsB.get(l) ?? 0) / total);
  }
  const kappa = pe === 1 ? 1 : (po - pe) / (1 - pe);

  return {
    total,
    agreed,
    percentAgreement: Number((po * 100).toFixed(2)),
    cohensKappa: Number(kappa.toFixed(4)),
    disagreements,
  };
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (isMain) {
  const [, , fileA, fileB] = process.argv;
  if (!fileA || !fileB) {
    console.error('Usage: node scripts/gold-agreement.mjs <annotatorA.json> <annotatorB.json>');
    process.exit(1);
  }
  const a = JSON.parse(readFileSync(fileA, 'utf8'));
  const b = JSON.parse(readFileSync(fileB, 'utf8'));
  console.log(JSON.stringify(computeAgreement(a, b), null, 2));
}
