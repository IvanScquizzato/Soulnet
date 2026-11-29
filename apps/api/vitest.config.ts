// Tests de punta a punta del servidor: usan Postgres y MinIO de docker-compose (npm run db:up),
// con una base y un bucket aparte. SWC compila los decoradores de Nest con sus metadatos.
import swc from 'unplugin-swc';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [swc.vite({ module: { type: 'es6' } })],
  test: {
    globals: true,
    include: ['test/**/*.spec.ts'],
    setupFiles: ['test/env.ts'],
    globalSetup: ['test/global-setup.ts'],
    fileParallelism: false, // comparten la base de los tests
    testTimeout: 20000,
    hookTimeout: 30000,
  },
});
