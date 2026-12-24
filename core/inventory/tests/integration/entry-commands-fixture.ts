import { uuidv7 } from '@loomtiq/db';
import {
  adjustCommand,
  changeStatusCommand,
  generalIssueCommand,
  issueToProductionCommand,
  openingBalanceCommand,
  productionReportCommand,
  putAwayCommand,
  receiveStockCommand,
  returnFromProductionCommand,
  scrapCommand,
  shipCommand,
  transferCommand,
} from '../../index';
import type { InventoryPorts } from '../../application/ports';
import { branchId, qty, runCommand } from './inventory-fixtures';
import { BUSINESS_DATE, lineBody, type StockToEnter } from './old-stock-fixtures';

/** A quantity a person types, and the ports of the branch it is typed at. */
interface EnteredAt {
  readonly quantity: { value: string; unit: string };
  readonly ports: InventoryPorts;
}

/** Every command that takes a typed quantity on its lines, entering the quantity asked. */
export const entryCommands: {
  name: string;
  field: string;
  run: (stock: StockToEnter, entered: EnteredAt) => Promise<unknown>;
}[] = [
  {
    name: 'receipt',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        receiveStockCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              itemId: stock.itemId,
              variantId: null,
              quantity,
              toLocationId: stock.storage,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'opening balance',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        openingBalanceCommand({ branchId: branchId(), ports }),
        lineBody([
          {
            itemId: stock.itemId,
            variantId: null,
            quantity,
            toLocationId: stock.storage,
            status: 'available',
          },
        ]),
      ),
  },
  {
    name: 'put-away',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        putAwayCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity, toLocationId: stock.other }]),
      ),
  },
  {
    name: 'transfer',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        transferCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity, toLocationId: stock.other }]),
      ),
  },
  {
    name: 'issue to production',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        issueToProductionCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity,
              toLocationId: stock.floor,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'return from production',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        returnFromProductionCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity,
              toLocationId: stock.storage,
            },
          ],
          { sourceDocument: null },
        ),
      ),
  },
  {
    name: 'general issue',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        generalIssueCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity }], {
          reasonCode: 'sample',
        }),
      ),
  },
  {
    name: 'scrap',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        scrapCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity }], {
          reasonCode: 'write_off',
        }),
      ),
  },
  {
    name: 'ship',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        shipCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity }], {
          sourceDocument: { type: 'dispatch', id: uuidv7(), code: 'DN-968' },
        }),
      ),
  },
  {
    name: 'positive adjustment',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        adjustCommand({ branchId: branchId(), ports }),
        lineBody([{ stockKeyId: stock.keyId, quantity }], {
          reasonCode: 'count_variance',
        }),
      ),
  },
  {
    name: 'negative adjustment',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        adjustCommand({ branchId: branchId(), ports }),
        lineBody(
          [{ stockKeyId: stock.keyId, quantity: qty(`-${quantity.value}`, quantity.unit) }],
          {
            reasonCode: 'count_variance',
          },
        ),
      ),
  },
  {
    name: 'status change',
    field: 'lines.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(
        changeStatusCommand({ branchId: branchId(), ports }),
        lineBody(
          [
            {
              stockKeyId: stock.keyId,
              quantity,
              toStatus: 'damaged',
              toStatusReason: null,
            },
          ],
          { reasonCode: 'write_off', dispositionId: null },
        ),
      ),
  },
  {
    name: 'production report consumed line',
    field: 'consumed.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(productionReportCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: { type: 'cut_order', id: null, code: 'CO-968' },
        consumed: [{ stockKeyId: stock.keyId, quantity }],
        produced: [],
      }),
  },
  {
    name: 'production report produced line',
    field: 'produced.0.quantity',
    run: (stock, { quantity, ports }) =>
      runCommand(productionReportCommand({ branchId: branchId(), ports }), {
        commandId: uuidv7(),
        businessDate: BUSINESS_DATE,
        sourceDocument: { type: 'cut_order', id: null, code: 'CO-968' },
        consumed: [],
        produced: [
          {
            itemId: stock.itemId,
            variantId: null,
            quantity,
            toLocationId: stock.storage,
            status: 'available',
          },
        ],
      }),
  },
];
