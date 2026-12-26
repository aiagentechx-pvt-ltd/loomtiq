import { useEffect, useState } from 'react';
import { productionOrderPageSchema, productionOrderPaths } from '@loomtiq/contracts';
import { FieldButton } from '@loomtiq/mobile-ui';
import { useFieldApi } from '../api/field-api-context';
import type { AppRoute } from '../navigation/routes';

/** One row is enough: the answer only tells whether the person may see production orders. */
const FIRST_ORDER_PATH = `${productionOrderPaths.list}?pageSize=1`;

/**
 * The screens that only some clients have. The home's mockup has no place for them, so its menu
 * offers them. The server refuses the read when the plan lacks production or the person lacks the
 * right, and it is made only when the menu is opened.
 */
export function GrantedScreens({ open }: { open: (route: AppRoute) => void }) {
  const api = useFieldApi();
  const [seesOrders, setSeesOrders] = useState(false);
  useEffect(() => {
    let current = true;
    api.read(FIRST_ORDER_PATH, productionOrderPageSchema).then(
      () => {
        if (current) setSeesOrders(true);
      },
      // Refused, or not reached: nothing is offered. The connection strip already reports a failed call.
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [api]);
  return seesOrders ? (
    <>
      <FieldButton
        labelKey="production.dispense.title"
        onPress={() => open({ name: 'dispense' })}
      />
      <FieldButton labelKey="production.pack.title" onPress={() => open({ name: 'packOutput' })} />
    </>
  ) : null;
}
