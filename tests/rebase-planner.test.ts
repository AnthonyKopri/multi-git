// @vitest-environment happy-dom
//
// What a commit looks like in the Interactive Rebase window.
//
// A select fills its row unless told otherwise, and the action menu never was.
// So every row was one wide menu, and the name and hash of its commit were laid
// out with no width at all: a plan nobody could read.
//
// Nothing here has a layout to measure. The app's own stylesheet does apply to
// the app's own rows, though, so what is checked is what a browser works from.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import fs from 'node:fs';

import { fromAppRoot } from '../src/server/app-root';
import type { RebasePlan } from '../src/shared/rebase-types';

const endpoints = vi.hoisted(() => ({ getRebaseStatus: vi.fn(), getRebasePlan: vi.fn() }));

vi.mock('../src/renderer/api/endpoints', () => endpoints);
vi.mock('../src/renderer/ui/toast', () => ({ showToast: vi.fn() }));
vi.mock('../src/renderer/ui/log', () => ({ logToTerminal: vi.fn() }));

const PLAN: RebasePlan = {
  onto: '59edc77ab85d942963008c22140e15dbacc9e0c0',
  autosquash: false,
  items: [
    {
      oid: '54e20b26a1b2c3d4e5f60718293a4b5c6d7e8f90',
      action: 'pick',
      subject: 'fix(menu): keep the price beside its bread',
      author: 'Omar Farouk',
      date: '2026-12-12'
    }
  ]
};

const rows = (): HTMLElement[] => [
  ...document.querySelectorAll<HTMLElement>('#rebase-plan-list .recovery-item')
];

/** The styles the app's stylesheet gives one part of the first row. */
const styleOf = (selector: string): CSSStyleDeclaration =>
  getComputedStyle(rows()[0]?.querySelector(selector) as HTMLElement);

beforeEach(async () => {
  const html = fs.readFileSync(fromAppRoot('public', 'index.html'), 'utf8');
  const body = /<body[^>]*>([\s\S]*)<\/body>/i.exec(html)?.[1] ?? '';
  document.body.innerHTML = body.replace(/<script\b[\s\S]*?<\/script>/gi, '');

  const style = document.createElement('style');
  style.textContent = fs.readFileSync(fromAppRoot('public', 'style.css'), 'utf8');
  document.head.replaceChildren(style);

  endpoints.getRebaseStatus.mockResolvedValue({ status: { inProgress: false }, remainder: null });
  endpoints.getRebasePlan.mockResolvedValue({
    plan: PLAN,
    warning: { branch: 'main', upstream: null, publishedCommits: 0 }
  });

  vi.resetModules();
  const { resolveElements } = await import('../src/renderer/dom/elements');
  const rebase = await import('../src/renderer/features/rebase');

  rebase.initRebase(resolveElements(), async () => {});
  await rebase.openRebase(PLAN.onto);
  await vi.waitFor(() => expect(rows()).toHaveLength(PLAN.items.length));
});

describe('a commit in the rebase plan', () => {
  it('has its menu, its name and hash, and its buttons in one row', () => {
    const row = rows()[0] as HTMLElement;

    expect(row.querySelectorAll('select.rebase-action')).toHaveLength(1);
    expect(row.querySelector('.recovery-label')?.textContent).toBe(PLAN.items[0]?.subject);
    expect(row.querySelector('.recovery-meta')?.textContent).toBe('54e20b26 · Omar Farouk');
    expect(row.querySelectorAll('.recovery-actions button')).toHaveLength(3);
  });

  it('gives the room to the commit rather than to the menu', () => {
    // The default this menu has to opt out of. Read from another select, so the
    // test cannot pass just because the stylesheet was never applied.
    const other = document.getElementById('integrate-branch-select') as HTMLElement;
    expect(getComputedStyle(other).width).toBe('100%');

    expect(styleOf('.rebase-action').width).toBe('auto');
    expect(styleOf('.recovery-item-main').flexGrow).toBe('1');
    expect(styleOf('.recovery-actions').flexShrink).toBe('0');
  });

  it('cuts a long name with an ellipsis instead of pushing the buttons out', () => {
    expect(styleOf('.recovery-item-main').minWidth).toBe('0');

    for (const line of ['.recovery-label', '.recovery-meta']) {
      expect(styleOf(line).overflow, line).toBe('hidden');
      expect(styleOf(line).whiteSpace, line).toBe('nowrap');
      expect(styleOf(line).textOverflow, line).toBe('ellipsis');
    }
  });

  it('keeps the text of the menu clear of its arrow', () => {
    // The arrow is a background image, so only padding holds the text off it.
    const { backgroundPosition, backgroundSize, paddingRight } = styleOf('.rebase-action');
    const fromEdge = Number(/right (\d+)px/.exec(backgroundPosition)?.[1]);

    expect(parseFloat(paddingRight)).toBeGreaterThan(fromEdge + parseFloat(backgroundSize));
  });
});
