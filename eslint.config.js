import js from '@eslint/js'
import babelParser from '@babel/eslint-parser'
import reactHooks from 'eslint-plugin-react-hooks'
import globals from 'globals'

// The project compiles with TypeScript 7 (tsc --noEmit in `npm run check`).
// typescript-eslint does not support TS 7 yet, so ESLint parses TS/TSX with
// Babel and enforces JS + React hooks rules; type checking stays with tsc.
const base = {
  ecmaVersion: 2022,
  sourceType: 'module',
  globals: { ...globals.browser, ...globals.node }
}

const rules = {
  ...js.configs.recommended.rules,
  'react-hooks/rules-of-hooks': 'error',
  'react-hooks/exhaustive-deps': 'warn',
  'no-unused-vars': 'off',
  'no-undef': 'off',
  'no-empty': ['error', { allowEmptyCatch: true }]
}

export default [
  {
    ignores: [
      'dist/**',
      'dist-*/**',
      'node_modules/**',
      'playwright-report/**',
      'test-results/**',
      'build.noindex/**'
    ]
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      ...base,
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ['@babel/preset-typescript'],
          parserOpts: { plugins: ['typescript'] }
        }
      }
    },
    plugins: { 'react-hooks': reactHooks },
    rules
  },
  {
    files: ['**/*.tsx'],
    languageOptions: {
      ...base,
      parser: babelParser,
      parserOptions: {
        requireConfigFile: false,
        babelOptions: {
          presets: ['@babel/preset-typescript', '@babel/preset-react'],
          parserOpts: { plugins: ['typescript', 'jsx'] }
        }
      }
    },
    plugins: { 'react-hooks': reactHooks },
    rules
  },
  {
    files: ['src/lib/tags.ts'],
    rules: { 'no-control-regex': 'off' }
  },
  {
    files: ['scripts/**/*.mjs', 'eslint.config.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: { ...globals.node }
    }
  }
]
