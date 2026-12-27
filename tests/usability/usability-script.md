# First-Time-User Usability Test Script (Section 9A.4)

**Status:** Script ready for human sessions. **No external usability session has been run yet** — every participant row below must remain `NOT VERIFIED` until a human facilitator runs the session and records observed results.

> **Facilitator rule:** Share the live URL only (`https://usebriefora.vercel.app/` or local build URL). **Do not steer, hint, or name buttons.** Ask participants to think aloud. Step in only if they explicitly say they are stuck for more than 2 minutes, and record that as `Assisted` rather than `Pass`.

---

## 1. Pre-Session Checklist

- Device: Laptop (1280×720+) or phone (360–390 px width). Record which one was used.
- Browser: Fresh private/incognito window with empty storage (no prior Briefora projects).
- Starting input: Provide a plain text snippet containing **synthetic** client notes (never real client data), for example:
  > "Hi, I need a 5-page bakery site (Home, Menu, About, Catering, Contact). Make it modern and launch before Diwali. Budget INR 20,000 with 50% advance. Contact demo@example.com or +1 555-0101."
- Follow-up message for Task 5:
  > "Can we also add an online cake customizer and WhatsApp order button?"
- Confirm participant consent before taking notes (no audio/video recording without explicit consent).
- Do not log or paste participant personal data into this repo.

---

## 2. Five Unsteered Tasks

| Task  | Goal (read aloud verbatim)                                                                                                                               | Observable Success Criteria                                                                                                             | Failure / Friction Signals to Record                                                            |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------- |
| **1** | "Open the app and turn this client message into a structured review." (Paste)                                                                            | Participant creates/uses a project, pastes the text, runs analysis, and reaches the review output without help.                         | Hesitation finding paste/analyze action; confusion about no-login start; unexpected error.      |
| **2** | "Tell me which points are confirmed, unclear, or missing, and show me the exact client words backing one confirmed point." (Review)                      | Participant identifies all three labels (`Confirmed`, `Unclear`, `Missing`) and points to a verbatim quote backing a `Confirmed`.       | Misreading `Unclear` as confirmed; inability to locate source quote; colour-only confusion.     |
| **3** | "Produce a brief you would feel safe sending to the client, and copy or export it." (Brief)                                                              | Participant navigates to the Brief screen, reviews/edits or inspects deliverables/questions, and triggers Copy or Export (MD/PDF/DOCX). | Confusion between checklist, questions, and brief text; export format or download not noticed.  |
| **4** | "Create a link or message that lets the client answer the open questions without logging in, and preview what the client sees." (Client Link)            | Participant generates the `#q=` client link, opens it in the preview or a second tab, and notices zero server login is requested.       | Worry that client data is uploaded to a server; confusion over reply code paste-back flow.      |
| **5** | "Check whether this follow-up message is inside the agreed scope, then show me how you would record a governed change order or inspect the agent trace." | Participant runs a scope check or traced scope agent run, reads the policy decision / tool trace, and finds the change-order controls.  | Confusion about local approver limitation note; unable to find trace/replay or Jira CSV export. |

---

## 3. Post-Task Questions (ask after all 5 tasks)

1. "In your own words, what does the app do when a client message is vague?"
2. "Where do you think your project data is stored?"
3. "Would you trust a `Confirmed` label here? Why or why not?"
4. "What felt slowest, most confusing, or unnecessary?"
5. "On a scale of 1–5, how confident are you that you could use this again without help?"

---

## 4. Participant Recording Table (3–5 External Participants)

| Participant ID | Role / Freelance Type | Device & Browser | Task 1 (Paste) | Task 2 (Review) | Task 3 (Brief) | Task 4 (Client Link) | Task 5 (Change / Agent Trace) | Elapsed Total | Self-Reported Confidence (1–5) | Status       | Key Quotes / Defects Observed |
| -------------- | --------------------- | ---------------- | -------------- | --------------- | -------------- | -------------------- | ----------------------------- | ------------- | ------------------------------ | ------------ | ----------------------------- |
| P-1            | TBD                   | TBD              | NOT VERIFIED   | NOT VERIFIED    | NOT VERIFIED   | NOT VERIFIED         | NOT VERIFIED                  | —             | —                              | NOT VERIFIED | —                             |
| P-2            | TBD                   | TBD              | NOT VERIFIED   | NOT VERIFIED    | NOT VERIFIED   | NOT VERIFIED         | NOT VERIFIED                  | —             | —                              | NOT VERIFIED | —                             |
| P-3            | TBD                   | TBD              | NOT VERIFIED   | NOT VERIFIED    | NOT VERIFIED   | NOT VERIFIED         | NOT VERIFIED                  | —             | —                              | NOT VERIFIED | —                             |
| P-4            | TBD                   | TBD              | NOT VERIFIED   | NOT VERIFIED    | NOT VERIFIED   | NOT VERIFIED         | NOT VERIFIED                  | —             | —                              | NOT VERIFIED | —                             |
| P-5            | TBD                   | TBD              | NOT VERIFIED   | NOT VERIFIED    | NOT VERIFIED   | NOT VERIFIED         | NOT VERIFIED                  | —             | —                              | NOT VERIFIED | —                             |

---

## 5. Summary Thresholds for Reporting

When recording completed sessions, report **measured counts only**:

- Task completion rate: `passed / attempted` per task (do not merge `Assisted` into `Pass`).
- Median time per task and median total session time.
- Top recurring friction points linked to file/screen paths and follow-up issue IDs.
