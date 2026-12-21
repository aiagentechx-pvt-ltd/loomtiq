import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { ScanField } from './scan-field';

afterEach(cleanup);

const wrap = (node: React.ReactNode) =>
  render(<UiKitProvider colorScheme="light">{node}</UiKitProvider>);

describe('ScanField', () => {
  it('RCV-K01 TC1 sends the trimmed code once on Enter, clears the box and keeps focus', async () => {
    const onScan = vi.fn();
    wrap(<ScanField labelKey="scan.label" onScan={onScan} />);
    const box = screen.getByRole('textbox', { name: 'Scan a code' });

    await userEvent.type(box, '  PKG-000001{Enter}');

    expect(onScan).toHaveBeenCalledTimes(1);
    expect(onScan).toHaveBeenCalledWith('PKG-000001');
    expect(box).toHaveValue('');
    expect(box).toHaveFocus();
  });

  it('RCV-K01 TC1 sends nothing on Tab or blur', async () => {
    const onScan = vi.fn();
    wrap(<ScanField labelKey="scan.label" onScan={onScan} />);

    await userEvent.type(screen.getByRole('textbox'), 'PKG-000001');
    await userEvent.tab();

    expect(onScan).not.toHaveBeenCalled();
  });

  it('RCV-K01 TC2 sends nothing when Enter is pressed on an empty or blank box', async () => {
    const onScan = vi.fn();
    wrap(<ScanField labelKey="scan.label" onScan={onScan} />);
    const box = screen.getByRole('textbox');

    await userEvent.type(box, '{Enter}');
    await userEvent.type(box, '   {Enter}');

    expect(onScan).not.toHaveBeenCalled();
  });

  it('RCV-K01 TC3 sends nothing from a disabled box, and the label names the input', async () => {
    const onScan = vi.fn();
    wrap(<ScanField labelKey="scan.label" onScan={onScan} disabled />);
    const box = screen.getByLabelText('Scan a code');

    await userEvent.type(box, 'PKG-000001{Enter}');

    expect(box).toBeDisabled();
    expect(onScan).not.toHaveBeenCalled();
  });

  it('RCV-K01 TC4 reports the text that is not entered yet, and an empty text once it is entered or cleared', async () => {
    const onScan = vi.fn();
    const onPendingText = vi.fn();
    wrap(<ScanField labelKey="scan.label" onScan={onScan} onPendingText={onPendingText} />);
    const box = screen.getByRole('textbox');

    await userEvent.type(box, ' U1');
    expect(onPendingText.mock.calls).toEqual([[''], ['U'], ['U1']]);

    await userEvent.type(box, '{Enter}');
    expect(onScan).toHaveBeenCalledWith('U1');
    expect(onPendingText).toHaveBeenLastCalledWith('');

    await userEvent.type(box, 'U2');
    expect(onPendingText).toHaveBeenLastCalledWith('U2');
    await userEvent.clear(box);
    expect(onPendingText).toHaveBeenLastCalledWith('');
    expect(onScan).toHaveBeenCalledTimes(1);
  });

  it('RCV-K01 TC1 stops the browser from suggesting codes typed before', () => {
    wrap(<ScanField labelKey="scan.label" onScan={vi.fn()} />);

    const box = screen.getByRole('textbox');

    expect(box).toHaveAttribute('autocomplete', 'off');
    expect(box).toHaveAttribute('spellcheck', 'false');
    expect(box).toHaveAttribute('enterkeyhint', 'go');
  });
});
