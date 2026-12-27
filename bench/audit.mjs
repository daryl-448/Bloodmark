// Offline, independent arithmetic check for the published runs. No compiler,
// browser, dependencies or benchmark execution required.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

const read = name => JSON.parse(readFileSync(new URL('../results/live-' + name + '.json', import.meta.url)))
const sha = name => createHash('sha256').update(readFileSync(new URL(name, import.meta.url))).digest('hex')
const median = values => values.toSorted((a, b) => a - b)[Math.floor((values.length - 1) / 2)]
const primary = read('ui'), matrix = read('all'), repeat = read('repeat')
const native = read('native'), size = read('size'), checks = read('browser-check')
const head = primary.results[0]
assert.equal(primary.results.length, 1)
assert.equal(repeat.results.length, 1)
assert.equal(repeat.results[0].hash, head.hash)
assert.equal(repeat.results[0].updates, head.updates)
assert.equal(matrix.results.length, 18)
assert.equal(head.scenario, 'long-100k')
assert.equal(head.pattern, 'frame')
assert.equal(head.chars, 100643)
assert.equal(head.hash, '64ec1420')
assert.equal(head.updates, 5033)
assert.equal(native.meta.inputHash, head.hash)
assert.equal(native.meta.flowdown, primary.meta.flowdown)
assert.equal(native.meta.md4c.normalizedMatch, true)
assert.equal(native.preview.updates, head.updates)
assert.equal(native.preview.changed, head.updates)
assert.equal(checks.result.changes, head.updates)
assert(checks.meta.full && checks.meta.spec && checks.meta.edges && checks.meta.all)
assert.equal(checks.meta.live, primary.meta.artifacts.live.wasm)
assert.equal(checks.meta.adapter, sha('../web/react.mjs'))
const compact = read('compact-check')
assert.equal(compact.meta.live, primary.meta.artifacts.compact.wasm)
assert.equal(compact.meta.batch, checks.meta.batch)
assert.equal(compact.result.changes, head.updates)

for (const kind of ['feed', 'prefix', 'live', 'apply', 'md4c']) {
  const batch = native[kind]
  assert.equal(batch.timesMs.length, 15)
  assert(batch.timesMs.every(t => t > 0))
  assert.equal(median(batch.timesMs), batch.medianMs)
  if (['prefix', 'live', 'apply'].includes(kind)) {
    assert.equal(batch.checksum, (native.preview.fullBytes + native.meta.htmlBytes) * batch.iterations)
  }
}
assert.equal(size.initialGzipBytes.flowdown, size.flowdown.eager)
for (const engine of ['live', 'compact']) {
  assert.equal(size.initialGzipBytes[engine], size.liveAdapter.eager + size[engine].gzipBytes)
  assert.deepEqual(matrix.meta.artifacts[engine], primary.meta.artifacts[engine])
  assert.deepEqual(repeat.meta.artifacts[engine], primary.meta.artifacts[engine])
  assert.equal(primary.meta.artifacts[engine].adapter, checks.meta.adapter)
}
assert.equal(primary.meta.artifacts.fast.adapter, sha('ui/adapter.mjs'))
const usage = read('usage')
assert.equal(usage.wasm, checks.meta.live)
assert.equal(usage.dom.live.changed, head.updates)
for (const d of Object.values(usage.dom)) {
  assert.equal(d.updates, head.updates)
  assert(d.finalMatchesFresh && d.changed > 0 && d.changed <= d.updates)
}
assert.equal(usage.streams.length, 10)
for (const s of usage.streams) {
  assert.equal(s.calls, head.updates)
  assert.equal(s.owned, 0)
  assert(s.previewMs > 0 && s.previewMs <= s.instrumentedTotalMs)
  assert.equal(Object.values(s.actions).reduce((sum, n) => sum + n, 0), s.calls)
}

