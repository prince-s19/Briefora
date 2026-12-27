# Briefora Gold-Set Labelling Guide (WP-6)

**Status:** Ready for dual human annotation. Current `tests/gold/gold-set.json` is tagged `synthetic_single_annotator_pending_human_double_review`; human accuracy metrics remain **NOT MEASURED** until two independent annotators label a real anonymised set and a third annotator resolves disagreements.

---

## 1. Label Definitions

| Label         | Definition                                                                                                                                                                                                                                    | Required Quote                                                     |
| ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| **Confirmed** | An explicit, concrete, testable requirement, quantity, page/feature list, payment split with currency, or exact calendar deadline. Contains no vague qualifiers or undefined references.                                                      | **Mandatory.** Exact span copied verbatim from the client request. |
| **Unclear**   | Mentioned in the request, but contains a vague adjective (`modern`, `clean`, `simple`, `fast`), relative date (`next week`, `before Diwali`, `ASAP`), missing currency (`15k`), or undefined owner/reference (`my cousin`, `like that site`). | **Mandatory.** Exact span showing the ambiguity.                   |
| **Missing**   | A required brief slot (`pages`, `features`, `content_owner`, `deadline`, `revisions`, `sign_off`, `hosting`, `domain`, `currency`, `payment_trigger`) is not mentioned anywhere in the request.                                               | Empty string (`""`).                                               |

### Core Rules

1. When in doubt between `Confirmed` and `Unclear`, choose **`Unclear`**. Assumptions are never facts.
2. Quote character offsets must match the original message verbatim (no paraphrasing, no punctuation edits).
3. Never label two sentences into one point if one is concrete and the other is vague — split them cleanly.

---

## 2. Five-Language Examples

### English (`en`)

- **Confirmed:** `"Homepage and contact page required. Budget INR 20,000, 50% advance."` → pages (`Homepage and contact page`), currency (`INR 20,000`), payment trigger (`50% advance`).
- **Unclear:** `"Make it modern and launch before Diwali."` → `"modern"` (subjective style), `"before Diwali"` (relative/festival date).
- **Missing:** No mention of revision rounds, hosting, or domain → `Missing`.

### Tamil (`ta`)

- **Confirmed:** `"முகப்பு பக்கம் மற்றும் தொடர்பு பக்கம் வேண்டும். பட்ஜெட் ரூ 20,000."` → pages, currency.
- **Unclear:** `"நவீனமாக இருக்க வேண்டும், அடுத்த வாரம் வெளியிட வேண்டும்."` → `"நவீனமாக"` (vague style), `"அடுத்த வாரம்"` (relative date).
- **Missing:** Sign-off owner, hosting, revision count → `Missing`.

### Tanglish (`tanglish`)

- **Confirmed:** `"Home, menu, contact pages confirm. INR 15000, 50% advance."`
- **Unclear:** `"Simple aa nalla design venum. Photos naanga next week anupuvom."` → `"Simple aa nalla"`, `"next week"`.
- **Missing:** Domain ownership, revision limit → `Missing`.

### Hindi (`hi`)

- **Confirmed:** `"होमपेज और कॉन्टैक्ट पेज चाहिए। बजट ₹25,000 है, 50% एडवांस।"`
- **Unclear:** `"डिज़ाइन आधुनिक और साफ़ हो, दिवाली से पहले लॉन्च करें।"` → `"आधुनिक और साफ़"`, `"दिवाली से पहले"`.
- **Missing:** Hosting, revision rounds, content owner → `Missing`.

### Hinglish (`hinglish`)

- **Confirmed:** `"Homepage aur contact page confirm hai. Budget INR 18000, 50% advance."`
- **Unclear:** `"Modern aur clean site chahiye, jaldi launch karna hai."` → `"Modern aur clean"`, `"jaldi"`.
- **Missing:** Sign-off, domain, revisions → `Missing`.

---

## 3. Dual-Annotation & Tie-Break Procedure

1. Anonymise every request using [`docs/data-consent.md`](./data-consent.md) **before** sharing with annotators.
2. **Annotator A** and **Annotator B** label the exact same sample IDs **independently** (no discussion during labelling).
3. Save outputs as JSON arrays (`[{ "id": "en-01", "slot": "deadline", "label": "Unclear" }, ...]`).
4. Run `node scripts/gold-agreement.mjs <annotatorA.json> <annotatorB.json>` to compute **percent agreement** and **Cohen's kappa ($\kappa$)**.
5. **Annotator C** resolves every disagreement without overwriting Annotator A/B raw files.
6. Only after dual review completes may `label_source` in `tests/gold/gold-set.json` be updated from `synthetic_single_annotator_pending_human_double_review` to `dual_human_annotated`.
