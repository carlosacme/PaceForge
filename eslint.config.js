import js from '@eslint/js'
import globals from 'globals'
import reactHooks from 'eslint-plugin-react-hooks'
import reactRefresh from 'eslint-plugin-react-refresh'
import { defineConfig, globalIgnores } from 'eslint/config'

export default defineConfig([
  globalIgnores(['dist', 'android', 'ios']),
  {
    files: ['**/*.{js,jsx}'],
    extends: [
      js.configs.recommended,
      reactHooks.configs.flat.recommended,
      reactRefresh.configs.vite,
    ],
    languageOptions: {
      ecmaVersion: 2020,
      globals: {
        ...globals.browser,
        __RAF_BUILD_ID__: "readonly",
      },
      parserOptions: {
        ecmaVersion: 'latest',
        ecmaFeatures: { jsx: true },
        sourceType: 'module',
      },
    },
    rules: {
      'no-unused-vars': ['error', { varsIgnorePattern: '^[A-Z_]', argsIgnorePattern: '^_', caughtErrors: 'none' }],
    },
  },
  // Servidor (Vercel), scripts y pruebas de node: corren en Node, no en el navegador.
  {
    files: ['api/**/*.js', 'lib/**/*.js', 'scripts/**/*.{js,mjs,cjs}', '**/*.test.js', '**/*.vitest.{js,jsx}', '*.config.js', 'test-*.js'],
    languageOptions: { globals: { ...globals.node } },
  },
  // Service worker (Firebase Messaging cargado con importScripts).
  {
    files: ['public/sw.js'],
    languageOptions: { globals: { ...globals.serviceworker, firebase: 'readonly' } },
  },
])
