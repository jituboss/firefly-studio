import { describe, expect, it } from 'vitest';
import { SCREEN_EVENT, SCREEN_SCRIPT } from '@/lib/screen';

interface Screen {
  width: number;
  height: number;
  left?: number;
  right?: number;
  standalone?: boolean;
  coarse?: boolean;
}

/** Runs the inline script exactly as shipped, against a page of this shape. */
function run(initial: Screen) {
  let screen = initial;
  const style = new Map<string, string>();
  const dataset: Record<string, string> = {};
  const listeners = new Map<string, () => void>();
  const events: string[] = [];
  const root = {
    dataset,
    get clientWidth() {
      return screen.width;
    },
    get clientHeight() {
      return screen.height;
    },
    style: {
      getPropertyValue: (name: string) => style.get(name) ?? '',
      setProperty: (name: string, value: string) => style.set(name, value),
      removeProperty: (name: string) => style.delete(name),
    },
  };
  const getComputedStyle = () => ({
    getPropertyValue: (name: string) =>
      `${(name === '--safe-left' ? screen.left : screen.right) ?? 0}px`,
  });
  const matchMedia = (query: string) => ({
    matches: query.includes('coarse') ? screen.coarse !== false : screen.standalone === true,
  });
  const window = {
    addEventListener: (name: string, listener: () => void) => listeners.set(name, listener),
    dispatchEvent: (event: Event) => events.push(event.type),
  };
  new Function(
    'document',
    'window',
    'navigator',
    'getComputedStyle',
    'matchMedia',
    'setTimeout',
    SCREEN_SCRIPT,
  )({ documentElement: root }, window, {}, getComputedStyle, matchMedia, () => 0);

  return {
    rail: () => (dataset.rail ? `${dataset.rail} ${style.get('--rail-width')}` : null),
    resize(next: Screen) {
      screen = next;
      listeners.get('resize')!();
    },
    events,
  };
}

describe('the screen script', () => {
  it('finds the strip of a folded iPhone Duo, either way up', () => {
    expect(run({ width: 466, height: 678, right: 84 }).rail()).toBe('right 84px');
    expect(run({ width: 678, height: 466, right: 84 }).rail()).toBe('right 84px');
    expect(run({ width: 678, height: 466, left: 84 }).rail()).toBe('left 84px');
  });

  it('uses the known width when an installed app is told nothing about it', () => {
    expect(run({ width: 466, height: 678, standalone: true }).rail()).toBe('right 84px');
  });

  it('leaves a Safari tab alone, where the page already stops at the strip', () => {
    expect(run({ width: 382, height: 580 }).rail()).toBeNull();
    expect(run({ width: 466, height: 678 }).rail()).toBeNull();
  });

  it.each([
    ['iPhone, upright', { width: 390, height: 844, standalone: true }],
    ['iPhone, sideways', { width: 844, height: 390, left: 59, right: 59 }],
    ['Android with a camera cut-out, sideways', { width: 915, height: 412, left: 52 }],
    ['Duo, unfolded', { width: 951, height: 669, right: 84, standalone: true }],
    ['iPad', { width: 768, height: 1024, standalone: true }],
    [
      'desktop window of the same size',
      { width: 466, height: 678, standalone: true, coarse: false },
    ],
  ])('does not match: %s', (_name, screen) => {
    expect(run(screen).rail()).toBeNull();
  });

  it('follows the phone as it is unfolded and folded again', () => {
    const page = run({ width: 466, height: 678, right: 84 });
    page.resize({ width: 951, height: 669 });
    expect(page.rail()).toBeNull();
    page.resize({ width: 466, height: 678, right: 84 });
    expect(page.rail()).toBe('right 84px');
    expect(page.events).toEqual([SCREEN_EVENT, SCREEN_EVENT, SCREEN_EVENT]);
  });

  it('stays quiet when a resize changes nothing, such as the keyboard opening', () => {
    const page = run({ width: 466, height: 678, right: 84 });
    page.resize({ width: 466, height: 678, right: 84 });
    expect(page.events).toHaveLength(1);
  });
});
