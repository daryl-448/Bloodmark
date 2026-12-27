// The flat Wasm API is usable without React. Exercise the actual buffer
// contract (including short writes and retries) separately from the DOM.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import { readFileSync } from 'node:fs'
import { createInterface } from 'node:readline'
import test from 'node:test'

const batch = process.env.ORACLE_WASM || 'build/bloodmark-fast.wasm'
const live = process.env.LIVE_WASM || 'build/bloodmark-live.wasm'
const capacity = 256 * 1024
const invalid = 0xffffffff

function load(file) {
  const module = new WebAssembly.Module(readFileSync(file))
  assert.deepEqual(WebAssembly.Module.imports(module), [])
  const api = new WebAssembly.Instance(module).exports
  api.__wasm_call_ctors?.()
  return api
}

function buffers(api) {
  const src = api.blood_alloc(capacity, 16) >>> 0
  const dst = api.blood_alloc(capacity, 16) >>> 0
  assert(src && dst)
  const bytes = (ptr, n) => Buffer.from(api.memory.buffer, ptr, n)
  return {
    src, dst, bytes,
    input(data) {
      assert(data.length <= capacity)
      bytes(src, data.length).set(data)
    },
    output(n) {
      assert(n <= capacity)
      return Buffer.from(bytes(dst, n))
    },
    free() {
      api.blood_free(src, capacity)
      api.blood_free(dst, capacity)
    },
  }
}

const docs = [
  ['# stable\n\n', 'unresolved [x]\n\n', 'next\n\n', '[x]: /url', ' not a title', '\n\n[x]: /ok\n'],
  ['- a\n- b\n\n', '1', '. ', 'maybe\n\n', 'x', 'y\n\n', 'end'],
  ['```js\nfoo', '\nbar', '\n', '<&>"', '`', '\r', '\n', '``', '`', 'x', '\n```\n'],
  ['a|b\n:-|-:\nx|1', '\ny', '|2', '\nz|3\nw|', '4', '\n\n', '[^a]\n\n[^a]: body'],
  ['\uFEFF', 'title\r', '\n===\r\n', '>\t', '\u0000', '\ud83d\ude80', '\n\r', '\n'],
  ['# title\n\n', '~~~\n', '<&>'.repeat(3000), '\nline', '\n~~~\n\n', 'last'],
]

test('every prefix, including retries and malformed input, is transactional', () => {
  const api = load(live), oracle = load(batch)
  const b = buffers(api), ref = buffers(oracle)
  const size = api.state_size()
  const state = api.blood_alloc(size, 16) >>> 0
  const snapshot = () => Buffer.from(b.bytes(state, size))
  const preview = (n, cap) => api.preview(state, b.src, n, b.dst, cap) >>> 0
  let retries = 0
  for (const chunks of docs) {
    b.bytes(state, size).fill(0)
    let stable = Buffer.alloc(0), previous = 0, text = ''
    for (const chunk of chunks) {
      text += chunk
      const data = Buffer.from(text)
      const before = snapshot(), saved = b.output(previous)
      b.input(Buffer.concat([data, Buffer.from([0xff])]))
      assert.equal(preview(data.length + 1, capacity), invalid)
      assert.deepEqual(snapshot(), before)
      assert.deepEqual(b.output(previous), saved)

      const needed = preview(data.length, 0)
      assert(needed <= capacity)
      if (needed) {
        assert.deepEqual(snapshot(), before)
        assert.equal(preview(data.length, needed - 1), needed)
        assert.deepEqual(snapshot(), before)
        assert.deepEqual(b.output(previous), saved)
        assert.equal(preview(data.length, capacity), needed)
        retries++
      }
      const [next, committed, reset] = new Uint32Array(api.memory.buffer, state, 3)
      assert(next <= data.length && committed <= needed)
      if (reset) stable = Buffer.alloc(0)
      const rendered = b.output(needed)
      ref.input(data)
      const expected = ref.output(oracle.render(ref.src, data.length, ref.dst, capacity) >>> 0)
      assert.deepEqual(Buffer.concat([stable, rendered]), expected)
      stable = Buffer.concat([stable, rendered.subarray(0, committed)])
      previous = needed
    }
  }
  assert(retries > 20)
  api.blood_free(state, size)
  b.free()
  ref.free()
})

