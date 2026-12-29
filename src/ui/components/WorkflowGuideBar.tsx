import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Stack';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import type { AppScreen } from '@/ui/state/app-state';

/**
 * Compact guided journey bar showing where the user is in the Briefora workflow
 * (Chat → Review → Brief → Client Form → Changes) using Astryx TabList with StatusDot.
 * Governing spec: BP §8.1, Fig 2, §20.1.
 */

export interface WorkflowGuideBarProps {
  currentScreen: AppScreen;
  hasAnalysis: boolean;
  questionCount: number;
  completedScreens?: readonly AppScreen[];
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
  completedScreens = [],
  onNavigate,
  onStartChat,
}: WorkflowGuideBarProps) {
  const completedSet = new Set<AppScreen>(completedScreens);
  const steps: GuideStep[] = [
    {
      screen: 'request',
      label: '1. Chat',
      done: hasAnalysis || completedSet.has('request'),
    },
    {
      screen: 'review',
      label: '2. Review',
      done:
        hasAnalysis &&
        (completedSet.has('review') ||
          currentScreen === 'brief' ||
          currentScreen === 'client_link' ||
          currentScreen === 'changes'),
    },
    {
      screen: 'brief',
      label: '3. Brief',
      done:
        hasAnalysis &&
        (completedSet.has('brief') ||
          currentScreen === 'client_link' ||
          currentScreen === 'changes'),
    },
    {
      screen: 'client_link',
      label: '4. Client Form',
      done:
        hasAnalysis &&
        (completedSet.has('client_link') || (questionCount === 0 && currentScreen === 'changes')),
    },
    {
      screen: 'changes',
      label: '5. Changes',
      done: hasAnalysis && completedSet.has('changes'),
    },
  ];

  const activeIdx = steps.findIndex((step) => step.screen === currentScreen);
  const activeValue = activeIdx >= 0 ? currentScreen : '';

  const handleSelectStep = (nextScreen: string) => {
    if (nextScreen === 'request') {
      onStartChat();
      return;
    }
    const target = steps.find((step) => step.screen === nextScreen);
    if (target) {
      onNavigate(target.screen);
    }
  };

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
              hint: `${String(questionCount)} open ${questionCount === 1 ? 'question' : 'questions'} left — send clients a simple client question form.`,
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
    <div
      role="navigation"
      aria-label="Project workflow steps"
      className="flex w-full min-w-0 flex-col gap-2 sm:flex-row sm:items-center sm:justify-between sm:gap-3"
    >
      <div className="min-w-0 flex-1 overflow-x-auto">
        <TabList
          value={activeValue}
          onChange={handleSelectStep}
          size="sm"
          overflow="scroll"
          hasDivider
        >
          {steps.map((step) => {
            const isActive = activeValue === step.screen;
            return (
              <Tab
                key={step.screen}
                value={step.screen}
                label={step.label}
                endContent={
                  step.done ? (
                    <StatusDot variant="success" label="Completed" />
                  ) : isActive ? (
                    <StatusDot variant="warning" label="In progress" />
                  ) : undefined
                }
              />
            );
          })}
        </TabList>
      </div>

      {nextAction ? (
        <HStack gap={2} vAlign="center" wrap="wrap" className="shrink-0">
          <Text type="supporting" color="secondary" className="hidden md:inline">
            {nextAction.hint}
          </Text>
          <Button
            type="button"
            size="sm"
            variant="primary"
            label={nextAction.label}
            icon={<Icon icon="chevronRight" size="xsm" />}
            onClick={nextAction.onClick}
          />
        </HStack>
      ) : null}
    </div>
  );
}
