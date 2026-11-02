import js from '@eslint/js';
import tseslint from 'typescript-eslint';
import globals from 'globals';

// npm run lint. Layout is Prettier's job (npm run format); this only catches likely mistakes.
export default tseslint.config(
  { ignores: ['node_modules/', 'artifacts/', 'playwright-report/', 'test-results/', 'fixtures/', '.ai-output/'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      // Test-result JSON and Playwright internals are untyped; flag `any` without failing the lint.
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': ['warn', { argsIgnorePattern: '^_', varsIgnorePattern: '^_' }]
    }
  },
  {
    // k6 scripts run inside k6, which provides __ENV, __VU and friends.
    files: ['load/**/*.js'],
    languageOptions: { globals: { __ENV: 'readonly', __VU: 'readonly', __ITER: 'readonly' } }
  }
);
