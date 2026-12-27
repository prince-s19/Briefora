import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { maskPersonalData } from '@/core/mask';
import { parseEml, parseIntakeInput, parseMbox } from '@/core/intake/email';
import { parseSlackExport } from '@/core/intake/slack';
import {
  maskIntakeMessages,
  type IntakeParseResult,
  type NormalizedIntakeMessage,
} from '@/core/intake/types';
import {
  buildTicketExportPack,
  formatTicketPackJiraCsv,
  JIRA_CSV_HEADERS,
  validateTicketPackV1,
  type TicketPackV1,
} from '@/core/ticket-export';
import { importRequest, IntakeImportError, type BinaryFileLike } from '@/infra/parsers';

// NOTE (C4): Live manual import of the generated Jira CSV into a real Jira UI instance is NOT VERIFIED.

const FIXTURES_DIR = resolve(process.cwd(), 'tests/fixtures/intake');
const SCHEMA_PATH = resolve(process.cwd(), 'docs/schemas/ticket-pack-v1.schema.json');

function readFixtureUtf8(name: string): string {
  return readFileSync(resolve(FIXTURES_DIR, name), 'utf8');
}

function readFixtureBytes(name: string): Uint8Array {
  return new Uint8Array(readFileSync(resolve(FIXTURES_DIR, name)));
}

/**
 * Minimal RFC-4180 CSV parser for test assertions.
 */
