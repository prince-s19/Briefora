/**
 * F35: buildTicketExportPack, formatTicketPackJiraCsv, validateTicketPackV1
 * Governing spec: Round 3 Stage 2 (I-3), BP §14.1, Fig 10.
 *
 * - Builds and validates Ticket Export Pack v1 matching docs/schemas/ticket-pack-v1.schema.json.
 * - Masks personal data in free-text fields via maskPersonalData before export.
 * - Formats RFC-4180 Jira CSV with formula-injection neutralization and safe text Amount.
 *
 * Pure TypeScript + Zod only. Zero DOM, network, or storage dependencies.
 */

import { z } from 'zod';
import { maskPersonalData } from './mask';

export const TicketPackStateSchema = z.enum([
  'draft',
  'pending_approval',
  'approved',
  'sent_to_client',
  'accepted',
  'rejected',
  'withdrawn',
]);
export type TicketPackState = z.infer<typeof TicketPackStateSchema>;

export const TicketPackApproverSchema = z
  .object({
    name: z.string().min(1),
    role: z.string().min(1),
    approvedAt: z.string().min(1),
  })
  .strict();
export type TicketPackApprover = z.infer<typeof TicketPackApproverSchema>;

export const TicketPackSourceRefSchema = z
  .object({
    channel: z.enum(['slack', 'email', 'whatsapp', 'paste']),
    sender: z.string().min(1),
    timestamp: z.string().min(1),
    refId: z.string().min(1),
  })
  .strict();
export type TicketPackSourceRef = z.infer<typeof TicketPackSourceRefSchema>;

export const TicketPackV1Schema = z
  .object({
    packVersion: z.literal('1'),
    maskedProjectLabel: z.string().min(1),
    changeOrderId: z.string().min(1),
    state: TicketPackStateSchema,
    approvedText: z.string(),
    amount: z.number().finite().nonnegative(),
    hours: z.number().finite().nonnegative(),
    rate: z.number().finite().nonnegative(),
    approvers: z.array(TicketPackApproverSchema),
    auditChainHead: z
      .string()
      .regex(
        /^[0-9a-f]{64}$/,
        'auditChainHead must be a 64-character lowercase hex SHA-256 digest',
      ),
    sourceMessageRefs: z.array(TicketPackSourceRefSchema),
  })
  .strict();
export type TicketPackV1 = z.infer<typeof TicketPackV1Schema>;

export type TicketPackValidationResult =
  { ok: true; pack: TicketPackV1 } | { ok: false; errors: string[] };

export interface BuildTicketExportPackInput {
  projectLabel: string;
  changeOrderId: string;
  state: TicketPackState;
  approvedText: string;
  amount: number;
  hours: number;
  rate: number;
  approvers: readonly TicketPackApprover[];
  auditChainHead: string;
  sourceMessageRefs: readonly TicketPackSourceRef[];
}

export const JIRA_CSV_HEADERS = [
  'Summary',
  'Description',
  'Issue Type',
  'Labels',
  'Amount',
] as const;

const FORMULA_INJECTION_START_RE = /^[=+\-@\t\r]/;

/**
 * Validate an unknown payload against Ticket Export Pack schema v1 (Zod).
 */
export function validateTicketPackV1(input: unknown): TicketPackValidationResult {
  const result = TicketPackV1Schema.safeParse(input);
  if (result.success) {
    return { ok: true, pack: result.data };
  }
  const errors = result.error.issues.map((issue) => {
    const path = issue.path.length > 0 ? issue.path.join('.') : '<root>';
    return `${path}: ${issue.message}`;
  });
  return { ok: false, errors };
}

/**
 * F35: Build a schema-v1 Ticket Export Pack with PII masked in project label,
 * approved text, and source message senders. Amounts are preserved verbatim
 * from caller-supplied deterministic inputs (never invented).
 */
export function buildTicketExportPack(input: BuildTicketExportPackInput): TicketPackV1 {
  const pack: TicketPackV1 = {
    packVersion: '1',
    maskedProjectLabel: maskPersonalData(input.projectLabel).maskedText,
    changeOrderId: input.changeOrderId,
    state: input.state,
    approvedText: maskPersonalData(input.approvedText).maskedText,
    amount: input.amount,
    hours: input.hours,
    rate: input.rate,
    approvers: input.approvers.map((approver) => ({
      name: maskPersonalData(approver.name).maskedText,
      role: approver.role,
      approvedAt: approver.approvedAt,
    })),
    auditChainHead: input.auditChainHead,
    sourceMessageRefs: input.sourceMessageRefs.map((ref) => ({
      channel: ref.channel,
      sender: maskPersonalData(ref.sender).maskedText,
      timestamp: ref.timestamp,
      refId: ref.refId,
    })),
  };

  return TicketPackV1Schema.parse(pack);
}

/**
 * Neutralize spreadsheet formula-injection prefixes and apply RFC-4180 CSV escaping.
 */
function escapeCsvCell(rawValue: string, forceQuote = false): string {
  const neutralized = FORMULA_INJECTION_START_RE.test(rawValue) ? `'${rawValue}` : rawValue;
  const needsQuotes =
    forceQuote ||
    neutralized.includes(',') ||
    neutralized.includes('"') ||
    neutralized.includes('\n') ||
    neutralized.includes('\r');

  if (!needsQuotes) {
    return neutralized;
  }
  return `"${neutralized.replace(/"/g, '""')}"`;
}

export interface JiraCsvOptions {
  summary?: string;
  issueType?: string;
  labels?: readonly string[];
}

/**
 * F35: Format a validated Ticket Export Pack v1 as an RFC-4180 Jira CSV string
 * with columns: Summary,Description,Issue Type,Labels,Amount.
 * Formula-injection payloads are neutralized and Amount is always quoted as text.
 */
export function formatTicketPackJiraCsv(pack: TicketPackV1, options: JiraCsvOptions = {}): string {
  const validated = TicketPackV1Schema.parse(pack);

  const summary = options.summary ?? `[${validated.changeOrderId}] ${validated.maskedProjectLabel}`;

  const approverLines = validated.approvers.map((a) => `- ${a.name} (${a.role}) @ ${a.approvedAt}`);
  const sourceLines = validated.sourceMessageRefs.map(
    (s) => `- [${s.channel}] ${s.refId} (${s.sender}, ${s.timestamp})`,
  );

  const descriptionParts = [
    validated.approvedText,
    '',
    `State: ${validated.state}`,
    `Hours: ${String(validated.hours)} | Rate: ${String(validated.rate)} | Amount: ${validated.amount.toFixed(2)}`,
    `Audit Chain Head: ${validated.auditChainHead}`,
    ...(approverLines.length > 0 ? ['', 'Approvers:', ...approverLines] : []),
    ...(sourceLines.length > 0 ? ['', 'Source Refs:', ...sourceLines] : []),
  ];
  const description = descriptionParts.join('\n');

  const issueType = options.issueType ?? 'Change Request';
  const labels = (options.labels ?? ['briefora', 'change-order', validated.state]).join(' ');
  const amountText = validated.amount.toFixed(2);

  const headerRow = JIRA_CSV_HEADERS.map((h) => escapeCsvCell(h)).join(',');
  const dataRow = [
    escapeCsvCell(summary),
    escapeCsvCell(description),
    escapeCsvCell(issueType),
    escapeCsvCell(labels),
    escapeCsvCell(amountText, true),
  ].join(',');

  return `${headerRow}\r\n${dataRow}\r\n`;
}
