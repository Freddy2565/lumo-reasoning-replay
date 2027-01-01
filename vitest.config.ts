import { defineConfig } from 'vitest/config';

export default defineConfig({
    resolve: {
        alias: [
            { find: /^@protontech\/crypto(\/.*)?$/, replacement: new URL('./stubs/protontech-crypto.ts', import.meta.url).pathname },
            { find: /^@proton\/shared\/lib\/api\/helpers\/apiErrorHelper$/, replacement: new URL('./stubs/proton-shared-apiErrorHelper.ts', import.meta.url).pathname },
        ],
    },
    test: {
        globals: true,
        environment: 'node',
        include: ['repro.reasoning.test.ts', 'lumo-api-client/core/client.test.ts'],
    },
});
