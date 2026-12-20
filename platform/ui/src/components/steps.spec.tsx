import { cleanup, render, screen, within } from '@testing-library/react';
import { theme } from 'antd';
import type { ReactNode } from 'react';
import axe from 'axe-core';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { buttonFills } from '../theme/palette-fills';
import { Steps } from './steps';

afterEach(cleanup);

const receivingSteps = [
  { key: 'gate', label: 'Gate in', state: 'done' },
  { key: 'scan', label: 'Unload and scan', state: 'current' },
  { key: 'putaway', label: 'Putaway', state: 'waiting' },
] as const;

const draw = (scheme: 'light' | 'dark' = 'light') =>
  render(
    <UiKitProvider colorScheme={scheme}>
      <Steps steps={receivingSteps} />
    </UiKitProvider>,
  );

describe('Steps', () => {
  it('#85 TC1 shows every label and marks only the current one', () => {
    draw();

    expect(screen.getByText('Gate in')).toBeVisible();
    expect(screen.getByText('Putaway')).toBeVisible();
    expect(screen.getByText('Unload and scan')).toHaveAttribute('aria-current', 'step');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it('#85 TC2 says Done, Current or Waiting in words', () => {
    draw();

    expect(screen.getByText('Done')).toBeVisible();
    expect(screen.getByText('Current')).toBeVisible();
    expect(screen.getByText('Waiting')).toBeVisible();
  });

  it('KIT-T05 TC1 is one list of three items with the labels in order', () => {
    draw();

    const items = within(screen.getByRole('list')).getAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual([
      expect.stringContaining('Gate in'),
      expect.stringContaining('Unload and scan'),
      expect.stringContaining('Putaway'),
    ]);
  });

  it('KIT-T05 TC2 hides the markers and holds no image, and the done item says Done', () => {
    draw();

    const [done] = screen.getAllByRole('listitem');

    expect(screen.getByRole('list').querySelector('[role="img"]')).toBeNull();
    expect(screen.getByRole('list').querySelectorAll('[aria-hidden="true"]')).toHaveLength(4);
    expect(done).toHaveTextContent('Gate in');
    expect(done).toHaveTextContent('Done');
  });

  it('#552 TC2 keeps state words and aria-current on the pill look', () => {
    render(
      <UiKitProvider>
        <Steps look="pills" steps={receivingSteps} />
      </UiKitProvider>,
    );

    expect(screen.getByText('Done')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Current')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Waiting')).toHaveClass('lq-sr-only');
    expect(screen.getByText('Unload and scan')).toHaveAttribute('aria-current', 'step');
    expect(document.querySelectorAll('[aria-current]')).toHaveLength(1);
  });

  it.each(['light', 'dark'] as const)('#85 TC3 has no axe violations in %s', async (scheme) => {
    const { container } = draw(scheme);

    const results = await axe.run(container, { resultTypes: ['violations'] });

    expect(results.violations).toEqual([]);
  });

  it('#552 pill done tick is hidden from screen readers', () => {
    render(
      <UiKitProvider>
        <Steps look="pills" steps={receivingSteps} />
      </UiKitProvider>,
    );

    const doneLabel = screen.getByText('Gate in');
    expect(doneLabel.closest('li')?.querySelector('svg')).toHaveAttribute('aria-hidden');
  });

  it.each(['light', 'dark'] as const)(
    '#552 pill look has no axe violations in %s',
    async (scheme) => {
      const { container } = render(
        <UiKitProvider colorScheme={scheme}>
          <Steps look="pills" steps={receivingSteps} />
        </UiKitProvider>,
      );

      const results = await axe.run(container, { resultTypes: ['violations'] });

      expect(results.violations).toEqual([]);
    },
  );
});

function TokenProbe({
  onToken,
}: {
  onToken: (token: ReturnType<typeof theme.useToken>['token']) => void;
}): ReactNode {
  onToken(theme.useToken().token);
  return null;
}

const drawPills = (scheme: 'light' | 'dark' = 'light') => {
  let token: ReturnType<typeof theme.useToken>['token'] | undefined;
  render(
    <UiKitProvider colorScheme={scheme}>
      <TokenProbe onToken={(value) => (token = value)} />
      <Steps look="pills" steps={receivingSteps} />
    </UiKitProvider>,
  );
  if (!token) {
    throw new Error('The theme token was not read');
  }
  return token;
};

const pillOf = (label: string) => {
  const item = screen.getByText(label).closest('li');
  if (!item) {
    throw new Error(`No pill holds "${label}"`);
  }
  return item;
};

describe('Steps pills', () => {
  it.each(['light', 'dark'] as const)(
    'KIT-12d TC1 draws a done pill with the success pair in %s',
    (scheme) => {
      const token = drawPills(scheme);

      const done = pillOf('Gate in');
      expect(done).toHaveStyle({
        backgroundColor: token.colorSuccessBg,
        color: token.colorSuccessText,
      });
    },
  );

  it('KIT-12d TC2 numbers every pill label and keeps the number out of the spoken name', () => {
    drawPills();

    const items = screen.getAllByRole('listitem');

    expect(items.map((item) => item.textContent)).toEqual([
      'Done1 \u00b7 Gate in',
      'Current2 \u00b7 Unload and scan',
      'Waiting3 \u00b7 Putaway',
    ]);
    for (const item of items) {
      expect(item.querySelector('[aria-hidden="true"]')).toHaveTextContent(/^\d \u00b7$/);
    }
    expect(screen.getByText('Done')).toHaveClass('lq-sr-only');
  });

  it('KIT-12d TC3 leaves the current and waiting pills on their own fills', () => {
    const token = drawPills();

    expect(pillOf('Unload and scan')).toHaveStyle({
      backgroundColor: buttonFills.primary,
      color: token.colorTextLightSolid,
    });
    expect(pillOf('Putaway')).toHaveStyle({
      backgroundColor: token.colorFillTertiary,
      color: token.colorTextSecondary,
    });
  });

  it('#790 TC1 keeps the step number and its separator on the first line of a wrapping label', () => {
    drawPills();

    for (const item of screen.getAllByRole('listitem')) {
      expect(item.querySelector('[aria-hidden="true"]')).toHaveStyle({ whiteSpace: 'nowrap' });
    }
    expect(screen.getByText('Unload and scan').closest('[aria-current="step"]')).toHaveStyle({
      alignItems: 'baseline',
    });
  });
});
