import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { createInterface } from 'node:readline'
import { test } from 'node:test'
import { promisify } from 'node:util'

const cli = resolve(process.env.BLOODMARK_BIN || 'build/bloodmark')
const exec = promisify(execFile)

async function render(input, args = [], cwd) {
  const result = exec(cli, args, { cwd, timeout: 10_000, maxBuffer: 16 * 1024 * 1024 })
  result.child.stdin.end(input || undefined)
  const { stdout, stderr } = await result
  assert.equal(stderr, '')
  return stdout
}

test('help, invalid arguments, file errors, and malformed UTF-8', async () => {
  assert.match(await render('', ['--help']), /^Usage: bloodmark /)
  for (const args of [['--unknown'], ['a', 'b']]) {
    await assert.rejects(render('', args), {code: 2, stderr: /Unexpected argument:/})
  }
  await assert.rejects(render('', ['not-a-document-xyz.md']), {code: 1, stderr: /not-a-document-xyz/})
  for (const [bytes, at] of [[[0xff], 1], [[0xf0, 0x9f, 0x8e], 1], [[0xe2, 0x41, 0x80], 2]]) {
    await assert.rejects(render(Buffer.from([0x61, ...bytes])),
      {code: 1, stderr: 'bloodmark: invalid UTF-8 at byte ' + at + '\n'})
  }
})

test('file and stdin handle the same bytes, including flags after --', async t => {
  const cwd = await mkdtemp(join(tmpdir(), 'bloodmark-test-'))
  t.after(() => rm(cwd, {recursive: true, force: true}))
  const doc = '\ufeff# Title\r\n\r\n- [x] **done**\n\n[item]\n\n[item]: /dest\n'
  await writeFile(join(cwd, '--gfm'), doc)
  const file = await render('', ['--gfm', '--', '--gfm'], cwd)
  assert.equal(file, await render(doc, ['--gfm', '-']))
  assert.match(file, /<input checked="" disabled="" type="checkbox"> <strong>done<\/strong>/)
  assert.ok(!(await render('', ['--', '--gfm'], cwd)).includes('<input'))
  assert.equal(await render(''), '')
  assert.equal(await render('<b>hi</b>'), '<p>&lt;b&gt;hi&lt;/b&gt;</p>\n')
  assert.equal(await render('<b>hi</b>', ['--unsafe-html']), '<p><b>hi</b></p>\n')
})

test('stdin emits stable HTML before EOF, even with a split scalar and CRLF', {timeout: 5000}, async t => {
  const child = spawn(cli)
  t.after(() => child.kill())
  const exited = once(child, 'close')
  const chunks = child.stdout.iterator()
  const note = Buffer.from('\u{1f3b5}')
  child.stdin.write(Buffer.concat([Buffer.from('# First\r\n'), note.subarray(0, 2)]))
  let prefix = ''
  while (!prefix.endsWith('\n')) {
    const {done, value} = await chunks.next()
    assert.equal(done, false)
    prefix += value.toString()
  }
  assert.equal(prefix, '<h1>First</h1>\n')
  child.stdin.write(note.subarray(2))
  child.stdin.write(' [late]\r')
  child.stdin.end('\n\r\n[late]: /ok')
  const rest = []
  for await (const chunk of chunks) rest.push(chunk)
  assert.equal(Buffer.concat(rest).toString(), '<p>\u{1f3b5} <a href="/ok">late</a></p>\n')
  assert.deepEqual(await exited, [0, null])
})

test('live mode patches each visible prefix before EOF and revises earlier links', {timeout: 10_000}, async t => {
  const child = spawn(cli, ['--gfm', '--live', '-'])
  t.after(() => child.kill())
  const exited = once(child, 'close')
  const lines = createInterface({input: child.stdout, crlfDelay: Infinity})[Symbol.asyncIterator]()
  const symbol = Buffer.from('\u{1f3b5}')
  const pieces = [
    Buffer.concat([Buffer.from('# H\u00e9\r'), symbol.subarray(0, 2)]),
    Buffer.concat([symbol.subarray(2), Buffer.from(' See [x]')]),
    '\n\nnext', ' word', '\n\n[x]: /url', ' extra', '\r', '\n\r\n[x]: /final\n\n',
    '~~~html\n<b>', ' &amp; <div>\n', '~~~\n', '# end',
    '\n\none\u0085two\u2028three\u2029four\u2028 &#8232; \\u2028\n',
  ]
  let source = Buffer.alloc(0), view = Buffer.alloc(0), read = 0
  const next = async done => {
    const row = await lines.next()
    assert.equal(row.done, false)
    const {input_bytes, keep_bytes, html, done: finished} = JSON.parse(row.value)
    assert.equal(finished, done)
    assert(input_bytes >= read && input_bytes <= source.length)
    assert(keep_bytes >= 0 && keep_bytes <= view.length)
    if (!done) assert(input_bytes > read)
    else {
      assert.equal(html, '')
      assert.equal(keep_bytes, view.length)
    }
    read = input_bytes
    view = Buffer.concat([view.subarray(0, keep_bytes), Buffer.from(html)])
    const expected = await render(source.subarray(0, read), ['--gfm'])
    assert.deepEqual(view, Buffer.from(expected))
    return keep_bytes
  }
  let prior = 0
  for (const [i, piece] of pieces.entries()) {
    child.stdin.write(piece)
    source = Buffer.concat([source, Buffer.from(piece)])
    const complete = source.length - (i === 0 ? 2 : 0)
    let kept = 0
    while (read < complete) kept = await next(false)
    assert.equal(read, complete)
    if (piece === ' word') assert(kept > 0)
    if (piece === '\n\n[x]: /url') {
      assert(kept < prior)
      assert.match(view.toString(), /href="\/url"/)
    }
    if (piece === ' extra') assert.doesNotMatch(view.toString(), /href="\/url"/)
    prior = view.length
  }
  child.stdin.end()
  await next(true)
  assert.equal((await lines.next()).done, true)
  assert.deepEqual(await exited, [0, null])
})

