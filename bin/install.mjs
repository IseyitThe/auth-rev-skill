import { createHash } from 'node:crypto'
import {
  cpSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync,
  renameSync, rmdirSync, rmSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

export const source = fileURLToPath(new URL('../skills/auth-rev', import.meta.url))
export const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const marker = '.auth-rev.json'
// Versions 0.2 and 0.3 shipped the same seven files without an installation record.
const legacy = '780d88a7617ce257554480a7e0f80b7898fdf6fad6c18aaf38ea80c2465a3852'
const stat = path => lstatSync(path, { throwIfNoEntry: false })

// Include file names and reject links, empty/hidden directories, and non-regular files.
function fingerprint(root) {
  const hash = createHash('sha256')
  const files = []
  const dirs = []
  function walk(dir, prefix) {
    let count = 0
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) return false
      if (!prefix && entry.isFile() && entry.name === marker) continue
      if (entry.name.startsWith('.')) return false
      const rel = prefix ? prefix + '/' + entry.name : entry.name
      if (entry.isDirectory()) {
        if (!walk(join(dir, entry.name), rel)) return false
        dirs.push(rel)
        count++
      } else if (entry.isFile()) {
        files.push(rel)
        count++
      } else return false
    }
    return count > 0
  }
  if (!walk(root, '') || !files.includes('SKILL.md')) return null
  for (const file of files.sort()) {
    const path = join(root, file)
    const info = stat(path)
    if (!info?.isFile() || info.size > 1024 * 1024) return null
    hash.update(file + '\0' + readFileSync(path, 'utf8').replaceAll('\r\n', '\n') + '\0')
  }
  dirs.sort((a, b) => b.split('/').length - a.split('/').length || b.localeCompare(a))
  return { hash: hash.digest('hex'), files, dirs }
}

export const bundled = fingerprint(source)
if (!bundled) throw new Error('Invalid Auth Rev package contents.')

export function inspect(root, relative = '', options = {}) {
  const legacyHashes = options.legacyHashes ?? new Set([legacy])
  const path = join(root, relative, 'auth-rev')
  const blocked = reason => ({ path, state: 'protected', reason })
  try {
    let parent = root
    if (!relative && stat(root)?.isSymbolicLink()) return blocked('linked parent')
    for (const part of relative.split('/').filter(Boolean)) {
      parent = join(parent, part)
      const info = stat(parent)
      if (info && !info.isDirectory()) return blocked('linked or invalid parent')
    }
    const info = stat(path)
    if (!info) return { path, state: 'missing' }
    if (info.isSymbolicLink()) return blocked('linked skill, use its original installer')
    if (!info.isDirectory()) return blocked('not a skill directory')
    if (realpathSync(path) === realpathSync(source)) return blocked('package source')
    if (basename(parent).toLowerCase() === 'skills') {
      const pkg = join(dirname(parent), 'package.json')
      if (stat(pkg)?.isFile() && JSON.parse(readFileSync(pkg, 'utf8')).name === 'auth-rev') return blocked('package source')
    }
    const contents = fingerprint(path)
    if (!contents) return blocked('unrecognized files or links')
    const record = join(path, marker)
    if (!stat(record)) {
      if (legacyHashes.has(contents.hash)) return { path, state: 'installed', version: 'legacy', ...contents }
      return blocked('unknown or modified copy')
    }
    const saved = JSON.parse(readFileSync(record, 'utf8'))
    if (saved.name !== 'auth-rev' || !/^\d+\.\d+\.\d+$/.test(saved.version) || saved.hash !== contents.hash) {
      return blocked('local changes or invalid installation record')
    }
    return { path, state: 'installed', version: saved.version, ...contents }
  } catch (error) {
    return blocked(error.code || 'unreadable installation')
  }
}

function removeCopy(folder, copy) {
  for (const file of copy.files) unlinkSync(join(folder, file))
  if (copy.version !== 'legacy') unlinkSync(join(folder, marker))
  for (const child of copy.dirs) rmdirSync(join(folder, child))
  rmdirSync(folder)
}

export function applyAction(root, relative, action, preview, options = {}) {
  const copy = inspect(root, relative, options)
  const { path, state } = copy
  if (state === 'protected') throw new Error(`Protected ${path} (${copy.reason}). No changes made.`)
  if (action === 'install' && state === 'installed') {
    console.log(`Already installed: ${path}. Use --update to refresh it.`)
    if (!preview) process.exitCode = 1
    return
  }
  if (action !== 'install' && state === 'missing') return console.log(`Not installed: ${path}`)
  if (preview) return console.log(`Would ${action}: ${path}`)
  if (action === 'remove') {
    removeCopy(path, copy)
    return console.log(`Removed Auth Rev from ${path}`)
  }
  if (copy.version === version && copy.hash === bundled.hash) return console.log(`Already up to date: ${path}`)

  const parent = dirname(path)
  mkdirSync(parent, { recursive: true })
  const work = mkdtempSync(join(parent, '.auth-rev-'))
  const next = join(work, 'next')
  const previous = join(work, 'previous')
  try {
    cpSync(source, next, { recursive: true, errorOnExist: true, force: false })
    writeFileSync(join(next, marker), JSON.stringify({ name: 'auth-rev', version, hash: bundled.hash }) + '\n', { flag: 'wx' })
    const current = inspect(root, relative, options)
    if (current.state !== state || current.hash !== copy.hash) throw new Error(`Destination changed: ${path}`)
    if (state === 'installed') renameSync(path, previous)
    try {
      renameSync(next, path)
    } catch (error) {
      if (state === 'installed') renameSync(previous, path)
      throw error
    }
    if (state === 'installed') removeCopy(previous, copy)
  } finally {
    if (!stat(previous)) rmSync(work, { recursive: true, force: true })
    else console.error(`Previous copy preserved at ${previous}`)
  }
  console.log(`${action === 'update' ? 'Updated' : 'Installed'} Auth Rev in ${path} (v${version})`)
}
