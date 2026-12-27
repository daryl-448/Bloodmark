import assert from 'node:assert/strict'
import { writeFileSync } from 'node:fs'
import { engines, environment, hash, native } from './setup.mjs'
import { flowdown, mismatches, run } from './engines.mjs'
import { corpus } from './corpus.mjs'

const quick = process.env.BENCH_QUICK === '1'
const nsPerBatch = quick ? 20e6 : 120e6
const samples = quick ? 3 : 15
const meta = { ...environment, samples, nsPerBatch }

async function batch(name, text, dialect, iterations, expected) {
  let elapsed, total
  if (name === 'flowdown') {
    total = 0
    const start = process.hrtime.bigint()
    for (let i = 0; i < iterations; i++) total += flowdown(text, dialect).length
    elapsed = Number(process.hrtime.bigint() - start)
  } else {
    const report = await run(native[name], [dialect, String(iterations)], text)
    ;[elapsed, total] = report.trim().split(/\s+/).map(Number)
  }
  // Consume the length in the engine's native units: UTF-16 in JS, UTF-8 in
  // both native adapters. No JSON encoding or terminal I/O inside the timer.
  assert.equal(total, expected * iterations, name + ' returned a different output size')
  assert(elapsed > 0)
  return elapsed / iterations
}

function stats(times, bytes) {
  const sorted = [...times].sort((a, b) => a - b)
  const q = p => sorted[Math.round(p * (times.length - 1))]
  return {
    medianUs: q(0.5) / 1000,
    mbPerSec: bytes * 1000 / q(0.5),
    q1Us: q(0.25) / 1000, q3Us: q(0.75) / 1000,
    nsPerRender: times,
  }
}

const results = []
for (const {name, group, text, dialect = 'gfm'} of corpus) {
  const bytes = Buffer.byteLength(text)
  const output = {
    bloodmark: await run(native.bloodmark, [dialect, '0'], text),
    md4c: await run(native.md4c, [dialect, '0'], text),
    flowdown: flowdown(text, dialect),
  }
  assert(output.bloodmark.length && output.md4c.length && output.flowdown.length)
  assert(output.bloodmark === output.flowdown, 'Bloodmark and Flowdown disagree on ' + name)
  const identical = output.bloodmark === output.md4c
  const normalized = identical || !(await mismatches([
    { n: 1, html: output.bloodmark, actual: output.md4c },
  ])).length
  const row = {
    name, group, dialect, bytes, sha256: hash(text),
    md4cMatch: identical ? 'exact' : normalized ? 'normalized' : 'different',
  }

  // Warm and calibrate each implementation independently. Each timed batch
  // stays inside one process and does a fresh parse AND HTML render per loop.
  const iterations = {}, times = {}, size = {}
  for (const engine of engines) {
    times[engine] = []
    size[engine] = engine === 'flowdown' ? output[engine].length : Buffer.byteLength(output[engine])
    let n = 1
    const warm = engine === 'flowdown' ? nsPerBatch * 3 : nsPerBatch / 4
    let duration = 0
    while (duration < warm) {
      const ns = await batch(engine, text, dialect, n, size[engine])
      duration += ns * n
      n = Math.max(1, Math.ceil(nsPerBatch / ns))
    }
    iterations[engine] = n
  }
  for (let s = 0; s < samples; s++) {
    for (let j = 0; j < engines.length; j++) {
      const engine = engines[(s + j) % engines.length]
      times[engine].push(await batch(engine, text, dialect, iterations[engine], size[engine]))
    }
  }
  for (const engine of engines) {
    row[engine] = {
      outputBytes: Buffer.byteLength(output[engine]), iterations: iterations[engine],
      outputSha256: hash(output[engine]),
      ...stats(times[engine], bytes),
    }
  }
  results.push(row)
  console.log(name.padEnd(18), engines.map(e => e + ' ' + row[e].mbPerSec.toFixed(1)).join('   '), 'MB/s')
}
writeFileSync('build/' + (quick ? 'quick' : 'results') + '.json',
  JSON.stringify({meta, results}, null, 2) + '\n')
