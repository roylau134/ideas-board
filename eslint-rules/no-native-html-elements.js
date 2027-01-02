/** @type {import('eslint').Rule.RuleModule} */
export const noNativeHtmlElements = {
  meta: {
    type: 'problem',
    docs: {
      description:
        'Disallow native HTML JSX elements in favor of Braid Design System primitives',
    },
    schema: [],
    messages: {
      noNativeHtml:
        'Avoid native HTML element <{{tag}}>. Use a Braid Design System component (e.g. Box, Stack, Inline, Text, Strong, Button, TextLink, Divider) or <Box component="{{tag}}"> instead.',
    },
  },
  create(context) {
    return {
      JSXOpeningElement(node) {
        if (
          node.name.type === 'JSXIdentifier' &&
          /^[a-z]/.test(node.name.name)
        ) {
          context.report({
            node: node.name,
            messageId: 'noNativeHtml',
            data: { tag: node.name.name },
          });
        }
      },
    };
  },
};

export const braidPlugin = {
  rules: {
    'no-native-html-elements': noNativeHtmlElements,
  },
};
