import { useState } from 'react';
import { gatePassCode, type GatePassSheet } from '@loomtiq/contracts';
import { InlineAlert, ScanField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ExpectedReceiptChoice } from './gate-api';

/** Resolves a scanned pass code to its sheet; null when this branch has no such pass. */
export type FindGatePass = (code: string) => Promise<GatePassSheet | null>;

/** What a scan fills in. The choice rides along so it can be added when it is outside the loaded list. */
export interface GateInPreset {
  choice: ExpectedReceiptChoice;
  vehicleRef?: string;
  driverName?: string;
}

export interface ArrivalScanProps {
  choices: readonly ExpectedReceiptChoice[];
  findGatePass: FindGatePass;
  onPreset: (preset: GateInPreset) => void;
}

type ScanResult = { tone: 'success' | 'error'; text: string } | null;

function choiceOfSheet(sheet: GatePassSheet): ExpectedReceiptChoice {
  const { expectedReceipt } = sheet;
  return {
    expectedReceiptId: expectedReceipt.id,
    expectedReceiptNumber: expectedReceipt.number ?? expectedReceipt.id,
    supplier: { code: expectedReceipt.supplier.code, name: expectedReceipt.supplier.name },
  };
}

type Translate = ReturnType<typeof useMessages>;

/** What a looked-up sheet means for the form: a message, and the preset when the receipt may come in. */
function readSheet(
  sheet: GatePassSheet | null,
  code: string,
  t: Translate,
): { result: ScanResult; preset: GateInPreset | null } {
  const pass = sheet?.gatePass;
  if (!sheet || !pass) {
    return { result: { tone: 'error', text: t('gate.scan.noPass', { code }) }, preset: null };
  }
  const { status } = sheet.expectedReceipt;
  const choice = choiceOfSheet(sheet);
  if (status !== 'submitted') {
    const text = t('gate.scan.cannotCome', {
      number: choice.expectedReceiptNumber,
      status: t(`gate.scan.status.${status}`),
    });
    return { result: { tone: 'error', text }, preset: null };
  }
  const text = t('gate.scan.found', {
    number: pass.number,
    receipt: choice.expectedReceiptNumber,
    supplier: choice.supplier.name,
    packages: sheet.packageCount,
    vehicle: pass.vehicleRef,
  });
  return {
    result: { tone: 'success', text },
    preset: { choice, vehicleRef: pass.vehicleRef, driverName: pass.driverName },
  };
}

/** The scan box on the gate-in card: a gate pass QR, or an expected receipt number typed by hand. */
export function ArrivalScan({ choices, findGatePass, onPreset }: ArrivalScanProps) {
  const t = useMessages();
  const [result, setResult] = useState<ScanResult>(null);

  async function scanGatePass(code: string): Promise<ScanResult> {
    const outcome = readSheet(await findGatePass(code), code, t);
    if (outcome.preset) onPreset(outcome.preset);
    return outcome.result;
  }

  function scanReceiptNumber(text: string): ScanResult {
    const wanted = text.toLowerCase();
    const choice = choices.find((c) => c.expectedReceiptNumber.toLowerCase() === wanted);
    if (!choice) return { tone: 'error', text: t('gate.scan.noMatch', { text }) };
    onPreset({ choice });
    return null;
  }

  async function scan(text: string) {
    const code = gatePassCode.safeParse(text);
    if (!code.success) {
      setResult(scanReceiptNumber(text));
      return;
    }
    try {
      setResult(await scanGatePass(code.data));
    } catch {
      setResult({ tone: 'error', text: t('gate.scan.lookupFailed') });
    }
  }

  return (
    <div>
      <ScanField
        labelKey="gate.scan.label"
        hintKey="gate.scan.hint"
        onScan={(text) => void scan(text)}
      />
      {result ? <InlineAlert tone={result.tone} title={result.text} /> : null}
    </div>
  );
}
