import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  // .firefox-debug* holds throwaway Firefox profiles from the debugger (.vscode/launch.json,
  // tmpDir). Their prefs.js is not our code and lints as a wall of no-undef. session/ is skill
  // working notes. Keep both in sync with .gitignore and .prettierignore.
  { ignores: ['dist', 'node_modules', 'coverage', '.firefox-debug*', 'session'] },

  // Base + recommended rules
  js.configs.recommended,
  ...tseslint.configs.recommended,

  // Type-aware rules — slower, but catch real bugs in async stores. Worth it.
  {
    files: ['src/**/*.{ts,tsx}', 'e2e/**/*.ts'],
    languageOptions: {
      ecmaVersion: 2022,
      globals: globals.browser,
      parserOptions: {
        project: ['./tsconfig.app.json'],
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

      // Async hygiene. These three catch the bug class that "fire and forget" introduces by
      // accident. Mark intentional fire-and-forget with `void someAsync()` to satisfy the rule.
      '@typescript-eslint/no-floating-promises': 'error',
      '@typescript-eslint/no-misused-promises': [
        'error',
        { checksVoidReturn: { attributes: false, arguments: false } },
      ],
      '@typescript-eslint/await-thenable': 'error',

      '@typescript-eslint/no-unused-vars': [
        'error',
        { argsIgnorePattern: '^_', varsIgnorePattern: '^_' },
      ],

      // INVARIANTS.md rule 1 (no upward imports) machine-checked.
      'no-restricted-imports': [
        'error',
        {
          patterns: [
            {
              group: ['@/views/*', '../views/*', '../../views/*'],
              message:
                'Knowledge flows one way (INVARIANTS.md rule 1). services/ and infrastructure/ may not import from views/.',
            },
          ],
        },
      ],
    },
  },

  // Override: views may import from views; the composition root (src/app/) wires the whole
  // graph. Both are exempt from the import-direction rule.
  {
    files: ['src/views/**/*.{ts,tsx}', 'src/app/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': 'off',
    },
  },

  // Tests are allowed floating-promise-ish patterns less strictly; keep no-floating-promises
  // strict everywhere, but loosen unused-vars naming.
  {
    files: ['src/**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
    },
  },

  // Playwright fixtures name their callback `use`, which trips the React hooks rule. The
  // async-hygiene rules stay on: a dropped `await expect.poll(...)` asserts nothing.
  {
    files: ['e2e/**/*.ts'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
    },
  },

  // Config files: no type-aware parsing needed.
  {
    files: ['*.config.{js,ts}'],
    languageOptions: {
      parserOptions: { project: null },
    },
  },
);
