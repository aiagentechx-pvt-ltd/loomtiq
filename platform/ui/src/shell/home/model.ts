import type { ComponentType } from 'react';
import type { MessageKey } from '../../i18n/en';

export type WidgetSpan = 3 | 4 | 5 | 6 | 7 | 8 | 12;
export const widgetSpans: readonly WidgetSpan[] = [3, 4, 5, 6, 7, 8, 12];
export const homeLimits = { widgets: 24, dismissed: 50 } as const;

export interface HomeLayout {
  widgets: { id: string; span: WidgetSpan }[];
  suggestions: 'shown' | 'hidden';
  dismissed: string[];
}

export interface HomeWidget {
  id: string;
  labelKey: MessageKey;
  screenKey: string | null;
  defaultSpan: WidgetSpan;
  /** The body runs to the card's edges, as a list of rows does. The widget insets its own content. */
  flush?: boolean;
  component: ComponentType;
}

export interface HomeContext {
  registry: readonly HomeWidget[];
  canUse: (screenKey: string) => boolean;
}

export interface PlacedWidget {
  widget: HomeWidget;
  span: WidgetSpan;
}

export interface HomeView {
  placed: PlacedWidget[];
  suggestions: HomeWidget[];
  suggestionsShown: boolean;
  addable: HomeWidget[];
  canAdd: boolean;
}

export function usableWidgets(ctx: HomeContext): HomeWidget[] {
  return ctx.registry.filter((w) => w.screenKey === null || ctx.canUse(w.screenKey));
}

export function defaultHome(ctx: HomeContext): HomeLayout {
  return {
    widgets: usableWidgets(ctx).map((w) => ({ id: w.id, span: w.defaultSpan })),
    suggestions: 'shown',
    dismissed: [],
  };
}

export function viewOf(home: HomeLayout | null, ctx: HomeContext): HomeView {
  const saved = home ?? defaultHome(ctx);
  const usable = usableWidgets(ctx);
  const byId = new Map(usable.map((w) => [w.id, w]));
  const placed: PlacedWidget[] = [];
  const seen = new Set<string>();
  for (const entry of saved.widgets) {
    const widget = byId.get(entry.id);
    if (!widget || seen.has(entry.id)) continue;
    seen.add(entry.id);
    placed.push({
      widget,
      span: widgetSpans.includes(entry.span) ? entry.span : widget.defaultSpan,
    });
  }
  const addable = usable.filter((w) => !seen.has(w.id));
  const dismissed = new Set(saved.dismissed);
  const suggestions = addable.filter((w) => !dismissed.has(w.id));
  return {
    placed,
    suggestions,
    suggestionsShown: saved.suggestions === 'shown' && suggestions.length > 0,
    addable,
    canAdd: saved.widgets.length < homeLimits.widgets,
  };
}

export function addWidgets(
  home: HomeLayout | null,
  ids: readonly string[],
  ctx: HomeContext,
): HomeLayout {
  const saved = home ?? defaultHome(ctx);
  const usable = new Map(usableWidgets(ctx).map((w) => [w.id, w]));
  const widgets = [...saved.widgets];
  const present = new Set(widgets.map((w) => w.id));
  for (const id of ids) {
    if (widgets.length >= homeLimits.widgets) break;
    const widget = usable.get(id);
    if (!widget || present.has(id)) continue;
    present.add(id);
    widgets.push({ id, span: widget.defaultSpan });
  }
  return { ...saved, widgets };
}

export function removeWidget(home: HomeLayout | null, id: string, ctx: HomeContext): HomeLayout {
  const saved = home ?? defaultHome(ctx);
  return { ...saved, widgets: saved.widgets.filter((w) => w.id !== id) };
}

export function dismissSuggestion(
  home: HomeLayout | null,
  id: string,
  ctx: HomeContext,
): HomeLayout {
  const saved = home ?? defaultHome(ctx);
  const dismissed = [...saved.dismissed.filter((d) => d !== id), id].slice(-homeLimits.dismissed);
  return { ...saved, dismissed };
}

export function hideSuggestions(home: HomeLayout | null, ctx: HomeContext): HomeLayout {
  return { ...(home ?? defaultHome(ctx)), suggestions: 'hidden' };
}

/** The sizes Customise offers, as a phone's widget sizes: each a saved span. */
export const widgetSizes = { small: 4, medium: 6, large: 8, full: 12 } as const;
export type WidgetSize = keyof typeof widgetSizes;

/** The offered size nearest a saved span; a tie takes the smaller, so a 5 reads as Small. */
export function sizeOf(span: WidgetSpan): WidgetSize {
  let best: WidgetSize = 'small';
  for (const size of Object.keys(widgetSizes) as WidgetSize[]) {
    if (Math.abs(widgetSizes[size] - span) < Math.abs(widgetSizes[best] - span)) best = size;
  }
  return best;
}

export interface MoveWidgetOptions {
  home: HomeLayout | null;
  id: string;
  /** Just before this id, or the end when `null`. */
  beforeId: string | null;
  ctx: HomeContext;
}

/**
 * Moves a widget to just before `beforeId`, or to the end with `null`. Works on ids, not on what is
 * drawn: saved entries the user cannot open now keep their place among the others.
 */
export function moveWidget({ home, id, beforeId, ctx }: MoveWidgetOptions): HomeLayout {
  const saved = home ?? defaultHome(ctx);
  const moving = saved.widgets.find((w) => w.id === id);
  if (!moving || id === beforeId) return saved;
  const rest = saved.widgets.filter((w) => w.id !== id);
  const at = beforeId === null ? -1 : rest.findIndex((w) => w.id === beforeId);
  const widgets = at < 0 ? [...rest, moving] : [...rest.slice(0, at), moving, ...rest.slice(at)];
  return { ...saved, widgets };
}

export interface ResizeWidgetOptions {
  home: HomeLayout | null;
  id: string;
  span: WidgetSpan;
  ctx: HomeContext;
}

export function resizeWidget({ home, id, span, ctx }: ResizeWidgetOptions): HomeLayout {
  const saved = home ?? defaultHome(ctx);
  return { ...saved, widgets: saved.widgets.map((w) => (w.id === id ? { ...w, span } : w)) };
}
