import js from '@eslint/js';
import { defineConfig } from 'eslint/config';
import tsdoc from 'eslint-plugin-tsdoc';
import tseslint from 'typescript-eslint';

export default defineConfig(
    { ignores: ['dist/', 'coverage/'] },
    js.configs.recommended,
    // TypeScript-aware rules, including ones that use type information
    // (e.g. promises that are never awaited)
    tseslint.configs.recommendedTypeChecked,
    {
        languageOptions: {
            parserOptions: {
                // use tsconfig.json to find the type information for each file
                projectService: true,
            },
        },
        rules: {
            'no-var': 'error',
            'prefer-const': 'error',
            // node:test's test() and describe() return promises that the test
            // runner handles itself
            '@typescript-eslint/no-floating-promises': [
                'error',
                {
                    allowForKnownSafeCalls: [
                        {
                            from: 'package',
                            package: 'node:test',
                            name: ['test', 'it', 'describe', 'suite'],
                        },
                    ],
                },
            ],
        },
    },
    {
        // doc comments must be valid TSDoc (https://tsdoc.org): they ship in
        // dist/index.d.ts and show up in users' editors
        files: ['**/*.ts'],
        plugins: { tsdoc },
        rules: { 'tsdoc/syntax': 'error' },
    },
    {
        // plain JavaScript config files aren't part of the TypeScript project
        files: ['**/*.js'],
        extends: [tseslint.configs.disableTypeChecked],
    },
);
