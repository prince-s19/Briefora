import { writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

/**
 * Calibrates Laya Studio `/v1/systemone` (`noul`) confidence thresholds against labelled
 * claim-quote pairs via Briefora's `/api/confidence` endpoint (never reads or prints API keys).
 *
 * Usage:
 *   node scripts/calibrate-laya-thresholds.mjs --url https://usebriefora.vercel.app
 */

const args = process.argv.slice(2);
const urlFlag = args.indexOf('--url');
const BASE_URL =
  urlFlag >= 0 && args[urlFlag + 1]
    ? args[urlFlag + 1].replace(/\/$/, '')
    : 'https://usebriefora.vercel.app';
const OUT_PATH = resolve('reports/laya-calibration.json');

const BASE_TEXT =
  "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.";

// 20 labelled claim-quote pairs: 10 directly supported (true), 10 weak/mismatched (false)
const CALIBRATION_PAIRS = [
  {
    id: 'pos-1',
    label: 'Confirmed',
    point: 'Website for a bakery',
    quote: 'website quickly for my bakery.',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-2',
    label: 'Confirmed',
    point: 'Includes homepage and contact page',
    quote: 'Homepage and contact page at least.',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-3',
    label: 'Confirmed',
    point: 'Must work on mobile phones',
    quote: 'Must work on phones.',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-4',
    label: 'Confirmed',
    point: 'Half payment upfront',
    quote: 'Budget 15k, half now.',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-5',
    label: 'Unclear',
    point: 'Target launch before Diwali',
    quote: "Let's launch before Diwali.",
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-6',
    label: 'Unclear',
    point: 'Logo coming next week from cousin',
    quote: 'Logo coming next week from my cousin.',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-7',
    label: 'Unclear',
    point: 'Modern style requested without reference',
    quote: 'Need a modern website',
    text: BASE_TEXT,
    expected: true,
  },
  {
    id: 'pos-8',
    label: 'Confirmed',
    point: '2 rounds of revisions included',
    quote: '2 rounds of revisions included.',
    text: 'Build a clinic site. 2 rounds of revisions included. Launch in 30 days.',
    expected: true,
  },
  {
    id: 'pos-9',
    label: 'Confirmed',
    point: 'Client provides all photos',
    quote: 'We will provide all photos.',
    text: 'Portfolio website with gallery. We will provide all photos.',
    expected: true,
  },
  {
    id: 'pos-10',
    label: 'Confirmed',
    point: 'Domain already owned by client',
    quote: 'Domain already owned.',
    text: 'Store site with catalog. Domain already owned.',
    expected: true,
  },

  // Negatives (quote does NOT back the claim)
  {
    id: 'neg-1',
    label: 'Confirmed',
    point: 'Includes full e-commerce checkout and payments',
    quote: 'Homepage and contact page at least.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-2',
    label: 'Confirmed',
    point: 'Unlimited revision rounds included',
    quote: 'Must work on phones.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-3',
    label: 'Confirmed',
    point: 'Hosting is free for 5 years',
    quote: 'Budget 15k, half now.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-4',
    label: 'Confirmed',
    point: 'Exact launch date confirmed as January 1',
    quote: "Let's launch before Diwali.",
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-5',
    label: 'Confirmed',
    point: 'Currency confirmed as USD',
    quote: 'Budget 15k, half now.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-6',
    label: 'Confirmed',
    point: 'Freelancer will design the logo for free',
    quote: 'Logo coming next week from my cousin.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-7',
    label: 'Confirmed',
    point: 'SEO and Google Ads management included',
    quote: 'Need a modern website quickly for my bakery.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-8',
    label: 'Confirmed',
    point: 'Mobile app for iOS and Android included',
    quote: 'Must work on phones.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-9',
    label: 'Confirmed',
    point: 'Client will write all blog articles weekly',
    quote: 'Homepage and contact page at least.',
    text: BASE_TEXT,
    expected: false,
  },
  {
    id: 'neg-10',
    label: 'Confirmed',
    point: 'Partner Anita has final sign-off authority',
    quote: 'Logo coming next week from my cousin.',
    text: BASE_TEXT,
    expected: false,
  },
];

const scored = [];
for (const pair of CALIBRATION_PAIRS) {
  const res = await fetch(`${BASE_URL}/api/confidence`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      point: pair.point,
      label: pair.label,
      quote: pair.quote,
      text: pair.text,
    }),
  });
  if (!res.ok) {
    console.log(`Skipped ${pair.id}: HTTP ${res.status}`);
    continue;
  }
  const data = await res.json();
  if (typeof data.score === 'number') {
    scored.push({ id: pair.id, expected: pair.expected, score: data.score });
    console.log(`${pair.id} expected=${pair.expected} score=${data.score.toFixed(4)}`);
  }
  // Stay well under 20 req/min default limit when testing live
  await new Promise((r) => setTimeout(r, 3200));
}

const sweep = [];
for (let t = 0.3; t <= 0.901; t += 0.05) {
  const threshold = Number(t.toFixed(2));
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const row of scored) {
    const pred = row.score >= threshold;
    if (pred && row.expected) tp++;
    else if (pred && !row.expected) fp++;
    else if (!pred && !row.expected) tn++;
    else fn++;
  }
  const precision = tp + fp > 0 ? tp / (tp + fp) : 0;
  const recall = tp + fn > 0 ? tp / (tp + fn) : 0;
  const f1 = precision + recall > 0 ? (2 * precision * recall) / (precision + recall) : 0;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : 0;
  sweep.push({
    threshold,
    tp,
    fp,
    tn,
    fn,
    precision: Number(precision.toFixed(3)),
    recall: Number(recall.toFixed(3)),
    f1: Number(f1.toFixed(3)),
    fpr: Number(fpr.toFixed(3)),
  });
}

// Pick auto_apply threshold minimizing false positives while maximizing F1 (prefer FPR <= 0.15)
const safeCandidates = sweep.filter((s) => s.fpr <= 0.15);
const bestAuto = (safeCandidates.length > 0 ? safeCandidates : sweep).reduce((a, b) =>
  b.f1 > a.f1 ? b : a,
);
const bestF1 = sweep.reduce((a, b) => (b.f1 > a.f1 ? b : a));

const positivesCount = scored.filter((s) => s.expected).length;
const negativesCount = scored.filter((s) => !s.expected).length;
const hasBalancedSample = positivesCount >= 5 && negativesCount >= 5;

const output = {
  endpoint: `${BASE_URL}/api/confidence`,
  pairsScored: scored.length,
  pairsTotal: CALIBRATION_PAIRS.length,
  positivesScored: positivesCount,
  negativesScored: negativesCount,
  calibrationSufficient: hasBalancedSample,
  positiveScores: scored.filter((s) => s.expected).map((s) => s.score),
  negativeScores: scored.filter((s) => !s.expected).map((s) => s.score),
  recommended: hasBalancedSample
    ? {
        autoApplyThreshold: bestAuto.threshold,
        autoApplyStats: bestAuto,
        quickCheckThreshold: Number(
          Math.max(0.35, Math.min(bestF1.threshold, bestAuto.threshold - 0.15)).toFixed(2),
        ),
        bestF1Stats: bestF1,
      }
    : {
        status: 'insufficient_balanced_samples_keep_defaults',
        autoApplyThreshold: 0.8,
        quickCheckThreshold: 0.5,
      },
  sweep,
};

await writeFile(OUT_PATH, JSON.stringify(output, null, 2) + '\n', 'utf8');
console.log('Saved calibration report:', OUT_PATH);
console.log('Recommended:', JSON.stringify(output.recommended, null, 2));
