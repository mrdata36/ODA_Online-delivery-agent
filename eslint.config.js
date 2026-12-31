import js from '@eslint/js';
import ts from 'typescript-eslint';

export default ts.config(
  { ignores: ['**/dist/**', '**/coverage/**', '**/node_modules/**', '.figma/**', '**/uploads/**'] },
  js.configs.recommended,
  ts.configs.recommended,
  {
    // CommonJS config files (postcss) run in Node and use `module`/`require`.
    files: ['**/*.cjs'],
    languageOptions: {
      sourceType: 'commonjs',
      globals: { module: 'writable', require: 'readonly', __dirname: 'readonly', process: 'readonly' },
    },
    rules: { '@typescript-eslint/no-require-imports': 'off' },
  },
);
