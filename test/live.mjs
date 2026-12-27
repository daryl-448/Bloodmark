import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { installIdleTracking, idle } from '../.deps/flowdown/bench/src/idle.ts'

const pkg = createRequire(resolve('build/ui/package.json'))
const { GlobalRegistrator } = await import(pkg.resolve('@happy-dom/global-registrator'))
GlobalRegistrator.register({url: 'https://bench.test/'})
installIdleTracking()
globalThis.IS_REACT_ACT_ENVIRONMENT = false
const { checkDOM } = await import('./dom.mjs')
const { htmlRenderer } = await import('../bench/ui/adapter.mjs')
const { liveComponent } = await import(resolve(process.env.LIVE_ADAPTER || 'web/react.mjs'))
const instantiate = async file => (await WebAssembly.instantiate(readFileSync(file))).instance
const original = htmlRenderer(await instantiate(process.env.ORACLE_WASM || 'build/bloodmark-fast.wasm'))
const wasm = await instantiate(process.env.LIVE_WASM || 'build/bloodmark-live.wasm')
const Live = liveComponent(wasm)
await checkDOM({
  Live, original, idle,
  suite: JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json')),
  examples: process.argv.includes('--spec') ? (await import('../bench/fixtures.mjs')).previewInputs() : [],
  full: process.argv.includes('--full'),
  all: process.argv.includes('--all'),
  edges: process.argv.includes('--edges'),
  firstSeed: Number(process.env.FIRST_SEED || 0),
  count: Number(process.env.SEEDS || 0),
})
