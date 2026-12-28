import type { ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { ClickableCard } from '@astryxdesign/core/ClickableCard';
import { InfoTip } from '@astryxdesign/core/InfoTip';
import { Stack } from '@astryxdesign/core/Layout';
import { Heading, Text } from '@astryxdesign/core/Text';
import { motion, useReducedMotion } from 'framer-motion';

/**
 * Shared Briefora Bento UI/UX primitives for all redesigned non-chat screens.
 * Governing spec: docs/ui-redesign-brief.md; BP §6, §20.1 (status never by color alone); Fig 10.
 * Explicit Light/Dark surface styling via CSS classes in `src/ui/index.css`.
 */

export type BentoTone = 'neutral' | 'green' | 'amber' | 'red' | 'blue' | 'violet';

/** Formats a count with a natural singular/plural noun (avoids robotic "(s)" suffixes). */
export function pluralize(count: number, singular: string, plural?: string): string {
  const word = count === 1 ? singular : (plural ?? `${singular}s`);
  return `${String(count)} ${word}`;
}

export interface BentoPageHeaderProps {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  badge?: ReactNode;
  actions?: ReactNode;
  infoTip?: string;
}

export function BentoPageHeader({
  eyebrow,
  title,
  subtitle,
  badge,
  actions,
  infoTip,
}: BentoPageHeaderProps) {
  return (
    <header className="bento-page-header">
      <div className="bento-page-header-copy">
        {eyebrow ? <span className="bento-eyebrow">{eyebrow}</span> : null}
        <div className="bento-page-title-row">
          <h1 className="bento-page-title">{title}</h1>
          {infoTip ? (
            <InfoTip content={infoTip} label={`More information about ${title}`} size="sm" />
          ) : null}
          {badge}
        </div>
        {subtitle ? <p className="bento-page-subtitle">{subtitle}</p> : null}
      </div>
      {actions ? <div className="bento-page-actions">{actions}</div> : null}
    </header>
  );
}

export interface BentoStatTileProps {
  label: string;
  value: string | number;
  hint?: string;
  tone?: BentoTone;
  icon?: ReactNode;
  infoTip?: string;
  onClick?: () => void;
}

export function BentoStatTile({
  label,
  value,
  hint,
  tone = 'neutral',
  icon,
  infoTip,
  onClick,
}: BentoStatTileProps) {
  const reduce = useReducedMotion();
  const labelNode = infoTip ? (
    <span className="bento-stat-label-group">
      <span className="bento-stat-label">{label}</span>
      <span className="bento-stat-tip-trigger">
        <InfoTip content={infoTip} label={`More information about ${label}`} size="xsm" />
      </span>
    </span>
  ) : (
    <span className="bento-stat-label">{label}</span>
  );

  const content = (
    <>
      <div className={`bento-stat-top${onClick && infoTip ? ' bento-stat-passthrough' : ''}`}>
        {labelNode}
        {icon ? <span className="bento-icon-chip">{icon}</span> : null}
      </div>
      <div className={`bento-stat-value${onClick && infoTip ? ' bento-stat-passthrough' : ''}`}>
        {value}
      </div>
      {hint ? (
        <div className={`bento-stat-hint${onClick && infoTip ? ' bento-stat-passthrough' : ''}`}>
          {hint}
        </div>
      ) : null}
    </>
  );

  if (onClick && infoTip) {
    // Avoid nesting InfoTip's <button> inside the tile's <button> by using an overlay trigger button.
    return (
      <motion.div
        className={`bento-card bento-stat bento-tone-${tone} bento-clickable`}
        whileHover={reduce ? undefined : { y: -2 }}
        whileTap={reduce ? undefined : { scale: 0.99 }}
        transition={{ duration: 0.16 }}
      >
        <button
          type="button"
          onClick={onClick}
          className="bento-stat-overlay-btn"
          aria-label={`${label}: ${String(value)}${hint ? `. ${hint}` : ''}`}
        />
        {content}
      </motion.div>
    );
  }

  if (onClick) {
    return (
      <motion.button
        type="button"
        onClick={onClick}
        className={`bento-card bento-stat bento-tone-${tone} bento-clickable`}
        whileHover={reduce ? undefined : { y: -2 }}
        whileTap={reduce ? undefined : { scale: 0.99 }}
        transition={{ duration: 0.16 }}
      >
        {content}
      </motion.button>
    );
  }

  return <div className={`bento-card bento-stat bento-tone-${tone}`}>{content}</div>;
}

export interface BentoActionTileProps {
  title: string;
  description: string;
  icon: ReactNode;
  tone?: BentoTone;
  badgeText?: string;
  ctaLabel?: string;
  disabled?: boolean;
  loading?: boolean;
  onClick: () => void;
}

export function BentoActionTile({
  title,
  description,
  icon,
  tone = 'neutral',
  badgeText,
  ctaLabel,
  disabled = false,
  loading = false,
  onClick,
}: BentoActionTileProps) {
  const isBlocked = disabled || loading;
  const actionLabel = loading ? 'Working…' : (ctaLabel ?? title);

  return (
    <ClickableCard
      label={title}
      onClick={onClick}
      isDisabled={isBlocked}
      width="100%"
      padding={4}
    >
      <Stack direction="vertical" gap={3}>
        <div className={`bento-action-top bento-tone-${tone}`}>
          <span className="bento-icon-chip bento-icon-chip-lg">{icon}</span>
          {badgeText ? <span className="bento-pill">{badgeText}</span> : null}
        </div>
        <Stack direction="vertical" gap={1}>
          <Heading level={4}>{loading ? 'Working…' : title}</Heading>
          <Text type="body" color="secondary">
            {description}
          </Text>
        </Stack>
        <Button
          label={actionLabel}
          onClick={onClick}
          variant="primary"
          isDisabled={isBlocked}
          width="100%"
        />
      </Stack>
    </ClickableCard>
  );
}

export interface BentoSectionCardProps {
  title?: string;
  description?: string;
  icon?: ReactNode;
  tone?: BentoTone;
  headerRight?: ReactNode;
  children: ReactNode;
  ariaLabel?: string;
}

export function BentoSectionCard({
  title,
  description,
  icon,
  tone = 'neutral',
  headerRight,
  children,
  ariaLabel,
}: BentoSectionCardProps) {
  return (
    <section
      className={`bento-card bento-section bento-tone-${tone}`}
      aria-label={ariaLabel ?? title}
    >
      {title || headerRight ? (
        <div className="bento-section-header">
          <div className="bento-section-head-copy">
            {title ? (
              <div className="bento-section-title-row">
                {icon ? <span className="bento-icon-chip">{icon}</span> : null}
                <h2 className="bento-section-title">{title}</h2>
              </div>
            ) : null}
            {description ? <p className="bento-section-desc">{description}</p> : null}
          </div>
          {headerRight ? <div className="bento-section-right">{headerRight}</div> : null}
        </div>
      ) : null}
      <div className="bento-section-body">{children}</div>
    </section>
  );
}

export interface BentoTabItem<T extends string> {
  id: T;
  label: string;
  icon?: ReactNode;
  count?: number;
}

export interface BentoTabsProps<T extends string> {
  tabs: readonly BentoTabItem<T>[];
  activeTab: T;
  onChange: (tab: T) => void;
  ariaLabel: string;
}

export function BentoTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  ariaLabel,
}: BentoTabsProps<T>) {
  return (
    <div role="tablist" aria-label={ariaLabel} className="bento-tabs">
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => {
              onChange(tab.id);
            }}
            className={`bento-tab ${isActive ? 'is-active' : ''}`}
          >
            {tab.icon ? <span className="bento-tab-icon">{tab.icon}</span> : null}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' ? (
              <span className="bento-tab-count">{tab.count}</span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

export interface ScopeHealthBarProps {
  confirmed: number;
  unclear: number;
  missing: number;
  label?: string;
}

export function ScopeHealthBar({ confirmed, unclear, missing, label }: ScopeHealthBarProps) {
  const total = Math.max(1, confirmed + unclear + missing);
  const cPct = (confirmed / total) * 100;
  const uPct = (unclear / total) * 100;
  const mPct = (missing / total) * 100;
  const empty = confirmed + unclear + missing === 0;

  return (
    <div className="bento-health">
      {label ? (
        <div className="bento-health-label">
          <span>{label}</span>
          <span className="bento-health-counts">
            {confirmed} Confirmed · {unclear} Unclear · {missing} Missing
          </span>
        </div>
      ) : null}
      <div
        className="bento-health-track"
        role="img"
        aria-label={`Scope health: ${String(confirmed)} confirmed, ${String(unclear)} unclear, ${String(missing)} missing`}
      >
        {empty ? (
          <div className="bento-health-seg is-empty" style={{ width: '100%' }} />
        ) : (
          <>
            {confirmed > 0 ? (
              <div className="bento-health-seg is-green" style={{ width: `${String(cPct)}%` }} />
            ) : null}
            {unclear > 0 ? (
              <div className="bento-health-seg is-amber" style={{ width: `${String(uPct)}%` }} />
            ) : null}
            {missing > 0 ? (
              <div className="bento-health-seg is-red" style={{ width: `${String(mPct)}%` }} />
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export interface BentoJourneyStep {
  id: string;
  label: string;
  done?: boolean;
  active?: boolean;
  onClick?: () => void;
}

export function BentoJourneyStrip({ steps }: { steps: readonly BentoJourneyStep[] }) {
  return (
    <nav aria-label="Project progress" className="bento-journey">
      {steps.map((step, idx) => (
        <button
          key={step.id}
          type="button"
          onClick={step.onClick}
          disabled={!step.onClick}
          className={`bento-journey-step ${step.done ? 'is-done' : ''} ${step.active ? 'is-active' : ''}`}
        >
          <span className="bento-journey-num">{step.done ? '✓' : idx + 1}</span>
          <span className="bento-journey-label">{step.label}</span>
        </button>
      ))}
    </nav>
  );
}
