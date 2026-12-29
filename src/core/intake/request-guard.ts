/**
 * Pre-check guard for incoming chat text (FX-11).
 * Prevents short greetings or non-request messages (e.g. "hi") from creating empty briefs.
 * Pure TypeScript only — zero DOM, network, or storage imports.
 */

const REQUEST_INTENT_CUES =
  /\b(?:website|site|app|store|shop|landing|page|pages|logo|design|redesign|build|create|develop|need|want|looking|help|project|work|budget|price|cost|quote|deadline|launch|deliver|feature|features|hosting|domain|wordpress|shopify|react|bakery|portfolio|ecommerce|e-commerce|payment|whatsapp)\b|[₹$€£]/i;

const OBVIOUS_SMALL_TALK_RE =
  /^(?:(?:ok(?:ay)?|thanks?|thank|you|see|talk|catch|later|soon|tomorrow|bro|dude|man|bye|good|morning|afternoon|evening|take|care|will|do|sounds|great|nice|perfect|cheers|regards|got|it|understood|noted|sure|yep|yeah|no|problem|day)[\s,!.?'-]*)+$/i;

const GREETING_ONLY_RE =
  /^(?:(?:hey|hi|hello|howdy)(?:\s+there)?[\s,!.?]*(?:how are you(?: doing)?(?: today)?[\s,!.?]*)?|how are you(?: doing)?(?: today)?[\s,!.?]*)$/i;

export interface RequestGuardResult {
  isValidRequest: boolean;
  notice?: string;
}

export function validateClientRequestText(rawText: string): RequestGuardResult {
  const trimmed = rawText.trim();
  if (trimmed.length === 0) {
    return {
      isValidRequest: false,
      notice:
        "This doesn't look like a client request yet. Paste the message your client sent you, or try a sample.",
    };
  }

  const words = trimmed.split(/\s+/).filter((w) => w.length > 0);
  if (
    words.length <= 12 &&
    !REQUEST_INTENT_CUES.test(trimmed) &&
    (OBVIOUS_SMALL_TALK_RE.test(trimmed) || GREETING_ONLY_RE.test(trimmed))
  ) {
    return {
      isValidRequest: false,
      notice:
        "This doesn't look like a client request yet. Paste the message your client sent you, or try a sample.",
    };
  }

  if (words.length < 6 && !REQUEST_INTENT_CUES.test(trimmed)) {
    return {
      isValidRequest: false,
      notice:
        "This doesn't look like a client request yet. Paste the message your client sent you, or try a sample.",
    };
  }

  return { isValidRequest: true };
}
