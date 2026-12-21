import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type { ClaimLabel } from '@/shared/schemas';
import { LabelBadge } from '@/ui/components/LabelBadge';
import {
  EDITORIAL_EASE,
  EDITORIAL_SPRING,
  EyebrowTag,
  ScrollProgressHairline,
  TactileAction,
  useEditorialScrollChoreography,
} from '@/ui/components/MotionPrimitives';

export interface LandingScreenProps {
  onGetStarted: () => void;
  isStarting?: boolean;
}

type PreviewFilter = 'All' | ClaimLabel;

interface BakeryPreviewClaim {
  id: string;
  slot: string;
  point: string;
  label: ClaimLabel;
  quote: string;
  matchType: 'exact' | 'none';
  reason: string;
  spanStart: number;
  spanEnd: number;
}

/**
 * Verbatim sample client request from BP Appendix A (also verified in
 * tests/unit/core-lexicon-label.test.ts).
 */
const BAKERY_REQUEST =
  "Need a modern website quickly for my bakery. Homepage and contact page at least. Logo coming next week from my cousin. Budget 15k, half now. Must work on phones. Let's launch before Diwali.";

function buildBakeryClaim(
  entry: Omit<BakeryPreviewClaim, 'spanStart' | 'spanEnd'>,
): BakeryPreviewClaim {
  if (!entry.quote) {
    return { ...entry, spanStart: -1, spanEnd: -1 };
  }
  const start = BAKERY_REQUEST.indexOf(entry.quote);
  return {
    ...entry,
    spanStart: start,
    spanEnd: start >= 0 ? start + entry.quote.length : -1,
  };
}

const BAKERY_CLAIMS: ReadonlyArray<BakeryPreviewClaim> = [
  buildBakeryClaim({
    id: 'pages',
    slot: 'Pages',
    point: 'Homepage and contact page requested at minimum',
    label: 'Confirmed',
    quote: 'Homepage and contact page at least.',
    matchType: 'exact',
    reason: 'Exact quote found in the original client request.',
  }),
  buildBakeryClaim({
    id: 'features',
    slot: 'Features',
    point: 'Mobile-friendly responsive website required',
    label: 'Confirmed',
    quote: 'Must work on phones.',
    matchType: 'exact',
    reason: 'Exact quote found in the original client request.',
  }),
  buildBakeryClaim({
    id: 'payment-trigger',
    slot: 'Payment trigger',
    point: '50% upfront payment milestone stated',
    label: 'Confirmed',
    quote: 'Budget 15k, half now.',
    matchType: 'exact',
    reason: 'Exact quote found in the original client request.',
  }),
  buildBakeryClaim({
    id: 'style',
    slot: 'Style & pace',
    point: 'Subjective style and urgency terms need definition',
    label: 'Unclear',
    quote: 'Need a modern website quickly for my bakery.',
    matchType: 'exact',
    reason: 'Downgraded to Unclear: vague terms "modern" and "quickly" detected.',
  }),
  buildBakeryClaim({
    id: 'content-owner',
    slot: 'Content owner',
    point: 'Logo delivery depends on a relative date',
    label: 'Unclear',
    quote: 'Logo coming next week from my cousin.',
    matchType: 'exact',
    reason: 'Downgraded to Unclear: relative date "next week" has no calendar date.',
  }),
  buildBakeryClaim({
    id: 'currency',
    slot: 'Currency',
    point: 'Budget amount stated without currency code',
    label: 'Unclear',
    quote: 'Budget 15k',
    matchType: 'exact',
    reason: 'Downgraded to Unclear: "15k" does not specify a currency.',
  }),
  buildBakeryClaim({
    id: 'deadline',
    slot: 'Deadline',
    point: 'Festival target given without exact launch date',
    label: 'Unclear',
    quote: "Let's launch before Diwali.",
    matchType: 'exact',
    reason: 'Downgraded to Unclear: relative phrase "before Diwali" needs a fixed date.',
  }),
  buildBakeryClaim({
    id: 'revisions',
    slot: 'Revisions',
    point: 'Number of included revision rounds not stated',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and added to ranked client questions.',
  }),
  buildBakeryClaim({
    id: 'sign-off',
    slot: 'Sign-off',
    point: 'Final approver for design and launch not stated',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and added to ranked client questions.',
  }),
  buildBakeryClaim({
    id: 'hosting',
    slot: 'Hosting',
    point: 'Hosting ownership and billing responsibility absent',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and added to ranked client questions.',
  }),
  buildBakeryClaim({
    id: 'domain',
    slot: 'Domain',
    point: 'Domain registration status not mentioned',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and added to ranked client questions.',
  }),
];

