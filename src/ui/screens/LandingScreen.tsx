import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Carousel } from '@astryxdesign/core/Carousel';
import { Code } from '@astryxdesign/core/Code';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon, type IconProps } from '@astryxdesign/core/Icon';
import { Section } from '@astryxdesign/core/Section';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type { ClaimLabel } from '@/shared/schemas';
import { BrieforaWordmark } from '@/ui/components/BrieforaWordmark';
import { GlowStartButton } from '@/ui/components/GlowStartButton';
import { LabelBadge } from '@/ui/components/LabelBadge';
import {
  EDITORIAL_EASE,
  EDITORIAL_SPRING,
  EyebrowTag,
  ScrollProgressHairline,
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
 * Verbatim sample client request from BP Appendix A (verified in core tests).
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
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'features',
    slot: 'Features',
    point: 'Mobile-friendly responsive website required',
    label: 'Confirmed',
    quote: 'Must work on phones.',
    matchType: 'exact',
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'payment-trigger',
    slot: 'Payment trigger',
    point: '50% upfront payment milestone stated',
    label: 'Confirmed',
    quote: 'Budget 15k, half now.',
    matchType: 'exact',
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'style',
    slot: 'Style & pace',
    point: 'Subjective style and urgency terms need definition',
    label: 'Unclear',
    quote: 'Need a modern website quickly for my bakery.',
    matchType: 'exact',
    reason: 'Flagged Unclear: vague words "modern" and "quickly" detected.',
  }),
  buildBakeryClaim({
    id: 'content-owner',
    slot: 'Content owner',
    point: 'Logo delivery depends on a relative date',
    label: 'Unclear',
    quote: 'Logo coming next week from my cousin.',
    matchType: 'exact',
    reason: 'Flagged Unclear: "next week" has no fixed calendar date.',
  }),
  buildBakeryClaim({
    id: 'currency',
    slot: 'Currency',
    point: 'Budget amount stated without currency code',
    label: 'Unclear',
    quote: 'Budget 15k',
    matchType: 'exact',
    reason: 'Flagged Unclear: "15k" does not specify a currency.',
  }),
  buildBakeryClaim({
    id: 'deadline',
    slot: 'Deadline',
    point: 'Festival target given without exact launch date',
    label: 'Unclear',
    quote: "Let's launch before Diwali.",
    matchType: 'exact',
    reason: 'Flagged Unclear: "before Diwali" needs an exact date.',
  }),
  buildBakeryClaim({
    id: 'revisions',
    slot: 'Revisions',
    point: 'Number of included revision rounds not stated',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and turned into a client question.',
  }),
  buildBakeryClaim({
    id: 'sign-off',
    slot: 'Sign-off',
    point: 'Final approver for design and launch not stated',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and turned into a client question.',
  }),
  buildBakeryClaim({
    id: 'hosting',
    slot: 'Hosting',
    point: 'Hosting ownership and billing responsibility absent',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and turned into a client question.',
  }),
  buildBakeryClaim({
    id: 'domain',
    slot: 'Domain',
    point: 'Domain registration status not mentioned',
    label: 'Missing',
    quote: '',
    matchType: 'none',
    reason: 'Missing slot: marked "To be confirmed" and turned into a client question.',
  }),
];

const HERO_FACTS = [
  { id: 'langs', value: '5 Languages', detail: 'EN · TA · Tanglish · HI · Hinglish' },
  { id: 'crypto', value: 'AES-256-GCM', detail: 'Private encryption on your device' },
  { id: 'verify', value: 'Quote-or-Drop', detail: 'No unverified Confirmed claims' },
  { id: 'login', value: 'Free · No Login', detail: 'Works offline as a PWA' },
] as const;

