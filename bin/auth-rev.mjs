#!/usr/bin/env node
import { cpSync, lstatSync, mkdirSync, readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const source = fileURLToPath(new URL('../skills/auth-rev/', import.meta.url))
// Registry order controls both the picker and --list.
const agents = new Map(Object.entries(JSON.parse(readFileSync(new URL('agents.json', import.meta.url), 'utf8'))))
if (process.platform === 'win32') agents.get('reasonix')[1] = 'AppData/Roaming/reasonix/skills'

async function main() {
  const { values: args } = parseArgs({
    options: {
      agent: { type: 'string', multiple: true, short: 'a' },
      all: { type: 'boolean' },
      global: { type: 'boolean', short: 'g' },
      dir: { type: 'string' },
      'dry-run': { type: 'boolean' },
      list: { type: 'boolean' },
      print: { type: 'boolean' },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (args.help) return console.log(`Usage: auth-rev
       auth-rev [--agent ID ... | --all] [--global] [--dry-run]
       auth-rev --dir PATH [--dry-run]
       auth-rev --list | --print | --help

Run without arguments to choose agents, scope, and destinations in the terminal.
Use --agent, --all, or --dir to install without the menu.

  -a, --agent ID  Select an agent. Repeat the flag for each additional ID.
      --all       Install in every supported directory for the chosen scope.
  -g, --global    Install under your home directory.
      --dir PATH  Use a custom skills directory. Auth Rev appends "auth-rev".
      --dry-run   Preview destinations without writing files.
      --list      Show agent IDs and their project and user directories.
      --print     Print the skill and all five guides without installing.
  -h, --help      Show this help.

The installer skips existing destinations and preserves local edits.`)
  if (args.list) {
    console.log('ID\tPROJECT\tHOME')
    for (const [id, [project, home]] of agents) console.log([id, project, home ?? '-'].join('\t'))
    return
  }
  if (args.print) {
    console.log(readFileSync(join(source, 'SKILL.md'), 'utf8'))
    for (const file of readdirSync(join(source, 'references')).sort()) {
      if (file.endsWith('.md')) console.log(`\n---\n\n## references/${file}\n\n` + readFileSync(join(source, 'references', file), 'utf8'))
    }
    return
  }

  if (!Object.keys(args).length) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('The menu needs an interactive terminal. Use --agent ID, --all, or --dir PATH.')
    }
    const { chooseInstallation } = await import('./menu.mjs')
    const choice = await chooseInstallation(agents)
    if (!choice) {
      console.log('Installation cancelled. No files changed.')
      process.exitCode = 130
      return
    }
    Object.assign(args, choice)
  }

  if (args.dir !== undefined) {
    if (!args.dir.trim() || args.agent || args.all || args.global) throw new Error('Give --dir a path and omit --agent, --all, and --global.')
    return install(resolve(args.dir), [], args['dry-run'])
  }
  if (args.all && args.agent) throw new Error('Choose either --all or individual --agent flags.')
  const root = args.global ? homedir() : process.cwd()
  const paths = new Set()
  if (!args.agent && !args.all) paths.add('.agents/skills')
  for (const id of args.all ? agents.keys() : args.agent ?? []) {
    if (!agents.has(id)) throw new Error(`Unknown agent "${id}". Run with --list to see the supported IDs.`)
    const path = agents.get(id)[args.global ? 1 : 0]
    if (path) paths.add(path)
    else if (args.all) console.log(`Skipped ${id} (project only).`)
    else throw new Error(`${id} supports project installation only.`)
  }
  for (const path of paths) {
    try {
      install(root, path.split('/'), args['dry-run'])
    } catch (error) {
      console.error(`auth-rev: ${error.message}`)
      process.exitCode = 1
    }
  }
}

function install(root, parts, preview) {
  let parent = root
  for (const part of parts) {
    parent = join(parent, part)
    const stat = lstatSync(parent, { throwIfNoEntry: false })
    if (stat && !stat.isDirectory()) throw new Error(`Cannot install through ${parent}. Use --dir with the resolved skills directory.`)
  }
  const target = join(parent, 'auth-rev')
  if (lstatSync(target, { throwIfNoEntry: false })) {
    console.log(`Skipped existing path: ${target}`)
    if (!preview) process.exitCode = 1
    return
  }
  if (preview) return console.log(`Would install: ${target}`)
  mkdirSync(parent, { recursive: true })
  mkdirSync(target)
  cpSync(source, target, { recursive: true, force: false, errorOnExist: true })
  console.log(`Installed Auth Rev in ${target}`)
}

try {
  await main()
} catch (error) {
  console.error(`auth-rev: ${error.message}`)
  process.exitCode = 1
}
