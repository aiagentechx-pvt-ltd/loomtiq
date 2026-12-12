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
});