const scale = read('scale')
assert.equal(scale.meta.base, native.meta.sha256)
assert.deepEqual(scale.results.map(r => r.copies), [1, 2, 4, 8, 16])
for (const r of scale.results) {
  assert.equal(r.chars, (head.chars + 2) * r.copies - 2)
  assert.equal(r.updates, Math.ceil(r.chars / scale.meta.step))
  assert.equal(r.timesMs.length, scale.meta.samples)
  assert.equal(r.peakKiB.length, scale.meta.samples)
  assert.equal(r.medianMs, median(r.timesMs))
  assert.equal(r.medianKiB, median(r.peakKiB))
}
const batch = read('batch')
assert.equal(batch.results.length, 18)
assert.equal(batch.results.find(r => r.name === head.scenario).sha256, native.meta.sha256)
for (const r of batch.results) {
  for (const engine of ['bloodmark', 'md4c', 'flowdown']) {
    const s = r[engine]
    assert.equal(s.nsPerRender.length, batch.meta.samples)
    assert.equal(s.medianUs, median(s.nsPerRender) / 1000)
    assert.equal(s.mbPerSec, r.bytes * 1000 / median(s.nsPerRender))
  }
}

// Check every stream and every published pass median, not just the winner.
const fields = {totalMs: 'totalMs', p95: 'p95Ms', max: 'maxMs', mountMs: 'mountMs', finishMs: 'finishMs'}
for (const replay of [primary, matrix, repeat]) {
  const {meta, results} = replay
  assert.equal(meta.cell, sha('ui/cell.mjs'))
  assert.equal(meta.flowdown, native.meta.flowdown)
  assert.equal(meta.runs, 3)
  assert.equal(meta.passes, replay === primary ? 9 : 5)
  assert.equal(new Set(results.map(r => r.scenario + '/' + r.pattern)).size, results.length)
  let streams = 0, updates = 0, wins = 0
  for (const r of results) {
    for (const engine of meta.engines) {
      const samples = r.samples[engine], stats = r.medians[engine]
      assert.equal(samples.length, meta.passes)
      for (const {row, runs} of samples) {
        assert.equal(runs.length, meta.runs)
        for (const k of ['scenario', 'pattern', 'updates', 'chars']) assert.equal(row[k], r[k])
        assert(!row.timedOut && row.drawnShare === 100)
        for (const run of runs) {
          assert.equal(run.updates, r.updates)
          assert(run.nodes > 1 && run.totalMs > 0 && !run.timedOut)
          streams++
          updates += run.updates
        }
        for (const [key, field] of Object.entries(fields)) {
          assert.equal(row[key], median(runs.map(run => run[field])))
        }
      }
      for (const key of [...Object.keys(fields), 'nodes']) {
        assert.equal(stats[key], median(samples.map(sample => sample.row[key])))
      }
      const times = samples.map(sample => sample.row.totalMs)
      assert.equal(stats.minMs, Math.min(...times))
      assert.equal(stats.maxMs, Math.max(...times))
    }
    const {flowdown, live} = r.medians
    if (live.totalMs < flowdown.totalMs) wins++
    console.log(r.scenario, r.pattern, (flowdown.totalMs / live.totalMs).toFixed(2) + 'x')
  }
  assert.equal(streams, replay.streams)
  assert.equal(updates, replay.frames)
  console.log(streams, 'streams;', updates, 'updates;', wins + '/' + results.length, 'lower Bloodmark medians')
}

for (const name of ['browser', 'unstyled', 'unstyled-pilot']) {
  const {meta, results} = read(name)
  assert.equal(meta.wasm, checks.meta.live)
  assert.equal(meta.browser, checks.meta.browser)
  assert.equal(meta.runs, name === 'unstyled-pilot' ? 3 : 5)
  assert.equal(Boolean(meta.flowdownCss), name === 'browser')
  assert.equal(results.length, name === 'browser' ? 2 : 1)
  for (const r of results) {
    assert.equal(r.scenario, head.scenario)
    assert.equal(r.hash, head.hash)
    for (const [key, samples] of Object.entries(r.samples)) {
      assert.equal(samples.length, meta.runs)
      for (const s of samples) {
        assert.equal(s.done, s.updates)
        assert.equal(s.done, r.medians.flowdown.done)
        if (r.pattern === head.pattern) assert.equal(s.done, head.updates)
        assert.equal(s.frames, Math.ceil(s.done / meta.per))
        assert(s.taskMs > 0 && s.scriptMs > 0 && s.layoutMs > 0 && s.nodes > 1)
      }
      for (const field of Object.keys(samples[0])) {
        assert.equal(r.medians[key][field], median(samples.map(s => s[field])))
      }
    }
    console.log(name, r.pattern, meta.runs, 'matched pairs')
  }
}
console.log('Published samples and medians checked.')
