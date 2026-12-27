import { registerHooks } from 'node:module'
import { execFile } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { promisify } from 'node:util'

// Flowdown's source uses extensionless TypeScript imports. Use Node's type
// stripping rather than building its React distribution or installing npm deps.
const folder = new URL('../.deps/flowdown/packages/flowdown/src/engine/', import.meta.url)
const fixtures = new URL('../../test/', folder)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith('./') &&
        (context.parentURL?.startsWith(folder.href) || context.parentURL?.startsWith(fixtures.href))) {
      return next(specifier + '.ts', context)
    }
    return next(specifier, context)
  },
})
const { parse, toHtml } = await import(new URL('index.ts', folder))
const { addEntities } = await import(new URL('entities.ts', folder))
const { ENTITY_TABLE } = await import(new URL('entity-table.ts', folder))
const { scenarios, scaling } = await import(new URL('replies.ts', fixtures))
hooks.deregister()
addEntities(ENTITY_TABLE)

export function replies() {
  return [...scenarios().filter(s => !s.history), ...scaling()]
}

export function flowdown(markdown, dialect) {
  const gfm = dialect === 'gfm'
  return toHtml(parse(markdown, { gfm }), { tagFilter: gfm })
}

// Single render in a fresh Node process for the end-to-end peak RSS test.
if (import.meta.main) {
  writeFileSync(1, flowdown(readFileSync(0, 'utf8'), process.argv[2]))
}

const exec = promisify(execFile)
export async function run(exe, args, input) {
  const output = exec(exe, args, { encoding: 'utf8', timeout: 60_000, maxBuffer: 64 << 20 })
  if (input?.length) output.child.stdin.end(input)
  else output.child.stdin.end()
  return (await output).stdout
}

// Apply MD4C's upstream normalization consistently to both sides.
export async function mismatches(rows) {
  return JSON.parse(await run('python3', ['-B', '-c', [
    'import json,sys',
    'sys.path.insert(0, ".deps/md4c/test")',
    'from normalize import normalize_html as norm',
    'print(json.dumps([c["n"] for c in json.load(sys.stdin) if norm(c["html"]) != norm(c["actual"])]))',
  ].join('\n')], JSON.stringify(rows)))
}
