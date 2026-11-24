/**
 * Ant Design's class names and CSS variables stay inside platform/ui and platform/schema
 * (technical plan D21), so the component library can be replaced there alone. The ESLint config
 * turns this rule off for those folders.
 */

/** An antd class such as `ant-select` or `.ant-btn`, not `tenant-id` or `sk-ant-key`. */
export const ANTD_CLASS = /(?<![\w-])\.?ant-[a-z]/;

/** An antd CSS variable such as `--ant-color-text`. */
export const ANTD_VARIABLE = /--ant-[a-z]/;

export function antdStylingIn(text) {
  return ANTD_CLASS.test(text) || ANTD_VARIABLE.test(text);
}

/** @type {import('eslint').Rule.RuleModule} */
const rule = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow Ant Design class names and CSS variables outside platform/ui and platform/schema.',
    },
    schema: [],
    messages: {
      antdStyling:
        'Do not use Ant Design class names or --ant-* variables here. Use a @loomtiq/ui component, an lq- class, or an accessible query.',
    },
  },
  create(context) {
    function check(node, text) {
      if (typeof text === 'string' && antdStylingIn(text)) {
        context.report({ node, messageId: 'antdStyling' });
      }
    }
    return {
      Literal(node) {
        check(node, node.value);
      },
      TemplateElement(node) {
        check(node, node.value.cooked ?? node.value.raw);
      },
    };
  },
};

export default rule;