const HERO_FACTS = [
  { id: 'langs', index: '01', value: '5 languages', detail: 'EN · TA · Tanglish · HI · Hinglish' },
  { id: 'crypto', index: '02', value: 'AES-256-GCM', detail: 'Per-project non-extractable keys' },
  { id: 'verify', index: '03', value: '≥95% match', detail: 'Exact or fuzzy Quote-or-Drop' },
  { id: 'login', index: '04', value: 'No login', detail: 'Offline rule engine first' },
] as const;

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Paste',
    eyebrow: 'Input & Masking',
    description:
      'Drop a chat, email, PDF, DOCX, or WhatsApp export. Phone numbers, emails, and IDs are masked on your device before any optional AI call leaves the browser.',
  },
  {
    index: '02',
    title: 'Verify',
    eyebrow: 'Quote-or-Drop',
    description:
      'The rule engine splits sentences with exact character offsets, flags vague words and relative dates, and runs Quote-or-Drop. Unsupported claims never pass as Confirmed.',
  },
  {
    index: '03',
    title: 'Brief & Change Order',
    eyebrow: 'Deliver & Protect',
    description:
      'Edit your brief, send a no-server #q= client answer link, lock a scope snapshot, and compute later change orders with your own hourly rate.',
  },
] as const;

const TRUST_PRINCIPLES = [
  {
    index: '01',
    label: 'Assumptions are never shown as facts.',
    description: 'Confirmed requires a verified quote that exists in the original client text.',
  },
  {
    index: '02',
    label: 'The user decides.',
    description:
      'Briefora drafts, checks, and suggests. Nothing is ever sent to a client automatically.',
  },
  {
    index: '03',
    label: 'The core works without AI, network, or login.',
    description:
      'Splitting, labelling, verification, briefs, and change-order math run locally in your browser.',
  },
  {
    index: '04',
    label: 'Every number has a source.',
    description:
      'Totals come from verified quotes or your own hourly rate — never invented by a model.',
  },
] as const;

const SUPPORTED_LANGUAGES = [
  { code: 'EN', label: 'English' },
  { code: 'TA', label: 'தமிழ்' },
  { code: 'TL', label: 'Tanglish' },
  { code: 'HI', label: 'हिन्दी' },
  { code: 'HL', label: 'Hinglish' },
] as const;

const FILTER_OPTIONS: ReadonlyArray<PreviewFilter> = ['All', 'Confirmed', 'Unclear', 'Missing'];

const MotionVStack = motion.create(VStack);
const MotionCard = motion.create(Card);
const MotionArticle = motion.article;

/**
 * Splits the original request string around a single verified character span
 * so the active quote lights up verbatim inside the source text.
 */
function renderHighlightedRequest(claim: BakeryPreviewClaim | undefined) {
  if (!claim || claim.spanStart < 0 || claim.spanEnd <= claim.spanStart) {
    return BAKERY_REQUEST;
  }

  const before = BAKERY_REQUEST.slice(0, claim.spanStart);
  const match = BAKERY_REQUEST.slice(claim.spanStart, claim.spanEnd);
  const after = BAKERY_REQUEST.slice(claim.spanEnd);
  const highlightClass =
    claim.label === 'Confirmed'
      ? 'bg-success-muted text-success border-b-2 border-success rounded-xs px-0.5 font-medium transition-colors duration-200'
      : 'bg-warning-muted text-warning border-b-2 border-warning rounded-xs px-0.5 font-medium transition-colors duration-200';

  return (
    <>
      {before}
      <motion.mark
        key={claim.id}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.25, ease: EDITORIAL_EASE }}
        className={highlightClass}
      >
        {match}
      </motion.mark>
      {after}
    </>
  );
}

/**
 * Editorial monochrome Black & White LandingScreen inspired by gsap.com.
 * Grounded strictly in BP §1, §5, §6, §9, §9.1, §10, §13.1, §14, §15, Appendix A
 * and docs/ui-brief.md. Uses Astryx components, pure token utilities, zero invented
 * stats, and reduced-motion-safe GSAP + Framer Motion choreography.
 */
