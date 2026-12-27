// Run outside the timer. Compare the actual React commit with a fresh
// parse of each checked prefix, not a second incremental implementation.
import { createElement } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import { prefixes } from '../.deps/flowdown/packages/flowdown/test/chunks.ts'
import { seeded } from '../.deps/flowdown/packages/flowdown/test/random.ts'
import { scenarios, scaling, codeScaling } from '../.deps/flowdown/packages/flowdown/test/replies.ts'

function check(ok, message) {
  if (!ok) throw new Error(message)
}

export async function checkDOM({Live, original, suite, examples, idle, full, all, edges, firstSeed, count}) {
  const expected = document.createElement('div')
  const root = document.createElement('main')
  document.body.append(root)
  const app = createRoot(root)
  let draws = 0, checks = 0, changes = 0
  function expectDOM(host, text, label) {
    const html = original(text)
    expected.innerHTML = html
    const actual = host.innerHTML, want = expected.innerHTML
    if (actual !== want) {
      let i = 0
      while (actual[i] === want[i]) i++
      const context = s => JSON.stringify(s.slice(Math.max(0, i - 80), i + 100))
      throw Error(label + ' DOM mismatch at ' + i + '\nactual: ' + context(actual) + '\nexpected: ' + context(want))
    }
    checks++
    return html
  }
  function draw(text, streaming = true) {
    flushSync(() => app.render(createElement(Live, {text, streaming})))
    check(root.childNodes.length === 1, 'single mount')
    draws++
    return root.firstChild
  }

  // Late definitions, replacement edits, truncations and a split surrogate.
  const edits = [
    '', 'hello', 'world', '', '# H\n\n[go]', '# H\n\n[go]\n\n[go]: /a',
    '# H\n\n[go]\n\n[go]: /b', '# H\n\n[go]', 'plain\n\ntext', 'plain\n\n', '',
    '\uFEFF# BOM\r', '\uFEFF# BOM\r\n', '\uFEFF# BOM\r\n\n\uFEFFx',
    'x\ud83d', 'x\ud83d\ude80', 'x\ud83d\ude80\n\nnext', 'a\u0000b',
  ]
  for (const text of edits) expectDOM(draw(text), text, JSON.stringify(text))

  // The serializer can produce CR from a numeric character reference.
  // HTML parsing normalizes CR and CRLF; a DOM text operation does not.
  for (const start of ['hello', '> hello', '- hello', 'a|b\n-|-\nx|hello']) {
    let text = start
    expectDOM(draw(text), text, 'before a character reference')
    for (const suffix of ['&#13;', '&#10;', ' after', '&#xD;now', '\n']) {
      text += suffix
      expectDOM(draw(text), text, JSON.stringify(text))
    }
  }

  // A new prefix must update the mounted document, not swap everything out.
  const keep = '# Keep\n\n'
  const mount = draw(keep)
  const heading = mount.firstElementChild
  const fence = keep + '~~~html\n<i>'
  draw(fence)
  const code = draw(fence + 'a').querySelector('code')
  check(code, 'missing code block')
  const highlighted = fence + 'a & "</code>" \u2603\n\n'
  expectDOM(draw(highlighted), highlighted, 'verbatim text, not HTML')
  check(mount.firstElementChild === heading, 'lost stable heading')
  check(mount.querySelector('code') === code, 'lost code node')
  const grid = highlighted + '~~~\n\nkey|value\n---|---\nfoo|one\nbar|tw'
  const firstRow = draw(grid).querySelector('tbody tr')
  check(firstRow, 'missing first table row')
  expectDOM(draw(grid + 'o\nnext|c'), grid + 'o\nnext|c', 'retained row')
  check(mount.firstElementChild === heading, 'lost stable heading')
  check(mount.querySelector('tbody tr') === firstRow, 'lost first row')
  draw('')

  const list = '- fixed\n- another\n  - child\n  - partial'
  const fixed = draw(list).querySelector('li')
  check(fixed, 'missing first item')
  const growing = list + ' *word*\n  - new\n- next\n  - a\n  - b'
  expectDOM(draw(growing), growing, 'several nested siblings')
  check(mount.querySelector('li') === fixed, 'replaced an unrelated list item')
  const closed = growing + '\n\nbreak\n\n- other\n  - nested'
  expectDOM(draw(closed), closed, 'a new list after an interruption')
  draw('')

  const firstNote = 'Title [^n]\n\n[^n]: A **note**.\n\nFirst [^n].\n\n'
  const section = draw(firstNote).querySelector('section')
  check(section, 'missing footnotes')
  const withNote = firstNote + 'And more [^n].\n\nAgain [^n] [^n].'
  expectDOM(draw(withNote), withNote, 'add three backlinks in one update')
  check(mount.querySelector('section') === section, 'lost footnotes')
  draw('')

  const traps = [
    '# Stable\n\n> [!TIP]\n> x\n\nAfter.\n\n[!TIP]: /before "title"\n',
    '[a][b] [b] [^one]\n\n[^one]: [n][b]\n\n[b]: /dest\n\n[^two]: note\n',
    '[ref]:\r\n <https://example.com/a>\r\n "title"\r\n\r\nSee [ref].',
    '[a]: /one\n\n[a]\n\n[a]: /two\n\n[a]\n',
    'cap\n---\n\n* one\n\n  cont\n* two\n    * deep\n\n# end',
    '- first\n- second\n\n  1. a\n  2. b\n\n- last\n\nend',
    '> outer\n> > inner\nlazy\n\n> next\n\nouter',
    '~~~lang\r\ntext `</code>`\r\n\n~~~\n\n```js\n<&>\n```\n',
    '~~~tsx\nconst value = <div title="A &amp; B">&&&</div>\n\n</code></pre>\n\u00e9\uFEFF\r\n~~~\n',
    'A|B\n:-|-:\n`a\\|b`|*b*\nc|d\ne\n\nnext\n',
    'a  \n\n    four\n\n    more\n\n# done\n',
    'a\n\n<script>alert(1)</script>\n\n[bad](javascript:alert) &amp; &lt;b&gt;',
    '**strong** ~~gone~~ _next_ and ``code`x``\n\n\\*a* <a@b.co> www.test.org\n',
    '\u00df \u03c3\u03b9\u03b3\u03bc\u03b1 \u4e2d\u6587 \ud83d\udc4b\n\nx\u0000y\r\n\r\n\uFEFFno\n',
    '<div>\n\n <!-- -->\n\n</div>\n\n&nbsp; &#33; A & B *space*',
    '[ok]: /url\n\n[ok] and one.\n\n[ok] and two.\n\n[ok] and **three**.\n\n# Four *ok*\n',
    '> **A**\n>\n> **B**\n>\n> ![txt](url) *C* [D](url)\n>\n> [x]\n\n> End [x].\n\n[x]: /link\n',
    '[a](b) *x* ~~hi~~ ![alt](img) with `tick`\n<br>\n\n[link](https://a.co) *new*.\n',
    '[ok]: /foo\n\n# Title\n\n<div>hi</div>\n\n<script>\n</script>\n\nA [new][ok] line\n\n<hr>\n',
    '[^a] [^b]\n\n[^a]: One.\n\n[^b]: Two.\n\np [^b] then [^a].\n\n> [^a] and [^b]\n',
    '[^a]\n\n[^a]: Note **here**.\n\nStart a paragraph.\n\nMore [^a]. And [^a] again.\n',
  ]
  for (const [n, doc] of traps.entries()) {
    for (let i = 0; i <= doc.length; i++) {
      const text = doc.slice(0, i)
      expectDOM(draw(text), text, 'case ' + n + ' update ' + i)
    }
    expectDOM(draw(doc, false), doc, 'finish ' + n)
  }

  // Two components must not share checkpoints even when they use one module.
  const a = traps[0], b = traps[7]
  for (let i = 1; i <= Math.max(a.length, b.length); i++) {
    const texts = [a.slice(0, i), b.slice(0, i)]
    flushSync(() => app.render(texts.map((text, key) => createElement(Live, {text, key, streaming: true}))))
    check(root.childNodes.length === 2, 'parallel mounts')
    texts.forEach((text, j) => expectDOM(root.childNodes[j], text, 'pair ' + j + '/' + i))
  }
  flushSync(() => app.render(null))

  // Exercise different joins between valid and partial constructs. Each seed
  // fixes both the source and the boundaries so a failure can be replayed.
  const pieces = [
    ...traps, '\n', '\n\n', '\r', '\r\n', '\t', '\0', '   ', '    ', '> ', '- ', '1. ', '[x]',
    '[x]: /u', 'a|b\n:-|-:\n', '| a | b |', '|', '\\|', '<', '>', '## ', '___', '===',
    '\uFEFF', '\ud83d\ude80', ' *x* ', '[^a]: y', '[^a]', '&lt;', '&amp;', '~~~', 'www.x.org',
  ]
  for (let seed = firstSeed; seed < firstSeed + count; seed++) {
    const r = seeded(seed)
    const doc = Array.from({length: r.int(4, 28)}, () => r.pick(pieces)).join('')
    draw('')
    const steps = prefixes(doc, r.pick(['token', 'frame', 'line']), seed)
    for (const [i, text] of steps.entries()) {
      expectDOM(draw(text), text, 'seed ' + seed + ' step ' + i)
    }
    if (seed % 20 === 0) await idle()
  }
  if (count) console.log(count, 'seeded documents from', firstSeed)

  // Exercise long open roots, late corrections and chunk boundaries that the
  // published replay does not cover. These are never timed as benchmark rows.
  if (edges) {
    // Hosts sometimes replace an earlier span, then resume streaming. Cut
    // at UTF-16 offsets, including between a surrogate pair or CR and LF.
    const random = seeded(4297)
    const fragments = [...pieces, '&#13;', '&#xA;', '\ud83d', '\ude80', '\r&#13;\n']
    let edited = ''
    for (let i = 0; i < 1024; i++) {
      const begin = i % 3 ? edited.length : random.int(0, edited.length)
      const end = random.int(begin, edited.length)
      const insert = i % 9 ? random.pick(fragments) : ''
      edited = edited.slice(0, begin) + insert + edited.slice(end)
      expectDOM(draw(edited), edited, 'replacement stream ' + i)
      if (i % 128 === 127) await idle()
    }
    console.log('1024 mixed edits and appends')

    // More input can make earlier links affordable even if the new bytes
    // contain no definitions. Force large Wasm growth and a retry at once.
    let budget = '[b]: https://example.com/' + 'a'.repeat(8000) + '\n\n'
    expectDOM(draw(budget), budget, 'large definition')
    budget += '[b] '.repeat(160) + '\n\n'
    const links = draw(budget).querySelectorAll('a').length
    expectDOM(root.firstChild, budget, 'exhausted link budget')
    check(links > 0 && links < 160, 'expected blocked uses')
    for (const suffix of ['z'.repeat(4000), 'z'.repeat(20000), '\n\nFinal [b].']) {
      budget += suffix
      const current = draw(budget)
      expectDOM(current, budget, 'growing link budget')
      check(current.querySelectorAll('a').length > links, 'an old reference was not restored')
    }

    const repeat = (s, n = 300) => s.repeat(n)
    const cases = {
      'inline-fences': '````js\n' + repeat('const s = `<b>&amp; ${name}</b>`;\r\n  ```\n') + '````\n\nNext.',
      'normalized-code': '~~~html\r' + repeat(' <a href="x">\0\ufeff\u4e2d\ud83d\ude80</a> ~~\r\n') + '\n~~~\r',
      'late-link': repeat('A [link][x] and a [y].\n\n') + '[X]: /one\n\n[y]: /two "three"\n',
      'early-link': '[a]: https://example.com\n\n' + repeat('Read [a] and `text`.\n\n'),
      'code-after-link': '[a]: /target\n\nRead [a].\n\n~~~tsx\n' +
        repeat('const key = <div>{a && items[0]}</div>;\n') + '~~~\n\nSee [a].',
      'backlinks': 'See [^a].\n\n[^a]: A [^b].\n\n[^b]: B [^a].\n\n' + repeat('Again [^a] [^b].\n\n', 160),
      'loose-at-end': repeat('- [x] **Task** with [link](/u)\n') + '\n  Second paragraph.\n\n- Final.\n',
      'nested-list': repeat('- [x] Done\n  - Level two\n    1. Number\n    2. Again\n  - Next\n', 120) +
        '\n\nEnd\n\n- Another\n  - One more',
      'nested-quote': repeat('> a\n>\n> > b\n> > - c\n>\n> d *e*\n>\n') + '\n# Finish',
      'wide-table': repeat('a|', 24) + '\n' + repeat(':--|', 24) + '\n' +
        repeat('one|two|three|\n', 70) + repeat('a|', 24) + '\n\nNext.',
      'mixed-newlines': 'key|value\r\n:-|-:\r\n' + repeat('one|a\r\ntwo|a\0b\rthree|**3**\n', 90) + '\r\nEnd',
      'unicode-words': repeat('\u65e5\u672c\u8a9e\u3002 \u00e9, \u03a3\u03c3 \u00df\u0301\u00a0\ud83d\ude80. ') + 'www.site.net',
      'adjacent-marks': repeat('Some **bold** text and [a](u) with `x`. ') + '\n---\n',
      'bare-urls': repeat('See https://a.example.org/ and mail a@x.com or visit www.site.net now. ') + '\n',
    }
    const before = checks
    for (const [name, doc] of Object.entries(cases)) {
      draw('')
      for (const [i, text] of prefixes(doc, 'frame').entries()) {
        expectDOM(draw(text), text, name + ' step ' + i)
        if (i % 100 === 99) await idle()
      }
      expectDOM(draw(doc, false), doc, name + ' finish')
      await idle()
    }
    console.log(Object.keys(cases).length, 'long roots,', checks - before, 'DOM checks')
  }

  // This checks prefix equality in the binding's fixed safe GFM mode.
  // Reference HTML compliance is measured separately by bench/spec.mjs.
  if (examples.length) {
    const before = checks
    for (const [i, [name, doc]] of examples.entries()) {
      let text = ''
      expectDOM(draw(text), text, name)
      for (const scalar of doc) {
        text += scalar
        expectDOM(draw(text), text, name + ' at ' + text.length)
      }
      if (i % 50 === 49) await idle()
    }
    check(checks - before === 46963, 'missing spec prefixes')
    console.log(examples.length, 'spec inputs,', checks - before, 'DOM checks')
    flushSync(() => app.render(null))
  }

  const docs = [...scenarios(), ...scaling(), ...codeScaling()]
  for (const {scenario, pattern, updates} of suite.rows.filter(r => r.renderer === 'flowdown')) {
    if (!all && scenario !== 'long-100k') continue
    const doc = docs.find(item => item.name === scenario)
    const steps = prefixes(doc.text, pattern)
    check(steps.length === updates, 'wrong update count ' + scenario)
    const start = checks
    let previous = ''
    function render(text, streaming = true) {
      if (!doc.history) return draw(text, streaming)
      flushSync(() => app.render([...doc.history, text].map((value, key) =>
        createElement(Live, {text: value, key, streaming: key === doc.history.length && streaming}))))
      check(root.childNodes.length === doc.history.length + 1, 'missing history')
      return root.lastChild
    }
    render('')
    const history = doc.history?.map((value, key) => {
      const node = root.childNodes[key]
      expectDOM(node, value, 'history mount ' + key)
      return node.firstChild
    })
    for (const [i, text] of steps.entries()) {
      const host = render(text)
      if (full || i % 149 === 0 || i === steps.length - 1) {
        const now = expectDOM(host, text, doc.name + ' update ' + (i + 1))
        if (doc.name === 'long-100k' && now !== previous) changes++
        previous = now
      }
      if (i % 200 === 199) await idle()
    }
    if (full && doc.name === 'long-100k') check(changes === 5033, 'not all 5033 updates changed HTML')
    const host = render(doc.text, false)
    doc.history?.forEach((value, key) => {
      check(root.childNodes[key].firstChild === history[key], 'replaced history ' + key)
      expectDOM(root.childNodes[key], value, 'history final ' + key)
    })
    expectDOM(host, doc.text, doc.name + ' finished')
    console.log(doc.name, pattern, steps.length, 'updates,', checks - start, 'DOM checks')
    flushSync(() => app.render(null))
    await idle()
  }
  flushSync(() => app.unmount())
  check(root.childNodes.length === 0, 'failed to unmount')
  console.log(draws, 'single renders,', checks, 'DOM checks, 0 mismatches')
  root.remove()
  return {draws, checks, changes}
}
