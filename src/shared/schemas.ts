import { z } from 'zod';

/**
 * Shared Zod schemas: single source of truth across UI, services, core, and edge proxy.
 * Governing spec: BP §9, §10, §15, §17; Fig 1, Fig 3, Fig 4, Fig 6, Fig 8.
 */

export const SupportedLanguageSchema = z.enum(['en', 'ta', 'tanglish', 'hi', 'hinglish']);
export type SupportedLanguage = z.infer<typeof SupportedLanguageSchema>;

export const UiLanguageSchema = z.enum(['en', 'ta', 'hi']);
export type UiLanguage = z.infer<typeof UiLanguageSchema>;

export const ClaimLabelSchema = z.enum(['Confirmed', 'Unclear', 'Missing']);
export type ClaimLabel = z.infer<typeof ClaimLabelSchema>;

export const MatchTypeSchema = z.enum(['exact', 'fuzzy', 'none']);
export type MatchType = z.infer<typeof MatchTypeSchema>;

export const TemplateSlotSchema = z.enum([
  'pages',
  'features',
  'content_owner',
  'deadline',
  'revisions',
  'sign_off',
  'hosting',
  'domain',
  'currency',
  'payment_trigger',
]);
export type TemplateSlot = z.infer<typeof TemplateSlotSchema>;

export const ScopeVerdictSchema = z.enum(['in_scope', 'ambiguous', 'out_of_scope']);
export type ScopeVerdict = z.infer<typeof ScopeVerdictSchema>;

export const ApiErrorCodeSchema = z.enum([
  'bad_request',
  'rate_limited',
  'upstream_failed',
  'not_configured',
]);
export type ApiErrorCode = z.infer<typeof ApiErrorCodeSchema>;

export const ApiErrorSchema = z.object({
  error: z.string(),
  code: ApiErrorCodeSchema,
});
export type ApiError = z.infer<typeof ApiErrorSchema>;

export const StyleProfileSchema = z.object({
  tone: z.enum(['formal', 'friendly', 'short']),
  reply_length: z.enum(['short', 'medium', 'detailed']),
  rounding: z.enum(['100', '500', 'none']),
  language: UiLanguageSchema,
  revision_text: z.string().max(500),
  updated_at: z.number().int().nonnegative(),
});
export type StyleProfile = z.infer<typeof StyleProfileSchema>;

export const ExtractedPointSchema = z.object({
  point: z.string().min(1),
  label: ClaimLabelSchema,
  quote: z.string(),
  slot: TemplateSlotSchema.optional(),
  reason: z.string().min(1),
});
export type ExtractedPoint = z.infer<typeof ExtractedPointSchema>;

export const ReviewTaskOutputSchema = z.object({
  points: z.array(ExtractedPointSchema),
});
export type ReviewTaskOutput = z.infer<typeof ReviewTaskOutputSchema>;

export const ScopeTaskOutputSchema = z.object({
  verdict: ScopeVerdictSchema,
  quote: z.string(),
  reason: z.string().min(1),
});
export type ScopeTaskOutput = z.infer<typeof ScopeTaskOutputSchema>;

export const ReplyTaskOutputSchema = z.object({
  reply: z.string().min(1),
});
export type ReplyTaskOutput = z.infer<typeof ReplyTaskOutputSchema>;

export const AiRequestSchema = z.discriminatedUnion('task', [
  z.object({
    task: z.literal('review'),
    text: z.string().min(1).max(20_000),
    language: SupportedLanguageSchema,
    styleProfile: StyleProfileSchema.optional(),
    projectMemory: z.array(z.string().max(500)).max(10).optional(),
  }),
  z.object({
    task: z.literal('scope'),
    text: z.string().min(1).max(5_000),
    language: SupportedLanguageSchema,
    snapshot: z.string().min(1).max(20_000),
    styleProfile: StyleProfileSchema.optional(),
    projectMemory: z.array(z.string().max(500)).max(10).optional(),
  }),
  z.object({
    task: z.literal('reply'),
    text: z.string().min(1).max(5_000),
    language: SupportedLanguageSchema,
    styleProfile: StyleProfileSchema.optional(),
    projectMemory: z.array(z.string().max(500)).max(10).optional(),
  }),
]);
export type AiRequest = z.infer<typeof AiRequestSchema>;

export const ConfidenceRequestSchema = z.object({
  point: z.string().min(1).max(1_000),
  label: ClaimLabelSchema,
  quote: z.string().max(2_000),
  text: z.string().min(1).max(20_000),
});
export type ConfidenceRequest = z.infer<typeof ConfidenceRequestSchema>;

export const ConfidenceResponseSchema = z.object({
  score: z.number().min(0).max(1),
});
export type ConfidenceResponse = z.infer<typeof ConfidenceResponseSchema>;
