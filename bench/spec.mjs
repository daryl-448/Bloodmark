import { writeFileSync } from 'node:fs'
import assert from 'node:assert/strict'
import { flowdown, mismatches, run } from './engines.mjs'
import { suites } from './fixtures.mjs'

const engines = {
  bloodmark: (md, dialect) => run('build/bloodmark', dialect === 'gfm'
    ? ['--unsafe-html', '--gfm'] : ['--unsafe-html'], md),
  md4c: (md, dialect) => run('build/md4c', [dialect, '0'], md),
  flowdown,
}
const selected = process.argv.slice(2)
const results = {}
let splits = 0
for (const [suite, cases] of Object.entries(suites)) {
  const dialect = suite === 'commonmark' || suite === 'md4c-core' ? 'commonmark' : 'gfm'
  const total = cases.filter(c => c.html !== '<IGNORE>\n').length
  results[suite] = {}
  for (const [engine, render] of Object.entries(engines)) {
    if (selected.length && !selected.includes(engine)) continue
    const failures = []
    const whole = engine === 'bloodmark'
      ? JSON.parse(await run('build/cases', [dialect, 'splits'], JSON.stringify(cases.map(c => c.md))))
      : null
    if (whole) {
      assert.equal(whole.length, cases.length)
      if (suite !== 'gfm') {
        for (const c of cases) splits += Array.from(c.md).length + 1
      }
    }
    let index = 0
    for (const c of cases) {
      let actual
      try { actual = await render(c.md, dialect) }
      catch (e) { throw Error(engine + ' ' + dialect + ' #' + c.n + ': ' + JSON.stringify(c.md), {cause:e}) }
      if (whole) assert.equal(actual, whole[index++], 'CLI vs whole document #' + c.n)
      if (actual !== c.html && c.html !== '<IGNORE>\n') failures.push({...c, actual})
    }
    // Report literal output first, and separately the HTML normalizer used
    // in MD4C's own tests, applied identically to all three engines.
    const discrepancies = await mismatches(failures)
    const exact = total - failures.length
    const normalized = total - discrepancies.length
    console.log(suite, engine, exact + '/' + total, 'exact,', normalized + '/' + total, 'normalized')
    results[suite][engine] = {total, exact, normalized, discrepancies}
    writeFileSync('build/' + engine + '-' + suite + '.json', JSON.stringify(failures, null, 2) + '\n')
    // Comparative dialect fixtures are evidence, not a mandate to emulate
    // contradictory output conventions. Gate the four target suites.
    const exactTarget = ['commonmark', 'gfm', 'bare'].includes(suite)
    if (engine === 'bloodmark' && ((exactTarget && failures.length) ||
        (suite === 'extensions' && discrepancies.length))) {
      process.exitCode = 1
    }
  }
}
if (splits) console.log(splits, 'two-chunk checks and both live views passed (GFM subset counted once)')
if (!selected.length) writeFileSync('build/conformance.json', JSON.stringify(results, null, 2) + '\n')
