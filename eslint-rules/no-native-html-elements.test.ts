import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { Linter } from 'eslint';
import tseslint from 'typescript-eslint';

import { braidPlugin } from './no-native-html-elements.js';

const lintJsx = (code: string) => {
  const linter = new Linter();
  return linter.verify(
    code,
    [
      {
        files: ['**/*.tsx'],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: {
            ecmaFeatures: { jsx: true },
          },
        },
        plugins: {
          braid: braidPlugin,
        },
        rules: {
          'braid/no-native-html-elements': 'error',
        },
      },
    ],
    'Component.tsx',
  );
};

describe('braid/no-native-html-elements', () => {
  it('allows Braid components, custom React components, member expressions, fragments, and polymorphic Box', () => {
    const messages = lintJsx(`
      export function Example() {
        return (
          <>
            <Box component="main">
              <Stack space="small">
                <Text>
                  Hello <Strong>world</Strong>
                </Text>
                <Box component="button" type="button">
                  Click
                </Box>
                <Icons.Check />
                <CustomCard />
              </Stack>
            </Box>
          </>
        );
      }
    `);

    assert.deepEqual(messages, []);
  });

  it('reports native HTML elements with actionable message', () => {
    const messages = lintJsx(`
      export function Bad() {
        return (
          <div>
            <span>Hello</span>
            <button type="button">Click</button>
            <a href="https://example.com">Link</a>
            <input type="text" />
            <select>
              <option value="1">One</option>
            </select>
            <table>
              <tbody>
                <tr>
                  <td>Cell</td>
                </tr>
              </tbody>
            </table>
            <svg />
          </div>
        );
      }
    `);

    const tags = messages.map((m) => m.message);
    assert.equal(messages.length, 12);
    assert.ok(tags[0].includes('<div>'));
    assert.ok(tags[0].includes('<Box component="div">'));
    assert.ok(tags.some((m) => m.includes('<span>')));
    assert.ok(tags.some((m) => m.includes('<button>')));
    assert.ok(tags.some((m) => m.includes('<a>')));
    assert.ok(tags.some((m) => m.includes('<input>')));
    assert.ok(tags.some((m) => m.includes('<select>')));
    assert.ok(tags.some((m) => m.includes('<option>')));
    assert.ok(tags.some((m) => m.includes('<table>')));
    assert.ok(tags.some((m) => m.includes('<svg>')));
  });
});
