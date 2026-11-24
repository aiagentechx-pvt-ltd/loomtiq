import { describe, expect, it } from 'vitest';
import {
  addWidgets,
  defaultHome,
  dismissSuggestion,
  hideSuggestions,
  moveWidget,
  removeWidget,
  resizeWidget,
  sizeOf,
  viewOf,
  type HomeContext,
  type HomeLayout,
  type HomeWidget,
  type WidgetSpan,
} from './model';

const widget = (id: string, screenKey: string | null, defaultSpan: WidgetSpan): HomeWidget => ({
  id,
  labelKey: 'shell.home.screens',
  screenKey,
  defaultSpan,
  component: () => null,
});

const ctx: HomeContext = {
  registry: [
    widget('a', null, 12),
    widget('b', 'access.users', 6),
    widget('c', 'workforce.employee', 4),
    widget('d', null, 3),
  ],
  canUse: (key) => key !== 'workforce.employee',
};

const ids = (list: readonly { id: string }[]) => list.map((entry) => entry.id);
const home = (over: Partial<HomeLayout>): HomeLayout => ({
  widgets: [],
  suggestions: 'shown',
  dismissed: [],
  ...over,
});
const deepFreeze = <T>(value: T): T => {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
};

describe('home widget model', () => {
  it('defaultHome places every usable widget in registry order', () => {
    const result = defaultHome(ctx);
    expect(result.widgets).toEqual([
      { id: 'a', span: 12 },
      { id: 'b', span: 6 },
      { id: 'd', span: 3 },
    ]);
    expect(result.suggestions).toBe('shown');
    expect(result.dismissed).toEqual([]);
  });

  it('viewOf(null) draws the default and suggests nothing', () => {
    const view = viewOf(null, ctx);
    expect(view.placed.map((p) => p.widget.id)).toEqual(['a', 'b', 'd']);
    expect(view.suggestions).toEqual([]);
    expect(view.suggestionsShown).toBe(false);
  });

  it('never draws or offers a widget whose screen key the user lacks, even when saved', () => {
    const view = viewOf(
      home({
        widgets: [
          { id: 'c', span: 4 },
          { id: 'a', span: 12 },
        ],
      }),
      ctx,
    );
    expect(view.placed.map((p) => p.widget.id)).toEqual(['a']);
    expect(ids(view.suggestions)).not.toContain('c');
    expect(ids(view.addable)).not.toContain('c');
  });

  it('drops unknown ids and duplicates, and draws a bad span at the default', () => {
    const view = viewOf(
      home({
        widgets: [
          { id: 'zz', span: 3 },
          { id: 'a', span: 12 },
          { id: 'a', span: 3 },
          { id: 'b', span: 9 as WidgetSpan },
        ],
      }),
      ctx,
    );
    expect(view.placed.map((p) => ({ id: p.widget.id, span: p.span }))).toEqual([
      { id: 'a', span: 12 },
      { id: 'b', span: 6 },
    ]);
  });

  it('suggests usable minus placed minus dismissed', () => {
    const view = viewOf(home({ widgets: [{ id: 'a', span: 12 }], dismissed: ['d'] }), ctx);
    expect(ids(view.suggestions)).toEqual(['b']);
    expect(ids(view.addable)).toEqual(['b', 'd']);
    expect(view.suggestionsShown).toBe(true);
  });

  it('addWidgets appends at the default span and skips placed or unusable ids', () => {
    const result = addWidgets(home({ widgets: [{ id: 'a', span: 12 }] }), ['b', 'a', 'c'], ctx);
    expect(ids(result.widgets)).toEqual(['a', 'b']);
    expect(result.widgets[1]).toEqual({ id: 'b', span: 6 });
  });

  it('addWidgets on null starts from the default', () => {
    expect(addWidgets(null, ['b'], ctx)).toEqual(defaultHome(ctx));
  });

  it('addWidgets stops at 24', () => {
    const filler = Array.from({ length: 22 }, (_, i) => ({ id: `u${i}`, span: 3 as WidgetSpan }));
    const result = addWidgets(
      home({ widgets: [...filler, { id: 'a', span: 12 }] }),
      ['b', 'd'],
      ctx,
    );
    expect(result.widgets).toHaveLength(24);
    expect(result.widgets[23]?.id).toBe('b');
    expect(viewOf(result, ctx).canAdd).toBe(false);
  });

  it('removeWidget keeps entries the user cannot open, in place', () => {
    const saved = home({
      widgets: [
        { id: 'c', span: 4 },
        { id: 'a', span: 12 },
        { id: 'b', span: 6 },
      ],
    });
    expect(ids(removeWidget(saved, 'a', ctx).widgets)).toEqual(['c', 'b']);
  });

  it('a removed widget comes back as a suggestion', () => {
    expect(ids(viewOf(removeWidget(null, 'b', ctx), ctx).suggestions)).toEqual(['b']);
  });

  it('dismissSuggestion keeps the newest 50', () => {
    const dismissed = Array.from({ length: 50 }, (_, i) => `x${i}`);
    const result = dismissSuggestion(home({ dismissed }), 'b', ctx);
    expect(result.dismissed).toHaveLength(50);
    expect(result.dismissed[0]).toBe('x1');
    expect(result.dismissed[49]).toBe('b');
    const again = dismissSuggestion(home({ dismissed: ['b', 'x'] }), 'b', ctx);
    expect(again.dismissed).toEqual(['x', 'b']);
  });

  it('hideSuggestions sets hidden and nothing else', () => {
    const saved = home({ widgets: [{ id: 'a', span: 12 }], dismissed: ['d'] });
    expect(hideSuggestions(saved, ctx)).toEqual({ ...saved, suggestions: 'hidden' });
  });

  it('functions never mutate their input', () => {
    const saved = deepFreeze(home({ widgets: [{ id: 'a', span: 12 }], dismissed: ['d'] }));
    expect(() => {
      viewOf(saved, ctx);
      addWidgets(saved, ['b'], ctx);
      removeWidget(saved, 'a', ctx);
      dismissSuggestion(saved, 'b', ctx);
      hideSuggestions(saved, ctx);
    }).not.toThrow();
  });
});

