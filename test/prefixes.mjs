// Combine individually valid and incomplete constructs into longer documents.
// The native adapter checks three streaming APIs against a fresh render at
// every Unicode scalar boundary. Report a directly replayable failing seed.
import assert from 'node:assert/strict'
import { run } from '../bench/engines.mjs'

const atoms = [
  'a', 'b', '[a]', '[b][]', '![a]', '[p][b]', '[^a]', '[^b]', '***', '--', '``',
  ' &amp; ', ' <i> ', ' ](https://a.b)', '<x@a.org>', 'www.x.io', '\t', '\0', '\uFEFF',
  ' \u00df ', '\u1e9e', '\u4e2d\u6587', '\ud83d\ude80', '_', '\\', '~~', '|', ' \\| ',
  ' <https://x.y> ', ' *[a]* ', '<!--', ' -->', '[outer [a]](u)', '[!NOTE]',
]
const blocks = [
  '## [a]', '- [ ] [a]', '- [x] task', '+ x', '  * y', '  2. z', '> [^b]', '> > lazy',
  '    indented', '\tmore', '>', '   ', '<div>', '</div>', '===', '---', '***', '___',
  '```md', '```', ' ~~~', '~~~', '\uFEFFnew', '# [^a]', 'a|b|c\n:-|-:|:-:\nx|y',
  '| a | b |\n|--|--|\n| x \\| y |', '1|2|3', 'more|[a]|`b`', '|', 'a|b\n-|-\nx|y',
  '[a]: /v', '[b]: /url "title"', '[p]:\n <x>', '[a]: /u bad', '[\u00df]: /ss',
  '[^a]: [b][a] and [^b]', '[^b]: two', '[^a]: dupe', '    [b]: /nested', '[!note]: /alert',
  'a\n\nb', '[^a] [^b]\n\n', '[a] [b]\n\n', '[!NOTE]\n\nr', '[\u1e9e]',
]
const endings = ['\n', '\n', '\r\n', '\r', '\n\n', '\n', '']
const starts = ['', '', '', ' ', '> ', ' - ', '    ', '> > ', '  ', '1. ', '\t']

function random(seed) {
  let n = seed
  return max => {
    n = (Math.imul(n, 1664525) + 1013904223) >>> 0
    return Math.floor(n * max / 2 ** 32)
  }
}

function document(seed) {
  const next = random(seed)
  const pick = v => v[next(v.length)]
  let doc = ''
  const count = 3 + next(18)
  for (let i = 0; i < count; i++) {
    doc += pick(starts)
    if (next(3)) doc += pick(blocks)
    else for (let j = 1 + next(8); j; j--) doc += pick(atoms)
    doc += pick(endings)
  }
  return doc
}

// A resolved mark may be nested in a much earlier, still-open delimiter,
// link, code span or HTML tag. Force those interactions on one long line.
function paragraph(seed) {
  const next = random(seed)
  const pick = v => v[next(v.length)]
  const inline = [
    'more', '**a**', '*[link](u)*', '_e_', '~~old~~', '***a***', '*a **b** c*',
    '[alt](x)', '![img](foo)', '[link](javascript:abc)', '\x60tick\x60', '<b>x</b>',
    'www.test.net', 'name@example.org', '<https://example.com>', '\\<', 'x &amp; y',
    'A\\*B', '\u00df', '\u4e2d\u6587', '\ud83d\ude80', 'a\tb',
  ]
  const [open, close] = pick([
    ['', ''], ['*', '*'], ['**', '**'], ['[', '](url)'], ['[abc](', ')'],
    ['\x60', '\x60'], ['\x60\x60', '\x60\x60'], ['![', '](x)'], ['<a title="', '">'],
    ['<!-- ', ' -->'], ['[x](u "', '")'], ['~~', '~~'], ['<', '>'], ['_', '_'],
  ])
  let doc = 'This paragraph begins with ' + pick(inline) + ' '
  if (next(2)) doc += open
  else doc += 'already closed **word**. '.repeat(11) + open
  while (doc.length < 360) doc += pick(inline) + pick([' ', '   ', '\t', ' x ', '. ', ''])
  doc += ' [test](url) text ' + close + ' ' + pick(atoms) + ' ' + pick(inline)
  return doc + pick(['', '  \nend', '\n---\n', '\r\n\r\n[a]: /target', '\n# Break', '\0next'])
}

const policy = process.env.TRUSTED === '0' ? 'safe' : 'trusted'
const first = Number(process.env.FIRST_SEED ?? 0)
const count = Number(process.env.SEEDS ?? 1000)
assert(Number.isSafeInteger(first) && first >= 0 && Number.isSafeInteger(count) && count > 0)
const oracle = process.env.ORACLE_CASES
async function check(dialect, docs, label) {
  let output
  try {
    output = await run('build/cases', [dialect, 'splits', policy], JSON.stringify(docs))
  } catch (error) {
    const index = Number(/input (\d+)/.exec(error.stderr)?.[1] || 1) - 1
    throw Error(dialect + ' ' + label(index) + ' ' + error.stderr?.trim() +
      '\n' + JSON.stringify(docs[index]), {cause: error})
  }
  const actual = JSON.parse(output)
  assert.equal(actual.length, docs.length)
  if (oracle) {
    const reference = JSON.parse(await run(oracle, [dialect, 'batch', policy], JSON.stringify(docs)))
    assert.deepEqual(actual, reference, dialect + ' ' + label(0) + ': batch behavior changed')
  }
  return docs.reduce((total, doc) => total + Array.from(doc).length + 1, 0)
}

// Split every run in a potential opening or closing fence. This also
// exercises skipping the LF of a CRLF split between separate feed calls.
function* fences() {
  for (const marker of ['\x60', '~']) {
    for (const width of [3, 4, 7]) {
      for (const eol of ['\n', '\r\n', '\r']) {
        const open = marker.repeat(width) + 'plain' + eol + 'body' + eol
        for (const prefix of ['', '  ', '   ', '    ', '\t', 'x', '\0', 'a<&>', 'a' + marker]) {
          for (const n of new Set([1, 2, width - 1, width, width + 2])) {
            for (const suffix of ['', ' ', '\t', 'x', '   <', ' \0', ' ' + marker]) {
              yield open + prefix + marker.repeat(n) + suffix + eol + 'not code?' + eol +
                marker.repeat(width) + eol + 'end'
            }
          }
        }
      }
    }
  }
}

for (const dialect of ['commonmark', 'gfm']) {
  const rich = process.argv.includes('--paragraphs')
  const generate = rich ? paragraph : document
  let prefixes = 0
  for (let start = first; start < first + count; start += 128) {
    const docs = Array.from({length: Math.min(128, first + count - start)}, (_, i) => generate(start + i))
    prefixes += await check(dialect, docs, i => 'seed ' + (start + i))
  }
  console.log(dialect, policy, count, rich ? 'paragraphs' : 'documents', 'from seed', first, prefixes, 'prefixes; no mismatches')
  if (process.argv.includes('--fences')) {
    let n = 0
    const docs = Array.from(fences())
    for (let i = 0; i < docs.length; i += 128) {
      n += await check(dialect, docs.slice(i, i + 128), j => 'fence ' + (i + j))
    }
    console.log(dialect, policy, docs.length, 'fence boundaries,', n, 'prefixes; no mismatches')
  }
}
