import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'

const pkg = createRequire(resolve('build/ui/package.json'))
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || pkg.resolve('playwright-core'))
const { values } = parseArgs({options: {
  spec: {type: 'boolean'},
  all: {type: 'boolean'}, full: {type: 'boolean'}, edges: {type: 'boolean'},
  out: {type: 'string', default: 'build/check-browser.json'},
}})
const options = {
  spec: !!values.spec, all: !!values.all, full: !!values.full, edges: !!values.edges,
  firstSeed: Number(process.env.FIRST_SEED || 0), count: Number(process.env.SEEDS || 0),
}
const live = readFileSync(process.env.LIVE_WASM || 'build/bloodmark-live.wasm')
const batch = readFileSync(process.env.ORACLE_WASM || 'build/bloodmark-fast.wasm')
const suite = JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json'))
const examples = options.spec ? (await import('../bench/fixtures.mjs')).previewInputs() : []
const sha = data => createHash('sha256').update(data).digest('hex')
const browser = await chromium.launch({headless: true, executablePath: process.env.CHROMIUM})
try {
  const page = await browser.newPage({offline: true, viewport: {width: 1280, height: 800}})
  const errors = [], log = []
  page.on('pageerror', error => errors.push(error.message))
  page.on('console', message => {
    if (message.type() !== 'log') return
    console.log(message.text())
    log.push(message.text())
  })
  await page.route('**/*', route => route.abort())
  await page.setContent('<!doctype html><meta charset="utf-8"><body>')
  await page.addScriptTag({path: 'build/check-browser.js'})
  const result = await page.evaluate(input => window.checkBloodmark(input), {
    live: live.toString('base64'), batch: batch.toString('base64'),
    suite: {rows: suite.rows.filter(row => row.renderer === 'flowdown')}, examples, ...options,
  })
  assert.deepEqual(errors, [])
  assert(result.checks > 0)
  const meta = {date: new Date().toISOString(), browser: browser.version(),
    live: sha(live), batch: sha(batch), adapter: sha(readFileSync('web/react.mjs')), ...options}
  writeFileSync(values.out, JSON.stringify({meta, result, log}, null, 2) + '\n')
} finally {
  await browser.close()
}
