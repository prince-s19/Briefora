/**
 * Minimal zero-dependency className joiner compatible with shadcn component imports (`@/lib/utils`).
 */
export type ClassValue = string | number | boolean | null | undefined | readonly ClassValue[];

function appendClassValues(parts: string[], items: readonly ClassValue[]): void {
  for (const input of items) {
    if (!input) continue;
    if (typeof input === 'string' || typeof input === 'number') {
      const value = String(input).trim();
      if (value.length > 0) parts.push(value);
    } else if (Array.isArray(input)) {
      appendClassValues(parts, input as readonly ClassValue[]);
    }
  }
}

export function cn(...inputs: ClassValue[]): string {
  const parts: string[] = [];
  appendClassValues(parts, inputs);
  return parts.join(' ');
}