describe('moveWidget', () => {
  // 'c' is saved but the user cannot open it now, so it is not drawn.
  const saved = home({
    widgets: [
      { id: 'a', span: 12 },
      { id: 'c', span: 4 },
      { id: 'b', span: 6 },
      { id: 'd', span: 3 },
    ],
  });

  it('puts a widget before another, keeping a hidden saved entry in place', () => {
    expect(
      ids(moveWidget({ home: deepFreeze(saved), id: 'd', beforeId: 'b', ctx }).widgets),
    ).toEqual(['a', 'c', 'd', 'b']);
    expect(ids(moveWidget({ home: saved, id: 'a', beforeId: null, ctx }).widgets)).toEqual([
      'c',
      'b',
      'd',
      'a',
    ]);
  });

  it('leaves the layout alone for an unknown widget or a move onto itself', () => {
    expect(moveWidget({ home: saved, id: 'x', beforeId: 'a', ctx })).toBe(saved);
    expect(moveWidget({ home: saved, id: 'b', beforeId: 'b', ctx })).toBe(saved);
  });

  it('starts from the default layout when nothing is saved', () => {
    expect(ids(moveWidget({ home: null, id: 'd', beforeId: 'a', ctx }).widgets)).toEqual([
      'd',
      'a',
      'b',
    ]);
  });
});

describe('resizeWidget', () => {
  it("changes only that widget's span", () => {
    const saved = home({
      widgets: [
        { id: 'a', span: 12 },
        { id: 'b', span: 6 },
      ],
    });
    expect(resizeWidget({ home: deepFreeze(saved), id: 'b', span: 8, ctx }).widgets).toEqual([
      { id: 'a', span: 12 },
      { id: 'b', span: 8 },
    ]);
  });
});

describe('sizeOf', () => {
  it('reads a saved span as the nearest offered size', () => {
    expect([3, 4, 5, 6, 7, 8, 12].map((span) => sizeOf(span as WidgetSpan))).toEqual([
      'small',
      'small',
      'small',
      'medium',
      'medium',
      'large',
      'full',
    ]);
  });
});
