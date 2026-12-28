import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default defineConfig(
  {
    ignores: [
      'dist',
      'node_modules',
      'coverage',
      'playwright-report',
      'test-results',
      'scripts',
      '.github/modernize/.runtime/**',
    ],
  },
  js.configs.recommended,
  {
    files: ['**/*.{ts,tsx}'],
    extends: [...tseslint.configs.strictTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    plugins: {
      'react-hooks': reactHooks,
      'react-refresh': reactRefresh,
    },
    rules: {
      ...reactHooks.configs.recommended.rules,
      'react-refresh/only-export-components': ['warn', { allowConstantExport: true }],
      '@typescript-eslint/no-explicit-any': 'error',
    },
  },
  {
    // BP §14.1, Fig 10: Core has no UI, network, or storage imports.
    files: ['src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: [
                '@/ui/*',
                '@/services/*',
                '@/infra/*',
                '../ui/*',
                '../services/*',
                '../infra/*',
                '../../api/*',
              ],
              message:
                'Core layer (BP §14.1, Fig 10) must not import from UI, services, infra, or api.',
            },
          ],
        },
      ],
    },
  },
  {
    // BP §14.1, Fig 10: UI calls services only; never infra or core directly.
    files: ['src/ui/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/infra/*', '@/core/*', '../infra/*', '../core/*', '../../api/*'],
              message: 'UI layer (BP §14.1, Fig 10) may only call services and shared schemas.',
            },
          ],
        },
      ],
    },
  },
);
