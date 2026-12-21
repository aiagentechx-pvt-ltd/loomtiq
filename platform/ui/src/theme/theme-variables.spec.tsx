import { useEffect, type ReactNode } from 'react';
import {
  Alert,
  Badge,
  Breadcrumb,
  Button,
  Checkbox,
  ConfigProvider,
  DatePicker,
  Drawer,
  Dropdown,
  Form,
  Input,
  InputNumber,
  Layout,
  Menu,
  Modal,
  Pagination,
  Popover,
  Progress,
  Radio,
  Segmented,
  Select,
  Steps,
  Switch,
  Table,
  Tabs,
  Tooltip,
  message,
  type ThemeConfig,
} from 'antd';
import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { chromeColourIds, type ColorScheme, type Density } from './palette';
import { buildChromeTheme, buildTheme } from './themes';

/**
 * antd removes a component token whose value equals the global token (`===`), yet the
 * component's style may still read that token as a CSS variable. The variable is then never
 * defined and the property falls back to its initial value: an Alert with `borderRadius: 8`
 * next to a global 8 drew square corners. This renders every component a theme customises
 * and fails on any variable antd reads but never defines.
 */

function MessageSample() {
  const [api, holder] = message.useMessage();
  useEffect(() => {
    void api.info('Saved');
  }, [api]);
  return holder;
}

/** One instance of each component a theme may customise; popups are rendered open. */
const SAMPLES: Record<string, () => ReactNode> = {
  Alert: () => <Alert type="warning" showIcon title="Title" description="Body" />,
  Badge: () => <Badge count={3} />,
  Breadcrumb: () => <Breadcrumb items={[{ title: 'Home' }, { title: 'Users' }]} />,
  Button: () => <Button type="primary">Save</Button>,
  Checkbox: () => <Checkbox>Pick</Checkbox>,
  DatePicker: () => <DatePicker open getPopupContainer={(node) => node.parentElement ?? node} />,
  Drawer: () => <Drawer open title="Drawer" getContainer={false} />,
  Dropdown: () => (
    <Dropdown open menu={{ items: [{ key: 'a', label: 'One' }] }}>
      <span>Menu</span>
    </Dropdown>
  ),
  Form: () => (
    <Form layout="vertical">
      <Form.Item label="Name">
        <Input />
      </Form.Item>
    </Form>
  ),
  Input: () => <Input />,
  InputNumber: () => <InputNumber />,
  Layout: () => (
    <Layout>
      <Layout.Header />
      <Layout.Sider />
      <Layout.Content />
      <Layout.Footer />
    </Layout>
  ),
  Menu: () => <Menu items={[{ key: 'a', label: 'One' }]} selectedKeys={['a']} />,
  Message: () => <MessageSample />,
  Modal: () => <Modal open title="Modal" getContainer={false} />,
  Pagination: () => <Pagination total={50} />,
  Popover: () => (
    <Popover open content="Body">
      <span>Pop</span>
    </Popover>
  ),
  Progress: () => <Progress percent={40} />,
  Radio: () => <Radio>Pick</Radio>,
  Segmented: () => <Segmented options={['Table', 'Cards']} />,
  Select: () => <Select open options={[{ value: 'a', label: 'One' }]} />,
  Steps: () => <Steps items={[{ title: 'One' }, { title: 'Two' }]} />,
  Switch: () => <Switch />,
  Table: () => <Table columns={[{ title: 'Name', dataIndex: 'name' }]} dataSource={[]} />,
  Tabs: () => <Tabs items={[{ key: 'a', label: 'One' }]} />,
  Tooltip: () => (
    <Tooltip open title="Tip">
      <span>Tip</span>
    </Tooltip>
  ),
};

/** Variables antd leaves undefined on purpose. */
const UNDEFINED_BY_DESIGN = new Set([
  // Steps' descriptionMaxWidth defaults to undefined: no maximum width.
  '--lq-steps-description-max-width',
]);

const NAMED_VAR = /var\((--lq-[a-z0-9-]+)\)/g;
const DEFINED_VAR = /(--lq-[a-z0-9-]+)\s*:/g;
const RULE = /([^{}]+)\{([^{}]*)\}/g;

/**
 * Variables antd's styles read without a fallback and that this theme never defines. Every
 * sample is drawn under every theme, so each theme defines the variables of every component;
 * antd scopes a theme's definitions under the class named by its `cssVar.key`.
 */
function undefinedVariables(config: ThemeConfig): string[] {
  const cssVar = config.cssVar;
  const key = typeof cssVar === 'object' ? cssVar.key : undefined;
  if (!key) {
    throw new Error('A theme needs a cssVar key.');
  }
  render(
    <ConfigProvider theme={config}>
      {Object.entries(SAMPLES).map(([name, Sample]) => (
        <Sample key={name} />
      ))}
    </ConfigProvider>,
  );
  const css = [...document.querySelectorAll('style')].map((tag) => tag.textContent).join('\n');
  const used = new Set<string>();
  const defined = new Set<string>();
  for (const [, selector = '', body = ''] of css.matchAll(RULE)) {
    for (const [, name = ''] of body.matchAll(NAMED_VAR)) {
      used.add(name);
    }
    if (selector.includes(`.${key}`)) {
      for (const [, name = ''] of body.matchAll(DEFINED_VAR)) {
        defined.add(name);
      }
    }
  }
  return [...used].filter((name) => !defined.has(name) && !UNDEFINED_BY_DESIGN.has(name)).sort();
}

const schemes: readonly ColorScheme[] = ['light', 'dark'];
const densities: readonly Density[] = ['compact', 'comfortable', 'spacious', 'floor'];

describe('theme CSS variables', () => {
  afterEach(cleanup);

  it('has a sample for every component a theme customises', () => {
    const named = new Set<string>();
    for (const scheme of schemes) {
      for (const density of densities) {
        Object.keys(buildTheme(scheme, density).components ?? {}).forEach((name) => named.add(name));
        for (const colour of chromeColourIds) {
          const chrome = buildChromeTheme(scheme, density, { colour });
          Object.keys(chrome.components ?? {}).forEach((name) => named.add(name));
        }
      }
    }
    expect([...named].filter((name) => !(name in SAMPLES))).toEqual([]);
  });

  for (const scheme of schemes) {
    for (const density of densities) {
      it(
        `defines every variable the page theme reads (${scheme}, ${density})`,
        () => {
          expect(undefinedVariables(buildTheme(scheme, density))).toEqual([]);
        },
        30_000,
      );

      it(
        `defines every variable each chrome theme reads (${scheme}, ${density})`,
        () => {
          const missing = chromeColourIds.flatMap((colour) =>
            undefinedVariables(buildChromeTheme(scheme, density, { colour })).map(
              (name) => `${colour}: ${name}`,
            ),
          );
          expect(missing).toEqual([]);
        },
        60_000,
      );
    }
  }
});
