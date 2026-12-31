import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'coverage', 'test-results', 'playwright-report'] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    rules: {
      eqeqeq: ['error', 'always', { null: 'ignore' }],
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'prefer-const': 'error',
      // порожній catch дозволений: відсутня відповідь блока й закритий порт не помилки
      'no-empty': ['error', { allowEmptyCatch: true }],
      '@typescript-eslint/no-unused-vars': ['error', { caughtErrors: 'none', argsIgnorePattern: '^_' }],
      // шар екранів працює з розміткою за id, там any дозволено
      '@typescript-eslint/no-explicit-any': 'off',
    },
  },
  {
    files: ['src/core/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'warn',
      // ядро не знає про DOM, мережу й стан програми: саме тому його можна перевірити окремо
      'no-restricted-globals': ['error', 'document', 'window', 'localStorage', 'fetch', 'navigator'],
      'no-restricted-imports': [
        'error',
        { patterns: ['../app/*', '../features/*', '../garage/*', '../obd/*', '../sync/*'] },
      ],
    },
  },
);