export function LandingScreen({ onGetStarted, isStarting = false }: LandingScreenProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const previewSectionRef = useRef<HTMLElement>(null);

  const [activeFilter, setActiveFilter] = useState<PreviewFilter>('All');
  const [selectedClaimId, setSelectedClaimId] = useState<string>(BAKERY_CLAIMS[0]?.id ?? 'pages');

  useEditorialScrollChoreography(rootRef);

  const counts = useMemo(() => {
    const confirmed = BAKERY_CLAIMS.filter((c) => c.label === 'Confirmed').length;
    const unclear = BAKERY_CLAIMS.filter((c) => c.label === 'Unclear').length;
    const missing = BAKERY_CLAIMS.filter((c) => c.label === 'Missing').length;
    return {
      All: BAKERY_CLAIMS.length,
      Confirmed: confirmed,
      Unclear: unclear,
      Missing: missing,
    };
  }, []);

  const filteredClaims = useMemo(() => {
    if (activeFilter === 'All') {
      return BAKERY_CLAIMS;
    }
    return BAKERY_CLAIMS.filter((claim) => claim.label === activeFilter);
  }, [activeFilter]);

  const activeClaim = useMemo(() => {
    return filteredClaims.find((claim) => claim.id === selectedClaimId) ?? filteredClaims[0];
  }, [filteredClaims, selectedClaimId]);

  const handleSelectFilter = (next: PreviewFilter) => {
    setActiveFilter(next);
    const matching =
      next === 'All' ? BAKERY_CLAIMS : BAKERY_CLAIMS.filter((claim) => claim.label === next);
    if (matching.length > 0 && !matching.some((claim) => claim.id === selectedClaimId)) {
      const first = matching[0];
      if (first) {
        setSelectedClaimId(first.id);
      }
    }
  };

  const handleJumpToPreview = () => {
    previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <MotionConfig reducedMotion="user">
      <VStack
        ref={rootRef}
        gap={0}
        width="100%"
        className="max-w-full overflow-x-clip bg-body text-primary"
      >
        <ScrollProgressHairline />

        <VStack gap={0} paddingInline={4} maxWidth={1120} width="100%" className="mx-auto md:px-8">
          {/* ------------------------------------------------------------------ */}
          {/* HERO — Fluid Editorial Display Typography                          */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlockStart={10}
            paddingBlockEnd={8}
            aria-label="Briefora overview"
          >
            <VStack gap={6} hAlign="start">
              <EyebrowTag dataGsap="hero-eyebrow">
                Quote-or-Drop verified quotes · Local-first PWA
              </EyebrowTag>

              <VStack gap={2} width="100%">
                <Heading
                  level={1}
                  type="display-1"
                  textWrap="balance"
                  data-gsap="hero-line"
                  className="text-4xl sm:text-5xl font-bold tracking-tight leading-none"
                >
                  Briefora
                </Heading>
                <Heading
                  level={2}
                  type="display-2"
                  weight="normal"
                  color="secondary"
                  textWrap="balance"
                  data-gsap="hero-line"
                  className="tracking-tight leading-tight max-w-3xl"
                >
                  Turn messy client messages into verified briefs, not guesses.
                </Heading>
              </VStack>

              <Text
                as="p"
                type="large"
                color="secondary"
                textWrap="pretty"
                data-gsap="hero-copy"
                className="max-w-2xl leading-relaxed"
              >
                Paste a chat, email, document, or WhatsApp export in English, Tamil, Tanglish,
                Hindi, or Hinglish. Every point is checked against the original text so assumptions
                never slip into a quote.
              </Text>

              <HStack gap={3} vAlign="center" wrap="wrap" data-gsap="hero-cta">
                <TactileAction>
                  <Button
                    label="Get Started"
                    variant="primary"
                    size="lg"
                    isLoading={isStarting}
                    onClick={onGetStarted}
                    endContent={<Icon icon="chevronRight" size="sm" />}
                  />
                </TactileAction>
                <Button
                  label="Try live preview"
                  variant="ghost"
                  size="lg"
                  onClick={handleJumpToPreview}
                  endContent={<Icon icon="arrowDown" size="sm" />}
                />
                <Text type="supporting" color="secondary">
                  No login required. Opens the Request workspace directly.
                </Text>
              </HStack>

              <VStack gap={4} width="100%" paddingBlockStart={6}>
                <Divider />
                <Grid columns={{ minWidth: 200, max: 4 }} gap={4} width="100%">
                  {HERO_FACTS.map((fact) => (
                    <VStack key={fact.id} gap={1} data-gsap="hero-meta">
                      <Text type="code" color="secondary" className="font-mono text-xs">
                        {`{ ${fact.index} }`}
                      </Text>
                      <Text weight="semibold" size="lg" className="tracking-tight">
                        {fact.value}
                      </Text>
                      <Text type="supporting" color="secondary">
                        {fact.detail}
                      </Text>
                    </VStack>
                  ))}
                </Grid>
              </VStack>
            </VStack>
          </Section>

          <Divider variant="strong" />

          {/* ------------------------------------------------------------------ */}
          {/* INTERACTIVE LIVE QUOTE-OR-DROP PREVIEW (BP Appendix A Bakery)      */}
          {/* ------------------------------------------------------------------ */}
          <motion.section
            ref={previewSectionRef}
            id="live-preview"
            aria-labelledby="landing-preview-heading"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.55, ease: EDITORIAL_EASE }}
            className="py-10 md:py-14 scroll-mt-6"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="start">
                <EyebrowTag>Live Preview · BP Appendix A</EyebrowTag>
                <Heading
                  id="landing-preview-heading"
                  level={2}
                  type="display-3"
                  textWrap="balance"
                  className="tracking-tight"
                >
                  Every claim has to prove itself.
                </Heading>
                <Text as="p" color="secondary" className="max-w-2xl">
                  Filter by status or select any extracted point below to highlight its exact
                  character span inside the sample bakery request.
                </Text>
              </VStack>

              {/* Framer Motion layoutId filter tab bar */}
              <HStack
                gap={2}
                wrap="wrap"
                vAlign="center"
                role="tablist"
                aria-label="Filter bakery preview points by label"
                className="border-b border-border pb-0"
              >
                {FILTER_OPTIONS.map((filter) => {
                  const isSelected = activeFilter === filter;
                  const badgeVariant =
                    filter === 'Confirmed'
                      ? 'green'
                      : filter === 'Unclear'
                        ? 'yellow'
                        : filter === 'Missing'
                          ? 'red'
                          : 'neutral';

                  return (
                    <VStack key={filter} gap={0} className="relative pb-2">
                      <Button
                        role="tab"
                        aria-selected={isSelected}
                        size="sm"
                        variant="ghost"
                        label={filter}
                        onClick={() => {
                          handleSelectFilter(filter);
                        }}
                        endContent={<Badge label={counts[filter]} variant={badgeVariant} />}
                      />
                      {isSelected ? (
                        <motion.hr
                          layoutId="preview-active-tab-underline"
                          aria-hidden="true"
                          transition={EDITORIAL_SPRING}
                          className="absolute bottom-0 left-0 right-0 m-0 h-0.5 border-0 bg-accent-bg"
                        />
                      ) : null}
                    </VStack>
                  );
                })}
              </HStack>

              {/* 2-Column split: Original Source Request | Extracted Claims */}
              <Grid columns={{ minWidth: 290, max: 2 }} gap={5} width="100%" align="start">
                {/* Left: Original Request with verbatim inline highlight */}
                <VStack gap={4} className="md:sticky md:top-8">
                  <Card padding={5} className="bg-surface border border-border rounded-lg">
                    <VStack gap={4}>
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                        <EyebrowTag>Original Request</EyebrowTag>
                        <Text type="code" color="secondary" className="font-mono text-xs">
                          {`${String(BAKERY_REQUEST.length)} chars · EN`}
                        </Text>
                      </HStack>

                      <Divider />

                      <Text
                        as="p"
                        type="large"
                        color="primary"
                        className="leading-relaxed tracking-normal"
                      >
                        {renderHighlightedRequest(activeClaim)}
                      </Text>

                      <Divider />

                      <AnimatePresence mode="wait">
                        {activeClaim ? (
                          <MotionVStack
                            key={activeClaim.id}
                            gap={2}
                            initial={{ opacity: 0, y: 8 }}
                            animate={{ opacity: 1, y: 0 }}
                            exit={{ opacity: 0, y: -6 }}
                            transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                          >
                            <HStack gap={2} vAlign="center" wrap="wrap" hAlign="between">
                              <HStack gap={2} vAlign="center">
                                <LabelBadge label={activeClaim.label} />
                                <Text
                                  type="code"
                                  color="secondary"
                                  className="font-mono text-xs uppercase"
                                >
                                  {activeClaim.slot}
                                </Text>
                              </HStack>
                              {activeClaim.spanStart >= 0 ? (
                                <Text type="code" color="secondary" className="font-mono text-xs">
                                  {`Chars ${String(activeClaim.spanStart)}–${String(activeClaim.spanEnd)} · ${activeClaim.matchType}`}
                                </Text>
                              ) : (
                                <Text type="code" color="secondary" className="font-mono text-xs">
                                  No quote span
                                </Text>
                              )}
                            </HStack>

                            {activeClaim.label === 'Missing' ? (
                              <HStack
                                gap={2}
                                vAlign="center"
                                padding={3}
                                className="border border-dashed border-strong rounded-lg bg-muted"
                              >
                                <Icon icon="error" color="error" size="sm" />
                                <Text weight="medium" type="supporting">
                                  To be confirmed
                                </Text>
                                <Text type="supporting" color="secondary">
                                  — no supporting quote exists.
                                </Text>
                              </HStack>
                            ) : (
                              <VStack
                                gap={1}
                                padding={3}
                                className="border-l-2 border-strong bg-muted rounded-r-md"
                              >
                                <Text weight="medium" type="supporting">
                                  {`"${activeClaim.quote}"`}
                                </Text>
                              </VStack>
                            )}

                            <Text type="supporting" color="secondary">
                              {activeClaim.reason}
                            </Text>
                          </MotionVStack>
                        ) : null}
                      </AnimatePresence>
                    </VStack>
                  </Card>
                </VStack>

                {/* Right: Clickable Extracted Points List */}
                <VStack gap={2} role="list" aria-label="Extracted bakery request claims">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {filteredClaims.map((claim) => {
                      const isActive = activeClaim?.id === claim.id;
                      const cardSurfaceClass = isActive
                        ? 'border-strong bg-muted'
                        : 'border-border bg-card hover:border-strong';

                      return (
                        <MotionArticle
                          key={claim.id}
                          role="listitem"
                          layout
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.24, ease: EDITORIAL_EASE }}
                        >
                          <MotionCard
                            padding={3}
                            className={`border rounded-lg transition-colors duration-150 ${cardSurfaceClass}`}
                            whileHover={{ x: 2 }}
                            transition={EDITORIAL_SPRING}
                          >
                            <VStack gap={2}>
                              <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap">
                                <HStack gap={2} vAlign="center">
                                  <LabelBadge label={claim.label} />
                                  <Text
                                    type="code"
                                    color="secondary"
                                    className="font-mono text-xs uppercase tracking-wider"
                                  >
                                    {claim.slot}
                                  </Text>
                                </HStack>
                                <Button
                                  size="sm"
                                  variant={isActive ? 'primary' : 'secondary'}
                                  label={isActive ? 'Inspecting' : 'Inspect'}
                                  aria-pressed={isActive}
                                  aria-label={`Inspect ${claim.slot} (${claim.label})`}
                                  onClick={() => {
                                    setSelectedClaimId(claim.id);
                                  }}
                                />
                              </HStack>

                              <Text weight="medium" type="body">
                                {claim.point}
                              </Text>

                              {claim.quote ? (
                                <Text type="supporting" color="secondary" className="font-mono">
                                  {`"${claim.quote}"`}
                                </Text>
                              ) : (
                                <Text type="supporting" color="secondary">
                                  Draft slot: To be confirmed
                                </Text>
                              )}
                            </VStack>
                          </MotionCard>
                        </MotionArticle>
                      );
                    })}
                  </AnimatePresence>
                </VStack>
              </Grid>
            </VStack>
          </motion.section>

          <Divider variant="strong" />

          {/* ------------------------------------------------------------------ */}
          {/* 3-STEP WORKFLOW BAND (GSAP Scroll-Linked Hairline Progress)        */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlock={10}
            aria-labelledby="landing-workflow-heading"
            data-gsap="workflow-band"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="start">
                <EyebrowTag>How Briefora Works</EyebrowTag>
                <Heading
                  id="landing-workflow-heading"
                  level={2}
                  type="display-3"
                  textWrap="balance"
                  className="tracking-tight"
                >
                  From raw message to signed-off scope.
                </Heading>
              </VStack>

              {/* Scroll-linked hairline track */}
              <HStack aria-hidden="true" width="100%" className="h-px bg-border overflow-x-clip">
                <HStack
                  data-gsap="workflow-track"
                  width="100%"
                  className="h-full bg-accent-bg origin-left will-change-transform"
                />
              </HStack>

              <Grid columns={{ minWidth: 250, max: 3 }} gap={6} width="100%">
                {WORKFLOW_STEPS.map((step) => (
                  <VStack key={step.index} gap={3} data-gsap="workflow-step">
                    <HStack gap={2} vAlign="center" hAlign="between">
                      <Text type="code" color="secondary" className="font-mono text-xs">
                        {`{ ${step.index} · ${step.eyebrow} }`}
                      </Text>
                    </HStack>
                    <Heading level={3} className="tracking-tight">
                      {step.title}
                    </Heading>
                    <Text as="p" color="secondary" className="leading-relaxed">
                      {step.description}
                    </Text>
                  </VStack>
                ))}
              </Grid>
            </VStack>
          </Section>

          {/* ------------------------------------------------------------------ */}
          {/* PILLAR ROWS — Alternating Editorial Spec Rows (gsap.com Tools)     */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlockEnd={8}
            aria-label="Core capabilities"
          >
            <VStack gap={0}>
              {/* Pillar 01: Quote-or-Drop */}
              <VStack gap={6} paddingBlock={8} data-gsap="pillar-row">
                <HStack
                  aria-hidden="true"
                  width="100%"
                  data-gsap="pillar-rule"
                  className="h-px bg-border origin-left will-change-transform"
                />
                <Grid columns={{ minWidth: 280, max: 2 }} gap={8} width="100%" align="center">
                  <VStack gap={3} data-gsap="pillar-copy">
                    <EyebrowTag>01 · Quote-or-Drop</EyebrowTag>
                    <Heading level={3} type="display-3" className="tracking-tight">
                      Verified quotes only. Never upgraded.
                    </Heading>
                    <Text as="p" color="secondary" className="leading-relaxed">
                      Whitespace and case are normalised before matching — punctuation inside a
                      quote is never altered. Exact matches pass; fuzzy matches pass only at 95%
                      similarity or higher on a real span. Everything else is downgraded or dropped
                      with a logged reason.
                    </Text>
                  </VStack>

                  <Card
                    padding={5}
                    className="bg-surface border border-border rounded-lg"
                    data-gsap="pillar-visual"
                  >
                    <VStack gap={3}>
                      <EyebrowTag>Verifier Pipeline · Fig 5</EyebrowTag>
                      <HStack
                        gap={2}
                        vAlign="center"
                        padding={3}
                        className="border border-border rounded-md bg-muted"
                      >
                        <Icon icon="search" color="secondary" size="sm" />
                        <Text type="code" className="font-mono text-xs">
                          Claim + candidate quote
                        </Text>
                      </HStack>
                      <HStack gap={2} vAlign="center" hAlign="center">
                        <Icon icon="arrowDown" color="secondary" size="sm" />
                        <Text type="code" color="secondary" className="font-mono text-xs">
                          exact substring or ≥95% fuzzy span?
                        </Text>
                      </HStack>
                      <Grid columns={{ minWidth: 120, max: 2 }} gap={2}>
                        <HStack
                          gap={2}
                          vAlign="center"
                          padding={2}
                          className="border border-success bg-success-muted rounded-md"
                        >
                          <Icon icon="check" color="success" size="sm" />
                          <Text type="supporting" weight="semibold" className="text-success">
                            Keep Confirmed
                          </Text>
                        </HStack>
                        <HStack
                          gap={2}
                          vAlign="center"
                          padding={2}
                          className="border border-warning bg-warning-muted rounded-md"
                        >
                          <Icon icon="warning" color="warning" size="sm" />
                          <Text type="supporting" weight="semibold" className="text-warning">
                            Downgrade / Drop
                          </Text>
                        </HStack>
                      </Grid>
                    </VStack>
                  </Card>
                </Grid>
              </VStack>

              {/* Pillar 02: Brief & Questions (alternated order on desktop) */}
              <VStack gap={6} paddingBlock={8} data-gsap="pillar-row">
                <HStack
                  aria-hidden="true"
                  width="100%"
                  data-gsap="pillar-rule"
                  className="h-px bg-border origin-left will-change-transform"
                />
                <Grid columns={{ minWidth: 280, max: 2 }} gap={8} width="100%" align="center">
                  <Card
                    padding={5}
                    className="bg-surface border border-border rounded-lg order-2 md:order-1"
                    data-gsap="pillar-visual"
                  >
                    <VStack gap={3}>
                      <EyebrowTag>Brief Output Specimen</EyebrowTag>
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center" gap={2}>
                          <Text type="code" color="secondary" className="font-mono text-xs">
                            PAGES
                          </Text>
                          <LabelBadge label="Confirmed" />
                        </HStack>
                        <Text type="supporting">Homepage and contact page at least.</Text>
                      </VStack>
                      <Divider />
                      <VStack gap={2}>
                        <HStack hAlign="between" vAlign="center" gap={2}>
                          <Text type="code" color="secondary" className="font-mono text-xs">
                            REVISIONS
                          </Text>
                          <LabelBadge label="Missing" />
                        </HStack>
                        <HStack
                          padding={2}
                          className="border border-dashed border-strong rounded-md bg-muted"
                        >
                          <Text type="supporting" weight="medium">
                            To be confirmed
                          </Text>
                        </HStack>
                      </VStack>
                      <Divider />
                      <HStack gap={2} wrap="wrap">
                        <Token label="Copy text" size="sm" />
                        <Token label="DOCX" size="sm" />
                        <Token label="PDF" size="sm" />
                        <Token label="Markdown" size="sm" />
                      </HStack>
                    </VStack>
                  </Card>

                  <VStack gap={3} className="order-1 md:order-2" data-gsap="pillar-copy">
                    <EyebrowTag>02 · Brief & Questions</EyebrowTag>
                    <Heading level={3} type="display-3" className="tracking-tight">
                      Editable briefs with honest gaps.
                    </Heading>
                    <Text as="p" color="secondary" className="leading-relaxed">
                      Generate an editable brief, deliverables checklist, and ranked client
                      questions — putting price and date blockers first. Any slot without a verified
                      quote stays framed as a dashed &ldquo;To be confirmed&rdquo; placeholder until
                      the client answers.
                    </Text>
                  </VStack>
                </Grid>
              </VStack>

              {/* Pillar 03: Scope & Change Orders */}
              <VStack gap={6} paddingBlock={8} data-gsap="pillar-row">
                <HStack
                  aria-hidden="true"
                  width="100%"
                  data-gsap="pillar-rule"
                  className="h-px bg-border origin-left will-change-transform"
                />
                <Grid columns={{ minWidth: 280, max: 2 }} gap={8} width="100%" align="center">
                  <VStack gap={3} data-gsap="pillar-copy">
                    <EyebrowTag>03 · Scope & Change Orders</EyebrowTag>
                    <Heading level={3} type="display-3" className="tracking-tight">
                      Catch scope drift with deterministic math.
                    </Heading>
                    <Text as="p" color="secondary" className="leading-relaxed">
                      Compare later client messages against a saved scope snapshot and draft a clear
                      change order with an audit log and evidence export. Every total is calculated
                      by code from your own inputs — AI never sets a price, date, or commitment.
                    </Text>
                  </VStack>

                  <Card
                    padding={5}
                    className="bg-surface border border-border rounded-lg"
                    data-gsap="pillar-visual"
                  >
                    <VStack gap={4}>
                      <EyebrowTag>Deterministic Price Formula · BP §13.1</EyebrowTag>
                      <VStack
                        gap={1}
                        padding={4}
                        className="border border-strong bg-muted rounded-md"
                      >
                        <Text
                          type="code"
                          weight="semibold"
                          className="font-mono text-sm tracking-tight"
                        >
                          amount = (hours × hourlyRate)
                        </Text>
                        <VStack paddingInlineStart={4}>
                          <Text
                            type="code"
                            weight="semibold"
                            className="font-mono text-sm tracking-tight"
                          >
                            + (extraRound ? extraRoundFee : 0)
                          </Text>
                        </VStack>
                      </VStack>
                      <HStack gap={2} vAlign="center">
                        <Icon icon="check" color="secondary" size="sm" />
                        <Text type="supporting" color="secondary">
                          Computed locally in code. Zero AI-generated numbers.
                        </Text>
                      </HStack>
                    </VStack>
                  </Card>
                </Grid>
              </VStack>

              {/* Pillar 04: Private & Multilingual (alternated order on desktop) */}
              <VStack gap={6} paddingBlock={8} data-gsap="pillar-row">
                <HStack
                  aria-hidden="true"
                  width="100%"
                  data-gsap="pillar-rule"
                  className="h-px bg-border origin-left will-change-transform"
                />
                <Grid columns={{ minWidth: 280, max: 2 }} gap={8} width="100%" align="center">
                  <Card
                    padding={5}
                    className="bg-surface border border-border rounded-lg order-2 md:order-1"
                    data-gsap="pillar-visual"
                  >
                    <VStack gap={4}>
                      <EyebrowTag>Languages & Crypto-Shredding</EyebrowTag>
                      <HStack gap={2} wrap="wrap">
                        {SUPPORTED_LANGUAGES.map((lang) => (
                          <HStack
                            key={lang.code}
                            gap={1.5}
                            vAlign="center"
                            paddingInline={2}
                            paddingBlock={1}
                            className="border border-border rounded-full bg-muted"
                          >
                            <Code>{lang.code}</Code>
                            <Text type="supporting" weight="medium">
                              {lang.label}
                            </Text>
                          </HStack>
                        ))}
                      </HStack>
                      <Divider />
                      <VStack gap={2}>
                        <HStack gap={2} vAlign="center">
                          <Icon icon="eyeSlash" color="secondary" size="sm" />
                          <Text type="supporting">
                            Per-project <Code>AES-256-GCM</Code> with fresh 96-bit IV per write.
                          </Text>
                        </HStack>
                        <HStack gap={2} vAlign="center">
                          <Icon icon="wrench" color="secondary" size="sm" />
                          <Text type="supporting">
                            Delete shreds the non-extractable key first, then ciphertext rows.
                          </Text>
                        </HStack>
                      </VStack>
                    </VStack>
                  </Card>

                  <VStack gap={3} className="order-1 md:order-2" data-gsap="pillar-copy">
                    <EyebrowTag>04 · Private & Multilingual</EyebrowTag>
                    <Heading level={3} type="display-3" className="tracking-tight">
                      Encrypted on your device. Ready for five languages.
                    </Heading>
                    <Text as="p" color="secondary" className="leading-relaxed">
                      No accounts, no cloud database of client messages. Keys live separately from
                      ciphertext, and optional AI calls send masked text only. Script detection and
                      romanised lexicons cover English, Tamil, Tanglish, Hindi, and Hinglish.
                    </Text>
                  </VStack>
                </Grid>
              </VStack>
            </VStack>
          </Section>

          <Divider variant="strong" />

          {/* ------------------------------------------------------------------ */}
          {/* PRINCIPLES — Crisp Hairline List (no box-in-box soup)              */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlock={10}
            aria-labelledby="landing-principles-heading"
            data-gsap="principles-band"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="start">
                <EyebrowTag>Private by Design · BP §6</EyebrowTag>
                <Heading
                  id="landing-principles-heading"
                  level={2}
                  type="display-3"
                  className="tracking-tight"
                >
                  Non-negotiable product rules.
                </Heading>
              </VStack>

              <VStack gap={0} width="100%">
                {TRUST_PRINCIPLES.map((item) => (
                  <HStack
                    key={item.index}
                    gap={4}
                    paddingBlock={4}
                    vAlign="start"
                    wrap="wrap"
                    data-gsap="principle-row"
                    className="border-t border-border last:border-b"
                  >
                    <Text type="code" color="secondary" className="font-mono text-xs shrink-0 pt-1">
                      {`{ ${item.index} }`}
                    </Text>
                    <VStack gap={1} className="flex-1 min-w-56">
                      <Text weight="semibold" size="base">
                        {item.label}
                      </Text>
                      <Text as="p" type="supporting" color="secondary">
                        {item.description}
                      </Text>
                    </VStack>
                  </HStack>
                ))}
              </VStack>
            </VStack>
          </Section>

          {/* ------------------------------------------------------------------ */}
          {/* FINAL CTA — Monochrome Contrast Flip Band                          */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlockStart={4}
            paddingBlockEnd={10}
            aria-labelledby="landing-final-cta-heading"
          >
            <VStack
              data-gsap="cta-band"
              padding={6}
              gap={6}
              width="100%"
              className="bg-inverted text-on-accent rounded-lg md:p-10"
            >
              <Grid columns={{ minWidth: 260, max: 2 }} gap={6} width="100%" align="center">
                <VStack gap={3} hAlign="start">
                  <EyebrowTag color="inherit">Start Now</EyebrowTag>
                  <Heading
                    id="landing-final-cta-heading"
                    level={2}
                    type="display-2"
                    color="inherit"
                    textWrap="balance"
                    className="tracking-tight leading-tight"
                  >
                    Stop quoting on assumptions.
                  </Heading>
                  <Text as="p" color="inherit" className="opacity-80 max-w-lg leading-relaxed">
                    Open the Request workspace on this device and run Quote-or-Drop verification
                    offline, privately, and with zero login.
                  </Text>
                </VStack>

                <VStack
                  padding={5}
                  gap={3}
                  hAlign="start"
                  className="bg-body text-primary border border-border rounded-lg"
                >
                  <Text type="code" color="secondary" className="font-mono text-xs">
                    {'{ Workspace Ready }'}
                  </Text>
                  <TactileAction>
                    <Button
                      label="Get Started"
                      variant="primary"
                      size="lg"
                      isLoading={isStarting}
                      onClick={onGetStarted}
                      endContent={<Icon icon="chevronRight" size="sm" />}
                    />
                  </TactileAction>
                  <Text type="supporting" color="secondary">
                    Free installable PWA · Per-project AES-256-GCM encryption on device.
                  </Text>
                </VStack>
              </Grid>
            </VStack>
          </Section>
        </VStack>
      </VStack>
    </MotionConfig>
  );
}
