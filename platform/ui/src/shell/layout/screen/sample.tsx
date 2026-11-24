import { Card, Flex, Statistic, Table, Typography, theme } from 'antd';
import { TextField } from '../../../components/fields';
import type { MessageKey } from '../../../i18n/en';
import { useMessages } from '../../../provider/use-ui';
import type { NavGroup } from '../../nav-types';
import type { OpenScreen } from '../tabs-bar';

export type PreviewScreen = 'home' | 'list' | 'form';

/** The navigation the preview draws: My Home first, then purchasing and the other modules. */
export const sampleNavigation: NavGroup[] = [
  {
    key: 'home',
    iconKey: 'home',
    labelKey: 'nav.home',
    links: [{ key: 'my-home', labelKey: 'nav.home' }],
  },
  {
    key: 'purchasing',
    iconKey: 'purchasing',
    labelKey: 'nav.purchasing',
    links: [],
    sections: [
      {
        key: 'master',
        labelKey: 'nav.purchasing.master',
        links: [
          { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
          { key: 'items', labelKey: 'nav.masterData.items' },
        ],
      },
      {
        key: 'transaction',
        labelKey: 'nav.purchasing.transaction',
        links: [
          { key: 'purchase-requisition', labelKey: 'nav.purchasing.requisition' },
          { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
          { key: 'goods-receipt', labelKey: 'nav.purchasing.receipt' },
          { key: 'purchase-invoice', labelKey: 'nav.purchasing.invoice' },
        ],
      },
      {
        key: 'reports',
        labelKey: 'nav.purchasing.reports',
        links: [{ key: 'purchase-register', labelKey: 'nav.purchasing.register' }],
      },
    ],
  },
  {
    key: 'inventory',
    iconKey: 'inventory',
    labelKey: 'nav.inventory',
    links: [{ key: 'stock', labelKey: 'nav.inventory.stock' }],
  },
  {
    key: 'production',
    iconKey: 'production',
    labelKey: 'nav.production',
    links: [{ key: 'production-plans', labelKey: 'nav.production.plans' }],
  },
  {
    key: 'sales',
    iconKey: 'sales',
    labelKey: 'nav.sales',
    links: [{ key: 'sales-orders', labelKey: 'nav.sales.orders' }],
  },
  {
    key: 'finance',
    iconKey: 'finance',
    labelKey: 'nav.finance',
    links: [{ key: 'finance-home', labelKey: 'nav.finance.home' }],
  },
  {
    key: 'assembly',
    iconKey: 'assembly',
    labelKey: 'nav.assembly',
    links: [{ key: 'assembly-home', labelKey: 'nav.assembly' }],
  },
];

/** The screens the preview's tabs bar lists: My Home, then two opened screens, one of them current. */
export const sampleOpenScreens: OpenScreen[] = [
  { key: 'my-home', labelKey: 'nav.home', pinned: true },
  { key: 'suppliers', labelKey: 'nav.masterData.suppliers' },
  { key: 'purchase-orders', labelKey: 'nav.purchasing.orders' },
];

/** The sample screen each preview page stands for, so the shell marks it current. */
export function sampleSelectedKey(screen: PreviewScreen): string {
  return screen === 'home' ? 'my-home' : 'purchase-orders';
}

const figures: { labelKey: MessageKey; value: string }[] = [
  { labelKey: 'shell.layout.sample.home.openOrders', value: '14' },
  { labelKey: 'shell.layout.sample.home.receiptsDue', value: '6' },
  { labelKey: 'shell.layout.sample.home.stockValue', value: 'USD 1,842,500.00' },
  { labelKey: 'shell.layout.sample.home.overdue', value: '3' },
];

const waiting = [
  'PO-2026-0412 · Meridian Supplies',
  'PO-2026-0409 · Harbour Packaging',
  'PO-2026-0407 · Bluewater Chemicals',
];

const recent = [
  'GRN-2026-0233 · Packing film, 12,500.000 kg',
  'GRN-2026-0231 · Adhesive, 4,000.000 kg',
  'GRN-2026-0229 · Labels, 20 boxes',
];

type StatusKey = 'open' | 'approved' | 'received';

const orders: {
  document: string;
  supplier: string;
  date: string;
  amount: string;
  status: StatusKey;
}[] = [
  {
    document: 'PO-2026-0412',
    supplier: 'Meridian Supplies',
    date: '18/11/2026',
    amount: 'USD 482,500.00',
    status: 'open',
  },
  {
    document: 'PO-2026-0411',
    supplier: 'Harbour Packaging',
    date: '18/11/2026',
    amount: 'USD 126,000.00',
    status: 'approved',
  },
  {
    document: 'PO-2026-0409',
    supplier: 'Bluewater Chemicals',
    date: '17/11/2026',
    amount: 'USD 915,750.00',
    status: 'open',
  },
  {
    document: 'PO-2026-0406',
    supplier: 'Meridian Supplies',
    date: '15/11/2026',
    amount: 'USD 340,200.00',
    status: 'received',
  },
  {
    document: 'PO-2026-0402',
    supplier: 'Northgate Tools',
    date: '14/11/2026',
    amount: 'USD 58,900.00',
    status: 'received',
  },
  {
    document: 'PO-2026-0398',
    supplier: 'Harbour Packaging',
    date: '12/11/2026',
    amount: 'USD 207,300.00',
    status: 'approved',
  },
  {
    document: 'PO-2026-0395',
    supplier: 'Bluewater Chemicals',
    date: '11/11/2026',
    amount: 'USD 671,000.00',
    status: 'received',
  },
];

const formFields: { labelKey: MessageKey; value: string }[] = [
  { labelKey: 'shell.layout.sample.field.supplier', value: 'Meridian Supplies' },
  { labelKey: 'shell.layout.sample.field.orderDate', value: '21/11/2026' },
  { labelKey: 'shell.layout.sample.field.deliveryDate', value: '28/11/2026' },
  { labelKey: 'shell.layout.sample.field.warehouse', value: 'Main store 2' },
  { labelKey: 'shell.layout.sample.field.item', value: 'Packing film, grade A' },
  { labelKey: 'shell.layout.sample.field.quantity', value: '12,500.000 kg' },
];

function Title({ children }: { children: string }) {
  return (
    <Typography.Title level={4} style={{ margin: 0 }}>
      {children}
    </Typography.Title>
  );
}

function Home() {
  const t = useMessages();
  const { token } = theme.useToken();
  const lists = [
    { titleKey: 'shell.layout.sample.home.waiting', rows: waiting },
    { titleKey: 'shell.layout.sample.home.recent', rows: recent },
  ] as const;
  return (
    <Flex vertical gap={token.size}>
      <Title>{t('shell.layout.sample.home.title')}</Title>
      <Flex gap={token.size}>
        {figures.map((figure) => (
          <Card key={figure.labelKey} size="small" style={{ flex: 1 }}>
            <Statistic title={t(figure.labelKey)} value={figure.value} />
          </Card>
        ))}
      </Flex>
      <Flex gap={token.size}>
        {lists.map((list) => (
          <Card key={list.titleKey} size="small" title={t(list.titleKey)} style={{ flex: 1 }}>
            <ul style={{ margin: 0, paddingInlineStart: token.sizeLG }}>
              {list.rows.map((row) => (
                <li key={row}>{row}</li>
              ))}
            </ul>
          </Card>
        ))}
      </Flex>
    </Flex>
  );
}

function List() {
  const t = useMessages();
  const { token } = theme.useToken();
  const filters = [
    { labelKey: 'shell.layout.sample.filter.supplier', value: 'Meridian Supplies' },
    { labelKey: 'shell.layout.sample.filter.status', value: t('shell.layout.sample.status.open') },
    { labelKey: 'shell.layout.sample.filter.dateFrom', value: '01/11/2026' },
  ] as const;
  return (
    <Flex vertical gap={token.size}>
      <Title>{t('nav.purchasing.orders')}</Title>
      <Flex gap={token.size}>
        {filters.map((filter) => (
          <div key={filter.labelKey} style={{ flex: 1 }}>
            <TextField
              labelKey={filter.labelKey}
              name={filter.labelKey}
              value={filter.value}
              readOnly
            />
          </div>
        ))}
      </Flex>
      <Table
        size="small"
        pagination={false}
        rowKey="document"
        dataSource={orders}
        columns={[
          { title: t('shell.layout.sample.column.document'), dataIndex: 'document' },
          { title: t('shell.layout.sample.column.supplier'), dataIndex: 'supplier' },
          { title: t('shell.layout.sample.column.date'), dataIndex: 'date' },
          { title: t('shell.layout.sample.column.amount'), dataIndex: 'amount', align: 'end' },
          {
            title: t('shell.layout.sample.column.status'),
            dataIndex: 'status',
            render: (status: StatusKey) => t(`shell.layout.sample.status.${status}`),
          },
        ]}
      />
    </Flex>
  );
}

function PurchaseForm() {
  const t = useMessages();
  const { token } = theme.useToken();
  return (
    <Flex vertical gap={token.size}>
      <Title>{t('shell.layout.sample.form.title')}</Title>
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: '1fr 1fr',
          gap: token.size,
          columnGap: token.sizeLG,
          maxWidth: 720,
        }}
      >
        {formFields.map((field) => (
          <TextField
            key={field.labelKey}
            labelKey={field.labelKey}
            name={field.labelKey}
            value={field.value}
            readOnly
          />
        ))}
      </div>
    </Flex>
  );
}

/** The page the preview shows in the work area: plain kit content, no page chrome or slots. */
export function SamplePage({ screen }: { screen: PreviewScreen }) {
  if (screen === 'home') {
    return <Home />;
  }
  return screen === 'list' ? <List /> : <PurchaseForm />;
}
