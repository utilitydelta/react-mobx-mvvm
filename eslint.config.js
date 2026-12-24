import js from '@eslint/js';
import globals from 'globals';
import reactHooks from 'eslint-plugin-react-hooks';
import reactRefresh from 'eslint-plugin-react-refresh';
import tseslint from 'typescript-eslint';

// The INVARIANTS that a machine can check, checked. Each ban names its rule so the error message
// is the lesson. Prose still carries what lint cannot see, such as
// rule 8's inject-vs-bus judgement.
//
// Flat-config trap: a later block that sets no-restricted-imports REPLACES the rule for its files,
// it does not merge. So every layer block spreads BASE_RESTRICTED_IMPORTS back in. Set the rule
// to 'off' in an override and the MobX bans silently vanish there.
const REACT_HOOKS = [
  'use',
  'useState',
  'useReducer',
  'useEffect',
  'useLayoutEffect',
  'useInsertionEffect',
  'useContext',
  'useCallback',
  'useMemo',
  'useRef',
  'useImperativeHandle',
  'useSyncExternalStore',
  'useTransition',
  'useDeferredValue',
  'useId',
  'useOptimistic',
  'useActionState',
  'useDebugValue',
];
const HOOKS_MESSAGE =
  'No React hooks, anywhere (INVARIANTS rule 6). State, drafts and effects live on a store; focus is an autoFocus attribute or a Dom* service; observer() is the re-render boundary.';

const NO_HOOKS = { name: 'react', importNames: REACT_HOOKS, message: HOOKS_MESSAGE };

// Catches React.useState(...) and friends, which the import ban cannot see.
const NO_HOOK_MEMBERS = REACT_HOOKS.map((property) => ({
  object: 'React',
  property,
  message: HOOKS_MESSAGE,
}));

const BASE_RESTRICTED_IMPORTS = {
  paths: [
    NO_HOOKS,
    {
      name: 'mobx',
      importNames: [
        'runInAction',
        'reaction',
        'autorun',
        'when',
        'flow',
        'transaction',
        'untracked',
        'spy',
        'observable',
        'action',
        'computed',
        'makeObservable',
      ],
      message:
        'MobX minimum surface (INVARIANTS rule 3): makeAutoObservable + observer + getters. A callback that fires later calls an action method instead of runInAction (rule 14).',
    },
    {
      name: 'mobx-react',
      message: 'Use mobx-react-lite (INVARIANTS rule 3).',
    },
    { name: 'mobx-utils', message: 'Banned (INVARIANTS rule 3).' },
    { name: 'mobx-state-tree', message: 'Banned (INVARIANTS rule 3).' },
  ],
  patterns: [],
};

const NO_REGISTRATION = {
  name: '@/infrastructure/container',
  importNames: ['registerSingleton', 'registerTransient', 'reset', 'resolve'],
  message:
    'Only src/app/ registers and resolves (INVARIANTS rules 11, 13). Stores take constructor parameters; views call useResolve.',
};

const NO_UPWARD_IMPORTS = {
  group: ['@/views/*', '**/views/*', '@/app/*', '**/app/*'],
  message:
    'Knowledge flows one way (INVARIANTS rule 1). services/ and infrastructure/ may not import from views/ or app/.',
};

const BARE_ERROR = {
  selector: "ThrowStatement > NewExpression[callee.name='Error']",
  message: 'Throw a tagged DomainError subclass, not a bare Error (INVARIANTS rule 17).',
};

const STORE_SHAPE = [
  {
    selector: 'ClassDeclaration[superClass]',
    message: 'Stores are flat, no inheritance. Inject a service instead (INVARIANTS rule 4).',
  },
  {
    selector:
      "PropertyDefinition:not([accessibility='private']):not([readonly=true]):not([value.type='ArrowFunctionExpression'])",
    message: 'Private field, public getter, a method to change it (INVARIANTS rule 2).',
  },
  {
    selector: "MethodDefinition[kind='set']",
    message: 'No setters: change state in a named method (INVARIANTS rule 2).',
  },
  {
    selector:
      "MethodDefinition[kind='get'] :matches(AssignmentExpression[left.object.type='ThisExpression'], UpdateExpression[argument.object.type='ThisExpression'])",
    message: 'A getter only derives. Writing state here runs on every read.',
  },
  {
    selector:
      "ClassDeclaration:has(PropertyDefinition[key.name=/^_/]):not(:has(CallExpression[callee.name='makeAutoObservable']))",
    message: 'State without makeAutoObservable(this) never updates a view (INVARIANTS rule 3).',
  },
  {
    selector:
      ":matches(ForOfStatement, ForStatement, WhileStatement) AssignmentExpression[left.object.type='ThisExpression'] > ArrayExpression > SpreadElement",
    message: 'Copies the array on every pass. Build a local array, then assign it once.',
  },
];

