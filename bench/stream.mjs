import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { cpus, platform, release, arch } from 'node:os'
import { createHash } from 'node:crypto'
import { gzipSync } from 'node:zlib'
import { mismatches, replies, run } from './engines.mjs'
import { hash } from '../.deps/flowdown/packages/flowdown/test/random.ts'

const ui = process.argv.includes('--ui')
const upstream = JSON.parse(readFileSync('.deps/flowdown/bench/results/latest.json'))
const ref = upstream.rows.find(r => r.renderer === 'flowdown' && r.scenario === 'long-100k' && r.pattern === 'frame')
const doc = replies().find(s => s.name === ref.scenario).text
assert.equal(hash(doc), upstream.meta.corpus[ref.scenario])
assert.equal(doc.length, ref.chars)
assert.equal(Buffer.byteLength(doc), ref.chars)
assert.equal(Math.ceil(doc.length / 20), ref.updates)
writeFileSync('build/stream-input.md', doc)
if (process.argv.includes('--fixture')) process.exit(0)
const median = xs => xs.toSorted((a, b) => a - b)[Math.floor(xs.length / 2)]
const sha = data => createHash('sha256').update(data).digest('hex')
const html = await run('build/bloodmark', ['--gfm'], doc)
const meta = {
  date: new Date().toISOString(), cpu: cpus()[0].model, node: process.version,
  os: [platform(), arch(), release()].join(' '),
  affinity: platform() === 'linux'
    ? readFileSync('/proc/self/status', 'utf8').match(/Cpus_allowed_list:\s*(.+)/)?.[1] : undefined,
  blood: (await run(process.env.BLOOD || '.tools/blood', ['--version'], '')).trim(),
  flowdown: (await run('git', ['-C', '.deps/flowdown', 'rev-parse', 'HEAD'], '')).trim(),
  scenario: ref.scenario, chars: doc.length, updates: ref.updates,
  inputHash: hash(doc), sha256: sha(doc), htmlBytes: Buffer.byteLength(html), htmlSha256: sha(html),
}
const raw = {meta}
if (!ui) {
  const exe = readFileSync('build/bloodmark')
  raw.cli = {bytes: exe.length, gzipBytes: gzipSync(exe, {level: 9}).length, sha256: sha(exe)}
  const [emissions, firstAtChar, beforeFinishBytes, totalBytes] =
    (await run('build/stream', ['check'], doc)).trim().split(' ').map(Number)
  assert.equal(totalBytes, meta.htmlBytes)
  raw.progress = {emissions, firstAtChar, beforeFinishBytes, totalBytes}
  console.log(raw.progress)
  const [updates, changed, patchBytes, fullBytes] =
    (await run('build/stream', ['check-live'], doc)).trim().split(' ').map(Number)
  assert.equal(updates, ref.updates)
  assert.equal(changed, ref.updates)
  raw.preview = {updates, changed, patchBytes, fullBytes}
  console.log(raw.preview)
  const modes = [['feed', 250], ['prefix', 1], ['live', 30], ['apply', 30]]
  if (process.argv.includes('--md4c')) {
    const binary = readFileSync('build/md4c')
    const actual = await run('build/md4c', ['gfm', '0'], doc)
    assert.deepEqual(await mismatches([{n: 1, html, actual}]), [], 'Different normalized final HTML')
    meta.md4c = {
      commit: (await run('git', ['-C', '.deps/md4c', 'rev-parse', 'HEAD'])).trim(),
      cc: (await run(process.env.CC || 'cc', ['--version'])).split('\n')[0],
      arch: process.env.MD_ARCH, sha256: sha(binary), bytes: binary.length,
      htmlBytes: Buffer.byteLength(actual), htmlSha256: sha(actual), normalizedMatch: true,
    }
    modes.push(['md4c', 1])
  }
  for (const [mode, iterations] of modes) {
    const timesMs = []
    let checksum
    for (let i = 0; i < 15; i++) {
      const report = mode === 'md4c'
        ? await run('build/md4c', ['gfm', String(iterations), '20'], doc)
        : await run('build/stream', [mode, String(iterations)], doc)
      const [ns, total, final] = report.trim().split(' ').map(Number)
      assert(ns > 0 && total > 0)
      if (mode === 'md4c') assert.equal(final, meta.md4c.htmlBytes)
      else if (mode !== 'feed') assert.equal(total, (fullBytes + totalBytes) * iterations)
      checksum ??= total
      assert.equal(total, checksum)
      timesMs.push(ns / (iterations * 1e6))
    }
    raw[mode] = {iterations, checksum, timesMs, medianMs: median(timesMs)}
    console.log(mode, raw[mode].medianMs.toFixed(3), 'ms per reply')
  }
} else {
  const bun = async (...args) => JSON.parse(await run(process.env.BUN || 'bun', ['--no-install', ...args], ''))
  raw.published = {cpu: upstream.meta.cpu, runtime: upstream.meta.runtime, ...ref}
  raw.size = await bun('bench/ui/size.mjs')
  console.log('Gzipped bytes:', raw.size)
  writeFileSync('build/stream-final.html', html)
  raw.verification = await bun('bench/ui/cell.mjs', 'verify')
  console.log('Verified:', raw.verification)
  const names = ['flowdown', 'bloodmark', 'fast']
  const samples = Object.fromEntries(names.map(name => [name, []]))
  for (let pass = 0; pass < upstream.meta.passes; pass++) {
    // One fresh process per renderer per pass, as in the upstream cell runner.
    for (let j = 0; j < names.length; j++) {
      const name = names[(pass + j) % names.length]
      const cell = await bun('bench/ui/cell.mjs', name, String(upstream.meta.runs))
      assert.equal(cell.row.timedOut, false)
      assert.equal(cell.row.updates, ref.updates)
      assert.equal(cell.row.drawnShare, 100)
      assert.equal(cell.samples.length, upstream.meta.runs)
      assert(cell.samples.every(sample => sample.updates === ref.updates && sample.nodes > 1))
      if (name === 'flowdown') assert.equal(cell.row.version, ref.version)
      samples[name].push(cell)
      console.log('Pass', pass + 1, name, cell.row.totalMs.toFixed(2), 'ms')
    }
  }
  raw.renderers = {}
  for (const [name, passes] of Object.entries(samples)) {
    const stat = key => median(passes.map(p => p.row[key]))
    raw.renderers[name] = {
      medianMs: stat('totalMs'), p95Ms: stat('p95'), maxMs: stat('max'),
      mountMs: stat('mountMs'), finishMs: stat('finishMs'), nodes: stat('nodes'), passes,
    }
    console.log('Median', name, stat('totalMs').toFixed(2), 'ms')
  }
  const diagnostic = await bun('bench/ui/cell.mjs', 'profile', '5')
  assert.equal(diagnostic.row.timedOut, false)
  writeFileSync('build/stream-profile.json', JSON.stringify(diagnostic, null, 2) + '\n')
}
writeFileSync(ui ? 'build/stream-ui.json' : 'build/stream-native.json', JSON.stringify(raw, null, 2) + '\n')
