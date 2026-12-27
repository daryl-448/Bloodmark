// A separate real-browser check. Replay Flowdown's original browser page,
// changing only its renderer registry. Serve the bundle entirely in memory.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { cpus } from 'node:os'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const pkg = createRequire(resolve('build/ui/package.json'))
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || pkg.resolve('playwright-core'))
const { values } = parseArgs({options: {
  runs: {type: 'string', default: '5'},
  cases: {type: 'string', default: 'long-100k/frame'},
  unstyled: {type: 'boolean'},
  out: {type: 'string', default: 'build/browser.json'},
}})
const runs = Number(values.runs)
assert(Number.isSafeInteger(runs) && runs > 0)
const bundle = readFileSync('build/replay-browser.js', 'utf8')
const css = readFileSync(pkg.resolve('@localix-ai/flowdown/styles.css'), 'utf8')
const wasm = readFileSync(process.env.LIVE_WASM || 'build/bloodmark-live.wasm')
const pageSource = '.deps/flowdown/bench/src/browser-page.tsx'
const sha256 = data => createHash('sha256').update(data).digest('hex')
const upstream = JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json'))
const per = 6, budget = 30000, viewport = {width: 1280, height: 800}
const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM})
const median = numbers => numbers.toSorted((a, b) => a - b)[Math.floor(numbers.length / 2)]
const meta = {
  date: new Date().toISOString(), cpu: cpus()[0].model, browser: browser.version(),
  runs, per, budget, viewport, flowdown: pkg('@localix-ai/flowdown/package.json').version,
  react: pkg('react/package.json').version, wasm: sha256(wasm), bundle: sha256(bundle),
  page: sha256(readFileSync(pageSource)), flowdownCss: values.unstyled ? null : sha256(css),
}
const results = []

async function sample(renderer, scenario, pattern) {
  const errors = []
  const page = await browser.newPage({viewport, offline: true})
  try {
    page.on('pageerror', error => errors.push(error.message))
    const session = await page.context().newCDPSession(page)
    await session.send('Performance.enable')
    const query = new URLSearchParams({renderer, scenario, pattern, per, budget})
    const url = 'https://bench.test/?' + query
    await page.route('**/*', route => route.request().url() === url
      ? route.fulfill({contentType: 'text/html', body: '<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width"><div id=root></div>'})
      : route.abort())
    await page.goto(url)
    if (renderer === 'flowdown' && !values.unstyled) await page.addStyleTag({content: css})
    if (renderer === 'bloodmark') await page.evaluate(async base64 => {
      const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
      window.bloodmark = (await WebAssembly.instantiate(bytes)).instance
    }, wasm.toString('base64'))
    await page.addScriptTag({content: bundle})
    assert.deepEqual(errors, [])
    assert(await page.evaluate(() => window.ready))
    const counters = async () => Object.fromEntries((await session.send('Performance.getMetrics')).metrics.map(x => [x.name, x.value]))
    const before = await counters()
    const row = await page.evaluate(() => window.run())
    const after = await counters()
    assert.deepEqual(errors, [])
    assert(row.done > 0 && row.done === row.updates && row.frames === Math.ceil(row.updates / per))
    const nodes = await page.evaluate(() => document.querySelectorAll('#root *').length)
    assert(nodes > 1)
    const ms = name => (after[name] - before[name]) * 1000
    return {...row, nodes, scriptMs: ms('ScriptDuration'), layoutMs: ms('LayoutDuration'),
      styleMs: ms('RecalcStyleDuration'), taskMs: ms('TaskDuration')}
  } finally {
    await page.close()
  }
}

try {
  assert.equal(meta.flowdown, upstream.meta.renderers.flowdown)
  for (const name of values.cases.split(',')) {
    const [scenario, pattern] = name.split('/')
    const hash = upstream.meta.corpus[scenario]
    assert(hash && ['frame', 'token', 'line'].includes(pattern))
    const samples = {flowdown: [], bloodmark: []}
    for (let i = 0; i < runs; i++) {
      const order = Object.keys(samples)
      if (i % 2) order.reverse()
      for (const engine of order) {
        const row = await sample(engine, scenario, pattern)
        assert.equal(row.done, samples.flowdown[0]?.done ?? row.done)
        samples[engine].push(row)
        console.log(i + 1, name, engine, row.done, 'updates,', row.scriptMs.toFixed(1), 'ms script,', row.taskMs.toFixed(1), 'ms task')
      }
    }
    const medians = {}
    for (const [engine, rows] of Object.entries(samples)) {
      medians[engine] = Object.fromEntries(Object.keys(rows[0]).map(key => [key, median(rows.map(row => row[key]))]))
    }
    results.push({scenario, pattern, hash, medians, samples})
    writeFileSync(values.out, JSON.stringify({meta, results}, null, 2) + '\n')
  }
} finally {
  await browser.close()
}
