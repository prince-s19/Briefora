/**
 * F33: parseSlackExport
 * Governing spec: Round 3 Stage 2 (I-3), BP §14.1, Fig 10.
 *
 * Parses a Slack JSON export array into NormalizedIntakeMessage records.
 * - Extracts channel, user, ts, text, thread_ts.
 * - Explicitly ignores reactions, files, and edit history (edited).
 * - Refuses malformed JSON or invalid shape with a typed error and ZERO partial messages.
 *
 * Pure TypeScript + Zod only. Zero DOM, network, or storage dependencies.
 */

import { z } from 'zod';
import { readTextPayload, type IntakeParseResult, type NormalizedIntakeMessage } from './types';

const SLACK_TS_RE = /^\d+(?:\.\d+)?$/;

const IGNORED_SLACK_FIELDS = ['reactions', 'files', 'edited'] as const;

const SlackMessageItemSchema = z
  .object({
    channel: z.string().min(1).optional(),
    user: z.string().min(1),
    ts: z.string().regex(SLACK_TS_RE, 'Slack ts must be a numeric epoch timestamp string'),
    text: z.string(),
    thread_ts: z
      .string()
      .regex(SLACK_TS_RE, 'Slack thread_ts must be a numeric epoch timestamp string')
      .optional(),
    reactions: z.unknown().optional(),
    files: z.unknown().optional(),
    edited: z.unknown().optional(),
  })
  .passthrough();

const SlackExportArraySchema = z.array(SlackMessageItemSchema);

export interface ParseSlackExportOptions {
  /** Fallback channel name when individual export entries omit `channel`. */
  defaultChannel?: string;
}

function slackTsToIso(ts: string): string | null {
  const seconds = Number(ts);
  if (!Number.isFinite(seconds) || seconds < 0) {
    return null;
  }
  const ms = Math.round(seconds * 1000);
  const date = new Date(ms);
  if (Number.isNaN(date.getTime())) {
    return null;
  }
  return date.toISOString();
}

function failSlack(
  code: 'invalid_json' | 'invalid_shape' | 'binary_input' | 'empty_input',
  message: string,
): IntakeParseResult {
  return {
    ok: false,
    channel: 'slack',
    messages: [],
    error: { code, message },
  };
}

/**
 * F33: Parse a Slack JSON export array into normalized messages.
 * Returns zero partial messages if any entry is invalid or JSON is malformed.
 */
export function parseSlackExport(
  raw: string | Uint8Array,
  options: ParseSlackExportOptions = {},
): IntakeParseResult {
  const text = readTextPayload(raw);
  if (text === null) {
    return failSlack('binary_input', 'Slack export input appears to be binary or invalid UTF-8.');
  }

  const trimmed = text.trim();
  if (trimmed.length === 0) {
    return failSlack('empty_input', 'Slack export input is empty.');
  }

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(trimmed);
  } catch (err) {
    const detail = err instanceof Error ? err.message : 'Syntax error';
    return failSlack('invalid_json', `Malformed Slack export JSON: ${detail}`);
  }

  const validated = SlackExportArraySchema.safeParse(parsedJson);
  if (!validated.success) {
    const issue = validated.error.issues[0];
    const path = issue && issue.path.length > 0 ? ` at [${issue.path.join('.')}]` : '';
    const detail = issue ? issue.message : 'Expected an array of Slack message objects';
    return failSlack('invalid_shape', `Invalid Slack export shape${path}: ${detail}`);
  }

  const messages: NormalizedIntakeMessage[] = [];
  let ignoredFieldsCount = 0;

  for (let i = 0; i < validated.data.length; i += 1) {
    const item = validated.data[i];
    if (!item) {
      return failSlack('invalid_shape', `Invalid Slack export entry at [${String(i)}].`);
    }

    const channel = item.channel ?? options.defaultChannel;
    if (channel === undefined || channel.trim().length === 0) {
      return failSlack(
        'invalid_shape',
        `Invalid Slack export shape at [${String(i)}.channel]: Missing channel name.`,
      );
    }

    const timestamp = slackTsToIso(item.ts);
    if (timestamp === null) {
      return failSlack(
        'invalid_shape',
        `Invalid Slack export shape at [${String(i)}.ts]: Unparseable timestamp "${item.ts}".`,
      );
    }

    for (const field of IGNORED_SLACK_FIELDS) {
      if (Object.prototype.hasOwnProperty.call(item, field) && item[field] !== undefined) {
        ignoredFieldsCount += 1;
      }
    }

    messages.push({
      id: `slack:${channel}:${item.ts}`,
      channel: 'slack',
      sender: item.user,
      timestamp,
      ...(item.thread_ts !== undefined ? { threadId: item.thread_ts } : {}),
      text: item.text,
    });
  }

  return {
    ok: true,
    channel: 'slack',
    messages,
    ignoredFieldsCount,
  };
}
