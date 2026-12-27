// Validate the saved measurements and print reproducible Markdown tables.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const file = process.argv[2] || 'build/results.json'
const {meta, results} = JSON.parse(readFileSync(file, 'utf8'))
const engines = ['bloodmark', 'md4c', 'flowdown']
const one = n => n.toFixed(1)
const ratio = n => n.toFixed(2) + 'x'
const geometricMean = xs => Math.exp(xs.reduce((s, x) => s + Math.log(x), 0) / xs.length)
const line = cells => console.log('| ' + cells.join(' | ') + ' |')

for (const row of results) {
  assert.equal(row.bloodmark.outputSha256, row.flowdown.outputSha256)
  assert.equal(row.bloodmark.outputSha256 === row.md4c.outputSha256, row.md4cMatch === 'exact')
  for (const engine of engines) {
    const m = row[engine]
    assert.equal(m.nsPerRender.length, meta.samples)
    assert(m.nsPerRender.every(n => Number.isFinite(n) && n > 0))
    const sorted = m.nsPerRender.toSorted((a, b) => a - b)
    const q = p => sorted[Math.round(p * (sorted.length - 1))]
    assert.equal(m.medianUs, q(0.5) / 1000)
    assert.equal(m.q1Us, q(0.25) / 1000)
    assert.equal(m.q3Us, q(0.75) / 1000)
    assert.equal(m.mbPerSec, row.bytes * 1000 / q(0.5))
  }
}

line(['Workloads', 'Count', 'Bloodmark', 'MD4C', 'Flowdown', 'B / MD4C', 'B / Flowdown'])
line([':--', '--:', '--:', '--:', '--:', '--:', '--:'])
for (const [name, docs] of [
  ['All', results],
  ['Flowdown replies', results.filter(x => x.group === 'replies')],
  ['Spec and READMEs', results.filter(x => x.group === 'documents')],
  ['Controls', results.filter(x => x.group === 'controls')],
  ['Same normalized HTML', results.filter(x => x.md4cMatch !== 'different')],
  ['Same HTML bytes', results.filter(x => x.md4cMatch === 'exact')],
]) {
  if (!docs.length) continue
  const [b, c, f] = engines.map(e => geometricMean(docs.map(r => r[e].mbPerSec)))
  line([name, docs.length, one(b), one(c), one(f), ratio(b / c), ratio(b / f)])
}

console.log()
line(['Input', 'Bytes', 'Bloodmark', 'MD4C', 'Flowdown', 'MD4C output'])
line([':--', '--:', '--:', '--:', '--:', ':--'])
for (const r of results) line([r.name, r.bytes, ...engines.map(e => one(r[e].mbPerSec)), r.md4cMatch])

console.log()
line(['Microseconds / render', 'Bloodmark', 'MD4C', 'Flowdown'])
line([':--', '--:', '--:', '--:'])
for (const r of results) {
  line([r.name, ...engines.map(e => {
    const {medianUs: m, q1Us: a, q3Us: b} = r[e]
    const digits = m < 10 ? 2 : 1
    return m.toFixed(digits) + ' (' + a.toFixed(digits) + ' to ' + b.toFixed(digits) + ')'
  })])
}
