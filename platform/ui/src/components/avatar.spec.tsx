import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Avatar, AVATAR_TONES, avatarTone } from './avatar';
import { ChipTabs } from './controls';

afterEach(cleanup);

describe('avatar', () => {
  it('gives a person the same colour every time, one of the six', () => {
    const seeds = Array.from(
      { length: 60 },
      (_, i) => `0199b2a0-7c31-7abc-8def-${String(i).padStart(12, '0')}`,
    );
    const tones = seeds.map(avatarTone);
    expect(seeds.map(avatarTone)).toEqual(tones);
    for (const tone of tones) {
      expect(tone).toBeGreaterThanOrEqual(1);
      expect(tone).toBeLessThanOrEqual(AVATAR_TONES);
    }
    expect(new Set(tones).size).toBe(AVATAR_TONES);
  });

  it('stays the neutral circle without a seed, and is hidden from screen readers', () => {
    const { container } = render(<Avatar initials="PN" />);
    const avatar = container.querySelector('.lq-avatar');
    expect(avatar?.getAttribute('data-tone')).toBeNull();
    expect(avatar?.getAttribute('aria-hidden')).toBe('true');
    render(<Avatar initials="RK" seed="u-1" size={36} badge="key" />);
    const toned = container.ownerDocument.querySelectorAll('.lq-avatar')[1];
    expect(toned?.getAttribute('data-tone')).toBe(String(avatarTone('u-1')));
    expect(toned?.querySelector('.lq-avatar-badge svg')).toBeTruthy();
  });
});

function Periods() {
  const [active, setActive] = useState<'today' | 'week' | 'month'>('today');
  return (
    <ChipTabs
      aria-label="Period"
      active={active}
      onChange={setActive}
      items={[
        { key: 'today', label: 'Today' },
        { key: 'week', label: '7 days', count: 4 },
        { key: 'month', label: '30 days' },
      ]}
    />
  );
}

describe('chip tabs', () => {
  it('is a tablist with one tab in the Tab order, moved by the arrow keys', () => {
    render(<Periods />);
    expect(screen.getByRole('tablist', { name: 'Period' })).toBeTruthy();
    const today = screen.getByRole('tab', { name: 'Today' });
    expect(today.getAttribute('aria-selected')).toBe('true');
    expect(today.tabIndex).toBe(0);
    expect(screen.getByRole('tab', { name: '7 days 4' }).tabIndex).toBe(-1);
    fireEvent.keyDown(today, { key: 'ArrowLeft' });
    const month = screen.getByRole('tab', { name: '30 days' });
    expect(month.getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement).toBe(month);
    fireEvent.keyDown(month, { key: 'Home' });
    expect(screen.getByRole('tab', { name: 'Today' }).getAttribute('aria-selected')).toBe('true');
    fireEvent.click(screen.getByRole('tab', { name: '7 days 4' }));
    expect(screen.getByRole('tab', { name: '7 days 4' }).getAttribute('aria-selected')).toBe(
      'true',
    );
  });

  it('names each tab from the id it is given, so a panel can be labelled by the chosen tab', () => {
    render(
      <>
        <ChipTabs
          aria-label="Period"
          id="period"
          controls="period-panel"
          active="week"
          onChange={() => undefined}
          items={[
            { key: 'today', label: 'Today' },
            { key: 'week', label: '7 days' },
          ]}
        />
        <div id="period-panel" role="tabpanel" aria-labelledby="period-week" />
      </>,
    );
    expect(screen.getByRole('tab', { name: '7 days' }).id).toBe('period-week');
    expect(screen.getByRole('tab', { name: 'Today' }).getAttribute('aria-controls')).toBe(
      'period-panel',
    );
    expect(screen.getByRole('tabpanel', { name: '7 days' })).toBeTruthy();
  });

  it('#975 TC2 stays on the chosen tab while disabled, by mouse and by keyboard', () => {
    const onChange = vi.fn();
    render(
      <ChipTabs
        aria-label="Period"
        active="today"
        disabled
        onChange={onChange}
        items={[
          { key: 'today', label: 'Today' },
          { key: 'week', label: '7 days' },
        ]}
      />,
    );
    const today = screen.getByRole('tab', { name: 'Today' });
    today.focus();

    fireEvent.click(screen.getByRole('tab', { name: '7 days' }));
    for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End']) {
      fireEvent.keyDown(today, { key });
    }

    expect(onChange).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(today);
  });

  it('#975 TC2 announces every tab as unavailable and keeps the chosen one in the Tab order', () => {
    render(
      <ChipTabs
        aria-label="Period"
        active="week"
        disabled
        onChange={() => undefined}
        items={[
          { key: 'today', label: 'Today' },
          { key: 'week', label: '7 days' },
        ]}
      />,
    );
    const chosen = screen.getByRole('tab', { name: '7 days', selected: true });
    expect(chosen.tabIndex).toBe(0);
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab).toHaveAttribute('aria-disabled', 'true');
    }
  });
});
