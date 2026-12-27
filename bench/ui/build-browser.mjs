import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'

const pkg = createRequire(resolve('build/ui/package.json'))
const test = process.argv.includes('--test')
const result = await Bun.build({
  entrypoints: [test ? 'test/browser-page.mjs' : '.deps/flowdown/bench/src/browser-page.tsx'],
  target: 'browser',
  format: 'iife',
  minify: true,
  define: {'process.env.NODE_ENV': '"production"'},
  external: ['katex', 'mermaid'],
  plugins: [{
    name: 'bloodmark-comparison',
    setup(builder) {
      builder.onResolve({filter: /^\.\/renderers$/}, () => ({
        path: resolve('bench/ui/browser-renderers.mjs'),
      }))
      builder.onResolve({filter: /^(react|react-dom|@localix-ai\/flowdown)(\/|$)/},
        ({path}) => ({path: pkg.resolve(path)}))
    },
  }],
})
if (!result.success) throw new AggregateError(result.logs, 'Could not bundle the upstream browser benchmark')
writeFileSync(test ? 'build/check-browser.js' : 'build/replay-browser.js', await result.outputs[0].text())
