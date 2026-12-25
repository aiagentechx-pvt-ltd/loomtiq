import { useEffect, useRef, useState } from 'react';
import type { ScanReference } from '@loomtiq/contracts';
import { Button, InlineAlert, ScanField, Stack } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';

export interface HomeScanBoxProps {
  api: Pick<InventoryReadApi, 'scan'>;
  /** Called with the one thing a code names, or the one the person chose. Without it the box is off. */
  onOpenScanned?: (reference: ScanReference) => void;
}

/** What the last code led to when it opened nothing by itself. */
type ScanNotice =
  | { kind: 'unknown' | 'unreadable' | 'failed'; code: string }
  | { kind: 'several'; code: string; references: readonly ScanReference[] };

type ScanOutcome = ScanNotice | { kind: 'open'; reference: ScanReference };

async function lookUp(api: HomeScanBoxProps['api'], code: string): Promise<ScanOutcome> {
  const result = await api.scan(code);
  if (result === null) return { kind: 'unreadable', code };
  const [reference, ...others] = result.references;
  if (reference === undefined) return { kind: 'unknown', code };
  if (others.length > 0) return { kind: 'several', code, references: result.references };
  return { kind: 'open', reference };
}

type Translate = ReturnType<typeof useMessages>;

function choiceName(reference: ScanReference, t: Translate): string {
  switch (reference.kind) {
    case 'variant':
      return t('inventory.home.scan.choice.variant', {
        itemCode: reference.item.code,
        itemName: reference.item.name,
        gtin: reference.gtin,
      });
    case 'lot':
      return t('inventory.home.scan.choice.lot', {
        code: reference.code,
        itemCode: reference.item.code,
      });
    case 'handling_unit':
      return t('inventory.home.scan.choice.handling_unit', { code: reference.code });
    case 'location':
      return t('inventory.home.scan.choice.location', { path: reference.path });
  }
}

function NoticeUnderBox({
  notice,
  onChoose,
}: {
  notice: ScanNotice;
  onChoose: (reference: ScanReference) => void;
}) {
  const t = useMessages();
  const title = t(`inventory.home.scan.${notice.kind}`, { code: notice.code });
  if (notice.kind !== 'several') return <InlineAlert tone="error" title={title} />;
  return (
    <Stack>
      <InlineAlert tone="warning" title={title} />
      {notice.references.map((reference) => (
        <Button key={JSON.stringify(reference)} onClick={() => onChoose(reference)}>
          {choiceName(reference, t)}
        </Button>
      ))}
    </Stack>
  );
}

/** The scan box of the storekeeper home: one match opens at once, several are offered, and no match shows a message under the box. */
export function HomeScanBox({ api, onOpenScanned }: HomeScanBoxProps) {
  const [notice, setNotice] = useState<ScanNotice | null>(null);
  const latestScan = useRef(0);
  // Leaving the page makes a pending lookup stale, so a late answer opens nothing.
  useEffect(
    () => () => {
      latestScan.current += 1;
    },
    [],
  );

  const open = (reference: ScanReference) => {
    setNotice(null);
    onOpenScanned?.(reference);
  };

  // The box stays on while a code is looked up: turning it off would drop the scanner's focus.
  const scan = async (code: string) => {
    latestScan.current += 1;
    const thisScan = latestScan.current;
    setNotice(null);
    const outcome = await lookUp(api, code).catch((): ScanNotice => ({ kind: 'failed', code }));
    if (thisScan !== latestScan.current) return;
    if (outcome.kind === 'open') {
      open(outcome.reference);
      return;
    }
    setNotice(outcome);
  };

  const isOff = onOpenScanned === undefined;
  return (
    <div>
      <ScanField
        labelKey="inventory.home.scan.label"
        hintKey={isOff ? 'inventory.home.scan.reason' : 'inventory.home.scan.hint'}
        disabled={isOff}
        autoFocus={!isOff}
        onScan={(code) => void scan(code)}
      />
      {notice === null ? null : <NoticeUnderBox notice={notice} onChoose={open} />}
    </div>
  );
}
