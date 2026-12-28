import { describe, expect, it } from 'vitest';
import {
  buildHashForRoute,
  deriveInitialScreenFromHash,
  parseHashRoute,
} from '@/ui/state/app-state';

describe('Phase 3 Hash Routing & Reload Persistence (FX-09)', () => {
  it('parses and builds global and project-scoped hash routes while preserving #q= and #share=', () => {
    expect(deriveInitialScreenFromHash('#q=abc123')).toBe('client_link');
    expect(deriveInitialScreenFromHash('#share=xyz')).toBe('share');
    expect(deriveInitialScreenFromHash('#/chat')).toBe('request');
    expect(deriveInitialScreenFromHash('#/review')).toBe('review');
    expect(deriveInitialScreenFromHash('#/brief')).toBe('brief');
    expect(deriveInitialScreenFromHash('#/projects')).toBe('projects');
    expect(deriveInitialScreenFromHash('#/settings')).toBe('settings');
    expect(deriveInitialScreenFromHash('')).toBe('landing');

    const projReview = parseHashRoute('#/p/proj-123/review');
    expect(projReview).toEqual({
      screen: 'review',
      projectId: 'proj-123',
      isDeepLink: false,
    });

    const projHome = parseHashRoute('#/p/proj-123');
    expect(projHome).toEqual({
      screen: 'project_home',
      projectId: 'proj-123',
      isDeepLink: false,
    });

    expect(buildHashForRoute('review', 'proj-123', true)).toBe('#/p/proj-123/review');
    expect(buildHashForRoute('project_home', 'proj-123', true)).toBe('#/p/proj-123');
    expect(buildHashForRoute('request', null, false)).toBe('#/chat');
    expect(buildHashForRoute('landing', null, false)).toBe('#/');
  });
});
