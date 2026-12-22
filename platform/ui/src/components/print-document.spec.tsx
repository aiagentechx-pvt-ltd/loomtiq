import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { UiKitProvider } from '../provider/ui-provider';
import { PrintDocument } from './print-document';

afterEach(cleanup);

describe('PrintDocument', () => {
  it('RCV-K02 TC1 puts the children in an article with the print class and the given name', () => {
    render(
      <UiKitProvider colorScheme="light">
        <PrintDocument ariaLabel="Gate pass GP-00001">
          <p>ER-00001</p>
        </PrintDocument>
      </UiKitProvider>,
    );

    const document = screen.getByRole('article', { name: 'Gate pass GP-00001' });
    expect(document).toHaveClass('lq-print-document');
    expect(document).toContainElement(screen.getByText('ER-00001'));
  });

  it('FGD-PARITY TC9 a full-width document adds the class that lifts the A4 cap, and the default does not', () => {
    render(
      <UiKitProvider colorScheme="light">
        <PrintDocument ariaLabel="Full pass" width="full">
          <p>GP-00001</p>
        </PrintDocument>
        <PrintDocument ariaLabel="A4 pass">
          <p>GP-00002</p>
        </PrintDocument>
      </UiKitProvider>,
    );

    expect(screen.getByRole('article', { name: 'Full pass' })).toHaveClass(
      'lq-print-document',
      'lq-print-document-full',
    );
    expect(screen.getByRole('article', { name: 'A4 pass' })).not.toHaveClass(
      'lq-print-document-full',
    );
  });
});
