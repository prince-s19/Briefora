import { useEffect, useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Icon } from '@astryxdesign/core/Icon';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { AppScreen } from '@/ui/state/app-state';

/**
 * Compact guided journey bar showing where the user is in the Briefora workflow
 * (Chat → Review → Brief → Client Form → Changes) using Astryx SegmentedControl.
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
    {
      screen: 'review',
      label: '2. Review',
      done:
        hasAnalysis &&
        (currentScreen === 'brief' ||
          currentScreen === 'client_link' ||
          currentScreen === 'changes'),
    },
    {
      screen: 'brief',
      label: '3. Brief',
      done: hasAnalysis && (currentScreen === 'client_link' || currentScreen === 'changes'),
    },
    { screen: 'client_link', label: '4. Client Form', done: false },
    { screen: 'changes', label: '5. Changes', done: false },
  ];

  const activeValue = steps.some((step) => step.screen === currentScreen) ? currentScreen : '';
  const scrollRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!activeValue || !scrollRef.current) return;
    const container = scrollRef.current;
    const activeEl = container.querySelector<HTMLElement>('[role="radio"][aria-checked="true"]');
    if (!activeEl) return;
    const cRect = container.getBoundingClientRect();
    const eRect = activeEl.getBoundingClientRect();
    if (eRect.right > cRect.right) {
      container.scrollLeft += eRect.right - cRect.right + 12;
    } else if (eRect.left < cRect.left) {
      container.scrollLeft -= cRect.left - eRect.left + 12;
    }
  }, [activeValue]);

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
      className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2.5"
    >
      <div ref={scrollRef} className="min-w-0 max-w-full overflow-x-auto pb-0.5">
        <SegmentedControl
          value={activeValue}
          onChange={handleSelectStep}
          label="Project workflow steps"
          size="sm"
          layout="hug"
          style={{ width: 'max-content', maxWidth: 'none' }}
        >
          {steps.map((step) => {
            const isActive = activeValue === step.screen;
            return (
              <SegmentedControlItem
                key={step.screen}
                value={step.screen}
                label={step.label}
                icon={
                  step.done && !isActive ? (
                    <Icon icon="check" size="xsm" color="green" />
                  ) : undefined
                }
              />
            );
          })}
        </SegmentedControl>
      </div>

      {nextAction ? (
        <HStack gap={2} vAlign="center" wrap="wrap">
          <Text type="supporting" color="secondary">
            {nextAction.hint}
          </Text>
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
    </div>
  );
}
