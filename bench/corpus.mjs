import { readFileSync } from 'node:fs'
import { replies } from './engines.mjs'

const read = file => readFileSync('.deps/' + file, 'utf8')
export const corpus = [
  ...replies().map(({name, text}) => ({ name, text, group: 'replies' })),
  { name: 'commonmark-spec', group: 'documents', text: read('flowdown/spec/commonmark/spec.txt'), dialect: 'commonmark' },
  { name: 'flowdown-readme', group: 'documents', text: read('flowdown/README.md') },
  { name: 'md4c-readme', group: 'documents', text: read('md4c/README.md') },
  // Controls exercise fixed setup cost, dense inlines, UTF-8 and plain text.
  { name: 'short', group: 'controls', text: '# Title\n\nThis is some **text** and [a link](/url).\n' },
  { name: 'inline', group: 'controls',
    text: '**Hi**: *there* [text](/here) `code` **strong** *hi!*, _x_, ~~123~~ <https://abc.def>.\n\n'.repeat(400) },
  { name: 'utf8', group: 'controls',
    text: '## Caf\u00e9 \u00e0 Paris\n\n**\u6771\u4eac** \u306e [\u5730\u56f3](/map) \u00b7 *\u0391\u03b8\u03ae\u03bd\u03b1* \u2014 \u20ac25 \u2192 \u00a51,000.\n\n'.repeat(400) },
  { name: 'prose', group: 'controls',
    text: 'This paragraph has no inline formatting. It is long enough to exercise the plain text path without any links or code.\n\n'.repeat(400) },
]
