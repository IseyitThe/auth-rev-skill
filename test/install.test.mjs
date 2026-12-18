import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative } from 'node:path'
import { PassThrough } from 'node:stream'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import { chooseInstallation } from '../bin/menu.mjs'

const cli = fileURLToPath(new URL('../bin/auth-rev.mjs', import.meta.url))
const skill = join('.agents', 'skills', 'auth-rev')
const source = fileURLToPath(new URL('../skills/auth-rev/', import.meta.url))
const files = readdirSync(source, { recursive: true, withFileTypes: true }).filter(file => file.isFile())

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'auth-rev-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  const home = join(cwd, 'fake home')
  const env = { ...process.env, HOME: home, USERPROFILE: home }
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, env, encoding: 'utf8' })
  return { cwd, home, run }
}

test('installs all skill files and preserves local edits on a second run', t => {
  const { cwd, run } = fixture(t)
  const first = run('--agent', 'codex')
  assert.equal(first.status, 0, first.stderr)
  for (const file of files) {
    const path = join(file.parentPath, file.name)
    assert.deepEqual(readFileSync(join(cwd, skill, relative(source, path))), readFileSync(path))
  }
  const entry = join(cwd, skill, 'SKILL.md')
  writeFileSync(entry, 'Local edits')
  assert.equal(run('--agent', 'codex').status, 1)
  assert.equal(readFileSync(entry, 'utf8'), 'Local edits')
})

test('agent selection validates all IDs before writing and shares common paths', t => {
  const { cwd, run } = fixture(t)
  assert.equal(run('-a', 'codex', '-a', '../unknown').status, 1)
  assert.equal(run('--all', '-a', 'cursor').status, 1)
  assert.equal(run('-g', '-a', 'eve').status, 1)
  assert.deepEqual(readdirSync(cwd), [])
  const result = run('--agent', 'codex', '-a', 'cursor', '-a', 'claude-code')
  assert.equal(result.status, 0, result.stderr)
  assert.deepEqual(readdirSync(cwd).sort(), ['.agents', '.claude'])
  assert.ok(existsSync(join(cwd, '.claude/skills/auth-rev/SKILL.md')))
})

test('all project and global destinations match the supported directory list', t => {
  const { cwd, home, run } = fixture(t)
  const list = run('--list').stdout.trim().split(/\r?\n/).slice(1).map(row => row.split('\t'))
  assert.deepEqual(list.slice(0, 4).map(row => row[0]), ['claude-code', 'codex', 'antigravity', 'omp'])
  assert.ok(list.some(([id]) => id === 'gemini-cli'))
  for (const [, ...paths] of list) {
    for (const path of paths) {
      assert.ok(path === '-' || (!isAbsolute(path) && !path.split('/').includes('..') && path.split('/').at(-1) === 'skills'))
    }
  }
  assert.equal(run('--all', '--dry-run').status, 0)
  assert.deepEqual(readdirSync(cwd), [])
  for (const [root, column, args] of [[cwd, 1, []], [home, 2, ['--global']]]) {
    const result = run('--all', ...args)
    assert.equal(result.status, 0, result.stderr)
    const paths = new Set(list.map(row => row[column]).filter(path => path !== '-'))
    assert.equal(result.stdout.match(/Installed Auth Rev/g).length, paths.size)
    for (const path of paths) {
      assert.ok(existsSync(join(root, path, 'auth-rev', 'references', 'verification.md')))
    }
  }
})

test('custom parent and mixed existing destinations respect local files', t => {
  const { cwd, run } = fixture(t)
  assert.equal(run('--dir', 'custom path', '--global').status, 1)
  assert.equal(run('--dir', 'custom path').status, 0)
  assert.ok(existsSync(join(cwd, 'custom path/auth-rev/SKILL.md')))
  assert.equal(run('--agent', 'codex').status, 0)
  const entry = join(cwd, skill, 'SKILL.md')
  writeFileSync(entry, 'edited')
  assert.equal(run('-a', 'codex', '-a', 'claude-code').status, 1)
  assert.equal(readFileSync(entry, 'utf8'), 'edited')
  assert.ok(existsSync(join(cwd, '.claude/skills/auth-rev/SKILL.md')))
})

