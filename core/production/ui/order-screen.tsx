import { useCallback, useState } from 'react';
import type { ProductionOrder } from '@loomtiq/contracts';
import {
  Button,
  FactList,
  formatPlainDate,
  quantityText,
  SectionCard,
  Stack,
  textOrDash,
  type ActionGrant,
} from '@loomtiq/ui/form';
import { AccessDenied, PageFrame, useMessages, type Crumb } from '@loomtiq/ui/shell';
import { itemText } from './item-text';
import { OrderForm, type OrderWriting } from './order-form';
import { OrderPreview } from './order-preview';
import { OrderStatusChip } from './order-status-chip';
import type { ProductionApi } from './production-api';
import { mayDo, mayDraftOrder } from './production-permission';
import { RecordReadState } from './record-read-state';
import { ReleaseOrderDialog } from './release-order-dialog';
import { StatusHistory } from './status-history';
import { useRead } from './use-read';
import { VarianceTable } from './variance-table';
import { OutputTable, PackingUseTable } from './yield-tables';

export interface OrderScreenProps {
  api: ProductionApi;
  /** Without `production.order.view` the screen reads and shows nothing. */
  grants: readonly ActionGrant[];
  /** Without it a draft cannot be changed here: the person may not search the items. */
  writing?: OrderWriting;
  orderId: string;
  /** Where the crumb "Production orders" leads. */
  listHref: string;
  onCrumb: (href: string) => void;
}

function OrderFacts({ order }: { order: ProductionOrder }) {
  const t = useMessages();
  return (
    <SectionCard
      title={itemText(order.item, order.variant)}
      headerEnd={<OrderStatusChip status={order.status} />}
    >
      <FactList
        entries={[
          {
            key: 'quantity',
            label: t('production.orders.column.quantity'),
            value: quantityText(order.quantity),
          },
          {
            key: 'neededBy',
            label: t('production.orders.column.neededBy'),
            value: formatPlainDate(order.neededBy),
          },
          {
            key: 'place',
            label: t('production.order.place'),
            value: order.productionPlace.code,
          },
          {
            key: 'recipeVersion',
            label: t('production.order.recipeVersion'),
            value: t('production.recipe.version', { number: order.recipeVersion.versionNumber }),
          },
          {
            key: 'materialRequest',
            label: t('production.order.materialRequest'),
            value: textOrDash(order.materialRequest?.number),
          },
        ]}
      />
    </SectionCard>
  );
}

interface DraftActionsProps extends Pick<OrderScreenProps, 'api' | 'grants'> {
  order: ProductionOrder;
  /** Absent when the draft cannot be changed here. */
  onEdit?: () => void;
  onChanged: () => void;
}

/** What the person may do with a draft. */
function DraftActions({ api, grants, order, onEdit, onChanged }: DraftActionsProps) {
  const t = useMessages();
  const [isReleasing, setIsReleasing] = useState(false);
  return (
    <div className="lq-page-actions">
      {onEdit !== undefined && mayDraftOrder(grants) ? (
        <Button onClick={onEdit}>{t('production.order.edit')}</Button>
      ) : null}
      {mayDo(grants, 'production.order.approve') ? (
        <Button
          primary
          onClick={() => {
            setIsReleasing(true);
          }}
        >
          {t('production.order.release')}
        </Button>
      ) : null}
      {isReleasing ? (
        <ReleaseOrderDialog
          api={api}
          order={order}
          onChanged={onChanged}
          onClose={() => {
            setIsReleasing(false);
          }}
        />
      ) : null}
    </div>
  );
}

/**
 * The preview of a draft, or what was dispensed and reported since the release. Then the history.
 * An order cancelled as a draft has only its history: nothing will be made from its preview.
 */
function OrderParts({ order }: { order: ProductionOrder }) {
  return (
    <>
      {order.status === 'draft' ? <OrderPreview order={order} /> : null}
      {order.number === null ? null : (
        <>
          <VarianceTable order={order} />
          <OutputTable outputs={order.outputs} />
          {order.packingUse.length === 0 ? null : <PackingUseTable uses={order.packingUse} />}
        </>
      )}
      <StatusHistory history={order.history} />
    </>
  );
}

/** A draft that was cancelled has no number either. */
function titleKeyOf(order: ProductionOrder | null) {
  if (typeof order?.number === 'string') {
    return 'production.order.title';
  }
  return order?.status === 'draft'
    ? 'production.order.title.draft'
    : 'production.order.title.unnumbered';
}

/** `listHref` is absent on a form: its crumb would leave past Cancel, which asks first. */
function crumbsOf(listHref: string | undefined, order: ProductionOrder | null): Crumb[] {
  return [
    { labelKey: 'nav.production' },
    { labelKey: 'production.orders.title', href: listHref },
    typeof order?.number === 'string' ? { label: order.number } : { labelKey: titleKeyOf(order) },
  ];
}

function OrderPage(props: OrderScreenProps) {
  const { api, grants, writing, orderId, listHref, onCrumb } = props;
  const load = useCallback(() => api.order(orderId), [api, orderId]);
  const { state, readAgain } = useRead(load);
  const [isEditing, setIsEditing] = useState(false);
  const order = state.kind === 'ready' ? state.value : null;
  const leaveForm = () => {
    setIsEditing(false);
    // Also after Cancel: a refused save may mean that someone else changed the draft.
    readAgain();
  };
  const isForm = isEditing && writing !== undefined;
  return (
    <PageFrame
      crumbs={crumbsOf(isForm ? undefined : listHref, order)}
      onCrumb={onCrumb}
      titleKey={titleKeyOf(order)}
      titleVars={{ number: order?.number ?? '' }}
    >
      <RecordReadState
        state={state}
        errorKey="production.order.error.load"
        notFoundKey="production.order.notFound"
        onRetry={readAgain}
      />
      {order !== null && isForm ? (
        <OrderForm {...writing} api={api} saved={order} onSaved={leaveForm} onCancel={leaveForm} />
      ) : null}
      {order === null || isForm ? null : (
        <Stack>
          {order.status === 'draft' ? (
            <DraftActions
              api={api}
              grants={grants}
              order={order}
              onEdit={
                writing === undefined
                  ? undefined
                  : () => {
                      setIsEditing(true);
                    }
              }
              onChanged={readAgain}
            />
          ) : null}
          <OrderFacts order={order} />
          <OrderParts order={order} />
        </Stack>
      )}
    </PageFrame>
  );
}

/** One production order: a draft with its preview, or what was dispensed and reported so far. */
export function OrderScreen(props: OrderScreenProps) {
  if (!mayDo(props.grants, 'production.order.view')) {
    return <AccessDenied code="AUTH-005" />;
  }
  return <OrderPage {...props} />;
}