test('live mode terminates empty and file inputs and rejects invalid UTF-8', async t => {
  assert.deepEqual(JSON.parse(await render('', ['--live'])),
    {input_bytes: 0, keep_bytes: 0, html: '', done: true})
  const cwd = await mkdtemp(join(tmpdir(), 'bloodmark-live-'))
  t.after(() => rm(cwd, {recursive: true, force: true}))
  const doc = '# A\n\n<b>hello</b> and \u4e2d\u6587\u0085\u2028\u2029\n'
  await writeFile(join(cwd, 'doc.md'), doc)
  const line = await render('', ['--live', 'doc.md'], cwd)
  assert.doesNotMatch(line, /[\u0085\u2028\u2029]/)
  const got = JSON.parse(line)
  assert.deepEqual(got, {input_bytes: Buffer.byteLength(doc), keep_bytes: 0,
    html: await render(doc), done: true})
  await assert.rejects(render(Buffer.from([0x61, 0xf0, 0x90]), ['--live']),
    {code: 1, stderr: /invalid UTF-8 at byte 1/})
})

test('deep nesting is iterative, including a long run of blank lines', async () => {
  const n = 50_000
  assert.equal(await render('>'.repeat(n) + 'x'), '<blockquote>\n'.repeat(n) +
    '<p>x</p>\n' + '</blockquote>\n'.repeat(n))
  assert.equal(await render('- '.repeat(n) + 'x\n' + '\n  \n'.repeat(n)),
    '<ul>\n<li>\n'.repeat(n - 1) + '<ul>\n<li>x</li>\n</ul>\n' + '</li>\n</ul>\n'.repeat(n - 1))
  assert.equal(await render('*a **a '.repeat(n) + 'z' + ' a** a*'.repeat(n)),
    '<p>' + '<em>a <strong>a '.repeat(n) + 'z' + ' a</strong> a</em>'.repeat(n) + '</p>\n')
})

test('unmatched runs, brackets, and failed URL probes do not rescan every suffix', async () => {
  const n = 50_000
  const ticks = Array.from({length: 999}, (_, i) => 'x' + '`'.repeat(i + 1)).join('')
  const brackets = '['.repeat(n) + ']'.repeat(n)
  assert.equal(await render(ticks), '<p>' + ticks + '</p>\n')
  assert.equal(await render(brackets + '\n\n[a]: /b'), '<p>' + brackets + '</p>\n')
  assert.equal(await render('_a '.repeat(n) + '[z](u)b* '.repeat(n)),
    '<p>' + '_a '.repeat(n) + '<a href="u">z</a>b* '.repeat(n).trimEnd() + '</p>\n')
  const urls = 'www._'.repeat(n) + 'x'
  assert.equal(await render(urls, ['--gfm']), '<p>' + urls + '</p>\n')
})

test('implicit table padding and repeated long references have an expansion budget', async () => {
  const wide = 'h|'.repeat(10_000) + '\n' + '-|'.repeat(10_000) + '\n' + 'x\n'.repeat(10_000)
  const table = await render(wide, ['--gfm'])
  assert.ok(table.startsWith('<table>') && table.endsWith('</table>\n'))
  assert.ok(table.length < 2_000_000)
  const repeated = '[x]: /' + 'a'.repeat(50_000) + '\n[x]'.repeat(50_000)
  const html = await render(repeated)
  assert.ok(html.includes('<a href=') && html.endsWith('[x]</p>\n'))
  assert.ok(html.length < 4_000_000)
})
