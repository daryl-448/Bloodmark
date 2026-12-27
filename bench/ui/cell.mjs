// Use the upstream benchmark's stimulus, timing loop, idle tracker and
// statistics unchanged. Each invocation is one pass in a fresh process.
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { installIdleTracking } from '../../.deps/flowdown/bench/src/idle.ts'
import { summarize } from '../../.deps/flowdown/bench/src/report.ts'
import { prefixes } from '../../.deps/flowdown/packages/flowdown/test/chunks.ts'
import { codeScaling, scaling, scenarios } from '../../.deps/flowdown/packages/flowdown/test/replies.ts'
import { hash } from '../../.deps/flowdown/packages/flowdown/test/random.ts'

const pkg = createRequire(resolve('build/ui/package.json'))
const { GlobalRegistrator } = await import(pkg.resolve('@happy-dom/global-registrator'))
GlobalRegistrator.register({url: 'https://bench.test/'})
installIdleTracking()
globalThis.IS_REACT_ACT_ENVIRONMENT = false
assert.equal(process.env.NODE_ENV, 'production')
const [name, runs = '3', scenario = 'long-100k', pattern = 'frame', binary, adapter] = process.argv.slice(2)
assert(['flowdown', 'bloodmark', 'fast', 'verify', 'profile', 'live'].includes(name))
assert(['frame', 'line', 'token'].includes(pattern))
const doc = [...scenarios(), ...scaling(), ...codeScaling()].find(x => x.name === scenario)
assert(doc, 'Unknown scenario: ' + scenario)
const steps = prefixes(doc.text, pattern)
const fingerprint = hash(doc.text + (doc.history ?? []).join(''))
const published = JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json')).meta
assert.equal(fingerprint, published.corpus[scenario])
if (scenario === 'long-100k' && pattern === 'frame') {
  assert.equal(fingerprint, '64ec1420')
  assert.equal(steps.length, 5033)
}
const { measure } = await import('../../.deps/flowdown/bench/src/measure.tsx')
const { createElement } = await import('react')

let renderer
let profile
if (name === 'flowdown') {
  const { Markdown } = await import(pkg.resolve('@localix-ai/flowdown'))
  renderer = {name, version: pkg('@localix-ai/flowdown/package.json').version,
    Render: ({text, streaming}) => createElement(Markdown, {streaming}, text)}
} else if (name === 'live') {
  const { liveComponent } = await import(resolve(adapter || 'web/react.mjs'))
  const { instance } = await WebAssembly.instantiate(readFileSync(binary || 'build/bloodmark-live.wasm'))
  renderer = {name, version: 'Blood 0.0.23', Render: liveComponent(instance)}
} else {
  const { component, htmlRenderer, commit } = await import('./adapter.mjs')
  const wasm = binary || (name === 'fast' || name === 'profile' ? 'build/bloodmark-fast.wasm' : 'build/bloodmark.wasm')
  const { instance } = await WebAssembly.instantiate(readFileSync(wasm))
  // Separate diagnostic runs only. The timed comparison never wraps the Wasm export.
  let render
  if (name === 'profile') {
    const api = instance.exports
    const toHtml = htmlRenderer({exports: {...api, render(...args) {
      if (!args[1]) return api.render(...args)
      const start = performance.now()
      const n = api.render(...args)
      profile.wasmMs += performance.now() - start
      profile.calls++
      return n
    }}})
    render = text => {
      if (!text) return toHtml(text)
      const start = performance.now()
      const html = toHtml(text)
      profile.htmlMs += performance.now() - start
      profile.inputChars += text.length
      profile.outputChars += html.length
      return html
    }
  } else {
    render = htmlRenderer(instance)
  }
  if (name === 'verify') {
    const fast = await WebAssembly.instantiate(readFileSync('build/bloodmark-fast.wasm'))
    const reference = htmlRenderer(fast.instance)
    const host = document.createElement('div'), expected = document.createElement('div')
    const state = {head: '', last: '', keep: 0}
    let changed = 0, checked = 0
    for (const [i, text] of steps.entries()) {
      const html = render(text)
      assert(html === reference(text), 'Wasm builds disagree at update ' + (i + 1))
      if (state.last !== html) changed++
      commit(host, state, html)
      if (i % 250 === 0 || i === steps.length - 1) {
        expected.innerHTML = html
        assert(host.innerHTML === expected.innerHTML, 'DOM mismatch at update ' + (i + 1))
        checked++
      }
    }
    assert.equal(changed, steps.length)
    assert.equal(state.last, readFileSync('build/stream-final.html', 'utf8'))
    writeFileSync(1, JSON.stringify({changed, checked, finalBytes: Buffer.byteLength(state.last)}))
    process.exit(0)
  }
  renderer = {name, version: 'Blood 0.0.23', Render: component(render)}
}

const run = async steps => {
  if (name === 'profile') profile = {wasmMs: 0, htmlMs: 0, calls: 0, inputChars: 0, outputChars: 0}
  const result = await measure(renderer, doc.history ?? [], steps, 30000)
  if (profile) result.profile = profile
  return result
}
await run(steps.slice(0, 200))
const results = []
for (let i = 0; i < Number(runs); i++) {
  const result = await run(steps)
  results.push(result)
  if (result.timedOut) break
}
const row = summarize(doc, pattern, renderer, results)
const samples = results.map(r => ({
  updates: r.drawn, totalMs: r.times.reduce((a, b) => a + b, 0),
  finishMs: r.finishMs, mountMs: r.mountMs, nodes: r.nodes,
  p95Ms: r.times.toSorted((a, b) => a - b)[Math.floor(0.95 * r.times.length)],
  maxMs: Math.max(...r.times), timedOut: r.timedOut,
  profile: r.profile,
}))
writeFileSync(1, JSON.stringify({name, bun: Bun.version, fingerprint, samples, row}) + '\n')
process.exit(0)
