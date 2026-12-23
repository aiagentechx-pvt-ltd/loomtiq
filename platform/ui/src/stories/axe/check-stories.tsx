import { composeStories, setProjectAnnotations, type composeStory } from '@storybook/react-vite';
import { act, cleanup, render } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import preview from '../../../.storybook/preview';
import { installViewport } from '../../test/viewport';
import { baselineProblems, type AxeFinding } from './baseline';
import baseline from './stories-axe-baseline.json';

const COLOR_SCHEMES = ['light', 'dark'] as const;
type ColorScheme = (typeof COLOR_SCHEMES)[number];
const DEFAULT_WIDTH = 1440;
/** The widths Storybook gives the viewports that stories choose in `globals`. */
const WIDTH_BY_VIEWPORT = new Map([
  ['mobile2', 414],
  ['tablet', 834],
  ['desktop', 1280],
]);
/** Longer than the stories wait before they load rows, search or open a detail. */
const SETTLE_MS = 1_000;
/** The largest screens need about a second each on a free machine; CI runs four files at once. */
const STORY_TIMEOUT_MS = 20_000;

async function findingsOnPage(colorScheme: ColorScheme): Promise<AxeFinding[]> {
  // The whole body, because dialogs and menus open outside the story's own element. A component
  // alone has no page landmarks around it, so `region` does not apply.
  const { violations } = await axe.run(document.body, {
    resultTypes: ['violations'],
    rules: { region: { enabled: false } },
  });
  return violations.map(({ id, nodes }) => ({
    rule: id,
    colorScheme,
    selector: nodes[0]?.target.join(' ') ?? 'unknown element',
  }));
}

setProjectAnnotations(preview);
const viewport = installViewport(DEFAULT_WIDTH);

type StoriesFile = Parameters<typeof composeStories>[0];

type ComposedStory = ReturnType<typeof composeStory>;

function composedStory(stories: StoriesFile, storyName: string, colorScheme: ColorScheme) {
  const composed = composeStories(stories, { initialGlobals: { colorScheme } });
  const story = new Map(Object.entries<ComposedStory>(composed)).get(storyName);
  if (story === undefined) {
    throw new Error(`Storybook did not compose the story ${storyName}.`);
  }
  return story;
}

function widthOf(story: ComposedStory): number {
  const viewportName = story.globals.viewport?.value;
  if (viewportName === undefined) {
    return DEFAULT_WIDTH;
  }
  const width = WIDTH_BY_VIEWPORT.get(viewportName);
  if (width === undefined) {
    throw new Error(`The viewport ${viewportName} has no width: add it to WIDTH_BY_VIEWPORT.`);
  }
  return width;
}

/** Renders a story and lets its imports, timers and promises run, so axe sees what it loads or opens. */
async function renderSettled(Story: ComposedStory) {
  vi.useFakeTimers();
  render(<Story />);
  await act(() => vi.dynamicImportSettled());
  await act(() => vi.advanceTimersByTimeAsync(SETTLE_MS));
  vi.useRealTimers();
}

/** The axe findings of a story at the width it asks for, in light and in dark. */
async function findingsOf(stories: StoriesFile, storyName: string): Promise<AxeFinding[]> {
  const findings: AxeFinding[] = [];
  for (const colorScheme of COLOR_SCHEMES) {
    const story = composedStory(stories, storyName, colorScheme);
    viewport.resize(widthOf(story));
    await renderSettled(story);
    findings.push(...(await findingsOnPage(colorScheme)));
    cleanup();
  }
  return findings;
}

/** Runs axe on every story of one stories file and compares the result with the baseline. */
export function checkStories(stories: StoriesFile) {
  const title = stories.default.title;
  const storyNames = Object.keys(stories).filter((name) => name !== 'default');

  describe(`axe: ${title}`, () => {
    afterEach(() => {
      vi.useRealTimers();
      cleanup();
    });

    it.each(storyNames)(
      '#129 the story %s has no accessibility problem outside the baseline',
      async (storyName) => {
        const storyKey = `${title}/${storyName}`;
        const findings = await findingsOf(stories, storyName);
        expect(baselineProblems(storyKey, findings, baseline)).toEqual([]);
      },
      STORY_TIMEOUT_MS,
    );
  });
}
