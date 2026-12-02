import { defineConfig } from 'tsup';

export default defineConfig({
  entry: {
    main: 'src/main.ts',
    preload: 'src/preload.ts',
    backend: 'src/backend/index.ts',
  },
  outDir: 'app/dist',
  format: ['cjs'],
  platform: 'node',
  target: 'node22',
  clean: true,
  sourcemap: true,
  splitting: false,
  outExtension: () => ({ js: '.cjs' }),
  external: ['electron', '@electric-sql/pglite', '@electric-sql/pglite-postgis', /^@electric-sql\/pglite\//],
  noExternal: [/^(?!electron$|@electric-sql\/).*/],
});
