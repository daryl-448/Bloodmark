// Drive the upstream measurement in a fresh process per renderer per pass.
// Table order and corpus come from the pinned release, not hand-picked examples.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { arch, cpus, loadavg, platform, release } from 'node:os'
import { createHash } from 'node:crypto'
import { parseArgs } from 'node:util'
import { across } from '../../.deps/flowdown/bench/src/report.ts'

const upstream = JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json'))
const { values } = parseArgs({options: {
  cases: {type: 'string', default: 'long-100k/frame'},
  engines: {type: 'string', default: 'flowdown,live'},
  runs: {type: 'string', default: String(upstream.meta.runs)},
  passes: {type: 'string', default: String(upstream.meta.passes)},
  out: {type: 'string', default: 'build/replay.json'},
}})
const runs = Number(values.runs), passes = Number(values.passes)
for (const n of [runs, passes]) assert(Number.isSafeInteger(n) && n > 0)
const key = row => row.scenario + '/' + row.pattern
const all = upstream.rows.filter(row => row.renderer === 'flowdown')
const cases = values.cases === 'all' ? all : values.cases.split(',').map(k => {
  const row = all.find(x => key(x) === k)
  assert(row, 'Unknown scenario/pattern: ' + k)
  return row
})
const engines = values.engines.split(',')
const variants = {
  flowdown: {name: 'flowdown'},
  fast: {name: 'fast', wasm: 'build/bloodmark-fast.wasm', adapter: 'bench/ui/adapter.mjs'},
  live: {name: 'live', wasm: 'build/bloodmark-live.wasm', adapter: 'web/react.mjs'},
  compact: {name: 'live', wasm: 'build/bloodmark-live-small.wasm', adapter: 'web/react.mjs'},
  trial: {name: 'live', wasm: process.env.TRIAL_WASM, adapter: process.env.TRIAL_ADAPTER},
}
assert.equal(engines.length, new Set(engines).size)
const digest = file => createHash('sha256').update(readFileSync(file)).digest('hex')
const artifacts = {}
for (const engine of engines) {
  assert(Object.hasOwn(variants, engine), 'Unknown renderer: ' + engine)
  const { wasm, adapter } = variants[engine]
  if (engine !== 'flowdown') artifacts[engine] = {wasm: digest(wasm), adapter: digest(adapter)}
}
const command = (exe, args) => execFileSync(exe, args, {encoding: 'utf8'}).trim()
const meta = {
  date: new Date().toISOString(), cpu: cpus()[0].model, cores: cpus().length,
  os: [platform(), arch(), release()].join(' '), load: loadavg(),
  affinity: platform() === 'linux' ? readFileSync('/proc/self/status', 'utf8').match(/Cpus_allowed_list:\s*(.+)/)?.[1] : undefined,
  blood: command(process.env.BLOOD || '.tools/blood', ['--version']),
  flowdown: command('git', ['-C', '.deps/flowdown', 'rev-parse', 'HEAD']),
  bun: Bun.version, runs, passes, engines, artifacts, cell: digest('bench/ui/cell.mjs'),
}
const results = cases.map(({scenario, pattern, chars, updates}) => ({
  scenario, pattern, chars, updates, hash: upstream.meta.corpus[scenario],
  samples: Object.fromEntries(engines.map(e => [e, []])),
}))
let streams = 0, frames = 0
for (let pass = 0; pass < passes; pass++) {
  for (const [index, entry] of results.entries()) {
    const totals = []
    for (let i = 0; i < engines.length; i++) {
      const engine = engines[(i + index + pass) % engines.length]
      const { name, wasm, adapter } = variants[engine]
      const args = ['--no-install', 'bench/ui/cell.mjs', name, String(runs), entry.scenario, entry.pattern]
      if (wasm) args.push(wasm, adapter)
      const cell = JSON.parse(command(process.execPath, args))
      assert.equal(cell.fingerprint, entry.hash)
      assert.equal(cell.row.timedOut, false, engine + ' timed out: ' + key(entry))
      assert.equal(cell.row.updates, entry.updates)
      assert.equal(cell.samples.length, runs)
      if (engine === 'flowdown') assert.equal(cell.row.version, upstream.meta.renderers.flowdown)
      for (const run of cell.samples) {
        assert.equal(run.updates, entry.updates)
        assert(run.nodes > 1 && run.totalMs > 0 && !run.timedOut)
        frames += run.updates
        streams++
      }
      entry.samples[engine].push({row: cell.row, runs: cell.samples})
      totals.push(engine + ' ' + cell.row.totalMs.toFixed(2))
    }
    console.log((pass + 1) + '/' + passes, key(entry), totals.join(' | '), 'ms')
  }
}
for (const entry of results) {
  entry.medians = {}
  const totals = []
  for (const engine of engines) {
    const rows = entry.samples[engine].map(x => x.row)
    const t = rows.map(x => x.totalMs)
    const {totalMs, p95, max, mountMs, finishMs, nodes} = across(rows)
    entry.medians[engine] = {totalMs, p95, max, mountMs, finishMs, nodes, minMs: Math.min(...t), maxMs: Math.max(...t)}
    totals.push(engine + ' ' + totalMs.toFixed(2) + ' [' + Math.min(...t).toFixed(2) + ', ' + Math.max(...t).toFixed(2) + ']')
  }
  console.log('Median', key(entry), totals.join(' | '), 'ms')
}
console.log(streams, 'streams;', frames, 'updates; 0 timeouts or failed streams')
writeFileSync(values.out, JSON.stringify({meta, streams, frames, results}, null, 2) + '\n')
