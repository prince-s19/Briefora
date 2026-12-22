import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon, type IconProps } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { VStack } from '@astryxdesign/core/VStack';
import type { ClaimLabel } from '@/shared/schemas';
import { GlossyButton } from '@/ui/components/GlossyButton';
import { LabelBadge } from '@/ui/components/LabelBadge';
import {
  EDITORIAL_EASE,
  EDITORIAL_SPRING,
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
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'features',
    slot: 'Features',
    point: 'Mobile-friendly responsive website required',
    label: 'Confirmed',
    quote: 'Must work on phones.',
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'payment-trigger',
    slot: 'Payment trigger',
    point: '50% upfront payment milestone stated',
    label: 'Confirmed',
    quote: 'Budget 15k, half now.',
    reason: 'Exact quote found in the original client message.',
  }),
  buildBakeryClaim({
    id: 'style',
    slot: 'Style & pace',
    point: 'Subjective style and urgency terms need definition',
    label: 'Unclear',
    quote: 'Need a modern website quickly for my bakery.',
    reason: 'Flagged Unclear: vague words "modern" and "quickly" detected.',
  }),
  buildBakeryClaim({
    id: 'content-owner',
    slot: 'Content owner',
    point: 'Logo delivery depends on a relative date',
    label: 'Unclear',
    quote: 'Logo coming next week from my cousin.',
    reason: 'Flagged Unclear: "next week" has no fixed calendar date.',
  }),
  buildBakeryClaim({
    id: 'currency',
    slot: 'Currency',
    point: 'Budget amount stated without currency code',
    label: 'Unclear',
    quote: 'Budget 15k',
    reason: 'Flagged Unclear: "15k" does not specify a currency.',
  }),
  buildBakeryClaim({
    id: 'deadline',
    slot: 'Deadline',
    point: 'Festival target given without exact launch date',
    label: 'Unclear',
    quote: "Let's launch before Diwali.",
    reason: 'Flagged Unclear: "before Diwali" needs an exact date.',
  }),
  buildBakeryClaim({
    id: 'revisions',
    slot: 'Revisions',
    point: 'Number of included revision rounds not stated',
    label: 'Missing',
    quote: '',
    reason: 'Missing slot: marked "To be confirmed" and queued as a question.',
  }),
  buildBakeryClaim({
    id: 'sign-off',
    slot: 'Sign-off',
    point: 'Final approver for design and launch not stated',
    label: 'Missing',
    quote: '',
    reason: 'Missing slot: marked "To be confirmed" and queued as a question.',
  }),
  buildBakeryClaim({
    id: 'hosting',
    slot: 'Hosting',
    point: 'Hosting ownership and billing responsibility absent',
    label: 'Missing',
    quote: '',
    reason: 'Missing slot: marked "To be confirmed" and queued as a question.',
  }),
  buildBakeryClaim({
    id: 'domain',
    slot: 'Domain',
    point: 'Domain registration status not mentioned',
    label: 'Missing',
    quote: '',
    reason: 'Missing slot: marked "To be confirmed" and queued as a question.',
  }),
];

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Paste or upload',
    description:
      'Drop a WhatsApp export, email, PDF, DOCX, or voice note. Personal details are masked on your device before any optional AI call.',
  },
  {
    index: '02',
    title: 'Verify every quote',
    description:
      'Each point is labelled Confirmed, Unclear, or Missing. Confirmed claims require an exact matching span in the original message.',
  },
  {
    index: '03',
    title: 'Send brief & protect scope',
    description:
      'Export a clean brief, share a zero-server #q= question link, and price later scope changes deterministically using your own hourly rate.',
  },
] as const;

interface FeatureItem {
  id: string;
  icon: IconProps['icon'];
  title: string;
  description: string;
}

const FEATURES: ReadonlyArray<FeatureItem> = [
  {
    id: 'chats-projects',
    icon: 'viewColumns',
    title: 'Independent Chats & Projects',
    description:
      'Start chatting with no setup. Copy any conversation into a separately encrypted project whenever you want.',
  },
  {
    id: 'voice-files',
    icon: 'microphone',
    title: 'Voice, PDF, DOCX & WhatsApp',
    description:
      'Dictate directly or upload documents parsed locally inside the browser with sender filtering.',
  },
  {
    id: 'grill-me',
    icon: 'externalLink',
    title: 'Zero-Server Client Links',
    description:
      'Ask open questions one at a time via a #q= URL fragment. Nothing is stored on any server.',
  },
  {
    id: 'change-math',
    icon: 'arrowsUpDown',
    title: 'Deterministic Change Orders',
    description:
      'Totals are computed strictly as hours × your rate + extra rounds. Models never set prices or dates.',
  },
  {
    id: 'multilingual',
    icon: 'info',
    title: 'Five Languages Supported',
    description:
      'Script detection and romanised lexicons for English, Tamil, Tanglish, Hindi, and Hinglish.',
  },
  {
    id: 'privacy',
    icon: 'eyeSlash',
    title: 'On-Device AES-256-GCM',
    description:
      'Each project uses its own non-extractable key. Deleting a project destroys the key first.',
  },
];

