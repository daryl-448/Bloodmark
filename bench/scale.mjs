// A longer native reply, not another Flowdown timing. Hold the mix of
// blocks constant; separate copies so a table can't consume the next header.
import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { cpus } from 'node:os'
import { promisify } from 'node:util'
import { replies, run } from './engines.mjs'

const exec = promisify(execFile)
const sha = data => createHash('sha256').update(data).digest('hex')
const median = samples => samples.toSorted((a, b) => a - b)[samples.length >> 1]
const base = replies().find(r => r.name === 'long-100k').text
assert.equal(base.length, 100643)
assert.equal(Buffer.byteLength(base), base.length)
const meta = {
  date: new Date().toISOString(), cpu: cpus()[0].model, step: 20, samples: 15,
  blood: (await run(process.env.BLOOD || '.tools/blood', ['--version'])).trim(),
  adapter: sha(readFileSync('build/stream')), base: sha(base),
}
const results = []
for (const copies of [1, 2, 4, 8, 16]) {
  const text = (base + '\n\n').repeat(copies - 1) + base
  // The oracle renders every prefix from scratch. At 1.6 MB this checks
  // more than 70 GB of HTML. Its time and memory are not in the samples.
  const check = exec('build/stream', ['check-live'], {timeout: 900_000})
  check.child.stdin.end(text)
  const [updates, changed, patchBytes, fullBytes] = (await check).stdout.trim().split(' ').map(Number)
  assert.equal(updates, Math.ceil(text.length / meta.step))
  const finalBytes = Buffer.byteLength(await run('build/bloodmark', ['--gfm'], text))
  const iterations = 32 / copies
  const timesMs = [], peakKiB = []
  for (let i = 0; i < meta.samples; i++) {
    const sample = exec('/usr/bin/time', ['-f', '%M', 'build/stream', 'apply', String(iterations)])
    sample.child.stdin.end(text)
    const {stdout, stderr} = await sample
    const [ns, total] = stdout.trim().split(' ').map(Number)
    assert.equal(total, (fullBytes + finalBytes) * iterations)
    const rss = Number(stderr)
    assert(ns > 0 && rss > 0)
    timesMs.push(ns / (iterations * 1e6))
    peakKiB.push(rss)
  }
  results.push({
    copies, chars: text.length, hash: sha(text), updates, changed, patchBytes, fullBytes, finalBytes,
    iterations, timesMs, peakKiB, medianMs: median(timesMs), medianKiB: median(peakKiB),
  })
  console.log(text.length, 'bytes;', updates, 'updates;', median(timesMs).toFixed(3), 'ms;', median(peakKiB), 'KiB')
  writeFileSync('build/stream-scale.json', JSON.stringify({meta, results}, null, 2) + '\n')
}
