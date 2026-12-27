// Diagnostic streams only. Keep profiling and allocation bookkeeping out
// of the separate, uninstrumented processes used for the comparison.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { installIdleTracking, idle } from '../../.deps/flowdown/bench/src/idle.ts'
import { scenarios } from '../../.deps/flowdown/packages/flowdown/test/replies.ts'
import { prefixes } from '../../.deps/flowdown/packages/flowdown/test/chunks.ts'

const pkg = createRequire(resolve('build/ui/package.json'))
const { GlobalRegistrator } = await import(pkg.resolve('@happy-dom/global-registrator'))
GlobalRegistrator.register({url: 'https://bench.test/'})
installIdleTracking()
globalThis.IS_REACT_ACT_ENVIRONMENT = false
const { measure } = await import('../../.deps/flowdown/bench/src/measure.tsx')
const { liveComponent } = await import('../../web/react.mjs')
const data = readFileSync('build/bloodmark-live.wasm')
const { instance } = await WebAssembly.instantiate(data)
const api = instance.exports
const names = ['replace', 'text', 'splice', 'keep', 'editChildren', 'codeText', 'suffix', 'beforeNotes', 'escapedText']
const steps = prefixes(scenarios().find(x => x.name === 'long-100k').text, 'frame')
assert.equal(steps.length, 5033)
const buffers = new Map()
let sample
const Render = liveComponent({exports: {
  ...api,
  blood_alloc(bytes, alignment) {
    const ptr = api.blood_alloc(bytes, alignment) >>> 0
    assert(ptr && !buffers.has(ptr))
    buffers.set(ptr, bytes)
    sample.allocations++
    sample.owned += bytes
    sample.peakOwned = Math.max(sample.peakOwned, sample.owned)
    return ptr
  },
  blood_free(ptr, bytes) {
    assert.equal(buffers.get(ptr), bytes)
    buffers.delete(ptr)
    sample.owned -= bytes
    api.blood_free(ptr, bytes)
  },
  preview(state, src, length, dst, capacity) {
    const start = performance.now()
    const n = api.preview(state, src, length, dst, capacity) >>> 0
    if (length) sample.previewMs += performance.now() - start
    if (n > capacity) sample.retries++
    else if (length) {
      assert.equal(length, steps[sample.calls++].length) // ASCII fixture
      const tag = new Uint32Array(api.memory.buffer, state, 4)[3]
      assert(tag < names.length)
      sample.actions[names[tag]]++
    }
    return n
  },
}})
const report = {
  wasm: createHash('sha256').update(data).digest('hex'),
  stateBytes: api.state_size(), initialLinearBytes: api.memory.buffer.byteLength, streams: [],
}
for (let i = 0; i < 10; i++) {
  sample = {calls: 0, retries: 0, allocations: 0, owned: 0, peakOwned: 0, previewMs: 0,
    actions: Object.fromEntries(names.map(name => [name, 0]))}
  const r = await measure({name: 'diagnostic', Render}, [], steps, 30000)
  assert(!r.timedOut && r.drawn === steps.length && sample.calls === r.drawn)
  assert(!buffers.size && !sample.owned)
  sample.instrumentedTotalMs = r.times.reduce((sum, ms) => sum + ms, 0)
  assert(sample.previewMs > 0 && sample.previewMs <= sample.instrumentedTotalMs)
  sample.linearBytes = api.memory.buffer.byteLength
  report.streams.push(sample)
}

// A commit need not change the markup, particularly for a renderer that
// repairs unfinished syntax. Compare each final tree to its own fresh mount.
const { createElement } = await import('react')
const { createRoot } = await import('react-dom/client')
const { flushSync } = await import('react-dom')
const { Markdown } = await import(pkg.resolve('@localix-ai/flowdown'))
const engines = {
  flowdown: ({text, streaming}) => createElement(Markdown, {streaming}, text),
  live: liveComponent((await WebAssembly.instantiate(data)).instance),
}
report.dom = {}
for (const [name, Component] of Object.entries(engines)) {
  const host = document.createElement('div')
  document.body.append(host)
  let root = createRoot(host)
  async function render(text, streaming) {
    flushSync(() => root.render(createElement(Component, {text, streaming})))
    await idle()
    return host.innerHTML
  }
  let previous = await render('', true), changed = 0
  for (const text of steps) {
    const next = await render(text, true)
    if (next !== previous) changed++
    previous = next
  }
  const final = await render(steps.at(-1), false)
  flushSync(() => root.unmount())
  root = createRoot(host)
  assert(final.length && final === await render(steps.at(-1), false), name + ' final markup mismatch')
  report.dom[name] = {updates: steps.length, changed, finalMatchesFresh: true,
    sha256: createHash('sha256').update(final).digest('hex')}
  flushSync(() => root.unmount())
  host.remove()
}
writeFileSync('build/live-usage.json', JSON.stringify(report, null, 2) + '\n')
console.log('10 complete streams; host buffers freed after every unmount')
console.log(report.streams.at(-1))
console.log(report.dom)
