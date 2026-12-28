import type { ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame } from '@loomtiq/ui/shell';
import { OrderForm, type OrderFormProps } from './order-form';
import { mayDraftOrder } from './production-permission';

export interface NewOrderScreenProps extends Omit<OrderFormProps, 'saved' | 'onCancel'> {
  /** Without `production.order.save` and `production.recipe.view` the screen shows no form. */
  grants: readonly ActionGrant[];
  /** Where Cancel leads. */
  listHref: string;
  onNavigate: (href: string) => void;
}

/** Drafts an order from a published recipe version. */
export function NewOrderScreen(props: NewOrderScreenProps) {
  const { grants, listHref, onNavigate, ...form } = props;
  if (!mayDraftOrder(grants)) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <PageFrame
      crumbs={[
        { labelKey: 'nav.production' },
        // No link: it would leave past Cancel, which asks first and stays off while a save is unknown.
        { labelKey: 'production.orders.title' },
        { labelKey: 'production.orderForm.title.new' },
      ]}
      titleKey="production.orderForm.title.new"
    >
      <OrderForm
        {...form}
        saved={null}
        onCancel={() => {
          onNavigate(listHref);
        }}
      />
    </PageFrame>
  );
}
