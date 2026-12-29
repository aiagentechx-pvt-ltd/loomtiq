import { useState } from 'react';
import {
  inventoryReadLimits,
  type ScanReference,
  type StockLine,
} from '@loomtiq/contracts';
import { Button, Stack, TextField } from '@loomtiq/ui/form';
import { useMessages } from '@loomtiq/ui/shell';
import type { InventoryReadApi } from './inventory-read-api';
import { lineTitle } from './line-title';

export interface FindStockFieldProps {
  api: InventoryReadApi;
  /** Keeps only the lines this action can use. */
  keepLine?: (line: StockLine) => boolean;
  onChoose: (line: StockLine) => void;
}

function searchOf(reference: ScanReference): string {
  if (reference.kind === 'location') return reference.path;
  if (reference.kind === 'variant') return reference.item.code;
  return reference.code;
}

async function linesNamed(api: InventoryReadApi, text: string): Promise<StockLine[]> {
  const page = await api.stock({
    search: text,
    pageSize: inventoryReadLimits.pageSizeDefault,
  });
  if (page.rows.length > 0) return [...page.rows];
  const scanned = await api.scan(text);
  const first = scanned?.references[0];
  if (first === undefined) return [];
  const again = await api.stock({
    search: searchOf(first),
    pageSize: inventoryReadLimits.pageSizeDefault,
  });
  return [...again.rows];
}

/** Finds a stock line by a typed or scanned code, then lets the person choose one. */
export function FindStockField({ api, keepLine, onChoose }: FindStockFieldProps) {
  const t = useMessages();
  const [text, setText] = useState('');
  const [lines, setLines] = useState<readonly StockLine[]>([]);
  const [failed, setFailed] = useState(false);

  async function find() {
    const typed = text.trim();
    if (typed === '') return;
    setFailed(false);
    try {
      const found = await linesNamed(api, typed);
      setLines(keepLine === undefined ? found : found.filter(keepLine));
    } catch {
      setLines([]);
      setFailed(true);
    }
  }

  return (
    <Stack gap="small">
      <TextField
        labelKey="inventory.movementList.findStock"
        name="find-stock"
        value={text}
        onChange={(next) => setText(next ?? '')}
      />
      <Button onClick={() => void find()}>{t('inventory.movementList.find')}</Button>
      {failed ? <p>{t('inventory.movementList.findFailed')}</p> : null}
      {lines.map((line) => (
        <Button key={line.stockKeyId} onClick={() => onChoose(line)}>
          {lineTitle(line)}
        </Button>
      ))}
    </Stack>
  );
}
