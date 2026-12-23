import { composeStories, setProjectAnnotations } from '@storybook/react-vite';
import { cleanup, render } from '@testing-library/react';
import axe from 'axe-core';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ComponentType } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import preview from '../../../.storybook/preview';
import { baselineProblems, type AxeBaseline, type AxeFinding } from './baseline';

const BASELINE_PATH = join(dirname(fileURLToPath(import.meta.url)), 'stories-axe-baseline.json');
const COLOR_SCHEMES = ['light', 'dark'] as const;
type ColorScheme = (typeof COLOR_SCHEMES)[number];
/** The largest screens need about a second each on a free machine; CI runs four files at once. */
const STORY_TIMEOUT_MS = 20_000;

function readBaseline(): AxeBaseline {
  return JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
}

function writeToBaseline(storyKey: string, findings: readonly AxeFinding[]) {
  const { [storyKey]: _replaced, ...others } = readBaseline();
  const rules = [...new Set(findings.map((finding) => finding.rule))].sort();
  const entries = Object.entries(rules.length === 0 ? others : { ...others, [storyKey]: rules });
  entries.sort(([first], [second]) => first.localeCompare(second));
  writeFileSync(BASELINE_PATH, `${JSON.stringify(Object.fromEntries(entries), null, 2)}\n`);
}

async function findingsOnPage(): Promise<AxeFinding[]> {
  // The whole body, because dialogs and menus open outside the story's own element. A component
  // alone has no page landmarks around it, so `region` would fail for nearly every story.
  const { violations } = await axe.run(document.body, {
    resultTypes: ['violations'],
    rules: { region: { enabled: false } },
  });
  return violations.map(({ id, nodes }) => ({
    rule: id,
    selector: nodes[0]?.target.join(' ') ?? 'unknown element',
  }));
}

setProjectAnnotations(preview);

type StoriesFile = Parameters<typeof composeStories>[0];

function composedStory(stories: StoriesFile, storyName: string, colorScheme: ColorScheme) {
  const composed = composeStories(stories, { initialGlobals: { colorScheme } });
  const Story = new Map(Object.entries<ComponentType>(composed)).get(storyName);
  if (Story === undefined) {
    throw new Error(`Storybook did not compose the story ${storyName}.`);
  }
  return <Story />;
}

/** The axe findings of a story as it first shows, in light and in dark. */
async function findingsOf(stories: StoriesFile, storyName: string): Promise<AxeFinding[]> {
  const findings: AxeFinding[] = [];
  for (const colorScheme of COLOR_SCHEMES) {
    render(composedStory(stories, storyName, colorScheme));
    findings.push(...(await findingsOnPage()));
    cleanup();
  }
  return findings;
}

/** Runs axe on every story of one stories file and compares the result with the baseline. */
export function checkStories(stories: StoriesFile) {
  const title = stories.default.title;
  const storyNames = Object.keys(stories).filter((name) => name !== 'default');

  describe(`axe: ${title}`, () => {
    afterEach(cleanup);

    it.each(storyNames)(
      '#129 the story %s has no accessibility problem outside the baseline',
      async (storyName) => {
        const storyKey = `${title}/${storyName}`;
        const findings = await findingsOf(stories, storyName);
        if (process.env['LMTQ_WRITE_AXE_BASELINE'] === '1') {
          writeToBaseline(storyKey, findings);
        }
        expect(baselineProblems(storyKey, findings, readBaseline())).toEqual([]);
      },
      STORY_TIMEOUT_MS,
    );
  });
}
