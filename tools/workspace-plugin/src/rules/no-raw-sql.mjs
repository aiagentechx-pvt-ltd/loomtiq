/**
 * Raw SQL is banned outside reviewed escape hatches.
 * A reviewed hatch is a file named `*.sql-escape.ts`.
 */

const SQL_WORD = /\b(select|insert|update|delete|with|alter|create|drop|truncate)\b/i;

const QUERY_METHODS = new Set([
  'query',
  'raw',
  'queryRaw',
  'queryRawUnsafe',
  '$queryRaw',
  '$queryRawUnsafe',
  '$executeRaw',
  '$executeRawUnsafe',
  'executeRaw',
  'executeRawUnsafe',
]);

function isSqlText(value) {
  return typeof value === 'string' && SQL_WORD.test(value);
}

function isEscapeHatch(filename) {
  return filename.endsWith('.sql-escape.ts') || filename.endsWith('.sql-escape.tsx');
}

function templateText(node) {
  return node.quasis.map((part) => part.value.cooked ?? part.value.raw).join(' ');
}

function isSqlTag(tag) {
  if (tag.type === 'Identifier') {
    return tag.name === 'sql';
  }
  if (tag.type === 'MemberExpression' && !tag.computed && tag.property.type === 'Identifier') {
    return tag.property.name === 'raw' || tag.property.name === 'sql';
  }
  return false;
}

function isQueryCall(node) {
  const callee = node.callee;
  if (
    callee.type !== 'MemberExpression' ||
    callee.computed ||
    callee.property.type !== 'Identifier'
  ) {
    return false;
  }
  if (!QUERY_METHODS.has(callee.property.name)) {
    return false;
  }
  const first = node.arguments[0];
  if (!first) {
    return false;
  }
  if (first.type === 'Literal') {
    return isSqlText(first.value);
  }
  if (first.type === 'TemplateLiteral') {
    return isSqlText(templateText(first));
  }
  return false;
}

const rule = {
  meta: {
    type: 'problem',
    docs: {
      description: 'Disallow raw SQL outside reviewed *.sql-escape.ts files',
    },
    schema: [],
    messages: {
      rawSql:
        'Raw SQL is not allowed outside a reviewed *.sql-escape.ts file. Use the query builder or ORM.',
    },
  },
  create(context) {
    const filename = context.filename ?? context.getFilename?.() ?? '';
    if (isEscapeHatch(filename)) {
      return {};
    }
    return {
      TaggedTemplateExpression(node) {
        if (isSqlTag(node.tag) && isSqlText(templateText(node.quasi))) {
          context.report({ node, messageId: 'rawSql' });
        }
      },
      CallExpression(node) {
        if (isQueryCall(node)) {
          context.report({ node, messageId: 'rawSql' });
        }
      },
    };
  },
};

export default rule;
