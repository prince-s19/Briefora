/**
 * Pre-check guard for incoming chat text (FX-11).
 * Prevents short greetings or non-request messages (e.g. "hi") from creating empty briefs.
 * Pure TypeScript only — zero DOM, network, or storage imports.
 */

const REQUEST_INTENT_CUES =
  /\b(?:website|site|app|store|shop|landing|page|pages|logo|design|redesign|build|create|develop|need|want|looking|budget|price|cost|quote|deadline|launch|deliver|feature|features|hosting|domain|wordpress|shopify|react|bakery|portfolio|ecommerce|e-commerce|payment|whatsapp)\b|[₹$€£]/i;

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
  if (words.length < 6 && !REQUEST_INTENT_CUES.test(trimmed)) {
    return {
      isValidRequest: false,
      notice:
        "This doesn't look like a client request yet. Paste the message your client sent you, or try a sample.",
    };
  }

  return { isValidRequest: true };
}
