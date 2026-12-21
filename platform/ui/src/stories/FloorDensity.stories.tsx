import { theme } from 'antd';
import type { Meta, StoryObj } from '@storybook/react-vite';
import { z } from 'zod';
import { ActivityList } from '../components/activity-list';
import { EntityForm } from '../form/entity-form';
import { UiKitProvider } from '../provider/ui-provider';

const schema = z.object({
  code: z.string().min(1, 'Code is required.'),
  title: z.string().min(1, 'Title is required.'),
});

const rows = [
  { key: '1', text: 'Scanned R-0074', actor: 'Ravi', at: '2026-12-16T10:41:00.000Z' },
  { key: '2', text: 'Flagged R-0073 length', actor: 'Ravi', at: '2026-12-16T10:39:00.000Z' },
  { key: '3', text: 'Unloading resumed', at: '2026-12-16T10:12:00.000Z' },
];

/** A form and a list on a floor screen: 48px controls, 18px text, black on white. */
function FloorBody() {
  const { token } = theme.useToken();
  return (
    <div style={{ padding: token.padding, background: token.colorBgContainer }}>
      <EntityForm
        schema={schema}
        defaultValues={{ code: '', title: '' }}
        fields={[
          { name: 'code', labelKey: 'form.field.code', required: true },
          { name: 'title', labelKey: 'form.field.title', required: true },
        ]}
        onSubmit={() => undefined}
        onCancel={() => undefined}
      />
      <ActivityList rows={rows} />
    </div>
  );
}

function FloorScreen() {
  return (
    <UiKitProvider density="floor" colorScheme="light">
      <FloorBody />
    </UiKitProvider>
  );
}

const meta = { title: 'FloorDensity', component: FloorScreen } satisfies Meta<typeof FloorScreen>;
export default meta;
type Story = StoryObj<typeof meta>;

export const FormAndList: Story = {};