test('independent mounts reuse the Wasm heap after warmup', () => {
  const api = load(live)
  const data = docs.map(parts => Buffer.from(parts.join('')))
  const size = api.state_size()
  function cycle() {
    const b = buffers(api)
    const state = api.blood_alloc(size, 16) >>> 0
    for (const doc of data) {
      b.bytes(state, size).fill(0)
      b.input(doc)
      const n = api.preview(state, b.src, doc.length, b.dst, capacity) >>> 0
      assert(n > 0 && n <= capacity)
    }
    api.blood_free(state, size)
    b.free()
  }
  for (let i = 0; i < 20; i++) cycle()
  const warm = api.memory.buffer.byteLength
  for (let i = 0; i < 500; i++) cycle()
  assert.equal(api.memory.buffer.byteLength, warm)
})

// DOM equality can mask byte differences (for example, HTML normalizes
// line endings). Also compare the raw Wasm window and the CLI wire format
// against a fresh one-shot render before submitting the next 20 bytes.
if (process.argv.includes('--reply')) test('100k reply: CLI, Wasm and batch agree at every update',
  {timeout: 60_000}, async t => {
    const { replies } = await import('../bench/engines.mjs')
    const doc = Buffer.from(replies().find(d => d.name === 'long-100k').text)
    assert.equal(doc.length, 100643)
    assert(doc.every(byte => byte < 128))
    const api = load(live), oracle = load(batch)
    const b = buffers(api), ref = buffers(oracle)
    const size = api.state_size(), state = api.blood_alloc(size, 16) >>> 0
    b.bytes(state, size).fill(0)
    b.input(doc)
    ref.input(doc)
    const child = spawn(process.env.BLOODMARK_BIN || 'build/bloodmark', ['--gfm', '--live'])
    const closed = once(child, 'close')
    t.after(() => child.kill())
    const lines = createInterface({input: child.stdout, crlfDelay: Infinity})[Symbol.asyncIterator]()
    const read = async () => {
      const row = await lines.next()
      assert(!row.done)
      return JSON.parse(row.value)
    }
    const output = Buffer.alloc(capacity), cli = Buffer.alloc(capacity)
    let stable = 0, length = 0, consumed = 0, patches = 0, bytes = 0
    for (let i = 0; i < doc.length; i += 20) {
      const end = Math.min(doc.length, i + 20)
      child.stdin.write(doc.subarray(i, end))
      while (consumed < end) {
        const row = await read()
        assert(!row.done && row.input_bytes > consumed && row.input_bytes <= end)
        assert(row.keep_bytes >= 0 && row.keep_bytes <= length)
        const suffix = Buffer.from(row.html)
        length = row.keep_bytes + suffix.length
        cli.set(suffix, row.keep_bytes)
        consumed = row.input_bytes
        patches++
        bytes += suffix.length
      }
      const n = api.preview(state, b.src, end, b.dst, capacity) >>> 0
      const [, committed, reset] = new Uint32Array(api.memory.buffer, state, 3)
      if (reset) stable = 0
      output.set(b.output(n), stable)
      const expected = ref.output(oracle.render(ref.src, end, ref.dst, capacity) >>> 0)
      assert(output.subarray(0, stable + n).equals(expected), 'Wasm at byte ' + end)
      assert(cli.subarray(0, length).equals(expected), 'CLI at byte ' + end)
      stable += committed
    }
    child.stdin.end()
    assert.deepEqual(await read(), {input_bytes: doc.length, keep_bytes: length, html: '', done: true})
    assert.equal((await lines.next()).done, true)
    assert.deepEqual(await closed, [0, null])
    const hash = createHash('sha256').update(cli.subarray(0, length)).digest('hex')
    assert.equal(hash, 'c984f2b71f452994f2fdc2c7f03d3564ab39ca26ac3ef526d14f2502adf915a9')
    t.diagnostic(patches + ' patches, ' + bytes + ' suffix bytes, ' + length + ' final bytes')
    api.blood_free(state, size)
    b.free()
    ref.free()
  })
