import { Button } from '@astryxdesign/core/Button';
import { Card } from '@astryxdesign/core/Card';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack, VStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { AppScreen } from '@/ui/state/app-state';

/**
 * Compact guided journey bar showing where the user is in the Briefora workflow
 * (Chat → Review → Brief → Client Form → Changes) with one clear next step.
 * Governing spec: BP §8.1, Fig 2, §20.1.
 */

export interface WorkflowGuideBarProps {
  currentScreen: AppScreen;
  hasAnalysis: boolean;
  questionCount: number;
  onNavigate: (screen: AppScreen) => void;
  onStartChat: () => void;
}

interface GuideStep {
  screen: AppScreen;
  label: string;
  done: boolean;
}

export function WorkflowGuideBar({
  currentScreen,
  hasAnalysis,
  questionCount,
  onNavigate,
  onStartChat,
}: WorkflowGuideBarProps) {
  const steps: GuideStep[] = [
    { screen: 'request', label: '1. Chat', done: hasAnalysis },
    { screen: 'review', label: '2. Review', done: hasAnalysis && currentScreen !== 'review' && currentScreen !== 'request' },
    { screen: 'brief', label: '3. Brief', done: hasAnalysis && (currentScreen === 'client_link' || currentScreen === 'changes') },
    { screen: 'client_link', label: '4. Client Form', done: false },
    { screen: 'changes', label: '5. Changes', done: false },
  ];

  const getNextAction = (): { hint: string; label: string; onClick: () => void } | null => {
    if (!hasAnalysis) {
      if (currentScreen === 'request') {
        return null;
      }
      return {
        hint: 'Start by pasting, dictating, or uploading a client request.',
        label: 'Go to Chat',
        onClick: onStartChat,
      };
    }

    switch (currentScreen) {
      case 'project_home':
      case 'chat_history':
        return {
          hint: 'Your latest chat is analyzed. Check quotes before quoting.',
          label: 'Open Review',
          onClick: () => {
            onNavigate('review');
          },
        };
      case 'review':
        return {
          hint: 'Quotes checked? Build your editable brief and checklist.',
          label: 'Continue to Brief',
          onClick: () => {
            onNavigate('brief');
          },
        };
      case 'brief':
        return questionCount > 0
          ? {
              hint: `${String(questionCount)} open question(s) left — send clients a simple Grill-Me form.`,
              label: 'Open Client Form',
              onClick: () => {
                onNavigate('client_link');
              },
            }
          : {
              hint: 'Scope looks solid. Track later client changes anytime.',
              label: 'Open Changes',
              onClick: () => {
                onNavigate('changes');
              },
            };
      case 'client_link':
        return {
          hint: 'After the client replies, paste their reply code to lock a scope snapshot.',
          label: 'Track Changes',
          onClick: () => {
            onNavigate('changes');
          },
        };
      default:
        return null;
    }
  };

  const nextAction = getNextAction();

  return (
    <Card padding={2} variant="muted" role="navigation" aria-label="Project workflow steps">
      <HStack hAlign="between" vAlign="center" gap={2} wrap="wrap" width="100%">
        <HStack gap={1} vAlign="center" wrap="wrap">
          {steps.map((step, idx) => {
            const isActive = currentScreen === step.screen;
            return (
              <HStack key={step.screen} gap={1} vAlign="center">
                <Button
                  type="button"
                  size="sm"
                  variant={isActive ? 'primary' : step.done ? 'secondary' : 'ghost'}
                  icon={
                    step.done && !isActive ? (
                      <Icon icon="check" size="xsm" color="green" />
                    ) : undefined
                  }
                  label={step.label}
                  aria-current={isActive ? 'step' : undefined}
                  onClick={() => {
                    if (step.screen === 'request') {
                      onStartChat();
                    } else {
                      onNavigate(step.screen);
                    }
                  }}
                />
                {idx < steps.length - 1 ? (
                  <Icon icon="chevronRight" size="xsm" color="secondary" />
                ) : null}
              </HStack>
            );
          })}
        </HStack>

        {nextAction ? (
          <HStack gap={2} vAlign="center" wrap="wrap">
            <VStack>
              <Text type="supporting" color="secondary">
                {nextAction.hint}
              </Text>
            </VStack>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              label={nextAction.label}
              icon={<Icon icon="chevronRight" size="xsm" />}
              onClick={nextAction.onClick}
            />
          </HStack>
        ) : null}
      </HStack>
    </Card>
  );
}
