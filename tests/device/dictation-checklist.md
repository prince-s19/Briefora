# Physical Device Dictation Test Checklist (WP-3)

**Current status in all reports:** `Structurally tested; real-device accuracy NOT VERIFIED.`

Automated headless Chromium does not return real Google Speech Recognition transcripts. Run this checklist on one physical **Android Chrome** device and one physical **iOS Safari** device, then record the real outcomes in the results table below.

## Pre-conditions

- Live URL: `https://usebriefora.vercel.app/`
- Microphone permission set to default (Ask) before starting.
- Quiet room first, then moderate background noise.
- Sample sentence (English): `"Need a homepage and contact page. Budget 15000 INR, half now."`
- Sample sentence (Tamil, `ta-IN`): `"எனக்கு ஒரு பேக்கரி இணையதளம் வேண்டும். பட்ஜெட் 15000 ரூபாய்."`
- Sample sentence (Hindi, `hi-IN`): `"मुझे एक बेकरी वेबसाइट चाहिए। बजट 15000 रुपये है।"`

## Steps & Expected Results

1. **Open Chat screen on mobile**
   - Expected: Composer renders above the bottom edge with no horizontal scroll at 360–390 px.
2. **Tap Dictation button (`en-IN`) and allow microphone permission**
   - Expected: Listening indicator / voice glow activates; OS audio focus stays with SpeechRecognition.
3. **Speak the English sample sentence in one breath with a 1-second pause midway**
   - Expected: Words appear without duplication (no `"need need a need a homepage"` Android prefix dupes), and pausing does not drop opening words.
4. **Stop dictation mid-sentence**
   - Expected: Interim words are flushed into the composer; nothing disappears.
5. **Switch dictation language to `ta-IN` and speak the Tamil sample**
   - Expected: Tamil script (`U+0B80..U+0BFF`) appears accurately in the composer.
6. **Switch dictation language to `hi-IN` and speak the Hindi sample**
   - Expected: Devanagari script (`U+0900..U+097F`) appears accurately in the composer.
7. **Deny microphone permission (test in incognito or site settings)**
   - Expected: Clear message shown (`Microphone permission was denied...`), text composer remains fully usable by keyboard.
8. **Open in an unsupported browser (e.g. Firefox mobile / Desktop Firefox)**
   - Expected: Dictation button is disabled/shows unsupported message; text input and paste continue to work normally.

## Results Table (to be completed by human testers)

| Device / OS / Browser     | Date | Step 1–2 (UI/Perm) | Step 3 (EN No-Dup) | Step 4 (Stop Flush) | Step 5 (`ta-IN`) | Step 6 (`hi-IN`) | Step 7 (Denied Err) | Step 8 (Unsupported) | Notes / Transcript Accuracy               |
| ------------------------- | ---- | ------------------ | ------------------ | ------------------- | ---------------- | ---------------- | ------------------- | -------------------- | ----------------------------------------- |
| Android Chrome (physical) | —    | NOT VERIFIED       | NOT VERIFIED       | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED     | NOT VERIFIED        | NOT VERIFIED         | Awaiting human test (`ASK_USER.md Q-010`) |
| iOS Safari (physical)     | —    | NOT VERIFIED       | NOT VERIFIED       | NOT VERIFIED        | NOT VERIFIED     | NOT VERIFIED     | NOT VERIFIED        | NOT VERIFIED         | Awaiting human test (`ASK_USER.md Q-010`) |
