import { useId } from 'react';
import type { MessageKey } from '../i18n/en';
import { useBranchClock, useMessages } from '../provider/use-ui';
import { Button, Code } from '../components/controls';

export type ScanResultTone = 'ok' | 'warning' | 'problem';

export interface ScanResultLastScan {
  key: string;
  code: string;
  word: string;
  tone: ScanResultTone;
  at: string;
}

export interface ScanResultUndo {
  labelKey?: MessageKey;
  label?: string;
  onUndo: () => void;
}

export interface ScanResultProps {
  tone: ScanResultTone;
  /** Short result word the caller supplies (for example OK or Defect). */
  word: string;
  /** One supporting line. */
  detail: string;
  /** Shown only while the caller passes it. */
  undo?: ScanResultUndo;
  /** Newest first. At most `lastScansMax` rows are drawn. */
  lastScans?: readonly ScanResultLastScan[];
  lastScansMax?: number;
}

function ResultShape({ tone }: { tone: ScanResultTone }) {
  return <span className="lq-scan-result-shape" data-tone={tone} aria-hidden />;
}

function LastScanShape({ tone }: { tone: ScanResultTone }) {
  return <span className="lq-scan-last-shape" data-tone={tone} aria-hidden />;
}

/**
 * The result of a desk scan: a large word, one detail line, optional Undo, a live region and an
 * optional list of recent scans. It never moves focus; the scan field keeps it.
 */
export function ScanResult({
  tone,
  word,
  detail,
  undo,
  lastScans,
  lastScansMax = 5,
}: ScanResultProps) {
  const t = useMessages();
  const headingId = useId();
  const { formatTime } = useBranchClock();
  const liveRole = tone === 'problem' ? 'alert' : 'status';
  const undoLabel = undo?.label ?? (undo?.labelKey ? t(undo.labelKey) : t('scanResult.undo'));

  const history = lastScans?.slice(0, lastScansMax);

  return (
    <div className="lq-scan-result" data-tone={tone}>
      <div className="lq-scan-result-main">
        <div
          className="lq-scan-result-live"
          role={liveRole}
          aria-live={tone === 'problem' ? undefined : 'polite'}
        >
          <ResultShape tone={tone} />
          <div className="lq-scan-result-copy">
            <p className="lq-scan-result-word">{word}</p>
            <p className="lq-scan-result-detail">{detail}</p>
          </div>
        </div>
        {undo ? <Button onClick={undo.onUndo}>{undoLabel}</Button> : null}
      </div>
      {lastScans ? (
        <section className="lq-scan-last-scans" aria-labelledby={headingId}>
          <h3 id={headingId} className="lq-scan-last-heading">
            {t('scanResult.lastScans')}
          </h3>
          <ul className="lq-scan-last-list" role="list">
            {history?.length === 0 ? (
              <li className="lq-scan-last-empty">{t('scanResult.lastScansEmpty')}</li>
            ) : (
              history?.map((row) => (
                <li key={row.key} className="lq-scan-last-item">
                  <span className="lq-scan-last-word">
                    <LastScanShape tone={row.tone} />
                    <span>{row.word}</span>
                  </span>
                  <Code>{row.code}</Code>
                  <time className="lq-scan-last-when" dateTime={row.at}>
                    {formatTime(row.at)}
                  </time>
                </li>
              ))
            )}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
