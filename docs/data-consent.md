# Data Consent & Anonymisation Procedure (WP-6)

**Status:** Draft wording awaiting owner approval (`ASK_USER.md Q-011`). Do **not** collect or commit real client requests until written consent is obtained and anonymisation is completed.

---

## 1. Consent Requirement (Draft — Requires User Sign-Off)

Before including any real freelancer/client message in Briefora's evaluation gold set:

1. Obtain explicit written permission from the contributor (freelancer or client) confirming they have the right to share the text.
2. Confirm the sample will be stored **only** in anonymised form, solely for evaluating Briefora's rule/verifier accuracy.
3. Offer a plain withdrawal mechanism (remove the sample ID from future benchmarks upon request).

**Proposed consent statement (awaiting owner approval in `ASK_USER.md Q-011`):**

> "I give permission to include an anonymised version of this project request in Briefora's evaluation benchmark. Personal names, phone numbers, email addresses, company names, URLs, account numbers, and government IDs will be removed before storage. No raw message will be published, and I may ask to remove this sample at any time."

---

## 2. Mandatory Anonymisation Checklist

Replace **every** identifier before saving a sample to any JSON file:

- Person names → `[CLIENT]`, `[CONTACT]`, `[TEAM]`
- Business/brand names (if identifiable) → generic descriptor (e.g. `local bakery`, `dental clinic`)
- Phone numbers → `[PHONE]`
- Email addresses → `[EMAIL]`
- URLs / domains / handles → `[URL]` / `[HANDLE]`
- Bank accounts, UPI IDs, PAN, Aadhaar, GSTIN, card numbers → `[ACCOUNT]` / `[TAX_ID]` / `[ID]`
- Exact street addresses → `[ADDRESS]` (city/region may stay only if non-identifying)

---

## 3. Verification Before Commit

1. Run `npm run check:secrets` and grep for `@`, `+91`, 10-digit numbers, and `http` links inside the candidate gold file.
2. Have a second team member spot-check 100% of newly added samples for residual PII before committing.
3. Record contributor consent count (never contributor names/emails in Git) in the gold-set metadata.