const WORKFLOW_STEPS = [
  {
    index: '01',
    icon: 'upload' as IconProps['icon'],
    title: 'Chat or Upload',
    description:
      'Paste a WhatsApp chat, email, PDF, DOCX, or dictate by voice. Personal details stay masked on your device.',
  },
  {
    index: '02',
    icon: 'search' as IconProps['icon'],
    title: 'Check Every Quote',
    description:
      'Briefora splits every point into Confirmed, Unclear, or Missing. Confirmed always links to an exact quote.',
  },
  {
    index: '03',
    icon: 'copy' as IconProps['icon'],
    title: 'Send Brief & Form',
    description:
      'Export a clean brief (PDF, DOCX, Markdown) or share a one-question-at-a-time #q= link with zero server storage.',
  },
  {
    index: '04',
    icon: 'arrowsUpDown' as IconProps['icon'],
    title: 'Track Scope Changes',
    description:
      'Compare later client messages against a locked snapshot and price extra work with your own hourly rate.',
  },
] as const;

interface FeatureCardItem {
  id: string;
  tag: string;
  title: string;
  description: string;
  icon: IconProps['icon'];
  variant: 'default' | 'blue' | 'green' | 'yellow' | 'muted';
  highlight: string;
}

const FEATURE_CARDS: ReadonlyArray<FeatureCardItem> = [
  {
    id: 'chats-projects',
    tag: 'Workspace',
    title: 'Independent Chats & Projects',
    description:
      'Start chatting right away without setup. Add or copy any chat into an isolated, locked project whenever you are ready.',
    icon: 'viewColumns',
    variant: 'blue',
    highlight: 'Zero cross-project mixing',
  },
  {
    id: 'voice-files',
    tag: 'Input',
    title: 'Voice, PDF, DOCX & WhatsApp',
    description:
      'Speak directly with live dictation or drop WhatsApp .txt exports, PDFs, and DOCX files parsed right inside your browser.',
    icon: 'microphone',
    variant: 'default',
    highlight: 'On-device PII masking',
  },
  {
    id: 'grill-me',
    tag: 'Client Form',
    title: 'Zero-Server Grill-Me Links',
    description:
      'Clients answer one plain-English question at a time from a #q= link — no login, no server database, instant reply code.',
    icon: 'externalLink',
    variant: 'green',
    highlight: 'Lives only in URL #fragment',
  },
  {
    id: 'change-math',
    tag: 'Protection',
    title: 'Deterministic Change Orders',
    description:
      'Extra work is calculated strictly in code as hours × your rate + extra rounds. AI never invents prices or deadlines.',
    icon: 'arrowsUpDown',
    variant: 'yellow',
    highlight: 'Full evidence pack PDF',
  },
  {
    id: 'multilingual',
    tag: 'Languages',
    title: 'Built for 5 Languages',
    description:
      'Automatic script detection and romanised spelling support across English, Tamil, Tanglish, Hindi, and Hinglish.',
    icon: 'info',
    variant: 'muted',
    highlight: 'Real-world mixed chats',
  },
  {
    id: 'privacy',
    tag: 'Security',
    title: 'Per-Project Encryption',
    description:
      'Every project gets its own non-extractable AES-256-GCM key in your browser. Deleting a project shreds the key first.',
    icon: 'eyeSlash',
    variant: 'default',
    highlight: 'No cloud storage of chats',
  },
];

const SUPPORTED_LANGUAGES = [
  { code: 'EN', label: 'English' },
  { code: 'TA', label: 'தமிழ்' },
  { code: 'TL', label: 'Tanglish' },
  { code: 'HI', label: 'हिन्दी' },
  { code: 'HL', label: 'Hinglish' },
] as const;

const WITHOUT_POINTS = [
  'Vague words like "modern" or "quickly" sneak into fixed quotes',
  'Missing details (revisions, hosting, deadlines) cause surprise rework',
  'Extra WhatsApp requests turn into unpaid scope creep',
  'Long client threads get messy across multiple clients',
] as const;

