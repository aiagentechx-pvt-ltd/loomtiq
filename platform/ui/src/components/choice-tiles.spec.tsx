import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { ChoiceTiles } from './choice-tiles';
import { UiKitProvider } from '../provider/ui-provider';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

function DispositionChoice() {
  const [value, setValue] = useState<'partial' | 'hold' | 'reject' | 'off'>('partial');
  return (
    <ChoiceTiles
      aria-label="Disposition"
      value={value}
      onChange={setValue}
      items={[
        { key: 'partial', title: 'Partial release', description: 'Release passed packages only' },
        { key: 'hold', title: 'Hold and re-inspect' },
        { key: 'reject', title: 'Reject lot', disabled: true },
        { key: 'off', title: 'Concession' },
      ]}
    />
  );
}

function ModesChoice() {
  const [value, setValue] = useState<readonly ('grn' | 'claim')[]>(['grn']);
  return (
    <ChoiceTiles<'grn' | 'claim'>
      aria-label="Post modes"
      multiple
      value={value}
      onChange={setValue}
      items={[
        { key: 'grn', title: 'Full GRN' },
        { key: 'claim', title: 'Raise claim' },
      ]}
    />
  );
}

describe('ChoiceTiles', () => {
  it('#551 TC1 is a radio group moved by the arrow keys and chosen with Space', () => {
    wrap(<DispositionChoice />);
    expect(screen.getByRole('radiogroup', { name: 'Disposition' })).toBeTruthy();
    const partial = screen.getByRole('radio', { name: 'Partial release' });
    expect(partial.getAttribute('aria-checked')).toBe('true');
    const descriptionId = partial.getAttribute('aria-describedby');
    expect(descriptionId).toBeTruthy();
    expect(document.getElementById(descriptionId ?? '')?.textContent).toBe(
      'Release passed packages only',
    );

    const hold = screen.getByRole('radio', { name: 'Hold and re-inspect' });
    expect(hold.getAttribute('aria-checked')).toBe('false');
    hold.focus();
    fireEvent.keyDown(hold, { key: ' ' });
    expect(hold.getAttribute('aria-checked')).toBe('true');
    expect(partial.getAttribute('aria-checked')).toBe('false');

    fireEvent.click(partial);
    partial.focus();
    fireEvent.keyDown(screen.getByRole('radiogroup', { name: 'Disposition' }), {
      key: 'ArrowRight',
    });
    expect(document.activeElement).toBe(hold);
    expect(hold.getAttribute('aria-checked')).toBe('true');
    fireEvent.keyDown(hold, { key: 'ArrowRight' });
    const concession = screen.getByRole('radio', { name: 'Concession' });
    expect(document.activeElement).toBe(concession);
    expect(screen.getByRole('radio', { name: 'Reject lot' }).getAttribute('aria-checked')).toBe(
      'false',
    );
  });

  it('toggles choices with aria-pressed when multiple', () => {
    wrap(<ModesChoice />);
    expect(screen.getByRole('group', { name: 'Post modes' })).toBeTruthy();
    const grn = screen.getByRole('button', { name: 'Full GRN' });
    expect(grn.getAttribute('aria-pressed')).toBe('true');
    expect(grn.tabIndex).toBe(0);
    fireEvent.keyDown(screen.getByRole('group', { name: 'Post modes' }), { key: 'ArrowRight' });
    const claim = screen.getByRole('button', { name: 'Raise claim' });
    expect(document.activeElement).toBe(claim);
    expect(claim.tabIndex).toBe(0);
    expect(grn.tabIndex).toBe(-1);
    fireEvent.click(claim);
    expect(claim.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(grn);
    expect(grn.getAttribute('aria-pressed')).toBe('false');
  });
});