function parseRfc4180Csv(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < csv.length; i += 1) {
    const ch = csv[i];
    if (inQuotes) {
      if (ch === '"') {
        if (csv[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch ?? '';
      }
      continue;
    }

    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && csv[i + 1] === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else if (ch === '\n') {
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else {
      cell += ch ?? '';
    }
  }

  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    rows.push(row);
  }

  return rows;
}

interface JsonSchemaProperty {
  const?: unknown;
  type?: string;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  minimum?: number;
  additionalProperties?: boolean;
  required?: string[];
  properties?: Record<string, JsonSchemaProperty>;
  items?: JsonSchemaProperty;
}

function assertMatchesJsonSchema(value: Record<string, unknown>, schema: JsonSchemaProperty): void {
  const required = schema.required ?? [];
  for (const key of required) {
    expect(Object.prototype.hasOwnProperty.call(value, key), `Missing required key "${key}"`).toBe(
      true,
    );
  }
  const props = schema.properties ?? {};
  if (schema.additionalProperties === false) {
    for (const key of Object.keys(value)) {
      expect(Object.prototype.hasOwnProperty.call(props, key), `Unexpected key "${key}"`).toBe(
        true,
      );
    }
  }
  for (const [key, propSchema] of Object.entries(props)) {
    const val = value[key];
    if (propSchema.const !== undefined) {
      expect(val).toBe(propSchema.const);
    }
    if (propSchema.enum !== undefined) {
      expect(propSchema.enum).toContain(val);
    }
    if (propSchema.type === 'string') {
      expect(typeof val).toBe('string');
      const s = val as string;
      if (propSchema.minLength !== undefined) {
        expect(s.length).toBeGreaterThanOrEqual(propSchema.minLength);
      }
      if (propSchema.pattern !== undefined) {
        expect(new RegExp(propSchema.pattern).test(s)).toBe(true);
      }
    }
    if (propSchema.type === 'number') {
      expect(typeof val).toBe('number');
      const n = val as number;
      expect(Number.isFinite(n)).toBe(true);
      if (propSchema.minimum !== undefined) {
        expect(n).toBeGreaterThanOrEqual(propSchema.minimum);
      }
    }
    if (propSchema.type === 'array') {
      expect(Array.isArray(val)).toBe(true);
      if (propSchema.items) {
        for (const item of val as Record<string, unknown>[]) {
          assertMatchesJsonSchema(item, propSchema.items);
        }
      }
    }
  }
}

describe('I-3 Multi-channel intake & ticket export (F33-F35)', () => {
  describe('C1: Slack export parser (F33)', () => {
    it('parses all 3 Slack fixtures and ignores reactions, files, and edit history', () => {
      const expected = [
        { file: 'slack-sample-1.json', count: 3, channel: 'C01SYNTH01', ignored: 5 },
        { file: 'slack-sample-2.json', count: 3, channel: 'C02SYNTH02', ignored: 3 },
        { file: 'slack-sample-3.json', count: 2, channel: 'C03SYNTH03', ignored: 3 },
      ];

      for (const spec of expected) {
        const raw = readFixtureUtf8(spec.file);
        const result = parseSlackExport(raw);

        expect(result.ok).toBe(true);
        if (!result.ok) continue;

        expect(result.channel).toBe('slack');
        expect(result.messages).toHaveLength(spec.count);
        expect(result.ignoredFieldsCount).toBe(spec.ignored);

        for (const msg of result.messages) {
          expect(msg.channel).toBe('slack');
          expect(msg.id.startsWith(`slack:${spec.channel}:`)).toBe(true);
          expect(msg.sender.length).toBeGreaterThan(0);
          expect(msg.timestamp).toMatch(/^\d{4}-\d{2}-\d{2}T/);
          expect(msg.threadId).toBeDefined();
          expect(msg.attachments).toBeUndefined();
          expect(msg.text.length).toBeGreaterThan(0);

          // Confirm ignored Slack noise keys never leak onto normalized objects
          const keys = Object.keys(msg);
          expect(keys).not.toContain('reactions');
          expect(keys).not.toContain('files');
          expect(keys).not.toContain('edited');
        }
      }
    });

    it('refuses malformed JSON and invalid shapes with typed error and zero partial messages', () => {
      const badJson = parseSlackExport('[{"channel":"C1","user":"U1"');
      expect(badJson.ok).toBe(false);
      expect(badJson.messages).toEqual([]);
      if (!badJson.ok) {
        expect(badJson.error.code).toBe('invalid_json');
      }

      // First item valid, second item invalid -> ZERO partial messages
      const partialBad = parseSlackExport(
        JSON.stringify([
          {
            channel: 'C01SYNTH01',
            user: 'U01ALEXSYN',
            ts: '1735120001.000100',
            text: 'Valid first message',
          },
          {
            channel: 'C01SYNTH01',
            user: 'U01ALEXSYN',
            ts: 'not-a-timestamp',
            text: 'Broken second message',
          },
        ]),
      );
      expect(partialBad.ok).toBe(false);
      expect(partialBad.messages).toEqual([]);
      if (!partialBad.ok) {
        expect(partialBad.error.code).toBe('invalid_shape');
      }

      const notArray = parseSlackExport(JSON.stringify({ messages: [] }));
      expect(notArray.ok).toBe(false);
      expect(notArray.messages).toEqual([]);
      if (!notArray.ok) {
        expect(notArray.error.code).toBe('invalid_shape');
      }

      const missingChannel = parseSlackExport(
        JSON.stringify([{ user: 'U01', ts: '1735120001.000100', text: 'Missing channel' }]),
      );
      expect(missingChannel.ok).toBe(false);
      expect(missingChannel.messages).toEqual([]);
      if (!missingChannel.ok) {
        expect(missingChannel.error.code).toBe('invalid_shape');
      }

      const empty = parseSlackExport('   ');
      expect(empty.ok).toBe(false);
      expect(empty.messages).toEqual([]);
      if (!empty.ok) {
        expect(empty.error.code).toBe('empty_input');
      }
    });
  });

  describe('C2: Email .eml and .mbox parsers (F34)', () => {
    it('parses plain-text email-sample-1.eml and strips quoted ">" lines', () => {
      const result = parseEml(readFixtureUtf8('email-sample-1.eml'));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.messages).toHaveLength(1);
      const msg = result.messages[0];
      expect(msg).toBeDefined();
      if (!msg) return;

      expect(msg.channel).toBe('email');
      expect(msg.id).toBe('email:synth-eml-001@example.com');
      expect(msg.sender).toContain('Jordan Demo');
      expect(msg.subject).toBe('Website Scope Confirmation - Fictional Bakery');
      expect(msg.timestamp).toBe('2026-12-25T09:15:00.000Z');
      expect(msg.text).toContain('5-page informational website in English');
      expect(msg.text).not.toContain('> Could you confirm');
      expect(msg.text).not.toContain('> Also let us know');
    });

    it('decodes quoted-printable email-sample-2.eml and strips quoted ">" lines', () => {
      const result = parseEml(readFixtureUtf8('email-sample-2.eml'));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const msg = result.messages[0];
      expect(msg).toBeDefined();
      if (!msg) return;

      expect(msg.id).toBe('email:synth-eml-002@example.org');
      expect(msg.subject).toBe('Change Request: Extra Landing Page');
      expect(msg.timestamp).toBe('2026-12-25T10:30:00.000Z');
      expect(msg.text).toContain('rate=USD 80/hr and keep the extra-round fee note clear.');
      expect(msg.text).not.toContain('=3D');
      expect(msg.text).not.toContain('> On Mon, 25 Dec 2026');
      expect(msg.text).not.toContain('> Current snapshot covers');
    });

    it('parses multipart base64 email-sample-3.eml, ignores HTML, lists attachment filename only', () => {
      const result = parseEml(readFixtureUtf8('email-sample-3.eml'));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      const msg = result.messages[0];
      expect(msg).toBeDefined();
      if (!msg) return;

      expect(msg.id).toBe('email:synth-eml-003@example.net');
      expect(msg.subject).toBe('Multilingual FAQ Scope Update');
      expect(msg.timestamp).toBe('2026-12-25T11:45:00.000Z');
      expect(msg.text).toContain('multilingual FAQ page (English and Tamil)');
      expect(msg.text).not.toContain('Previous message:');
      expect(msg.text).not.toContain('Ignored HTML layout');
      expect(msg.text).not.toContain('<table');
      expect(msg.attachments).toEqual(['scope-notes-synthetic.pdf']);
      // Ensure attachment binary payload was never decoded into text
      expect(msg.text).not.toContain('SYNTHETIC-ATTACHMENT-BYTES');
      expect(msg.text).not.toContain('U1lOVEhFVElDLUFUVEFDSE1FTlQtQllURVMtRE8tTk9ULVBBUlNF');
      expect(result.ignoredFieldsCount).toBe(2);
    });

    it('parses valid 5-message email-archive-5.mbox strictly via parseEml', () => {
      const result = parseMbox(readFixtureUtf8('email-archive-5.mbox'));
      expect(result.ok).toBe(true);
      if (!result.ok) return;

      expect(result.channel).toBe('email');
      expect(result.messages).toHaveLength(5);
      expect(result.messages.map((m) => m.id)).toEqual([
        'email:mbox-001@example.com',
        'email:mbox-002@example.com',
        'email:mbox-003@example.com',
        'email:mbox-004@example.com',
        'email:mbox-005@example.com',
      ]);
      expect(result.messages[1]?.text).not.toContain('Earlier note asking about timeline');
      expect(result.messages[4]?.subject).toBe('Sign-off contact');
    });

    it('refuses corrupt mbox archives with clear error and zero partial messages', () => {
      const corrupt = parseMbox(readFixtureUtf8('email-archive-corrupt.mbox'));
      expect(corrupt.ok).toBe(false);
      expect(corrupt.messages).toEqual([]);
      if (!corrupt.ok) {
        expect(corrupt.error.code).toBe('corrupt_separator');
        expect(corrupt.error.message.length).toBeGreaterThan(0);
      }

      // First message valid, second separator broken -> ZERO partial messages
      const midCorrupt = parseMbox(
        [
          'From client1@example.com Mon Dec 25 08:00:00 2026',
          'From: One <client1@example.com>',
          'Subject: First',
          '',
          'Valid first message.',
          '',
          'From broken-separator-no-date',
          'From: Two <client2@example.com>',
          'Subject: Second',
          '',
          'Should not be imported.',
        ].join('\n'),
      );
      expect(midCorrupt.ok).toBe(false);
      expect(midCorrupt.messages).toEqual([]);
      if (!midCorrupt.ok) {
        expect(midCorrupt.error.code).toBe('corrupt_separator');
        expect(midCorrupt.error.line).toBe(7);
      }
    });
  });

  describe('C3: Unknown and binary format refusal', () => {
    it('refuses unknown-format.xyz binary bytes across all entry points with zero partial import', () => {
      const bytes = readFixtureBytes('unknown-format.xyz');
      const results: IntakeParseResult[] = [
        parseIntakeInput(bytes, 'unknown-format.xyz'),
        parseSlackExport(bytes),
        parseEml(bytes),
        parseMbox(bytes),
      ];

      for (const result of results) {
        expect(result.ok).toBe(false);
        expect(result.messages).toEqual([]);
        if (!result.ok) {
          expect(result.error.code).toBe('binary_input');
          expect(result.error.message.length).toBeGreaterThan(0);
        }
      }
    });

    it('refuses unsupported text extensions cleanly with zero partial import', () => {
      const res = parseIntakeInput('col1,col2\nval1,val2', 'export.xyz');
      expect(res.ok).toBe(false);
      expect(res.channel).toBe('unknown');
      expect(res.messages).toEqual([]);
      if (!res.ok) {
        expect(res.error.code).toBe('unsupported_format');
      }
    });
  });

  describe('C4: Ticket export pack v1 & Jira CSV (F35)', () => {
    const validAuditHead = 'a'.repeat(64);

    function createSamplePack(): TicketPackV1 {
      return buildTicketExportPack({
        projectLabel: 'Bakery Portal (ops@example.com, +91 98765 01001)',
        changeOrderId: 'CO-2026-004',
        state: 'approved',
        approvedText:
          'Add RSVP promo page. Client contact: priya.synthetic@example.org, +1 555-0123.',
        amount: 640,
        hours: 8,
        rate: 80,
        approvers: [
          { name: 'Riya Lead', role: 'project_lead', approvedAt: '2026-12-25T12:00:00.000Z' },
          { name: 'Vikram Ops', role: 'manager', approvedAt: '2026-12-25T12:15:00.000Z' },
        ],
        auditChainHead: validAuditHead,
        sourceMessageRefs: [
          {
            channel: 'email',
            sender: 'priya.synthetic@example.org',
            timestamp: '2026-12-25T10:30:00.000Z',
            refId: 'email:synth-eml-002@example.org',
          },
          {
            channel: 'slack',
            sender: 'U03PRISYN',
            timestamp: '2026-12-25T10:45:00.000Z',
            refId: 'slack:C02SYNTH02:1735130001.000100',
          },
        ],
      });
    }

    it('validates built pack against both Zod schema v1 and docs/schemas/ticket-pack-v1.schema.json', () => {
      const pack = createSamplePack();

      const zodResult = validateTicketPackV1(pack);
      expect(zodResult.ok).toBe(true);

      const jsonSchema = JSON.parse(readFileSync(SCHEMA_PATH, 'utf8')) as JsonSchemaProperty;
      assertMatchesJsonSchema(pack, jsonSchema);

      // Verify PII masking occurred inside exported fields
      expect(pack.maskedProjectLabel).not.toContain('ops@example.com');
      expect(pack.maskedProjectLabel).not.toContain('+91 98765 01001');
      expect(pack.approvedText).not.toContain('priya.synthetic@example.org');
      expect(pack.approvedText).not.toContain('+1 555-0123');
      expect(pack.sourceMessageRefs[0]?.sender).not.toContain('priya.synthetic@example.org');
      expect(pack.amount).toBe(640);
      expect(pack.hours).toBe(8);
      expect(pack.rate).toBe(80);
    });

    it('rejects packs violating schema v1 constraints', () => {
      const pack = createSamplePack();

      expect(validateTicketPackV1({ ...pack, packVersion: '2' }).ok).toBe(false);
      expect(validateTicketPackV1({ ...pack, extraField: 'nope' }).ok).toBe(false);
      expect(validateTicketPackV1({ ...pack, auditChainHead: 'not-sha256' }).ok).toBe(false);
      expect(validateTicketPackV1({ ...pack, state: 'unknown_state' }).ok).toBe(false);
      expect(validateTicketPackV1({ ...pack, amount: -5 }).ok).toBe(false);
    });

    it('formats Jira CSV with exact columns, safe text amount, RFC-4180 escaping, and formula neutralization', () => {
      const pack = createSamplePack();
      const csv = formatTicketPackJiraCsv(pack, {
        summary: '=HYPERLINK("https://evil.example","Click"), "Quoted"',
        issueType: '+Task',
        labels: ['-urgent', '@finance'],
      });

      const rows = parseRfc4180Csv(csv);
      expect(rows).toHaveLength(2);
      expect(rows[0]).toEqual([...JIRA_CSV_HEADERS]);

      const dataRow = rows[1];
      expect(dataRow).toBeDefined();
      if (!dataRow) return;

      // Formula injection prefixes are neutralized with a leading single quote
      expect(dataRow[0]).toBe('\'=HYPERLINK("https://evil.example","Click"), "Quoted"');
      expect(dataRow[1]).toContain('State: approved');
      expect(dataRow[1]).toContain(`Audit Chain Head: ${validAuditHead}`);
      expect(dataRow[2]).toBe("'+Task");
      expect(dataRow[3]).toBe("'-urgent @finance");
      expect(dataRow[4]).toBe('640.00');

      // Amount is explicitly quoted as a text field in the raw CSV line
      expect(csv.trimEnd().endsWith(',"640.00"')).toBe(true);
    });
  });

  describe('C5: Property test — phone numbers & emails masked via maskPersonalData before model calls', () => {
    const emailArb = fc
      .tuple(
        fc.stringMatching(/^[a-z][a-z0-9.]{1,10}$/),
        fc.stringMatching(/^[a-z][a-z0-9]{2,8}$/),
        fc.constantFrom('com', 'org', 'net', 'in'),
      )
      .map(
        ([local, domain, tld]) =>
          `${local.replace(/\.+$/, 'a').replace(/\.{2,}/g, '.')}@${domain}.${tld}`,
      );

    const phoneArb = fc.oneof(
      fc.integer({ min: 1000, max: 9999 }).map((last) => `+1 555-${String(last)}`),
      fc
        .tuple(
          fc.integer({ min: 6, max: 9 }),
          fc.integer({ min: 1000, max: 9999 }),
          fc.integer({ min: 10000, max: 99999 }),
        )
        .map(([lead, mid, tail]) => `+91 ${String(lead)}${String(mid)} ${String(tail)}`),
    );

    const safeNoteArb = fc.stringMatching(/^[A-Za-z ]{4,24}$/).map((s) => s.trim() || 'Scope note');

    function assertMaskedHasNoRawPii(
      messages: readonly NormalizedIntakeMessage[],
      email: string,
      phone: string,
    ): void {
      const masked = maskIntakeMessages(messages);
      expect(masked.length).toBe(messages.length);
      for (const msg of masked) {
        expect(msg.text).not.toContain(email);
        expect(msg.text).not.toContain(phone);
        expect(msg.sender).not.toContain(email);
        expect(msg.sender).not.toContain(phone);
        if (msg.subject !== undefined) {
          expect(msg.subject).not.toContain(email);
          expect(msg.subject).not.toContain(phone);
        }
        // Also assert direct maskPersonalData call is idempotent/consistent on text
        expect(maskPersonalData(msg.text).hasPii).toBe(false);
      }
    }

    it('masks arbitrary emails and phones across Slack, .eml, and .mbox parsers', () => {
      fc.assert(
        fc.property(emailArb, phoneArb, safeNoteArb, (email, phone, note) => {
          const payloadText = `${note} reach ${email} or call ${phone}.`;

          // 1. Slack JSON export
          const slackRaw = JSON.stringify([
            {
              channel: 'C09PROP',
              user: 'U09TEST',
              ts: '1735150000.000100',
              text: payloadText,
              reactions: [{ name: 'thumbsup', users: ['U01'], count: 1 }],
            },
          ]);
          const slackRes = parseSlackExport(slackRaw);
          expect(slackRes.ok).toBe(true);
          if (!slackRes.ok) return;
          assertMaskedHasNoRawPii(slackRes.messages, email, phone);

          // 2. .eml message
          const emlRaw = [
            `From: Client <${email}>`,
            'Date: Mon, 25 Dec 2026 12:00:00 +0000',
            `Subject: Request ${phone}`,
            'Message-ID: <prop-eml@example.com>',
            'Content-Type: text/plain; charset=UTF-8',
            '',
            payloadText,
          ].join('\n');
          const emlRes = parseEml(emlRaw);
          expect(emlRes.ok).toBe(true);
          if (!emlRes.ok) return;
          assertMaskedHasNoRawPii(emlRes.messages, email, phone);

          // 3. .mbox archive
          const mboxRaw = [
            `From ${email} Mon Dec 25 12:00:00 2026`,
            `From: Client <${email}>`,
            'Date: Mon, 25 Dec 2026 12:00:00 +0000',
            `Subject: Update ${phone}`,
            'Message-ID: <prop-mbox-1@example.com>',
            'Content-Type: text/plain; charset=UTF-8',
            '',
            payloadText,
          ].join('\n');
          const mboxRes = parseMbox(mboxRaw);
          expect(mboxRes.ok).toBe(true);
          if (!mboxRes.ok) return;
          assertMaskedHasNoRawPii(mboxRes.messages, email, phone);
        }),
        { numRuns: 100 },
      );
    });
  });

  describe('Integration: importRequest (src/infra/parsers.ts)', () => {
    function makeFile(name: string, bytes: Uint8Array): BinaryFileLike {
      return {
        name,
        arrayBuffer: () =>
          Promise.resolve(
            bytes.buffer.slice(
              bytes.byteOffset,
              bytes.byteOffset + bytes.byteLength,
            ) as ArrayBuffer,
          ),
      };
    }

    it('accepts Slack JSON, .eml, and .mbox files and populates intake metadata', async () => {
      const slackRes = await importRequest(
        makeFile('slack-sample-1.json', readFixtureBytes('slack-sample-1.json')),
      );
      expect(slackRes.intakeChannel).toBe('slack');
      expect(slackRes.intakeMessages).toHaveLength(3);
      expect(slackRes.ignoredFieldsCount).toBe(5);
      expect(slackRes.plainText).toContain('5 pages: Home, Menu, About, Catering, and Contact.');

      const emlRes = await importRequest(
        makeFile('email-sample-3.eml', readFixtureBytes('email-sample-3.eml')),
      );
      expect(emlRes.intakeChannel).toBe('email');
      expect(emlRes.intakeMessages).toHaveLength(1);
      expect(emlRes.intakeMessages?.[0]?.attachments).toEqual(['scope-notes-synthetic.pdf']);
      expect(emlRes.plainText).toContain('multilingual FAQ page (English and Tamil)');

      const mboxRes = await importRequest(
        makeFile('email-archive-5.mbox', readFixtureBytes('email-archive-5.mbox')),
      );
      expect(mboxRes.intakeChannel).toBe('email');
      expect(mboxRes.intakeMessages).toHaveLength(5);
      expect(mboxRes.plainText).toContain('4-page portal with a contact form');
    });

    it('refuses corrupt .mbox, binary, and unknown formats cleanly', async () => {
      await expect(
        importRequest(
          makeFile('email-archive-corrupt.mbox', readFixtureBytes('email-archive-corrupt.mbox')),
        ),
      ).rejects.toThrow(IntakeImportError);

      await expect(
        importRequest(makeFile('unknown-format.xyz', readFixtureBytes('unknown-format.xyz'))),
      ).rejects.toThrow(/Unsupported binary file/);

      const utf8Bytes = new TextEncoder().encode('plain unknown data');
      await expect(importRequest(makeFile('notes.xyz', utf8Bytes))).rejects.toThrow(
        /Unsupported file type/,
      );
    });
  });
});
