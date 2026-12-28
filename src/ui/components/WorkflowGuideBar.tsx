import { useEffect, useRef } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Icon } from '@astryxdesign/core/Icon';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { HStack } from '@astryxdesign/core/Stack';
import { Text } from '@astryxdesign/core/Text';
import type { AppScreen } from '@/ui/state/app-state';

/**
 * Compact guided journey bar showing where the user is in the Briefora workflow
 * (Chat → Review → Brief → Client Form → Changes).
 * - Desktop/Tablet (>= 640px): Astryx SegmentedControl.
 * - Mobile (< 640px): zero-horizontal-scroll DropdownMenu step picker + slim progress rail.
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
  shortLabel: string;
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
      shortLabel: 'Chat',
      done: hasAnalysis || completedSet.has('request'),
    },
    {
      screen: 'review',
      label: '2. Review',
      shortLabel: 'Review',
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
      shortLabel: 'Brief',
      done:
        hasAnalysis &&
        (completedSet.has('brief') ||
          currentScreen === 'client_link' ||
          currentScreen === 'changes'),
    },
    {
      screen: 'client_link',
      label: '4. Client Form',
      shortLabel: 'Client Form',
      done:
        hasAnalysis &&
        (completedSet.has('client_link') || (questionCount === 0 && currentScreen === 'changes')),
    },
    {
      screen: 'changes',
      label: '5. Changes',
      shortLabel: 'Changes',
      done: hasAnalysis && completedSet.has('changes'),
    },
  ];

  const activeIdx = steps.findIndex((step) => step.screen === currentScreen);
  const activeValue = activeIdx >= 0 ? currentScreen : '';
  const activeStep = activeIdx >= 0 ? steps[activeIdx] : undefined;
  const doneCount = steps.filter((step) => step.done).length;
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

  const mobileMenuItems: DropdownMenuOption[] = steps.map((step) => {
    const isActive = step.screen === activeValue;
    return {
      id: step.screen,
      label: step.done ? `${step.label} ✓` : step.label,
      description: isActive
        ? step.done
          ? 'Current step · Done'
          : 'Current step'
        : step.done
          ? 'Completed'
          : 'Pending',
      icon: step.done ? (
        <Icon icon="check" size="xsm" color="green" />
      ) : (
        <Icon icon="chevronRight" size="xsm" color="secondary" />
      ),
      onClick: () => {
        handleSelectStep(step.screen);
      },
    };
  });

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
    <div role="navigation" aria-label="Project workflow steps" className="w-full min-w-0">
      {/* Mobile (< 640px): clean zero-horizontal-scroll step picker + progress rail */}
      <div className="flex w-full flex-col gap-2 sm:hidden">
        <div className="flex w-full items-center justify-between gap-2">
          <DropdownMenu
            button={{
              label: activeStep
                ? `Step ${String(activeIdx + 1)}/5 · ${activeStep.shortLabel}${activeStep.done ? ' ✓' : ` (${String(doneCount)}/5)`}`
                : `Workflow Steps (${String(doneCount)}/5)`,
              icon: activeStep?.done ? <Icon icon="check" size="xsm" color="green" /> : undefined,
              variant: 'secondary',
              size: 'sm',
            }}
            placement="below"
            alignment="start"
            presentation="adaptive"
            items={mobileMenuItems}
          />

          {nextAction ? (
            <Button
              type="button"
              size="sm"
              variant="primary"
              label={nextAction.label}
              icon={<Icon icon="chevronRight" size="xsm" />}
              onClick={nextAction.onClick}
            />
          ) : null}
        </div>

        <div
          className="grid w-full grid-cols-5 gap-1.5"
          aria-hidden="true"
          title="Workflow progress"
        >
          {steps.map((step, idx) => {
            const isActive = idx === activeIdx;
            const isReached = step.done || isActive || (activeIdx >= 0 && idx < activeIdx);
            return (
              <span
                key={step.screen}
                className="h-1.5 rounded-full transition-colors duration-200"
                style={{
                  backgroundColor: isActive
                    ? 'var(--color-accent, #111827)'
                    : step.done
                      ? '#16a34a'
                      : isReached
                        ? 'var(--color-border-emphasized, #94a3b8)'
                        : 'var(--color-border-subtle, #e2e8f0)',
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Desktop & Tablet (>= 640px): Astryx SegmentedControl + contextual next step */}
      <div className="hidden w-full min-w-0 flex-wrap items-center justify-between gap-2.5 sm:flex">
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
    </div>
  );
}