test('print includes each linked guide and writes no files', t => {
  const { cwd, run } = fixture(t)
  const result = run('--print')
  assert.equal(result.status, 0, result.stderr)
  const entry = readFileSync(join(source, 'SKILL.md'), 'utf8')
  assert.ok(result.stdout.includes(entry))
  const guides = readdirSync(join(source, 'references'))
  for (const guide of guides) {
    assert.ok(entry.includes(`(references/${guide})`))
    assert.ok(result.stdout.includes(readFileSync(join(source, 'references', guide), 'utf8')))
  }
  assert.deepEqual(readdirSync(cwd), [])
})

test('global installation uses the home directory only', t => {
  const { cwd, home, run } = fixture(t)
  const result = run('--global')
  assert.equal(result.status, 0, result.stderr)
  assert.ok(existsSync(join(home, skill, 'SKILL.md')))
  assert.ok(!existsSync(join(cwd, '.agents')))
})

test('help, missing terminal, and unknown arguments do not install anything', t => {
  const { cwd, run } = fixture(t)
  const result = run()
  assert.equal(result.status, 1)
  assert.match(result.stderr, /--agent/)
  assert.equal(run('--help').status, 0)
  assert.equal(run('--unknown').status, 1)
  assert.ok(!existsSync(join(cwd, '.agents')))
})

async function menu(keys) {
  const agents = new Map(Object.entries(JSON.parse(readFileSync(new URL('../bin/agents.json', import.meta.url)))))
  const input = new PassThrough()
  const output = new PassThrough()
  input.isRaw = false
  input.setRawMode = raw => { input.isRaw = raw }
  let screen = ''
  output.on('data', chunk => { screen = chunk.toString() })
  const done = chooseInstallation(agents, input, output)
  const chunks = keys.split('<Esc>')
  input.write(chunks[0])
  for (const chunk of chunks.slice(1)) {
    input.emit('keypress', '\x1b', { name: 'escape' })
    input.write(chunk)
  }
  const last = screen
  input.end()
  const choice = await done
  assert.equal(input.isRaw, false)
  assert.equal(input.listenerCount('keypress'), 0)
  assert.equal(output.listenerCount('resize'), 0)
  return { choice, last }
}

test('the first four agents are selectable in order and shared folders appear once', async () => {
  const { choice, last } = await menu(' \x1b[B \x1b[B \x1b[B \r\r\r')
  assert.deepEqual(choice, { agent: ['claude-code', 'codex', 'antigravity', 'omp'], global: false })
  assert.equal(last.split(join('.agents', 'skills', 'auth-rev')).length - 1, 1)
})

test('OMP uses its native project and user skill directories', async t => {
  const { cwd, home, run } = fixture(t)
  assert.deepEqual((await menu('omp \r\r\r')).choice, { agent: ['omp'], global: false })
  assert.equal(run('-a', 'omp').status, 0)
  assert.equal(run('-a', 'omp', '-g').status, 0)
  assert.ok(existsSync(join(cwd, '.omp/skills/auth-rev/SKILL.md')))
  assert.ok(existsSync(join(home, '.omp/agent/skills/auth-rev/SKILL.md')))
})

test('filtering and backtracking preserve selection while changing the scope', async () => {
  const { choice } = await menu('gemini \r\r<Esc>\x1b[B\r\r')
  assert.deepEqual(choice, { agent: ['gemini-cli'], global: true })
})

test('Ctrl+A toggles only the matching agents and keeps earlier selections', async () => {
  const { choice } = await menu('codex <Esc>antigravity\x01\r\r\r')
  assert.deepEqual(choice.agent, ['codex', 'antigravity', 'antigravity-cli'])
  const { choice: cleared } = await menu('codex <Esc>antigravity\x01\x01\r\r\r')
  assert.deepEqual(cleared.agent, ['codex'])
})

test('project-only agents cannot select global installation', async () => {
  const { choice } = await menu('promptscript \r\x1b[B\r\r')
  assert.deepEqual(choice, { agent: ['promptscript'], global: false })
})

test('cancellation, empty selection, and end of input never confirm installation', async () => {
  for (const keys of ['\r\r\r', ' \r\r\x03', ' \r\r', 'unknownagent \r\r\r']) {
    assert.equal((await menu(keys)).choice, null)
  }
})
