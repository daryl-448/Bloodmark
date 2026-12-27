// The same export, production conditions, gzip level and static/dynamic
// distinction as Flowdown's bench/src/size.ts. React is a host dependency.
import { readFileSync, writeFileSync } from 'node:fs'
import { basename } from 'node:path'
import { gzipSync } from 'node:zlib'

const options = {
  target: 'browser', minify: true, splitting: true, conditions: ['production'],
  external: ['react', 'react-dom', 'react/jsx-runtime', 'katex', 'mermaid'],
  define: {'process.env.NODE_ENV': '"production"'},
}

const gzip = bytes => gzipSync(bytes, {level: 9}).length
const size = bytes => ({bytes: bytes.length, gzipBytes: gzip(bytes)})
async function bundle(entry) {
  const result = await Bun.build({...options, entrypoints: [entry]})
  if (!result.success) throw new AggregateError(result.logs)
  const chunks = new Map()
  for (const file of result.outputs) {
    if (file.path.endsWith('.js')) chunks.set(basename(file.path), await file.text())
  }
  const queue = [basename(result.outputs.find(x => x.kind === 'entry-point').path)]
  const eager = new Set()
  while (queue.length) {
    const file = queue.pop()
    if (eager.has(file)) continue
    eager.add(file)
    const imports = /(?:import|export)[^"'()]*?from\s*["']\.\/([^"']+)["']|import\s*["']\.\/([^"']+)["']/g
    for (const m of chunks.get(file).matchAll(imports)) queue.push(m[1] ?? m[2])
  }
  const sizes = {eager: 0, deferred: 0}
  for (const [file, text] of chunks) {
    sizes[eager.has(file) ? 'eager' : 'deferred'] += gzip(text)
  }
  return sizes
}
writeFileSync('build/ui/entry.js', "import {Markdown} from '@localix-ai/flowdown';console.log(Markdown)")
const result = {
  flowdown: await bundle('build/ui/entry.js'),
  adapter: await bundle('bench/ui/adapter.mjs'),
  bloodmark: size(readFileSync('build/bloodmark.wasm')),
  fast: size(readFileSync('build/bloodmark-fast.wasm')),
}
if (process.argv.includes('--live')) {
  result.liveAdapter = await bundle('web/react.mjs')
  result.live = size(readFileSync('build/bloodmark-live.wasm'))
  result.compact = size(readFileSync('build/bloodmark-live-small.wasm'))
  result.initialGzipBytes = {
    flowdown: result.flowdown.eager,
    live: result.liveAdapter.eager + result.live.gzipBytes,
    compact: result.liveAdapter.eager + result.compact.gzipBytes,
  }
  writeFileSync('build/live-size.json', JSON.stringify(result, null, 2) + '\n')
}
writeFileSync(1, JSON.stringify(result) + '\n')
