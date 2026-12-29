import { useMemo, useRef, useState } from 'react';
import { AnimatePresence, MotionConfig, motion } from 'framer-motion';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Carousel } from '@astryxdesign/core/Carousel';
import { Code } from '@astryxdesign/core/Code';
import { Collapsible } from '@astryxdesign/core/Collapsible';
import { Divider } from '@astryxdesign/core/Divider';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon, type IconProps } from '@astryxdesign/core/Icon';
import { Text } from '@astryxdesign/core/Text';
import { Token } from '@astryxdesign/core/Token';
import { VStack } from '@astryxdesign/core/VStack';
import type { ClaimLabel } from '@/shared/schemas';
import { BrieforaCombinationLogo, BrieforaWordmark } from '@/ui/components/BrieforaBrand';
import { GlossyButton } from '@/ui/components/GlossyButton';
import { LabelBadge } from '@/ui/components/LabelBadge';
import {
  EDITORIAL_EASE,
  EDITORIAL_SPRING,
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

const HERO_FACTS = [
  { id: 'langs', value: '5 Languages', detail: 'EN · TA · Tanglish · HI · Hinglish' },
  { id: 'crypto', value: 'Encrypted', detail: 'Encrypted on your device' },
  { id: 'verify', value: 'Quote-Backed', detail: 'Every confirmed point shows its exact quote' },
  { id: 'login', value: 'No Login', detail: 'Free app that works offline' },
] as const;

const WORKFLOW_STEPS = [
  {
    index: '01',
    title: 'Paste, upload, or dictate',
    description:
      'Drop a WhatsApp export, email, PDF, DOCX, or voice note. Phone numbers, emails, and IDs are masked on your device before any optional AI check.',
  },
  {
    index: '02',
    title: 'Verify every quote',
    description:
      'Briefora labels each point Confirmed, Unclear, or Missing. Confirmed points must match an exact quote in the original client message.',
  },
  {
    index: '03',
    title: 'Send brief & client link',
    description:
      'Edit your brief, export PDF, DOCX, or Markdown, and share a one-question-at-a-time private link with zero server storage.',
  },
  {
    index: '04',
    title: 'Track scope & changes',
    description:
      'Compare later client messages against a saved scope snapshot and price extra work transparently using your own hourly rate.',
  },
] as const;

interface CarouselCardItem {
  id: string;
  tag: string;
  title: string;
  description: string;
  icon: IconProps['icon'];
  detail: string;
}

const CAROUSEL_CARDS: ReadonlyArray<CarouselCardItem> = [
  {
    id: 'independent-chats',
    tag: 'Workspace',
    title: 'Independent Chats',
    description:
      'Start analyzing a client message immediately with zero setup. Copy any chat into a private project whenever you are ready.',
    icon: 'upload',
    detail: 'Locked separately per project',
  },
  {
    id: 'isolated-projects',
    tag: 'Projects',
    title: 'Strict Project Isolation',
    description:
      'Each client gets its own Home, Chat History, Review, Brief, and Change log. Nothing ever leaks across projects.',
    icon: 'viewColumns',
    detail: 'Separate key per project',
  },
  {
    id: 'voice-files',
    tag: 'Input',
    title: 'Voice, PDF & Chats',
    description:
      'Use live voice dictation or upload .txt, .pdf, .docx, .eml, .mbox, and .json exports parsed locally right in your browser.',
    icon: 'microphone',
    detail: 'Processed on your device',
  },
  {
    id: 'quote-verifier',
    tag: 'Verification',
    title: 'Quote-or-Drop Guard',
    description:
      'Checks every Confirmed point against the original text while keeping punctuation intact. Unsupported points are downgraded or removed with a logged reason.',
    icon: 'search',
    detail: 'Never upgrades a label',
  },
  {
    id: 'grill-me',
    tag: 'Client Form',
    title: 'Zero-Server Client Link',
    description:
      'Questions travel inside the link itself. Clients answer one plain question at a time and return a reply code — zero backend storage.',
    icon: 'externalLink',
    detail: 'No account needed for clients',
  },
  {
    id: 'change-orders',
    tag: 'Pricing',
    title: 'Simple Change Pricing',
    description:
      'Change orders compute strictly in code: hours × hourly rate + optional extra-round fee. AI never invents prices or dates.',
    icon: 'arrowsUpDown',
    detail: 'Includes Evidence Pack PDF',
  },
  {
    id: 'crypto-shred',
    tag: 'Security',
    title: 'Permanent Delete',
    description:
      'Deleting a project permanently destroys its encryption key first and then removes every saved record from local browser storage.',
    icon: 'eyeSlash',
    detail: 'Unrecoverable once deleted',
  },
];

const CAPABILITIES = [
  {
    id: 'briefs',
    icon: 'copy' as IconProps['icon'],
    title: 'Editable Briefs & Exports',
    description:
      'Compose structured scopes, checklists, and ranked client questions. Copy to WhatsApp or export PDF, DOCX, TXT, and Markdown.',
  },
  {
    id: 'snapshots',
    icon: 'check' as IconProps['icon'],
    title: 'Versioned Scope Snapshots',
    description:
      'Lock v1, v2, and later agreements as you confirm answers so every follow-up message is checked against real recorded terms.',
  },
  {
    id: 'fallback',
    icon: 'wrench' as IconProps['icon'],
    title: 'Offline-Ready Backup',
    description:
      'Optional AI checks masked text only, falls back automatically, and drops cleanly to local offline rules whenever there is no connection.',
  },
  {
    id: 'multilingual',
    icon: 'info' as IconProps['icon'],
    title: 'Multilingual Request Detection',
    description:
      'Understands English, Tamil, Tanglish, Hindi, and Hinglish client messages with romanised spelling variants.',
  },
  {
    id: 'style',
    icon: 'clock' as IconProps['icon'],
    title: 'Device-Only Style Profile',
    description:
      'Saves tone, reply length, and language preferences strictly on your device with zero project facts attached.',
  },
  {
    id: 'share',
    icon: 'externalLink' as IconProps['icon'],
    title: 'Encrypted Share & Import',
    description:
      'Move a project to another browser using a private encrypted backup link that stays off our servers.',
  },
] as const;

const WITHOUT_POINTS = [
  'Vague words like "modern" or "quickly" sneak into fixed quotes.',
  'Missing clauses (revisions, hosting, launch owner) cause rework.',
  'Late WhatsApp requests turn into unpaid scope creep.',
  'Long threads across clients blur together in chat apps.',
] as const;

const WITH_POINTS = [
  'Every Confirmed point links directly to the client’s exact quote.',
  'Unknown slots stay marked "To be confirmed" and ranked as questions.',
  'Scope snapshots and change orders price extra hours transparently.',
  'Chats and projects remain separated and encrypted on your device.',
] as const;

const SUPPORTED_LANGUAGES = [
  { code: 'EN', label: 'English' },
  { code: 'TA', label: 'தமிழ்' },
  { code: 'TL', label: 'Tanglish' },
  { code: 'HI', label: 'हिन्दी' },
  { code: 'HL', label: 'Hinglish' },
] as const;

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
 * - Centered `Briefora` neo-grotesque display brand + bold headline
 * - Oversized centered Framer Glossy Button (`size="xl"`)
 * - Rich content flow: Hero → How It Works → Interactive Carousel → Capabilities Grid →
 *   Before vs After & Languages → Live Bakery Demo (above footer) → Final CTA → Footer
 * - Crisp, restrained GSAP ScrollTrigger + Framer Motion choreography (reduced-motion safe)
 * - Zero gradients, zero ambient neon blobs, zero overlap across desktop/tablet/mobile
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
        {/* Removes the faint alpha=1..2/255 bounding-box veil embedded in the raster wordmark assets. */}
        <svg
          width="0"
          height="0"
          aria-hidden="true"
          focusable="false"
          className="pointer-events-none fixed h-0 w-0 overflow-hidden"
        >
          <defs>
            <filter id="briefora-wordmark-alpha-clean" colorInterpolationFilters="sRGB">
              <feComponentTransfer>
                <feFuncA type="linear" slope="1.08" intercept="-0.04" />
              </feComponentTransfer>
            </filter>
          </defs>
        </svg>
        <ScrollProgressHairline />

        <div className="mx-auto w-full max-w-[1120px] px-5 sm:px-8">
          {/* ---------------------------------------------------------------- */}
          {/* 1. HERO — Centered Briefora Title + Headline + Giant Glossy CTA  */}
          {/* ---------------------------------------------------------------- */}
          <section aria-label="Briefora overview" className="pt-10 pb-14 sm:pt-24 sm:pb-24">
            <div className="flex flex-col items-center text-center">
              <p
                data-gsap="hero-eyebrow"
                className="m-0 mb-5 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm"
              >
                Free · No Login · Private on Your Device
              </p>

              {/* Theme-aware official Briefora wordmark (auto switches light/dark via CSS). */}
              <div data-gsap="hero-brand" className="mb-4 flex w-full justify-center sm:mb-5">
                <span
                  className="inline-flex max-w-full justify-center sm:hidden"
                  style={{ filter: 'url(#briefora-wordmark-alpha-clean)' }}
                >
                  <BrieforaWordmark
                    height={60}
                    alt="Briefora"
                    className="max-w-full justify-center"
                  />
                </span>
                <span
                  className="hidden sm:inline-flex"
                  style={{ filter: 'url(#briefora-wordmark-alpha-clean)' }}
                >
                  <BrieforaWordmark height={108} alt="Briefora" />
                </span>
              </div>

              <h1
                data-gsap="hero-line"
                className="m-0 max-w-3xl text-balance text-[clamp(1.75rem,3.6vw,3rem)] leading-[1.12] font-bold tracking-[-0.035em] text-primary"
              >
                Turn client messages into verified briefs.
              </h1>

              <p
                data-gsap="hero-copy"
                className="mt-7 mb-0 max-w-[60ch] text-pretty text-lg leading-relaxed text-secondary sm:text-xl"
              >
                Paste a chat, email, PDF, DOCX, or WhatsApp export in five languages. Every
                Confirmed point must prove itself with a quote from the original text.
              </p>

              <div data-gsap="hero-cta" className="mt-10 flex w-full flex-col items-center gap-4">
                <GlossyButton
                  label="Get Started"
                  size="xl"
                  isLoading={isStarting}
                  onClick={onGetStarted}
                />
                <p className="m-0 text-sm text-secondary">
                  Opens independent Chat immediately — no account or setup required.
                </p>
              </div>

              {/* Clean 4-item trust strip */}
              <div className="mt-16 w-full border-t border-border pt-10">
                <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-4">
                  {HERO_FACTS.map((fact) => (
                    <div
                      key={fact.id}
                      data-gsap="hero-meta"
                      className="flex flex-col items-center gap-1.5 text-center"
                    >
                      <span className="text-xl font-bold tracking-[-0.02em] text-primary sm:text-2xl">
                        {fact.value}
                      </span>
                      <span className="text-sm text-secondary">{fact.detail}</span>
                    </div>
                  ))}
                </div>

                <div className="mx-auto mt-10 w-full max-w-4xl">
                  <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-sm">
                    <div className="relative aspect-video w-full bg-surface">
                      <iframe
                        src="https://drive.google.com/file/d/1KDWFv1h2Uf7llnZUi2ylTU94PUxeaCNH/preview"
                        title="Briefora 60-second launch video"
                        className="absolute inset-0 h-full w-full border-0"
                        loading="lazy"
                        allow="autoplay; fullscreen; picture-in-picture"
                        allowFullScreen
                        referrerPolicy="no-referrer"
                      />
                    </div>
                  </div>
                  <p className="mt-2.5 mb-0 text-center text-xs text-secondary">
                    60-second walkthrough ·{' '}
                    <a
                      href="https://drive.google.com/file/d/1KDWFv1h2Uf7llnZUi2ylTU94PUxeaCNH/view"
                      target="_blank"
                      rel="noopener noreferrer"
                      className="underline underline-offset-2 hover:text-primary"
                    >
                      Watch on Google Drive
                    </a>
                  </p>
                </div>

                <div className="mx-auto mt-8 max-w-xl text-left">
                  <Collapsible
                    defaultIsOpen={false}
                    trigger={
                      <Text type="supporting" color="secondary">
                        Technical privacy &amp; verification details
                      </Text>
                    }
                  >
                    <div className="mt-2 rounded-lg border border-border bg-surface px-4 py-3 text-sm leading-relaxed text-secondary">
                      Projects are encrypted locally with AES-256-GCM using non-extractable
                      per-project keys. Personal contact details are masked on your device before
                      any optional AI request. Quote-or-Drop verification requires an exact or ≥95%
                      matching quote span before any point can be marked Confirmed.
                    </div>
                  </Collapsible>
                </div>
              </div>
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 2. HOW IT WORKS (4-Step Clean Hairline Grid + Scroll Track)      */}
          {/* ---------------------------------------------------------------- */}
          <section
            ref={howItWorksRef}
            id="how-it-works"
            aria-labelledby="landing-workflow-heading"
            data-gsap="workflow-band"
            className="scroll-mt-8 py-16 sm:py-24"
          >
            <div className="mb-10 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm">
                How it works
              </p>
              <Heading
                id="landing-workflow-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                From raw message to signed-off scope.
              </Heading>
              <p className="m-0 max-w-2xl text-base leading-relaxed text-secondary sm:text-lg">
                Four clear steps designed so anyone can use Briefora on day one without reading a
                manual.
              </p>
            </div>

            <div aria-hidden="true" className="mb-8 h-px w-full overflow-x-clip bg-border">
              <div
                data-gsap="workflow-track"
                className="h-full w-full origin-left bg-primary will-change-transform"
              />
            </div>

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-4">
              {WORKFLOW_STEPS.map((step) => (
                <motion.div
                  key={step.index}
                  data-gsap="workflow-step"
                  whileHover={{ y: -2 }}
                  transition={EDITORIAL_SPRING}
                  className="flex flex-col gap-3 bg-surface p-6 sm:p-8"
                >
                  <span className="font-mono text-sm font-medium text-secondary">{step.index}</span>
                  <h3 className="m-0 text-xl font-semibold tracking-[-0.02em] text-primary">
                    {step.title}
                  </h3>
                  <p className="m-0 text-base leading-relaxed text-secondary">{step.description}</p>
                </motion.div>
              ))}
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 3. FEATURE CAROUSEL (Astryx Carousel + Framer Motion cards)      */}
          {/* ---------------------------------------------------------------- */}
          <motion.section
            aria-labelledby="landing-carousel-heading"
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
            className="py-16 sm:py-24"
          >
            <div className="mb-10 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm">
                Inside Briefora
              </p>
              <Heading
                id="landing-carousel-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Every tool built for clarity and proof.
              </Heading>
              <p className="m-0 max-w-2xl text-base leading-relaxed text-secondary sm:text-lg">
                Browse the modules included in your local workspace — swipe or use the arrow
                controls.
              </p>
            </div>

            <Carousel label="Briefora workspace modules" gap={4} hasSnap hasButtons>
              {CAROUSEL_CARDS.map((card) => (
                <motion.div
                  key={card.id}
                  whileHover={{ y: -3 }}
                  transition={EDITORIAL_SPRING}
                  className="h-full"
                >
                  <Card
                    padding={6}
                    width={310}
                    className="h-full rounded-xl border border-border bg-surface"
                  >
                    <VStack gap={4} hAlign="start" width="100%">
                      <HStack hAlign="between" vAlign="center" width="100%">
                        <Icon icon={card.icon} size="md" color="primary" />
                        <Token size="sm" label={card.tag} />
                      </HStack>
                      <h3 className="m-0 text-xl font-semibold tracking-[-0.02em] text-primary">
                        {card.title}
                      </h3>
                      <p className="m-0 text-base leading-relaxed text-secondary">
                        {card.description}
                      </p>
                      <Divider />
                      <span className="font-mono text-xs text-secondary">{card.detail}</span>
                    </VStack>
                  </Card>
                </motion.div>
              ))}
            </Carousel>
          </motion.section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 4. CAPABILITIES GRID (Crisp 2×3 Hairline Grid)                   */}
          {/* ---------------------------------------------------------------- */}
          <section
            aria-labelledby="landing-features-heading"
            data-gsap="principles-band"
            className="py-16 sm:py-24"
          >
            <div className="mb-10 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm">
                Capabilities
              </p>
              <Heading
                id="landing-features-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Designed for calm, accurate client work.
              </Heading>
            </div>

            <div className="grid grid-cols-1 gap-px overflow-hidden rounded-xl border border-border bg-border sm:grid-cols-2 lg:grid-cols-3">
              {CAPABILITIES.map((feature) => (
                <div
                  key={feature.id}
                  data-gsap="principle-row"
                  className="flex flex-col gap-3 bg-surface p-6 sm:p-8"
                >
                  <Icon icon={feature.icon} size="md" color="primary" />
                  <h3 className="m-0 mt-1 text-lg font-semibold tracking-[-0.015em] text-primary">
                    {feature.title}
                  </h3>
                  <p className="m-0 text-base leading-relaxed text-secondary">
                    {feature.description}
                  </p>
                </div>
              ))}
            </div>
          </section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 5. BEFORE vs AFTER + 5 LANGUAGES                                 */}
          {/* ---------------------------------------------------------------- */}
          <motion.section
            aria-labelledby="landing-compare-heading"
            initial={{ opacity: 0, y: 18 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.15 }}
            transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
            className="py-16 sm:py-24"
          >
            <div className="mb-10 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm">
                Why Briefora
              </p>
              <Heading
                id="landing-compare-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Clear scope beats guesswork.
              </Heading>
            </div>

            <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
              <div className="rounded-xl border border-border bg-muted p-6 sm:p-8">
                <h3 className="m-0 mb-5 text-xl font-semibold text-secondary">Without Briefora</h3>
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                  {WITHOUT_POINTS.map((point) => (
                    <li key={point} className="flex items-start gap-3">
                      <span className="mt-1 shrink-0">
                        <Icon icon="close" color="error" size="sm" />
                      </span>
                      <span className="text-base leading-relaxed text-secondary">{point}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="rounded-xl border-2 border-primary bg-surface p-6 sm:p-8">
                <div className="mb-5 flex items-center gap-2.5">
                  <h3 className="m-0 text-xl font-semibold text-primary">With Briefora</h3>
                  <Token size="sm" color="green" label="Verified" />
                </div>
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                  {WITH_POINTS.map((point) => (
                    <li key={point} className="flex items-start gap-3">
                      <span className="mt-1 shrink-0">
                        <Icon icon="check" color="success" size="sm" />
                      </span>
                      <span className="text-base leading-relaxed font-medium text-primary">
                        {point}
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>

            <div className="mt-10 flex flex-wrap items-center justify-center gap-3 rounded-xl border border-border bg-surface px-5 py-4">
              <span className="font-mono text-xs tracking-wider text-secondary uppercase">
                Built for 5 languages
              </span>
              {SUPPORTED_LANGUAGES.map((lang) => (
                <span
                  key={lang.code}
                  className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted px-3 py-1"
                >
                  <Code>{lang.code}</Code>
                  <span className="text-sm font-medium text-primary">{lang.label}</span>
                </span>
              ))}
            </div>
          </motion.section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 6. LIVE DEMO (Moved directly above Final CTA & Footer)           */}
          {/* ---------------------------------------------------------------- */}
          <motion.section
            id="live-preview"
            aria-labelledby="landing-preview-heading"
            initial={{ opacity: 0, y: 20 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, amount: 0.12 }}
            transition={{ duration: 0.5, ease: EDITORIAL_EASE }}
            className="scroll-mt-8 py-16 sm:py-24"
          >
            <div className="mb-10 flex flex-col gap-3">
              <p className="m-0 font-mono text-xs tracking-[0.16em] text-secondary uppercase sm:text-sm">
                Live Demo
              </p>
              <Heading
                id="landing-preview-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.1] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Every claim has to prove itself.
              </Heading>
              <p className="m-0 max-w-2xl text-base leading-relaxed text-secondary sm:text-lg">
                Filter by label or select any point below to highlight its exact quote inside the
                sample bakery request.
              </p>
            </div>

            <div className="overflow-hidden rounded-xl border border-border bg-surface">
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
                    <p className="m-0 text-lg leading-[1.7] text-primary">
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
                            <blockquote className="m-0 border-l-2 border-primary pl-3 text-base font-medium text-primary">
                              {`"${activeClaim.quote}"`}
                            </blockquote>
                          )}

                          <p className="m-0 text-sm leading-relaxed text-secondary">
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
                  className="max-h-[440px] divide-y divide-border overflow-y-auto lg:col-span-7"
                >
                  {filteredClaims.map((claim) => {
                    const isActive = activeClaim?.id === claim.id;
                    return (
                      <div key={claim.id} role="listitem">
                        <button
                          type="button"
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
                              <span className="font-mono text-xs font-medium text-primary">
                                Inspecting
                              </span>
                            ) : null}
                          </div>
                          <span className="text-base font-medium text-primary">{claim.point}</span>
                          <span className="font-mono text-xs text-secondary">
                            {claim.quote ? `"${claim.quote}"` : 'To be confirmed'}
                          </span>
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          </motion.section>

          <Divider />

          {/* ---------------------------------------------------------------- */}
          {/* 7. FINAL CTA (Centered Big Glossy Button)                        */}
          {/* ---------------------------------------------------------------- */}
          <section aria-labelledby="landing-final-cta-heading" className="py-16 sm:py-24">
            <VStack
              data-gsap="cta-band"
              gap={6}
              hAlign="center"
              className="rounded-xl border border-border bg-surface px-6 py-14 text-center sm:px-12 sm:py-20"
            >
              <Heading
                id="landing-final-cta-heading"
                level={2}
                textWrap="balance"
                className="max-w-2xl text-3xl leading-[1.08] font-bold tracking-[-0.035em] sm:text-5xl"
              >
                Start quoting with verified facts.
              </Heading>
              <Text as="p" color="secondary" className="max-w-lg text-lg leading-relaxed">
                Free, no login, and encrypted on your device. Open Briefora and run your first
                client message in seconds.
              </Text>
              <div className="pt-2">
                <GlossyButton
                  label="Get Started"
                  size="xl"
                  isLoading={isStarting}
                  onClick={onGetStarted}
                />
              </div>
            </VStack>
          </section>

          {/* ---------------------------------------------------------------- */}
          {/* 8. FOOTER (Jump link relocated here + exact requested credit)    */}
          {/* ---------------------------------------------------------------- */}
          <footer className="border-t border-border py-8">
            <div className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
              <div className="flex flex-wrap items-center justify-center gap-3 sm:justify-start sm:gap-4">
                <div className="flex items-center gap-2.5">
                  <BrieforaCombinationLogo height={22} alt="Briefora" />
                  <Text type="supporting" color="secondary" className="font-mono text-xs">
                    · Local-first brief &amp; scope verifier
                  </Text>
                </div>
                <Button
                  label="See how it works"
                  variant="ghost"
                  size="sm"
                  onClick={scrollToHowItWorks}
                  endContent={<Icon icon="arrowUp" size="xsm" />}
                />
              </div>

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
            </div>
          </footer>
        </div>
      </div>
    </MotionConfig>
  );
}
