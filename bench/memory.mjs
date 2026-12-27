import assert from 'node:assert/strict'
import { execFile } from 'node:child_process'
import { writeFileSync } from 'node:fs'
import { promisify } from 'node:util'
import { corpus } from './corpus.mjs'
import { engines, environment, hash, native } from './setup.mjs'
import { mismatches } from './engines.mjs'

assert.equal(process.platform, 'linux', 'Peak RSS measurement requires Linux and GNU time')
const exec = promisify(execFile)
const meta = { ...environment, samples: 7, measurement: 'GNU time %M, fresh process, KiB' }
const input = name => corpus.find(row => row.name === name)
const docs = [
  { name: 'empty', text: '' },
  input('commonmark-spec'),
  { name: 'mixed-1m', text: (input('answer-20k').text + '\n\n').repeat(52) },
  { name: 'inline-1m', text: input('inline').text.repeat(30) },
]

async function measure(engine, text, dialect) {
  const args = engine === 'flowdown'
    ? [process.execPath, 'bench/engines.mjs', dialect]
    : [native[engine], dialect, '0']
  const p = exec('/usr/bin/time', ['-f', 'rss=%M', ...args], {timeout: 60_000, maxBuffer: 64 << 20})
  p.child.stdin.end(text || undefined)
  const {stdout, stderr} = await p
  const peak = Number(stderr.trim().match(/rss=(\d+)$/)?.[1])
  assert(peak > 0, 'Could not read peak RSS: ' + stderr)
  return {html: stdout, peak}
}

const results = []
for (const {name, text, dialect = 'gfm'} of docs) {
  const row = { name, dialect, bytes: Buffer.byteLength(text), sha256: hash(text) }
  const outputs = {}
  for (const engine of engines) row[engine] = {peakKiB: []}
  for (let i = 0; i < meta.samples; i++) {
    for (let j = 0; j < engines.length; j++) {
      const engine = engines[(i + j) % engines.length]
      const {html, peak} = await measure(engine, text, dialect)
      if (i === 0) {
        assert.equal(!html, !text)
        outputs[engine] = html
        row[engine].outputSha256 = hash(html)
        row[engine].outputBytes = Buffer.byteLength(html)
      } else {
        assert.equal(row[engine].outputSha256, hash(html))
      }
      row[engine].peakKiB.push(peak)
    }
  }
  assert(outputs.bloodmark === outputs.flowdown, 'Flowdown output mismatch: ' + name)
  if (outputs.bloodmark !== outputs.md4c) {
    assert.deepEqual(await mismatches([{n: name, html: outputs.bloodmark, actual: outputs.md4c}]), [])
  }
  for (const engine of engines) {
    const sorted = row[engine].peakKiB.toSorted((a, b) => a - b)
    row[engine].medianMiB = sorted[Math.floor(sorted.length / 2)] / 1024
  }
  console.log(name.padEnd(18), engines.map(e => e + ' ' + row[e].medianMiB.toFixed(2)).join('   '), 'MiB')
  results.push(row)
}
writeFileSync('build/memory.json', JSON.stringify({meta, results}, null, 2) + '\n')
