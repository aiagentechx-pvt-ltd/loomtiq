import { inventoryEventNames } from '@loomtiq/contracts';
import { routeEvent } from '../domain/routing';

const { stockMoved, statusChanged } = inventoryEventNames;

describe('event routing', () => {
  it.each([
    ['receipt', 'goods_receipt'],
    ['transfer', 'transfer'],
    ['adjustment', 'adjustment'],
    ['issue_production', 'production_issue'],
    ['reversal', 'follow_original'],
  ])('#492 TC1 routes a stock move of type %s to %s', (movementType, route) => {
    expect(routeEvent({ eventName: stockMoved, movementType })).toBe(route);
  });

  it.each([
    'status_change',
    'put_away',
    'return_production',
    'issue_general',
    'ship',
    'scrap',
    'production',
    'opening_balance',
    'pack',
    'unpack',
  ])('#492 TC1 does not send a stock move of type %s', (movementType) => {
    expect(routeEvent({ eventName: stockMoved, movementType })).toBe('not_sent');
  });

  it.each(['status_change', 'reversal'])(
    '#492 TC1 routes a status change event of a %s to the status change flow',
    (movementType) => {
      expect(routeEvent({ eventName: statusChanged, movementType })).toBe('status_change');
    },
  );

  it('#492 TC1 has no route for a movement type it does not know', () => {
    expect(routeEvent({ eventName: stockMoved, movementType: 'recount' })).toBe('not_routed');
  });

  it('#492 TC1 has no route for an event it does not know', () => {
    expect(routeEvent({ eventName: 'inventory.stock_counted.v1', movementType: 'receipt' })).toBe(
      'not_routed',
    );
  });
});
