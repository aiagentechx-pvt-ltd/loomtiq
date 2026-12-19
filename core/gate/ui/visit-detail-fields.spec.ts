// @vitest-environment jsdom
import { createElement } from 'react';
import { cleanup, render, screen } from '@testing-library/react';
import axe from 'axe-core';
import { UiKitProvider } from '@loomtiq/ui/shell';
import {
  emptyVisitDetails,
  sealCheck,
  SealChip,
  VisitDetailFields,
  visitDetailsPayload,
  type VisitDetailsDraft,
  type VisitDetailFieldsProps,
} from './visit-detail-fields';

afterEach(cleanup);

const kgUnits = [{ value: 'KGM', label: 'kg' }];

function weighed(gross: string, invoice: string): VisitDetailsDraft {
  return {
    ...emptyVisitDetails,
    grossWeight: { value: gross, unit: '' },
    invoiceGrossWeight: { value: invoice, unit: '' },
  };
}

function renderFields(
  props: Partial<VisitDetailFieldsProps> = {},
  scheme: 'light' | 'dark' = 'light',
) {
  return render(
    createElement(UiKitProvider, {
      timeZone: 'UTC',
      colorScheme: scheme,
      children: createElement(VisitDetailFields, {
        details: emptyVisitDetails,
        weightUnits: kgUnits,
        defaultWeightUnit: 'KGM',
        weightTolerance: undefined,
        errors: {},
        onChange: () => undefined,
        ...props,
      }),
    }),
  );
}

describe('seal check', () => {
  it.each([
    { typed: 'SL-220931', pass: 'SL-220931', check: 'matches' },
    { typed: 'SL-1', pass: 'SL-220931', check: 'differs' },
    { typed: '', pass: 'SL-220931', check: 'notEntered' },
    { typed: 'SL-1', pass: null, check: 'noPassSeal' },
  ])('#727 TC8 reads $check for typed "$typed" against pass $pass', ({ typed, pass, check }) => {
    expect(sealCheck(typed, pass)).toBe(check);
  });

  it.each([
    { typed: 'SL-1', pass: 'SL-220931', text: 'Seal differs from the gate pass (SL-220931)' },
    { typed: 'SL-220931', pass: 'SL-220931', text: 'Seal SL-220931 matches' },
    { typed: '', pass: 'SL-220931', text: 'Seal not entered' },
    { typed: 'SL-1', pass: null, text: 'The gate pass has no seal to compare' },
  ])('#727 TC8 words the chip "$text"', ({ typed, pass, text }) => {
    render(
      createElement(UiKitProvider, {
        timeZone: 'UTC',
        colorScheme: 'light',
        children: createElement(SealChip, { typed, passSealRef: pass }),
      }),
    );
    expect(screen.getByText(text)).not.toBeNull();
  });

  it('#727 TC8 shows no seal chip among the fields, whatever is typed, since no pass is verified there', () => {
    renderFields({ details: { ...emptyVisitDetails, sealRef: 'SL-1' } });
    expect(screen.queryByText(/^Seal (differs|not entered)|matches$/)).toBeNull();
    expect(screen.queryByText(/gate pass has no seal/)).toBeNull();
  });
});

describe('visit details payload', () => {
  it('#727 TC2 sends an untouched field as null, not an empty string', () => {
    expect(visitDetailsPayload(emptyVisitDetails, 'KGM')).toEqual({
      driverPhone: null,
      containerRef: null,
      sealRef: null,
      invoiceRef: null,
      deliveryNoteRef: null,
      grossWeight: null,
      invoiceGrossWeight: null,
    });
  });

  it('#727 TC1 sends a weight with the chosen unit, or the first unit when none was chosen', () => {
    const draft = {
      ...weighed('14820', '14760'),
      invoiceGrossWeight: { value: '14760', unit: 'TNE' },
    };
    expect(visitDetailsPayload(draft, 'KGM')).toMatchObject({
      grossWeight: { value: '14820', unit: 'KGM' },
      invoiceGrossWeight: { value: '14760', unit: 'TNE' },
    });
  });
});

