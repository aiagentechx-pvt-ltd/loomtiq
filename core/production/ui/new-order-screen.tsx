import type { ActionGrant } from '@loomtiq/ui/form';
import { AccessDenied, PageFrame } from '@loomtiq/ui/shell';
import { OrderForm, type OrderFormProps } from './order-form';
import { mayDo } from './production-permission';

export interface NewOrderScreenProps extends Omit<OrderFormProps, 'saved' | 'onCancel'> {
  /** Without `production.order.save` the screen shows no form. */
  grants: readonly ActionGrant[];
  /** Where the crumb "Production orders" and Cancel lead. */
  listHref: string;
  onNavigate: (href: string) => void;
}

/** Drafts an order from a published recipe version. */
export function NewOrderScreen(props: NewOrderScreenProps) {
  const { grants, listHref, onNavigate, ...form } = props;
  if (!mayDo(grants, 'production.order.save')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return (
    <PageFrame
      crumbs={[
        { labelKey: 'nav.production' },
        { labelKey: 'production.orders.title', href: listHref },
        { labelKey: 'production.orderForm.title.new' },
      ]}
      onCrumb={onNavigate}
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
