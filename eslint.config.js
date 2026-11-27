import js from '@eslint/js';
import globals from 'globals';

export default [
  { ignores: ['node_modules/**', 'docs/**', 'public/vendor/**', 'video/**/frames/**'] },
  js.configs.recommended,
  { files: ['public/**/*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.browser } } },
  { files: ['scripts/**/*.mjs', 'tests/**/*.mjs', 'video/**/*.mjs', '*.js'], languageOptions: { ecmaVersion: 2024, sourceType: 'module', globals: { ...globals.node } } },
  { files: ['scripts/qa-browser.mjs', 'video/*.mjs'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  {
    rules: {
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      eqeqeq: ['error', 'smart'],
      'prefer-const': 'error',
      'no-var': 'error',
      'no-shadow': 'error',
      'no-implicit-coercion': ['error', { allow: ['!!'] }],
      curly: ['error', 'multi-line'],
    },
  },
];
