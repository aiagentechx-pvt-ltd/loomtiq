import type { FindPlaces, OrderWriting } from '@loomtiq/production/ui';
import type { MenuResponse } from '../../session/menu';
import { placeFinder } from '../inventory/place-finder';
import { findItems } from '../item-finder';
import { allows } from '../registry';
import { readAllUnits } from '../unit-lookup';

const findProductionPlaces = placeFinder('production');

/** The first page only: a person narrows a longer list by typing. The server refuses an empty text. */
const findPlaces: FindPlaces = async (search) => {
  const firstPage = undefined;
  const { rows } = await findProductionPlaces(search === '' ? undefined : search, firstPage);
  return rows.map(({ value, label }) => ({ id: value, code: label }));
};

/** An item keeps its quantities under the unit's code, so that is what a form sends. */
const loadUnits: OrderWriting['loadUnits'] = async () => {
  const { rows } = await readAllUnits();
  return rows.map(({ code, name }) => ({ value: code, label: name }));
};

const writing: OrderWriting = { findItems, loadUnits, findPlaces };

/** What a production form offers to choose from. Absent for a person who may not search the items. */
export function writingFor(menu: MenuResponse): OrderWriting | undefined {
  return allows(menu, 'inventory.stock.view') ? writing : undefined;
}
