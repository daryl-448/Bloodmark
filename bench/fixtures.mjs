import { readFileSync } from 'node:fs'
import assert from 'node:assert/strict'

function fixtures(file) {
  const spec = readFileSync('.deps/' + file, 'utf8')
    .replace(/\r\n?/g, '\n').split('<!-- END TESTS -->')[0]
  const examples = []
  let section = ''
  const pattern = /^\x60{32} example([^\n]*)\n([\s\S]*?)^\.\n([\s\S]*?)^\x60{32}$|^#{1,6} *(.*)$/gm
  for (const [, ext, md, html, header] of spec.matchAll(pattern)) {
    if (header !== undefined) section = header
    else examples.push({
      section, n: examples.length + 1, ext: ext.trim(),
      md: md.replaceAll('→', '\t'), html: html.replaceAll('→', '\t'),
    })
  }
  return examples
}

// The MD4C fixtures have a third section for CLI switches. Only compare
// examples that ask for features shared by the three renderer profiles.
function md4cFixtures() {
  const core = [], links = [], extensions = []
  const files = ['regressions', 'coverage', 'spec-permissive-autolinks', 'spec-strikethrough',
    'spec-tables', 'spec-tasklists', 'spec-footnotes']
  const supported = /^--f(permissive-(?:(?:url|email|www)-)?autolinks|tables|strikethrough|tasklists|footnotes)$/
  for (const file of files) {
    for (const c of fixtures('md4c/test/' + file + '.txt')) {
      const [html, switches = ''] = c.html.split(/^\.\n/m)
      const flags = switches.trim().split(/\s+/).filter(Boolean)
      if (!flags.every(flag => supported.test(flag))) continue
      const bucket = !flags.length ? core : file === 'spec-permissive-autolinks' ? links : extensions
      bucket.push({...c, n: file + '#' + c.n, html, flags})
    }
  }
  return { 'md4c-core': core, 'md4c-links': links, 'md4c-extensions': extensions }
}

const gfmSpec = fixtures('flowdown/spec/github/gfm-spec.txt')
export const suites = {
  commonmark: fixtures('flowdown/spec/commonmark/spec.txt'),
  gfm: gfmSpec.filter(x => x.ext),
  'gfm-full': gfmSpec,
  extensions: fixtures('flowdown/spec/github/gfm-extensions.txt'),
  bare: fixtures('flowdown/spec/github/bare-links.txt'),
  ...md4cFixtures(),
}
assert.equal(suites.commonmark.length, 652)
assert.equal(suites.gfm.length, 24)
assert.equal(suites['gfm-full'].length, 672)
assert.equal(suites.extensions.length, 30)
assert.equal(suites.bare.length, 31)
assert.equal(suites['md4c-core'].length, 115)
assert.equal(suites['md4c-links'].length, 31)
assert.equal(suites['md4c-extensions'].length, 74)

// The 24 GFM-specific examples are also part of the full GFM suite.
export function previewInputs() {
  return Object.entries(suites).filter(([name]) => name !== 'gfm')
    .flatMap(([name, cases]) => cases.map(({n, md}) => [name + ' #' + n, md]))
}
