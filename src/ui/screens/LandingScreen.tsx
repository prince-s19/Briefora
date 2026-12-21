import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Divider } from '@astryxdesign/core/Divider';
import { Grid } from '@astryxdesign/core/Grid';
import { HStack } from '@astryxdesign/core/HStack';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { Item } from '@astryxdesign/core/Item';
import { List } from '@astryxdesign/core/List';
import { Section } from '@astryxdesign/core/Section';
import { VStack } from '@astryxdesign/core/VStack';
import { Text } from '@astryxdesign/core/Text';

export interface LandingScreenProps {
  onGetStarted: () => void;
  isStarting?: boolean;
}

const CAPABILITIES = [
  {
    id: 'quote-or-drop',
    icon: 'check' as const,
    title: 'Quote-or-Drop verified quotes',
    description:
      'Every Confirmed point carries a quote matched verbatim (exact or >=95% fuzzy) against the original client text. Unsupported claims are downgraded or dropped.',
  },
  {
    id: 'brief-questions',
    icon: 'copy' as const,
    title: 'Editable brief & ranked questions',
    description:
      'Produce an editable brief, deliverables checklist, and ranked client questions. Slots without verified facts stay marked "To be confirmed" — never guessed.',
  },
  {
    id: 'scope-changes',
    icon: 'arrowsUpDown' as const,
    title: 'Scope drift check & user-rate change orders',
    description:
      'Compare later client messages against a saved scope snapshot and draft change orders calculated by code: hours × your hourly rate plus any extra-round fee.',
  },
  {
    id: 'privacy',
    icon: 'wrench' as const,
    title: 'No login, per-project AES-256-GCM encryption',
    description:
      'Projects stay encrypted on your device with separate non-extractable keys. Permanent delete shreds the key first. Optional AI calls send masked text only.',
  },
  {
    id: 'offline-core',
    icon: 'clock' as const,
    title: 'Works offline without AI',
    description:
      'Splitting, labelling, Quote-or-Drop verification, brief composing, and change-order math run locally in your browser without a network or account.',
  },
  {
    id: 'languages',
    icon: 'info' as const,
    title: 'English, Tamil, Tanglish, Hindi & Hinglish',
    description:
      'Script detection and multilingual lexicons handle mixed-language client chats, emails, and WhatsApp exports on both phone and desktop.',
  },
] as const;

const PRINCIPLES = [
  {
    id: 'no-assumptions',
    label: 'Assumptions are never shown as facts.',
    description: 'Confirmed requires a verified quote from the original request.',
  },
  {
    id: 'user-decides',
    label: 'You stay in control.',
    description:
      'Briefora drafts, checks, and suggests. Nothing is ever sent to a client automatically.',
  },
  {
    id: 'numbers-sourced',
    label: 'Every number has a source.',
    description: 'Prices and totals come from quotes or your own hourly rate, never from AI.',
  },
  {
    id: 'project-isolation',
    label: 'Data stays inside its project.',
    description:
      'Client text is treated as data, never instructions, and never mixed across clients.',
  },
] as const;

/**
 * Calm, plain landing screen grounded strictly in BP §1, §5, §6, §14, §15 and docs/ui-brief.md §2.
 * Presents verified capabilities only — zero invented market stats.
 */
