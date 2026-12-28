import { useState } from 'react';
import { gatePassCode, type GatePass, type GatePassSheet } from '@loomtiq/contracts';
import { InlineAlert, ScanField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { ExpectedReceiptChoice } from './gate-api';
import type { ReceiptChoice } from './receipt-picker';

/** Resolves a scanned pass code to its sheet; null when this branch has no such pass. */
export type FindGatePass = (code: string) => Promise<GatePassSheet | null>;

/** A receipt picked by its typed number. */
export interface GateInPreset {
  choice: ReceiptChoice;
}

/**
 * A gate pass the server found for a receipt that may come in. The choice rides along so it can
 * be added when it is outside the loaded list.
 */
export interface VerifiedPass {
  sheet: GatePassSheet;
  pass: GatePass;
  choice: ExpectedReceiptChoice;
}

export interface ArrivalScanProps {
  choices: readonly ReceiptChoice[];
  findGatePass: FindGatePass;
  onPreset: (preset: GateInPreset) => void;
  onVerified: (verified: VerifiedPass) => void;
}

type ScanResult = { text: string } | null;

function choiceOfSheet(sheet: GatePassSheet): ExpectedReceiptChoice {
  const { expectedReceipt } = sheet;
  return {
    expectedReceiptId: expectedReceipt.id,
    expectedReceiptNumber: expectedReceipt.number ?? expectedReceipt.id,
    supplier: { code: expectedReceipt.supplier.code, name: expectedReceipt.supplier.name },
  };
}

type Translate = ReturnType<typeof useMessages>;

/** What a looked-up sheet means for the form: a refusal to show, or the verified pass. */
function readSheet(
  sheet: GatePassSheet | null,
  code: string,
  t: Translate,
): { result: ScanResult; verified: VerifiedPass | null } {
  const pass = sheet?.gatePass;
  if (!sheet || !pass) {
    return { result: { text: t('gate.scan.noPass', { code }) }, verified: null };
  }
  const { status } = sheet.expectedReceipt;
  const choice = choiceOfSheet(sheet);
  if (status !== 'submitted') {
    const text = t('gate.scan.cannotCome', {
      number: choice.expectedReceiptNumber,
      status: t(`gate.scan.status.${status}`),
    });
    return { result: { text }, verified: null };
  }
  return { result: null, verified: { sheet, pass, choice } };
}

/** The scan box on the gate-in card: a gate pass QR, or an expected receipt number typed by hand. */
export function ArrivalScan({ choices, findGatePass, onPreset, onVerified }: ArrivalScanProps) {
  const t = useMessages();
  const [result, setResult] = useState<ScanResult>(null);

  async function scanGatePass(code: string): Promise<ScanResult> {
    const outcome = readSheet(await findGatePass(code), code, t);
    if (outcome.verified) onVerified(outcome.verified);
    return outcome.result;
  }

  function scanReceiptNumber(text: string): ScanResult {
    const wanted = text.toLowerCase();
    const choice = choices.find((c) => c.expectedReceiptNumber.toLowerCase() === wanted);
    if (!choice) return { text: t('gate.scan.noMatch', { text }) };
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
      setResult({ text: t('gate.scan.lookupFailed') });
    }
  }

  return (
    <div>
      <ScanField
        labelKey="gate.scan.label"
        hintKey="gate.scan.hint"
        onScan={(text) => void scan(text)}
      />
      {result ? <InlineAlert tone="error" title={result.text} /> : null}
    </div>
  );
}
