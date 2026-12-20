import { describe, expect, it } from 'vitest';
import { detectLanguage, segment } from '@/core/segment';

describe('F05 segment & per-sentence language detection (BP §7, §10, Fig 2)', () => {
  it('splits the BP Appendix A bakery sample into 6 exact segments', () => {
    const bakery =
      "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.";
    const segs = segment(bakery);

    expect(segs).toHaveLength(6);
    for (const seg of segs) {
      expect(bakery.slice(seg.start, seg.end)).toBe(seg.text);
    }
    expect(segs[0]?.text).toBe('Need a modern website quickly for my bakery.');
    expect(segs[1]?.text).toBe('Homepage and contact page at least.');
    expect(segs[2]?.text).toBe('Logo coming next week from my cousin.');
    expect(segs[3]?.text).toBe('Budget 15k, half now.');
    expect(segs[4]?.text).toBe('Must work on phones.');
    expect(segs[5]?.text).toBe("Let's launch before Diwali.");
  });

  it('preserves exact offsets across multiline, tabs, abbreviations, decimals, and domains', () => {
    const messy =
      '  1. Budget is Rs. 15.5k on example.com.\n\n  2. Contact Mr. Kumar asap!  Next line? ';
    const segs = segment(messy);

    expect(segs.length).toBe(3);
    for (const seg of segs) {
      expect(messy.slice(seg.start, seg.end)).toBe(seg.text);
      expect(seg.text.trim()).toBe(seg.text);
    }
    expect(segs[0]?.text).toBe('1. Budget is Rs. 15.5k on example.com.');
    expect(segs[1]?.text).toBe('2. Contact Mr. Kumar asap!');
    expect(segs[2]?.text).toBe('Next line?');
  });

  it('detects English, Tamil, Tanglish, Hindi, and Hinglish per sentence (BP §10)', () => {
    expect(detectLanguage('Homepage and contact page at least.')).toBe('en');
    expect(detectLanguage('எனக்கு முகப்பு பக்கம் மற்றும் தொடர்பு பக்கம் வேண்டும்.')).toBe('ta');
    expect(detectLanguage('Bakery ku website venum. Phone-la work aaganum.')).toBe('tanglish');
    expect(detectLanguage('मुझे अपनी बेकरी के लिए वेबसाइट चाहिए।')).toBe('hi');
    expect(detectLanguage('Meri bakery ke liye website chahiye, phone par chalna chaiye.')).toBe(
      'hinglish',
    );
  });

  it('handles Tanglish and Hinglish spelling variants (venam, vaynum, chaiye)', () => {
    expect(detectLanguage('Animation vaynum, heavy design venam.')).toBe('tanglish');
    expect(detectLanguage('Contact form chaiye aur jaldi chahiye.')).toBe('hinglish');
  });

  it('uses dominant script on mixed-script sentences (BP §10)', () => {
    // Tamil script dominates Latin word "Website"
    expect(detectLanguage('Website முகப்பு பக்கம் வேண்டும்')).toBe('ta');
    // Devanagari script dominates Latin word "Logo"
    expect(detectLanguage('Logo अगले हफ्ते चाहिए')).toBe('hi');
    // Latin dominates 1 Tamil word
    expect(detectLanguage('We need homepage contact page about page gallery பக்கம்')).toBe('en');
  });

  it('splits mixed-language multi-sentence input and assigns language per sentence', () => {
    const mixed =
      'Need a website for my bakery.\nமுகப்பு பக்கம் வேண்டும்.\nBakery ku logo venum.\nमुझे एक संपर्क पेज चाहिए।';
    const segs = segment(mixed);
    expect(segs.map((s) => s.language)).toEqual(['en', 'ta', 'tanglish', 'hi']);
    for (const seg of segs) {
      expect(mixed.slice(seg.start, seg.end)).toBe(seg.text);
    }
  });
});