const VIEW_SHAPE = [
  {
    selector:
      ":matches(FunctionDeclaration, FunctionExpression, ArrowFunctionExpression):matches([params.0.type='ObjectPattern']:has(ObjectPattern > TSTypeAnnotation TSTypeReference[typeName.name=/Store$/]), :has(CallExpression[callee.name='useResolve'][arguments.0.name=/Store$/])):not(CallExpression[callee.name='observer'] > *)",
    message: 'Wrap a component that reads a store in observer(), or it shows stale state.',
  },
  {
    selector:
      'CallExpression[callee.property.name=/^(filter|sort|toSorted|reduce|find|findIndex|some|every|flatMap)$/]',
    message: 'Derive it in a store getter: cached and testable (INVARIANTS rule 18).',
  },
];

// Platform APIs go through an injected service (INVARIANTS rules 6, 12).
const PLATFORM_GLOBALS = [
  'window',
  'document',
  'localStorage',
  'sessionStorage',
  'indexedDB',
  'navigator',
  'location',
  'history',
  'fetch',
  'matchMedia',
  'prompt',
  'alert',
  'confirm',
].map((name) => ({
  name,
  message: `Wrap ${name} in a Dom* / I<Capability> service and inject it (INVARIANTS rules 6, 12).`,
}));

export default tseslint.config(
  // .firefox-debug* holds throwaway Firefox profiles from the debugger (.vscode/launch.json,
  // tmpDir). Their prefs.js is not our code and lints as a wall of no-undef. session/ is skill
  // working notes. Keep both in sync with .gitignore and .prettierignore.
  {
    ignores: [
      'dist',
      'node_modules',
      'coverage',
      '.firefox-debug*',
      'session',
      '.stryker-tmp',
      'reports',
    ],
  },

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

      'no-restricted-imports': ['error', BASE_RESTRICTED_IMPORTS],
      'no-restricted-properties': ['error', ...NO_HOOK_MEMBERS],

      // INVARIANTS rule 16. Logger.ts is the one place that prints.
      'no-console': 'error',

      // INVARIANTS rule 17. Tests and infrastructure/ (which stays free of the domain) are exempt.
      'no-restricted-syntax': ['error', BARE_ERROR],
    },
  },

  // Rule 1, scoped positively to the layers that must not look up.
  {
    files: ['src/services/**/*.{ts,tsx}', 'src/infrastructure/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [...BASE_RESTRICTED_IMPORTS.paths, NO_REGISTRATION],
          patterns: [NO_UPWARD_IMPORTS],
        },
      ],
    },
  },

  // Views and stores: no container calls, no raw platform APIs. (Hooks are banned everywhere.)
  {
    files: ['src/views/**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        { paths: [...BASE_RESTRICTED_IMPORTS.paths, NO_REGISTRATION] },
      ],
      'no-restricted-globals': ['error', ...PLATFORM_GLOBALS],
      'no-restricted-properties': [
        'error',
        ...NO_HOOK_MEMBERS,
        { object: 'Date', property: 'now', message: 'Inject IClock (INVARIANTS rule 6).' },
        { object: 'Math', property: 'random', message: 'Inject a seeded service (rule 6).' },
        { object: 'crypto', property: 'randomUUID', message: 'Inject IIdGen (INVARIANTS rule 6).' },
      ],
    },
  },

  // Rule 19 sizes warn: the next change to that file pays (when-to-refactor skill).
  {
    files: ['src/views/**/*Store.ts'],
    rules: {
      'no-restricted-syntax': ['error', BARE_ERROR, ...STORE_SHAPE],
      'max-lines': ['warn', 300],
    },
  },
  {
    files: ['src/views/**/*View.tsx'],
    rules: {
      'no-restricted-syntax': ['error', BARE_ERROR, ...VIEW_SHAPE],
      'max-lines': ['warn', 80],
    },
  },

  {
    files: ['src/services/Logger.ts'],
    rules: { 'no-console': 'off' },
  },

  {
    files: ['src/infrastructure/**/*.ts'],
    rules: { 'no-restricted-syntax': 'off' },
  },

  // Tests keep no-floating-promises strict but loosen unused-vars naming. They may throw bare
  // errors from fakes, spy on console, and drive jsdom globals; the layer bans target app code.
  {
    files: ['src/**/*.test.{ts,tsx}'],
    rules: {
      '@typescript-eslint/no-unused-vars': 'off',
      'no-restricted-syntax': 'off',
      'no-restricted-globals': 'off',
      'no-restricted-properties': 'off',
      'no-console': 'off',
    },
  },

  // Playwright fixtures name their callback `use`, which trips the React hooks rule. The
  // async-hygiene rules stay on: a dropped `await expect.poll(...)` asserts nothing.
  {
    files: ['e2e/**/*.ts'],
    rules: {
      'react-hooks/rules-of-hooks': 'off',
      // e2e prints the telemetry dump on a red run by design, and runs outside the app's layers.
      'no-console': 'off',
      'no-restricted-syntax': 'off',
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
