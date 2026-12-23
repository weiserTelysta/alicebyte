import { build } from 'esbuild'
import { fileURLToPath } from 'node:url'

const mailStub = fileURLToPath(new URL('../tests/fixtures/mail.mjs', import.meta.url))
const entry = fileURLToPath(new URL('../tests/fixtures/worker.ts', import.meta.url))

await build({
  entryPoints: [entry],
  outfile: '.test-dist/index.js',
  bundle: true,
  format: 'esm',
  platform: 'browser',
  conditions: ['workerd'],
  target: 'es2022',
  external: ['cloudflare:*', 'node:*'],
  plugins: [
    {
      name: 'mock-mail-adapter',
      setup(b) {
        b.onResolve({ filter: /^\.\/mail$/ }, () => ({ path: mailStub }))
      },
    },
  ],
})
