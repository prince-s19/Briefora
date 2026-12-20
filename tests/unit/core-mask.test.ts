import { describe, expect, it } from 'vitest';
import {
  maskPersonalData,
  remapMaskedOffsetToOriginal,
  remapMaskedSpanToOriginal,
} from '@/core/mask';

describe('F04 maskPersonalData (BP §7, §18, Fig 1)', () => {
  const piiCases: ReadonlyArray<{
    label: string;
    input: string;
    expectedCategory: 'email' | 'phone' | 'bank_account' | 'id';
    sensitiveSubstring: string;
  }> = [
    // Emails (1-10)
    {
      label: 'simple gmail',
      input: 'Email me at ramesh@gmail.com for details.',
      expectedCategory: 'email',
      sensitiveSubstring: 'ramesh@gmail.com',
    },
    {
      label: 'dotted corporate email',
      input: 'Send quote to priya.sharma@acme-corp.co.in please.',
      expectedCategory: 'email',
      sensitiveSubstring: 'priya.sharma@acme-corp.co.in',
    },
    {
      label: 'plus-addressed email',
      input: 'Reply to bakery+orders@example.org today.',
      expectedCategory: 'email',
      sensitiveSubstring: 'bakery+orders@example.org',
    },
    {
      label: 'underscore email',
      input: 'Contact admin_support@shop99.in',
      expectedCategory: 'email',
      sensitiveSubstring: 'admin_support@shop99.in',
    },
    {
      label: 'uppercase email',
      input: 'BILLING@ENTERPRISE.COM is our finance inbox.',
      expectedCategory: 'email',
      sensitiveSubstring: 'BILLING@ENTERPRISE.COM',
    },
    {
      label: 'subdomain email',
      input: 'Reach out to karthik@mail.chennai.edu.in',
      expectedCategory: 'email',
      sensitiveSubstring: 'karthik@mail.chennai.edu.in',
    },
    {
      label: 'hyphenated domain email',
      input: 'Use hello@my-bakery-shop.com',
      expectedCategory: 'email',
      sensitiveSubstring: 'hello@my-bakery-shop.com',
    },
    {
      label: 'numeric local part email',
      input: 'user2026@outlook.com is active',
      expectedCategory: 'email',
      sensitiveSubstring: 'user2026@outlook.com',
    },
    {
      label: 'short domain email',
      input: 'a@b.io is my email',
      expectedCategory: 'email',
      sensitiveSubstring: 'a@b.io',
    },
    {
      label: 'email in parens',
      input: 'Client (sita.ram@yahoo.co.in) approved',
      expectedCategory: 'email',
      sensitiveSubstring: 'sita.ram@yahoo.co.in',
    },

    // Indian & International Phone Numbers (11-28)
    {
      label: 'Indian +91 with space',
      input: 'Call +91 9876543210 tomorrow',
      expectedCategory: 'phone',
      sensitiveSubstring: '+91 9876543210',
    },
    {
      label: 'Indian +91 5-5 split',
      input: 'WhatsApp +91 98765 43210 asap',
      expectedCategory: 'phone',
      sensitiveSubstring: '+91 98765 43210',
    },
    {
      label: 'Indian +91 hyphenated',
      input: 'Mobile: +91-91234-56789',
      expectedCategory: 'phone',
      sensitiveSubstring: '+91-91234-56789',
    },
    {
      label: 'Indian +91 compact',
      input: 'Ping +919988776655',
      expectedCategory: 'phone',
      sensitiveSubstring: '+919988776655',
    },
    {
      label: 'Indian 0-prefixed 10-digit',
      input: 'Call 09876543210',
      expectedCategory: 'phone',
      sensitiveSubstring: '09876543210',
    },
    {
      label: 'Indian bare 10-digit starting 9',
      input: 'Number is 9840123456',
      expectedCategory: 'phone',
      sensitiveSubstring: '9840123456',
    },
    {
      label: 'Indian bare 10-digit starting 8',
      input: 'Reach 8765432109 on WhatsApp',
      expectedCategory: 'phone',
      sensitiveSubstring: '8765432109',
    },
    {
      label: 'Indian bare 10-digit starting 7',
      input: 'Dial 7012345678',
      expectedCategory: 'phone',
      sensitiveSubstring: '7012345678',
    },
    {
      label: 'Indian bare 10-digit starting 6',
      input: 'Phone 6380123456',
      expectedCategory: 'phone',
      sensitiveSubstring: '6380123456',
    },
    {
      label: 'Indian 3-3-4 formatted',
      input: 'Call 987-654-3210',
      expectedCategory: 'phone',
      sensitiveSubstring: '987-654-3210',
    },
    {
      label: 'Indian STD landline Chennai',
      input: 'Office: 044-24567890',
      expectedCategory: 'phone',
      sensitiveSubstring: '044-24567890',
    },
    {
      label: 'Indian STD landline Delhi',
      input: 'Landline 011 23456789',
      expectedCategory: 'phone',
      sensitiveSubstring: '011 23456789',
    },
    {
      label: 'US +1 phone with parens',
      input: 'US client +1 (415) 555-0199',
      expectedCategory: 'phone',
      sensitiveSubstring: '+1 (415) 555-0199',
    },
    {
      label: 'US parens phone without +1',
      input: 'Call (212) 555-0147 today',
      expectedCategory: 'phone',
      sensitiveSubstring: '(212) 555-0147',
    },
    {
      label: 'UK +44 phone',
      input: 'London office +44 20 7946 0958',
      expectedCategory: 'phone',
      sensitiveSubstring: '+44 20 7946 0958',
    },
    {
      label: 'Singapore +65 phone',
      input: 'SG contact +65 9123 4567',
      expectedCategory: 'phone',
      sensitiveSubstring: '+65 9123 4567',
    },
    {
      label: 'UAE +971 phone',
      input: 'Dubai number +971 50 123 4567',
      expectedCategory: 'phone',
      sensitiveSubstring: '+971 50 123 4567',
    },
    {
      label: 'Labeled phone number',
      input: 'Phone no: 555-234-5678',
      expectedCategory: 'phone',
      sensitiveSubstring: '555-234-5678',
    },

    // Bank Accounts, UPI, IFSC, Cards, IBAN (29-39)
    {
      label: 'Labeled 12-digit bank account',
      input: 'Account No: 123456789012',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '123456789012',
    },
    {
      label: 'Labeled a/c with spaces',
      input: 'Bank A/C 3091 2234 5567 89',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '3091 2234 5567 89',
    },
    {
      label: 'Labeled acct 9 digits',
      input: 'Acct # 987654321 for refund',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '987654321',
    },
    {
      label: 'Standalone 14-digit account',
      input: 'Transfer to 00123456789012 immediately',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '00123456789012',
    },
    {
      label: 'IFSC HDFC',
      input: 'IFSC code HDFC0001234',
      expectedCategory: 'bank_account',
      sensitiveSubstring: 'HDFC0001234',
    },
    {
      label: 'IFSC SBI',
      input: 'Branch SBIN0005943',
      expectedCategory: 'bank_account',
      sensitiveSubstring: 'SBIN0005943',
    },
    {
      label: 'UPI okicici',
      input: 'Pay via bakery@okicici',
      expectedCategory: 'bank_account',
      sensitiveSubstring: 'bakery@okicici',
    },
    {
      label: 'UPI ybl',
      input: 'Send advance to ramesh98@ybl',
      expectedCategory: 'bank_account',
      sensitiveSubstring: 'ramesh98@ybl',
    },
    {
      label: 'UPI paytm',
      input: 'My UPI is 9876543210@paytm',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '9876543210@paytm',
    },
    {
      label: '16-digit card number',
      input: 'Card 4532-1122-3344-5566 used',
      expectedCategory: 'bank_account',
      sensitiveSubstring: '4532-1122-3344-5566',
    },
    {
      label: 'IBAN UK',
      input: 'IBAN GB29NWBK60161331926819',
      expectedCategory: 'bank_account',
      sensitiveSubstring: 'GB29NWBK60161331926819',
    },

    // IDs: Aadhaar, PAN, GSTIN, SSN, Passport, Generic (40-52)
    {
      label: 'Aadhaar spaced',
      input: 'Aadhaar is 2345 6789 0123',
      expectedCategory: 'id',
      sensitiveSubstring: '2345 6789 0123',
    },
    {
      label: 'Aadhaar hyphenated',
      input: 'UID: 3456-7890-1234',
      expectedCategory: 'id',
      sensitiveSubstring: '3456-7890-1234',
    },
    {
      label: 'Aadhaar labeled compact starting 1',
      input: 'Aadhaar no: 123456789012',
      expectedCategory: 'id',
      sensitiveSubstring: '123456789012',
    },
    {
      label: 'PAN uppercase',
      input: 'PAN ABCDE1234F attached',
      expectedCategory: 'id',
      sensitiveSubstring: 'ABCDE1234F',
    },
    {
      label: 'PAN labeled lowercase',
      input: 'Pan card: abcde1234f',
      expectedCategory: 'id',
      sensitiveSubstring: 'abcde1234f',
    },
    {
      label: 'GSTIN 15-char',
      input: 'Invoice GSTIN 29ABCDE1234F1Z5',
      expectedCategory: 'id',
      sensitiveSubstring: '29ABCDE1234F1Z5',
    },
    {
      label: 'US SSN',
      input: 'Tax SSN 123-45-6789',
      expectedCategory: 'id',
      sensitiveSubstring: '123-45-6789',
    },
    {
      label: 'Labeled Passport',
      input: 'Passport: Z4567891',
      expectedCategory: 'id',
      sensitiveSubstring: 'Z4567891',
    },
    {
      label: 'Labeled Driving License',
      input: 'Driving license TN0920180012345',
      expectedCategory: 'id',
      sensitiveSubstring: 'TN0920180012345',
    },
    {
      label: 'Labeled Voter ID',
      input: 'Voter ID: ABC1234567',
      expectedCategory: 'id',
      sensitiveSubstring: 'ABC1234567',
    },
    {
      label: 'Labeled Employee ID',
      input: 'Employee ID # EMP-90812',
      expectedCategory: 'id',
      sensitiveSubstring: 'EMP-90812',
    },
    {
      label: 'Labeled Tax ID',
      input: 'Tax ID: TX-884422',
      expectedCategory: 'id',
      sensitiveSubstring: 'TX-884422',
    },
    {
      label: 'Labeled generic ID number',
      input: 'ID number: ID998877',
      expectedCategory: 'id',
      sensitiveSubstring: 'ID998877',
    },
  ];

  it('has at least 50 diverse PII masking test cases', () => {
    expect(piiCases.length).toBeGreaterThanOrEqual(50);
  });

  it.each(piiCases)(
    'masks $label ($expectedCategory) and preserves exact offsets',
    ({ input, expectedCategory, sensitiveSubstring }) => {
      const result = maskPersonalData(input);
      expect(result.hasPii).toBe(true);
      expect(result.maskedText).not.toContain(sensitiveSubstring);
      expect(result.counts[expectedCategory]).toBeGreaterThanOrEqual(1);

      const matchedEntry = result.entries.find(
        (e) =>
          e.category === expectedCategory &&
          input.slice(e.originalStart, e.originalEnd) === sensitiveSubstring,
      );
      expect(matchedEntry).toBeDefined();
      if (matchedEntry !== undefined) {
        expect(result.maskedText.slice(matchedEntry.maskedStart, matchedEntry.maskedEnd)).toBe(
          matchedEntry.placeholder,
        );
      }
    },
  );

  it('is deterministic and reuses placeholder for identical repeated values', () => {
    const text = 'Call +91 9876543210 or ping +91 9876543210 and email a@b.com';
    const first = maskPersonalData(text);
    const second = maskPersonalData(text);

    expect(first).toEqual(second);
    expect(first.maskedText).toBe('Call [PHONE_1] or ping [PHONE_1] and email [EMAIL_1]');
    expect(first.entries).toHaveLength(3);
  });

  it('does not mask non-PII project numbers, budgets, or ISO dates', () => {
    const safeText =
      'Budget 15k, or INR 50000, launch by 2026-12-20, 5 pages, 2 revisions, 100000 visitors.';
    const res = maskPersonalData(safeText);
    expect(res.hasPii).toBe(false);
    expect(res.maskedText).toBe(safeText);
    expect(res.entries).toHaveLength(0);
  });

  it('remaps masked offsets and spans back to original text offsets', () => {
    const text = 'Call +91 9876543210 for bakery pages.';
    const res = maskPersonalData(text);
    // "Call [PHONE_1] for bakery pages."
    const bakeryMaskedStart = res.maskedText.indexOf('bakery');
    const bakeryMaskedEnd = bakeryMaskedStart + 'bakery'.length;
    const remapped = remapMaskedSpanToOriginal(bakeryMaskedStart, bakeryMaskedEnd, res.entries);

    expect(text.slice(remapped.start, remapped.end)).toBe('bakery');
    expect(remapMaskedOffsetToOriginal(bakeryMaskedStart, res.entries)).toBe(
      text.indexOf('bakery'),
    );
  });
});
