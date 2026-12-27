import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { arch, cpus, platform, release } from 'node:os'
import { run } from './engines.mjs'

export const hash = data => createHash('sha256').update(data).digest('hex')
export const engines = ['bloodmark', 'md4c', 'flowdown']
export const native = { bloodmark: 'build/timing', md4c: 'build/md4c' }
const command = async (exe, ...args) => (await run(exe, args, '')).trim().split('\n')[0]
const revision = name => command('git', '-C', '.deps/' + name, 'rev-parse', 'HEAD')
export const environment = {
  date: new Date().toISOString(), cpu: cpus()[0].model, os: [platform(), arch(), release()].join(' '),
  affinity: platform() === 'linux'
    ? readFileSync('/proc/self/status', 'utf8').match(/Cpus_allowed_list:\s*(.+)/)?.[1] : undefined,
  blood: await command(process.env.BLOOD || '.tools/blood', '--version'), flags: '--opt 3',
  cc: await command(process.env.CC || 'cc', '--version'), cflags: '-O3 ' + (process.env.MD_ARCH || '') + ' -DNDEBUG',
  clang: await command('clang', '--version'), node: process.version, v8: process.versions.v8,
  flowdown: await revision('flowdown'), md4c: await revision('md4c'),
}