export function LandingScreen({ onGetStarted, isStarting = false }: LandingScreenProps) {
  return (
    <VStack
      gap={6}
      paddingBlock={6}
      paddingInline={4}
      maxWidth={960}
      width="100%"
      className="mx-auto transition-opacity duration-150 ease-out motion-reduce:transition-none"
    >
      <Section variant="transparent" padding={0}>
        <VStack gap={4} hAlign="start">
          <Heading level={1} type="display-2" textWrap="balance">
            Briefora
          </Heading>
          <Heading level={2} color="secondary" weight="normal" textWrap="pretty">
            Turn messy client messages into verified briefs, deliverables checklists, ranked
            questions, and rate-based change orders — privately on your device.
          </Heading>
          <Text as="p" type="body" color="secondary" maxLines={0}>
            Paste a chat, email, document, or WhatsApp export in English, Tamil, Tanglish, Hindi, or
            Hinglish. Every point is labelled with its evidence so assumptions never slip into a
            quote.
          </Text>
          <HStack gap={3} vAlign="center" wrap="wrap">
            <Button
              label="Get Started"
              variant="primary"
              size="lg"
              isLoading={isStarting}
              onClick={onGetStarted}
              endContent={<Icon icon="chevronRight" size="sm" />}
            />
            <Text type="supporting" color="secondary">
              No login required. Opens the Request workspace directly.
            </Text>
          </HStack>
        </VStack>
      </Section>

      <Divider />

      <Section variant="transparent" padding={0} aria-labelledby="landing-labels-heading">
        <VStack gap={3}>
          <Heading id="landing-labels-heading" level={3}>
            Clear status labels — never colour alone
          </Heading>
          <Grid columns={{ minWidth: 220, max: 4 }} gap={3}>
            <Card padding={3} className="bg-success-muted border border-success">
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <Icon icon="check" color="success" size="sm" />
                  <Text weight="semibold" className="text-success">
                    Confirmed
                  </Text>
                </HStack>
                <Text type="supporting" color="primary">
                  Backed by a verified quote found in the original client text.
                </Text>
              </VStack>
            </Card>

            <Card padding={3} className="bg-warning-muted border border-warning">
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <Icon icon="warning" color="warning" size="sm" />
                  <Text weight="semibold" className="text-warning">
                    Unclear
                  </Text>
                </HStack>
                <Text type="supporting" color="primary">
                  Mentioned vaguely or ambiguously — flagged for a client question.
                </Text>
              </VStack>
            </Card>

            <Card padding={3} className="bg-error-muted border border-error">
              <VStack gap={1}>
                <HStack gap={2} vAlign="center">
                  <Icon icon="error" color="error" size="sm" />
                  <Text weight="semibold" className="text-error">
                    Missing
                  </Text>
                </HStack>
                <Text type="supporting" color="primary">
                  Required brief detail not stated anywhere in the request.
                </Text>
              </VStack>
            </Card>

            <Card
              padding={3}
              variant="muted"
              className="border border-dashed border-strong rounded-lg"
            >
              <VStack gap={1}>
                <Text weight="semibold">To be confirmed</Text>
                <Text type="supporting" color="secondary">
                  Shown in drafts whenever a slot has no verified quote yet.
                </Text>
              </VStack>
            </Card>
          </Grid>
        </VStack>
      </Section>

      <Section variant="transparent" padding={0} aria-labelledby="landing-capabilities-heading">
        <VStack gap={3}>
          <Heading id="landing-capabilities-heading" level={3}>
            What Briefora does
          </Heading>
          <Grid columns={{ minWidth: 260, max: 3 }} gap={3}>
            {CAPABILITIES.map((item) => (
              <Card key={item.id} padding={4}>
                <VStack gap={2}>
                  <HStack gap={2} vAlign="center">
                    <Icon icon={item.icon} color="secondary" size="sm" />
                    <Heading level={4}>{item.title}</Heading>
                  </HStack>
                  <Text as="p" type="supporting" color="secondary">
                    {item.description}
                  </Text>
                </VStack>
              </Card>
            ))}
          </Grid>
        </VStack>
      </Section>

      <Section variant="muted" padding={4} aria-labelledby="landing-principles-heading">
        <VStack gap={3}>
          <Heading id="landing-principles-heading" level={3}>
            Built for trust and privacy
          </Heading>
          <List hasDividers edge="flush" density="balanced">
            {PRINCIPLES.map((principle) => (
              <Item
                key={principle.id}
                as="li"
                align="first-line"
                startContent={<Icon icon="check" color="secondary" size="sm" />}
                label={principle.label}
                description={principle.description}
              />
            ))}
          </List>
        </VStack>
      </Section>
    </VStack>
  );
}
