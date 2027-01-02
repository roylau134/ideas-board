import js from '@eslint/js';
import importX from 'eslint-plugin-import-x';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import globals from 'globals';
import tseslint from 'typescript-eslint';

import { braidPlugin } from './eslint-rules/no-native-html-elements.js';

const arrowFunctionRules = {
  'func-style': ['error', 'expression', { allowArrowFunctions: true }],
  'prefer-arrow-callback': [
    'error',
    { allowNamedFunctions: false, allowUnboundThis: true },
  ],
  'no-restricted-syntax': [
    'error',
    {
      selector: 'FunctionDeclaration',
      message:
        'Use an arrow function (`const name = (...) => { ... }`) instead of a function declaration.',
    },
    {
      selector:
        'FunctionExpression:not(MethodDefinition > FunctionExpression):not(Property[method=true] > FunctionExpression)',
      message:
        'Use an arrow function (`(...) => { ... }`) instead of a function expression.',
    },
  ],
};

export default tseslint.config(
  {
    ignores: [
      '**/dist/',
      '**/node_modules/',
      '**/test-results/',
      '**/playwright-report/',
      '**/.ideas-board-runs/',
    ],
  },
  {
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    files: ['src/**/*.{ts,tsx}', 'e2e/**/*.ts', 'eslint-rules/**/*.{js,ts}'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.browser,
        ...globals.node,
      },
    },
    plugins: {
      'import-x': importX,
    },
    rules: {
      ...arrowFunctionRules,
      'import-x/order': [
        'error',
        {
          'newlines-between': 'always',
          alphabetize: { order: 'asc' },
          groups: [
            'builtin',
            'external',
            'internal',
            'parent',
            'sibling',
            'index',
          ],
          pathGroups: [
            {
              pattern: '*.css',
              group: 'index',
              position: 'after',
              patternOptions: { matchBase: true },
            },
          ],
          pathGroupsExcludedImportTypes: ['builtin', 'object'],
        },
      ],
    },
  },
  {
    files: ['src/app/**/*.{ts,tsx}'],
    plugins: {
      braid: braidPlugin,
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': [
        'warn',
        { allowConstantExport: true },
      ],
    },
  },
  {
    files: ['src/app/**/*.tsx'],
    plugins: {
      braid: braidPlugin,
    },
    rules: {
      'braid/no-native-html-elements': 'error',
    },
  },
  {
    extends: [js.configs.recommended],
    files: ['src/**/*.mjs', 'scripts/**/*.mjs', 'ideas-board.mjs'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...globals.node,
      },
    },
    rules: {
      ...arrowFunctionRules,
    },
  },
);