const FILTER_OPTIONS: ReadonlyArray<PreviewFilter> = ['All', 'Confirmed', 'Unclear', 'Missing'];

function renderHighlightedRequest(claim: BakeryPreviewClaim | undefined) {
  if (!claim || claim.spanStart < 0 || claim.spanEnd <= claim.spanStart) {
    return BAKERY_REQUEST;
  }

  const before = BAKERY_REQUEST.slice(0, claim.spanStart);
  const match = BAKERY_REQUEST.slice(claim.spanStart, claim.spanEnd);
  const after = BAKERY_REQUEST.slice(claim.spanEnd);
  const highlightClass =
    claim.label === 'Confirmed'
      ? 'bg-success-muted text-success border-b-2 border-success px-0.5 font-medium'
      : 'bg-warning-muted text-warning border-b-2 border-warning px-0.5 font-medium';

  return (
    <>
      {before}
      <motion.mark
        key={claim.id}
        initial={{ opacity: 0.4 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
        className={highlightClass}
      >
        {match}
      </motion.mark>
      {after}
    </>
  );
}

/**
 * Stark Swiss Editorial LandingScreen:
 * - Pure black, white & neutral grays (zero gradients, zero ambient orbs, zero neon)
 * - Tight neo-grotesque Figtree typography (Vercel/Linear scale & restraint)
 * - Native Framer Glossy Button (`GlossyButton`) matching ERzByZOzA.js
 * - Focused 5-section layout: Hero + Live Bakery Demo → 3-Step Flow → 2×3 Grid → Final CTA → Footer
 * - Crisp, restrained GSAP ScrollTrigger + Framer Motion transitions (reduced-motion safe)
 */
export function LandingScreen({ onGetStarted, isStarting = false }: LandingScreenProps) {
  const rootRef = useRef<HTMLDivElement>(null);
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

  return (
    <MotionConfig reducedMotion="user">
      <div ref={rootRef} className="w-full max-w-full overflow-x-clip bg-body text-primary">
        <div className="mx-auto w-full max-w-[1080px] px-5 sm:px-8">
          {/* ---------------------------------------------------------------- */}
          {/* 1. HERO (Centered Editorial Stack + Live Bakery Demo Frame)      */}
          {/* ---------------------------------------------------------------- */}
          <section aria-label="Briefora overview" className="pt-14 pb-16 sm:pt-24 sm:pb-24">
            <div className="flex flex-col items-center text-center">
              <p
                data-gsap="hero-eyebrow"
                className="m-0 mb-6 font-mono text-xs tracking-[0.14em] text-secondary uppercase"
              >
                Briefora · Free · Local-first PWA
              </p>

              <h1
                data-gsap="hero-line"
                className="m-0 max-w-3xl text-balance text-[clamp(2.5rem,6vw,4.5rem)] leading-[1.04] font-bold tracking-[-0.04em] text-primary"
              >
                Turn client messages into verified briefs.
              </h1>

              <p
                data-gsap="hero-copy"
                className="mt-6 mb-0 max-w-[58ch] text-pretty text-base leading-relaxed text-secondary sm:text-lg"
              >
                Paste a chat, email, PDF, or WhatsApp export in five languages. Every Confirmed
                point must prove itself with a quote from the original text.
              </p>

              <div
                data-gsap="hero-cta"
                className="mt-9 flex flex-wrap items-center justify-center gap-4"
              >
                <GlossyButton
                  label="Get Started"
                  size="lg"
                  isLoading={isStarting}
                  onClick={onGetStarted}
                />
                <Button
                  label="See how it works"
                  variant="ghost"
                  size="lg"
                  onClick={scrollToHowItWorks}
                  endContent={<Icon icon="arrowDown" size="sm" />}
                />
              </div>

              <p className="mt-4 mb-0 text-xs text-secondary">
                No login required. Works offline. Encrypted on your device.
              </p>
            </div>

            {/* Wide Crisp Live Bakery Demo Window (strictly separate, zero overlap) */}
            <div
              data-gsap="hero-demo"
              id="live-preview"
              className="mt-14 overflow-hidden rounded-xl border border-border bg-surface sm:mt-16"
            >
              {/* Window Top Bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-muted px-4 py-3 sm:px-6">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs font-medium tracking-wider text-primary uppercase">
                    Live Demo
                  </span>
                  <span aria-hidden="true" className="text-secondary">
                    ·
                  </span>
                  <span className="font-mono text-xs text-secondary">
                    Sample Bakery Request (EN)
                  </span>
                </div>

                {/* Underline Filter Tabs */}
                <div
                  role="tablist"
                  aria-label="Filter bakery preview points by label"
                  className="flex flex-wrap items-center gap-1"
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
                      <div key={filter} className="relative">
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
                          <motion.span
                            layoutId="landing-demo-tab-line"
                            aria-hidden="true"
                            transition={EDITORIAL_SPRING}
                            className="absolute right-2 bottom-0 left-2 h-[2px] bg-primary"
                          />
                        ) : null}
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Clean 2-Column Split inside the Demo Frame */}
              <div className="grid grid-cols-1 divide-y divide-border lg:grid-cols-12 lg:divide-x lg:divide-y-0">
                {/* Left: Original Request & Active Quote Verification */}
                <div className="flex flex-col justify-between gap-6 p-5 sm:p-7 lg:col-span-5">
                  <div className="flex flex-col gap-3">
                    <span className="font-mono text-[11px] tracking-[0.1em] text-secondary uppercase">
                      Original message
                    </span>
                    <p className="m-0 text-base leading-[1.7] text-primary">
                      {renderHighlightedRequest(activeClaim)}
                    </p>
                  </div>

                  <div className="border-t border-border pt-5">
                    <AnimatePresence mode="wait">
                      {activeClaim ? (
                        <motion.div
                          key={activeClaim.id}
                          initial={{ opacity: 0, y: 6 }}
                          animate={{ opacity: 1, y: 0 }}
                          exit={{ opacity: 0, y: -4 }}
                          transition={{ duration: 0.18, ease: EDITORIAL_EASE }}
                          className="flex flex-col gap-2.5"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2">
                              <LabelBadge label={activeClaim.label} />
                              <span className="font-mono text-xs text-secondary uppercase">
                                {activeClaim.slot}
                              </span>
                            </div>
                            <span className="font-mono text-[11px] text-secondary">
                              {activeClaim.spanStart >= 0
                                ? `Chars ${String(activeClaim.spanStart)}–${String(activeClaim.spanEnd)}`
                                : 'No quote'}
                            </span>
                          </div>

                          {activeClaim.label === 'Missing' ? (
                            <div className="rounded-md border border-dashed border-strong bg-muted px-3 py-2 text-sm text-secondary">
                              <strong className="font-medium text-primary">To be confirmed</strong>{' '}
                              — no supporting quote exists.
                            </div>
                          ) : (
                            <blockquote className="m-0 border-l-2 border-primary pl-3 text-sm font-medium text-primary">
                              {`"${activeClaim.quote}"`}
                            </blockquote>
                          )}

                          <p className="m-0 text-xs leading-relaxed text-secondary">
                            {activeClaim.reason}
                          </p>
                        </motion.div>
                      ) : null}
                    </AnimatePresence>
                  </div>
                </div>

                {/* Right: Scrollable Extracted Claims List */}
                <div
                  role="list"
                  aria-label="Extracted bakery request claims"
                  className="max-h-[420px] divide-y divide-border overflow-y-auto lg:col-span-7"
                >
                  {filteredClaims.map((claim) => {
                    const isActive = activeClaim?.id === claim.id;
                    return (
                      <button
                        key={claim.id}
                        type="button"
                        role="listitem"
                        aria-pressed={isActive}
                        onClick={() => {
                          setSelectedClaimId(claim.id);
                        }}
                        className={`flex w-full cursor-pointer flex-col gap-1.5 px-5 py-4 text-left transition-colors duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary sm:px-6 ${
                          isActive ? 'bg-muted' : 'bg-surface hover:bg-muted/60'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2">
                            <LabelBadge label={claim.label} />
                            <span className="font-mono text-[11px] tracking-wider text-secondary uppercase">
                              {claim.slot}
                            </span>
                          </div>
                          {isActive ? (
                            <span className="font-mono text-[11px] font-medium text-primary">
                              Inspecting
                            </span>
                          ) : null}
                        </div>
                        <span className="text-sm font-medium text-primary">{claim.point}</span>
                        <span className="font-mono text-xs text-secondary">
                          {claim.quote ? `"${claim.quote}"` : 'To be confirmed'}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 2. HOW IT WORKS (3-Step Clean Hairline Row)                      */}
          {/* ---------------------------------------------------------------- */}
          <section
            ref={howItWorksRef}
            id="how-it-works"
            aria-labelledby="landing-workflow-heading"
            data-gsap="workflow-band"
            className="scroll-mt-8 py-16 sm:py-24"
          >
            <div className="mb-12 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.14em] text-secondary uppercase">
                How it works
              </p>
              <Heading
                id="landing-workflow-heading"
                level={2}
                textWrap="balance"
                className="max-w-xl text-3xl leading-[1.12] font-bold tracking-[-0.03em] sm:text-4xl"
              >
                From raw message to signed-off scope.
              </Heading>
            </div>

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border md:grid-cols-3">
              {WORKFLOW_STEPS.map((step) => (
                <div
                  key={step.index}
                  data-gsap="workflow-step"
                  className="flex flex-col gap-3 bg-surface p-6 sm:p-8"
                >
                  <span className="font-mono text-xs text-secondary">{step.index}</span>
                  <h3 className="m-0 text-lg font-semibold tracking-[-0.02em] text-primary">
                    {step.title}
                  </h3>
                  <p className="m-0 text-sm leading-relaxed text-secondary">{step.description}</p>
                </div>
              ))}
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 3. FEATURE GRID (Crisp 2×3 Hairline Grid — no carousel clutter)  */}
          {/* ---------------------------------------------------------------- */}
          <section
            aria-labelledby="landing-features-heading"
            data-gsap="principles-band"
            className="py-16 sm:py-24"
          >
            <div className="mb-12 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.14em] text-secondary uppercase">
                Capabilities
              </p>
              <Heading
                id="landing-features-heading"
                level={2}
                textWrap="balance"
                className="max-w-xl text-3xl leading-[1.12] font-bold tracking-[-0.03em] sm:text-4xl"
              >
                Built for calm, accurate client work.
              </Heading>
            </div>

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {FEATURES.map((feature) => (
                <div
                  key={feature.id}
                  data-gsap="principle-row"
                  className="flex flex-col gap-3 bg-surface p-6 sm:p-7"
                >
                  <Icon icon={feature.icon} size="md" color="primary" />
                  <h3 className="m-0 mt-1 text-base font-semibold tracking-[-0.015em] text-primary">
                    {feature.title}
                  </h3>
                  <p className="m-0 text-sm leading-relaxed text-secondary">
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 4. FINAL CTA (Restrained Editorial Band + Glossy Button)         */}
          {/* ---------------------------------------------------------------- */}
          <section aria-labelledby="landing-final-cta-heading" className="py-16 sm:py-24">
            <VStack
              data-gsap="cta-band"
              gap={5}
              hAlign="center"
              className="rounded-xl border border-border bg-surface px-6 py-14 text-center sm:px-12 sm:py-20"
            >
              <Heading
                id="landing-final-cta-heading"
                level={2}
                textWrap="balance"
                className="max-w-xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Start quoting with verified facts.
              </Heading>
              <Text as="p" color="secondary" className="max-w-md text-base leading-relaxed">
                Free, no login, and encrypted on your device. Open the workspace and test your first
                client message.
              </Text>
              <div className="pt-2">
                <GlossyButton
                  label="Get Started"
                  size="lg"
                  isLoading={isStarting}
                  onClick={onGetStarted}
                />
              </div>
            </VStack>
          </section>

          {/* ---------------------------------------------------------------- */}
          {/* 5. FOOTER (Exact requested credit line)                          */}
          {/* ---------------------------------------------------------------- */}
          <footer className="border-t border-border py-8">
            <Grid columns={{ minWidth: 220, max: 2 }} gap={4} width="100%" align="center">
              <HStack hAlign="start" vAlign="center">
                <Text type="supporting" color="secondary" className="font-mono text-xs">
                  Briefora · Local-first brief &amp; scope verifier
                </Text>
              </HStack>
              <HStack hAlign="end" vAlign="center">
                <p className="m-0 font-mono text-sm text-secondary">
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
              </HStack>
            </Grid>
          </footer>
        </div>
      </div>
    </MotionConfig>
  );
}