const WITH_POINTS = [
  'Every Confirmed point links directly to the client’s exact quote',
  'Unknown items stay honestly marked "To be confirmed" as questions',
  'Scope snapshots and change orders price extra hours transparently',
  'Chats and projects stay encrypted separately on your device',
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
      ? 'bg-success-muted text-success border-b-2 border-success rounded-xs px-1 font-semibold'
      : 'bg-warning-muted text-warning border-b-2 border-warning rounded-xs px-1 font-semibold';

  return (
    <>
      {before}
      <motion.mark
        key={claim.id}
        initial={{ opacity: 0.35 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
        className={highlightClass}
      >
        {match}
      </motion.mark>
      {after}
    </>
  );
}

/**
 * Redesigned Briefora LandingScreen:
 * - Astryx-inspired chunky cobalt `briefora` display wordmark
 * - Big Framer-style orbiting-glow `Get Started` button (`GlowStartButton`)
 * - Crisp, bigger typography so first-time users instantly understand Briefora
 * - GPU-accelerated GSAP ScrollTrigger + Framer Motion choreography (60fps, reduced-motion safe)
 * - Astryx Carousel feature showcase, interactive live bakery demo, Before/After comparison
 * - Exact footer credit linking to https://buildbyprince.framer.website/
 */
export function LandingScreen({ onGetStarted, isStarting = false }: LandingScreenProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const previewSectionRef = useRef<HTMLElement>(null);
  const howItWorksRef = useRef<HTMLElement>(null);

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

  const scrollToHowItWorks = () => {
    howItWorksRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const scrollToPreview = () => {
    previewSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <MotionConfig reducedMotion="user">
      <VStack
        ref={rootRef}
        gap={0}
        width="100%"
        className="relative max-w-full overflow-x-clip bg-body text-primary"
      >
        <ScrollProgressHairline />

        {/* Lightweight GPU-only ambient glow orbs behind hero */}
        <span
          aria-hidden="true"
          className="briefora-ambient-orb-a pointer-events-none absolute -top-32 left-1/2 h-[420px] w-[620px] -translate-x-1/2 rounded-full opacity-90 blur-3xl motion-reduce:hidden"
        />
        <span
          aria-hidden="true"
          className="briefora-ambient-orb-b pointer-events-none absolute top-40 -right-24 h-[340px] w-[340px] rounded-full opacity-80 blur-3xl motion-reduce:hidden"
        />

        <VStack
          gap={0}
          paddingInline={4}
          maxWidth={1120}
          width="100%"
          className="relative z-10 mx-auto md:px-8"
        >
          {/* ------------------------------------------------------------------ */}
          {/* HERO — Astryx-inspired giant cobalt wordmark + big glowing CTA     */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlockStart={10}
            paddingBlockEnd={10}
            aria-label="Briefora overview"
          >
            <VStack gap={6} hAlign="center" className="text-center md:pt-8 md:pb-6">
              <div
                data-gsap="hero-eyebrow"
                className="inline-flex items-center gap-2 rounded-full border border-border bg-surface px-4 py-1.5 shadow-sm"
              >
                <span
                  aria-hidden="true"
                  className="h-2 w-2 rounded-full bg-[#1A56FF]"
                />
                <Text type="supporting" weight="medium" color="secondary">
                  Free · No login · Local-first PWA
                </Text>
              </div>

              <VStack gap={4} hAlign="center" width="100%">
                <h1 className="m-0 flex flex-col items-center leading-none">
                  <BrieforaWordmark />
                </h1>

                <p
                  data-gsap="hero-line"
                  className="m-0 max-w-3xl text-balance text-3xl leading-[1.18] font-normal tracking-tight text-primary sm:text-4xl md:text-5xl"
                >
                  Turn messy client chats into{' '}
                  <strong className="font-bold">verified briefs</strong> and{' '}
                  <strong className="font-bold">safe quotes</strong>
                </p>

                <Text
                  as="p"
                  color="secondary"
                  textWrap="pretty"
                  data-gsap="hero-copy"
                  className="max-w-2xl text-lg leading-relaxed sm:text-xl"
                >
                  Paste a WhatsApp chat, email, PDF, or voice note in 5 languages. Every confirmed
                  point must prove itself with a real quote from the original message.
                </Text>
              </VStack>

              <VStack gap={4} hAlign="center" data-gsap="hero-cta" className="pt-2">
                <HStack gap={4} vAlign="center" hAlign="center" wrap="wrap">
                  <GlowStartButton
                    label="Get Started"
                    size="xl"
                    isLoading={isStarting}
                    onClick={onGetStarted}
                  />
                  <Button
                    label="See how it works"
                    variant="secondary"
                    size="lg"
                    onClick={scrollToHowItWorks}
                    endContent={<Icon icon="arrowDown" size="sm" />}
                  />
                </HStack>

                <HStack gap={2} vAlign="center" hAlign="center" wrap="wrap">
                  <Button
                    label="Try live bakery example ↓"
                    variant="ghost"
                    size="sm"
                    onClick={scrollToPreview}
                  />
                  <Text type="supporting" color="secondary">
                    Opens Chat immediately — no account needed.
                  </Text>
                </HStack>
              </VStack>

              {/* Clean 4-item trust strip */}
              <VStack gap={6} width="100%" paddingBlockStart={8}>
                <Divider />
                <Grid columns={{ minWidth: 190, max: 4 }} gap={5} width="100%">
                  {HERO_FACTS.map((fact) => (
                    <VStack key={fact.id} gap={1} hAlign="center" data-gsap="hero-meta">
                      <Text weight="bold" size="lg" className="text-lg tracking-tight">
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
          {/* HOW IT WORKS — 4 Clean Steps with Scroll-Scrubbed Cobalt Track     */}
          {/* ------------------------------------------------------------------ */}
          <section
            ref={howItWorksRef}
            id="how-it-works"
            aria-labelledby="landing-workflow-heading"
            data-gsap="workflow-band"
            className="scroll-mt-6 py-14 md:py-20"
          >
            <VStack gap={8}>
              <VStack gap={2} hAlign="center" className="text-center">
                <EyebrowTag>How It Works</EyebrowTag>
                <Heading
                  id="landing-workflow-heading"
                  level={2}
                  type="display-2"
                  textWrap="balance"
                  className="text-3xl font-bold tracking-tight sm:text-4xl"
                >
                  From raw client message to signed-off scope.
                </Heading>
                <Text as="p" color="secondary" className="max-w-2xl text-base sm:text-lg">
                  Four simple steps anyone can follow on day one — no training required.
                </Text>
              </VStack>

              {/* Scroll-linked cobalt progress line */}
              <HStack aria-hidden="true" width="100%" className="h-1 overflow-x-clip rounded-full bg-border">
                <HStack
                  data-gsap="workflow-track"
                  width="100%"
                  className="h-full origin-left rounded-full bg-[#1A56FF] will-change-transform"
                />
              </HStack>

              <Grid columns={{ minWidth: 230, max: 4 }} gap={4} width="100%">
                {WORKFLOW_STEPS.map((step) => (
                  <MotionCard
                    key={step.index}
                    data-gsap="workflow-step"
                    padding={5}
                    className="h-full rounded-xl border border-border bg-surface transition-colors duration-200 hover:border-[#1A56FF]/50"
                    whileHover={{ y: -4 }}
                    transition={EDITORIAL_SPRING}
                  >
                    <VStack gap={3} hAlign="start">
                      <HStack hAlign="between" vAlign="center" width="100%">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-[#1A56FF]/10 text-[#1A56FF]">
                          <Icon icon={step.icon} size="md" />
                        </span>
                        <Text type="code" color="secondary" className="font-mono text-xs font-semibold">
                          {step.index}
                        </Text>
                      </HStack>
                      <Heading level={3} className="text-xl font-bold tracking-tight">
                        {step.title}
                      </Heading>
                      <Text as="p" color="secondary" className="text-base leading-relaxed">
                        {step.description}
                      </Text>
                    </VStack>
                  </MotionCard>
                ))}
              </Grid>
            </VStack>
          </section>

          <Divider variant="strong" />

          {/* ------------------------------------------------------------------ */}
          {/* INTERACTIVE LIVE DEMO — Try Quote-or-Drop right on the page        */}
          {/* ------------------------------------------------------------------ */}
          <motion.section
            ref={previewSectionRef}
            id="live-preview"
            aria-labelledby="landing-preview-heading"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
            className="scroll-mt-6 py-14 md:py-20"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="center" className="text-center">
                <EyebrowTag>Interactive Demo · Real Bakery Example</EyebrowTag>
                <Heading
                  id="landing-preview-heading"
                  level={2}
                  type="display-2"
                  textWrap="balance"
                  className="text-3xl font-bold tracking-tight sm:text-4xl"
                >
                  Every claim has to prove itself.
                </Heading>
                <Text as="p" color="secondary" className="max-w-2xl text-base sm:text-lg">
                  Tap a label filter or any point below to watch its exact quote highlight inside
                  the client&apos;s message.
                </Text>
              </VStack>

              {/* Smooth layoutId underline filter bar */}
              <HStack
                gap={2}
                wrap="wrap"
                vAlign="center"
                hAlign="center"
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
                        size="md"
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
                          className="absolute right-0 bottom-0 left-0 m-0 h-0.5 border-0 bg-[#1A56FF]"
                        />
                      ) : null}
                    </VStack>
                  );
                })}
              </HStack>

              <Grid columns={{ minWidth: 290, max: 2 }} gap={5} width="100%" align="start">
                {/* Original Request with inline highlight */}
                <VStack gap={4} className="md:sticky md:top-8">
                  <Card padding={6} className="rounded-xl border border-border bg-surface shadow-sm">
                    <VStack gap={4}>
                      <HStack hAlign="between" vAlign="center" wrap="wrap" gap={2}>
                        <EyebrowTag>Client Message</EyebrowTag>
                        <Token size="sm" label="EN · Sample" />
                      </HStack>

                      <Divider />

                      <Text
                        as="p"
                        color="primary"
                        className="text-lg leading-relaxed tracking-normal"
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
                            transition={{ duration: 0.2, ease: EDITORIAL_EASE }}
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
                                  {`Chars ${String(activeClaim.spanStart)}–${String(activeClaim.spanEnd)}`}
                                </Text>
                              ) : (
                                <Text type="code" color="secondary" className="font-mono text-xs">
                                  No quote found
                                </Text>
                              )}
                            </HStack>

                            {activeClaim.label === 'Missing' ? (
                              <HStack
                                gap={2}
                                vAlign="center"
                                padding={3}
                                className="rounded-lg border border-dashed border-strong bg-muted"
                              >
                                <Icon icon="error" color="error" size="sm" />
                                <Text weight="semibold" type="supporting">
                                  To be confirmed
                                </Text>
                                <Text type="supporting" color="secondary">
                                  — added to client questions.
                                </Text>
                              </HStack>
                            ) : (
                              <VStack
                                gap={1}
                                padding={3}
                                className="rounded-r-lg border-l-2 border-[#1A56FF] bg-muted"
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

                {/* Clickable extracted claims list */}
                <VStack gap={2} role="list" aria-label="Extracted bakery request claims">
                  <AnimatePresence mode="popLayout" initial={false}>
                    {filteredClaims.map((claim) => {
                      const isActive = activeClaim?.id === claim.id;
                      const cardSurfaceClass = isActive
                        ? 'border-[#1A56FF] bg-muted shadow-sm'
                        : 'border-border bg-card hover:border-strong';

                      return (
                        <MotionArticle
                          key={claim.id}
                          role="listitem"
                          layout
                          initial={{ opacity: 0, y: 10 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -8 }}
                          transition={{ duration: 0.22, ease: EDITORIAL_EASE }}
                        >
                          <MotionCard
                            padding={4}
                            className={`rounded-xl border transition-colors duration-150 ${cardSurfaceClass}`}
                            whileHover={{ x: 3 }}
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
                                  label={isActive ? 'Showing' : 'Show quote'}
                                  aria-pressed={isActive}
                                  aria-label={`Inspect ${claim.slot} (${claim.label})`}
                                  onClick={() => {
                                    setSelectedClaimId(claim.id);
                                  }}
                                />
                              </HStack>

                              <Text weight="semibold" type="body" className="text-base">
                                {claim.point}
                              </Text>

                              {claim.quote ? (
                                <Text type="supporting" color="secondary" className="font-mono">
                                  {`"${claim.quote}"`}
                                </Text>
                              ) : (
                                <Text type="supporting" color="secondary">
                                  Marked: To be confirmed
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
          {/* FEATURE CAROUSEL — Swipeable Astryx cards                          */}
          {/* ------------------------------------------------------------------ */}
          <motion.section
            aria-labelledby="landing-features-heading"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
            className="py-14 md:py-20"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="center" className="text-center">
                <EyebrowTag>Everything Included</EyebrowTag>
                <Heading
                  id="landing-features-heading"
                  level={2}
                  type="display-2"
                  textWrap="balance"
                  className="text-3xl font-bold tracking-tight sm:text-4xl"
                >
                  Built for real freelance work.
                </Heading>
                <Text as="p" color="secondary" className="max-w-2xl text-base sm:text-lg">
                  Swipe or click through the tools inside Briefora — simple enough for your very
                  first client project.
                </Text>
              </VStack>

              <Carousel label="Briefora features" gap={4} hasSnap hasButtons>
                {FEATURE_CARDS.map((feature) => (
                  <MotionCard
                    key={feature.id}
                    variant={feature.variant}
                    padding={5}
                    width={300}
                    className="h-full rounded-xl border border-border"
                    whileHover={{ y: -4 }}
                    transition={EDITORIAL_SPRING}
                  >
                    <VStack gap={3} hAlign="start" width="100%">
                      <HStack hAlign="between" vAlign="center" width="100%">
                        <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-surface border border-border text-primary">
                          <Icon icon={feature.icon} size="md" />
                        </span>
                        <Token size="sm" label={feature.tag} />
                      </HStack>

                      <Heading level={3} className="text-xl font-bold tracking-tight">
                        {feature.title}
                      </Heading>

                      <Text as="p" color="secondary" className="text-base leading-relaxed">
                        {feature.description}
                      </Text>

                      <Divider />

                      <HStack gap={1.5} vAlign="center">
                        <Icon icon="check" color="success" size="sm" />
                        <Text type="supporting" weight="semibold">
                          {feature.highlight}
                        </Text>
                      </HStack>
                    </VStack>
                  </MotionCard>
                ))}
              </Carousel>

              {/* Compact 5-language strip */}
              <HStack gap={2} wrap="wrap" hAlign="center" vAlign="center" className="pt-2">
                <Text type="supporting" weight="medium" color="secondary">
                  Supports:
                </Text>
                {SUPPORTED_LANGUAGES.map((lang) => (
                  <HStack
                    key={lang.code}
                    gap={1.5}
                    vAlign="center"
                    paddingInline={2}
                    paddingBlock={1}
                    className="rounded-full border border-border bg-surface"
                  >
                    <Code>{lang.code}</Code>
                    <Text type="supporting" weight="medium">
                      {lang.label}
                    </Text>
                  </HStack>
                ))}
              </HStack>
            </VStack>
          </motion.section>

          <Divider variant="strong" />

          {/* ------------------------------------------------------------------ */}
          {/* BEFORE VS AFTER — Instant clarity for new users                    */}
          {/* ------------------------------------------------------------------ */}
          <Section
            variant="transparent"
            padding={0}
            paddingBlock={10}
            aria-labelledby="landing-compare-heading"
            data-gsap="principles-band"
          >
            <VStack gap={6}>
              <VStack gap={2} hAlign="center" className="text-center">
                <EyebrowTag>Why Briefora</EyebrowTag>
                <Heading
                  id="landing-compare-heading"
                  level={2}
                  type="display-2"
                  textWrap="balance"
                  className="text-3xl font-bold tracking-tight sm:text-4xl"
                >
                  Clear scope beats guesswork.
                </Heading>
              </VStack>

              <Grid columns={{ minWidth: 280, max: 2 }} gap={5} width="100%">
                <Card
                  padding={6}
                  variant="muted"
                  data-gsap="principle-row"
                  className="rounded-xl border border-border"
                >
                  <VStack gap={4}>
                    <Heading level={3} className="text-xl font-bold text-secondary">
                      Without Briefora
                    </Heading>
                    <VStack gap={3}>
                      {WITHOUT_POINTS.map((point) => (
                        <HStack key={point} gap={2} vAlign="start">
                          <Icon icon="close" color="error" size="sm" />
                          <Text as="p" color="secondary" className="text-base leading-relaxed">
                            {point}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                  </VStack>
                </Card>

                <Card
                  padding={6}
                  data-gsap="principle-row"
                  className="rounded-xl border-2 border-[#1A56FF]/40 bg-surface shadow-sm"
                >
                  <VStack gap={4}>
                    <HStack gap={2} vAlign="center">
                      <Heading level={3} className="text-xl font-bold">
                        With Briefora
                      </Heading>
                      <Token size="sm" color="green" label="Verified" />
                    </HStack>
                    <VStack gap={3}>
                      {WITH_POINTS.map((point) => (
                        <HStack key={point} gap={2} vAlign="start">
                          <Icon icon="check" color="success" size="sm" />
                          <Text as="p" weight="medium" className="text-base leading-relaxed">
                            {point}
                          </Text>
                        </HStack>
                      ))}
                    </VStack>
                  </VStack>
                </Card>
              </Grid>
            </VStack>
          </Section>

          {/* ------------------------------------------------------------------ */}
          {/* FINAL BIG CTA BAND                                                 */}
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
              padding={8}
              gap={6}
              hAlign="center"
              width="100%"
              className="relative overflow-hidden rounded-3xl border border-border bg-surface text-center shadow-sm md:p-14"
            >
              <span
                aria-hidden="true"
                className="briefora-ambient-orb-a pointer-events-none absolute -bottom-24 left-1/2 h-[280px] w-[520px] -translate-x-1/2 rounded-full opacity-90 blur-3xl motion-reduce:hidden"
              />

              <VStack gap={3} hAlign="center" className="relative z-10">
                <EyebrowTag>Ready when you are</EyebrowTag>
                <Heading
                  id="landing-final-cta-heading"
                  level={2}
                  type="display-1"
                  textWrap="balance"
                  className="max-w-2xl text-4xl font-bold tracking-tight sm:text-5xl"
                >
                  Stop quoting on assumptions.
                </Heading>
                <Text
                  as="p"
                  color="secondary"
                  className="max-w-xl text-lg leading-relaxed"
                >
                  Open Briefora right now — free, private, encrypted on your device, and ready in
                  seconds.
                </Text>
              </VStack>

              <div className="relative z-10 pt-2">
                <GlowStartButton
                  label="Get Started"
                  size="xl"
                  isLoading={isStarting}
                  onClick={onGetStarted}
                />
              </div>

              <Text type="supporting" color="secondary" className="relative z-10">
                No login · Works offline · Independent Chats &amp; isolated Projects
              </Text>
            </VStack>
          </Section>

          {/* ------------------------------------------------------------------ */}
          {/* FOOTER — Exact requested credit line                               */}
          {/* ------------------------------------------------------------------ */}
          <footer className="border-t border-border py-8">
            <VStack gap={3} hAlign="center" className="text-center">
              <p className="m-0 font-mono text-sm tracking-wide text-secondary">
                Crafted with{' '}
                <span aria-label="love" className="text-[#E11D48]">
                  ♥
                </span>{' '}
                by{' '}
                <a
                  href="https://buildbyprince.framer.website/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="briefora-footer-link font-medium"
                >
                  Prince &amp; Team
                </a>
              </p>
              <Text type="supporting" color="secondary" className="text-xs">
                Briefora · Free local-first brief &amp; scope verifier
              </Text>
            </VStack>
          </footer>
        </VStack>
      </VStack>
    </MotionConfig>
  );
}