describe('weight variance line', () => {
  it('#727 TC7 says within the tolerance for +0.4% against 1%', () => {
    renderFields({ details: weighed('14820', '14760'), weightTolerance: { percent: '1' } });
    expect(screen.getByText('Weight variance +60 kg (+0.4%)')).not.toBeNull();
    expect(screen.getByText('Within 1% tolerance')).not.toBeNull();
  });

  it('#727 TC7 says beyond the tolerance for +1.6% against 1%', () => {
    renderFields({ details: weighed('15000', '14760'), weightTolerance: { percent: '1' } });
    expect(screen.getByText('Weight variance +240 kg (+1.6%)')).not.toBeNull();
    expect(screen.getByText('Beyond 1% tolerance')).not.toBeNull();
  });

  it('#727 TC7 says no tolerance is set when none is passed', () => {
    renderFields({ details: weighed('14820', '14760') });
    expect(screen.getByText('No tolerance set for gate weights')).not.toBeNull();
  });

  it('#727 TC6 says the weights are not compared when their units differ', () => {
    renderFields({
      details: {
        ...weighed('14820', '14.76'),
        invoiceGrossWeight: { value: '14.76', unit: 'TNE' },
      },
    });
    expect(screen.getByText('Weights are in different units and are not compared')).not.toBeNull();
  });

  it('#727 TC5 shows the variance without a percent for a zero invoice gross weight', () => {
    renderFields({ details: weighed('100', '0') });
    expect(screen.getByText('Weight variance +100 kg')).not.toBeNull();
  });

  it('#727 TC5 gives no verdict and no "no tolerance" note when a tolerance is set but no percent exists', () => {
    renderFields({ details: weighed('100', '0'), weightTolerance: { percent: '1' } });
    expect(screen.getByText('Weight variance +100 kg')).not.toBeNull();
    expect(screen.queryByText('No tolerance set for gate weights')).toBeNull();
    expect(screen.queryByText(/tolerance$/)).toBeNull();
  });
});

describe('invalid weight tolerance', () => {
  it('#727 shows the variance with no verdict and no crash for a tolerance that is not a decimal', () => {
    renderFields({ details: weighed('14820', '14760'), weightTolerance: { percent: 'abc' } });
    expect(screen.getByText('Weight variance +60 kg (+0.4%)')).not.toBeNull();
    expect(screen.getByText('No tolerance set for gate weights')).not.toBeNull();
  });
});

describe('weight fields without units', () => {
  it('#727 TC11 turns both weight inputs off and describes them by the reason line', () => {
    renderFields({ weightUnits: undefined });
    for (const name of ['Gross weight (weighbridge)', 'Invoice gross weight']) {
      const input = screen.getByRole('textbox', { name });
      expect(input.hasAttribute('disabled')).toBe(true);
      const reasonId = input.getAttribute('aria-describedby');
      expect(document.getElementById(reasonId ?? '')?.textContent).toBe(
        'Weights cannot be entered yet: no weight units are set up.',
      );
    }
  });
});

describe('visit detail fields', () => {
  it.each(['light', 'dark'] as const)(
    '#727 TC13 has no axe violations in %s with the weights off',
    async (scheme) => {
      const { container } = renderFields({ weightUnits: undefined }, scheme);
      const results = await axe.run(container, { resultTypes: ['violations'] });
      expect(results.violations).toEqual([]);
    },
  );

  it.each(['light', 'dark'] as const)('#727 TC13 has no axe violations in %s', async (scheme) => {
    const { container } = renderFields({ details: weighed('14820', '14760') }, scheme);
    const results = await axe.run(container, { resultTypes: ['violations'] });
    expect(results.violations).toEqual([]);
  });
});
