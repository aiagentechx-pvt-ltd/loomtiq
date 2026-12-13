import { useEffect, useState } from 'react';
import type { ReceivingFinding, ReceivingFindings } from '@loomtiq/contracts';
import { FormSection, InlineAlert, quantityText, unitSymbol } from '@loomtiq/ui/form';
import { useMessages, type MessageKey } from '@loomtiq/ui/shell';
import type { QualityDecisionApi } from './quality-read-api';

type FindingsState =
  { kind: 'loading' } | { kind: 'failed' } | { kind: 'ready'; findings: ReceivingFindings };

const columnWords = [
  'quality.findings.column.package',
  'quality.findings.column.finding',
  'quality.findings.column.declared',
  'quality.findings.column.measured',
  'quality.findings.column.difference',
  'quality.findings.column.tolerance',
  'quality.findings.column.reason',
] as const satisfies readonly MessageKey[];

const numericColumns: ReadonlySet<MessageKey> = new Set([
  'quality.findings.column.declared',
  'quality.findings.column.measured',
  'quality.findings.column.difference',
  'quality.findings.column.tolerance',
]);

const kindWords = {
  gross_weight: 'quality.findings.kind.grossWeight',
} as const satisfies Record<ReceivingFinding['kind'], MessageKey>;

const MINUS = '−';

/** A finding is never a zero difference, so the sign is always shown. */
function signed(value: string): string {
  return value.startsWith('-') ? `${MINUS}${value.slice(1)}` : `+${value}`;
}

/** For example `−0.8 kg (−2.6%)`. */
function differenceText(finding: ReceivingFinding): string {
  const amount = `${signed(finding.difference.value)} ${unitSymbol(finding.difference.unit)}`;
  return `${amount} (${signed(finding.differencePercent)}%)`;
}

function toleranceText({ tolerance }: ReceivingFinding): string {
  if (tolerance.overPercent === tolerance.underPercent) return `±${tolerance.overPercent}%`;
  return `+${tolerance.overPercent}% / ${MINUS}${tolerance.underPercent}%`;
}

function FindingRow({ finding }: { finding: ReceivingFinding }) {
  const t = useMessages();
  return (
    <tr>
      <td>
        <strong>{finding.packageLabel}</strong>
        <div className="lq-qty">{finding.packageCode}</div>
      </td>
      <td>{t(kindWords[finding.kind])}</td>
      <td className="lq-qty">{quantityText(finding.declared)}</td>
      <td className="lq-qty">{quantityText(finding.measured)}</td>
      <td className="lq-qty">{differenceText(finding)}</td>
      <td className="lq-qty">{toleranceText(finding)}</td>
      <td>{finding.reason.label}</td>
    </tr>
  );
}

function useFindings(api: QualityDecisionApi, requestId: string): FindingsState {
  const [state, setState] = useState<FindingsState>({ kind: 'loading' });
  useEffect(() => {
    let stale = false;
    api.findings(requestId).then(
      (findings) => {
        if (!stale) setState({ kind: 'ready', findings });
      },
      () => {
        if (!stale) setState({ kind: 'failed' });
      },
    );
    return () => {
      stale = true;
    };
  }, [api, requestId]);
  return state;
}

export interface ReceivingFindingsProps {
  api: QualityDecisionApi;
  requestId: string;
}

/**
 * The packages of this lot that weighed outside tolerance at receiving. No findings, no section.
 * A failed read is a message to show, never a blocker of the decision.
 */
export function ReceivingFindingsSection({ api, requestId }: ReceivingFindingsProps) {
  const t = useMessages();
  const state = useFindings(api, requestId);
  if (state.kind === 'loading') return null;
  if (state.kind === 'failed') {
    return <InlineAlert tone="error" title={t('quality.findings.failed')} />;
  }
  if (state.findings.rows.length === 0) return null;
  return (
    <FormSection titleKey="quality.findings.title">
      <div className="lq-field-wide">
        <table className="lq-plan-table" aria-label={t('quality.findings.title')}>
          <thead>
            <tr>
              {columnWords.map((word) => (
                <th
                  key={word}
                  scope="col"
                  className={numericColumns.has(word) ? 'lq-qty' : undefined}
                >
                  {t(word)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {state.findings.rows.map((finding) => (
              <FindingRow key={finding.packageCode} finding={finding} />
            ))}
          </tbody>
        </table>
      </div>
    </FormSection>
  );
}
