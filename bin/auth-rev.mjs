#!/usr/bin/env node
import { readdirSync, readFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { detectAgents } from './detect.mjs'
import { applyAction, source } from './install.mjs'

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
      update: { type: 'boolean' },
      remove: { type: 'boolean' },
      detect: { type: 'boolean' },
      list: { type: 'boolean' },
      print: { type: 'boolean' },
      guide: { type: 'string', multiple: true },
      help: { type: 'boolean', short: 'h' },
    },
  })
  if (args.help) return console.log(`Usage: auth-rev
       auth-rev [--update | --remove] [--agent ID ... | --all] [--global] [--dry-run]
       auth-rev [--update | --remove] --dir PATH [--dry-run]
       auth-rev --detect | --list | --print [--guide NAME ...] | --help

Run without arguments to manage Auth Rev. Detected agents start selected.
Use --agent, --all, or --dir to skip the menu.

  -a, --agent ID    Select an agent. Repeat the flag for each additional ID.
      --all         Install in every supported directory for the chosen scope.
  -g, --global      Install under your home directory.
      --dir PATH    Use a custom skills directory. Auth Rev appends "auth-rev".
      --dry-run     Preview destinations without writing files.
      --detect      List agents detected on this computer.
      --update      Refresh existing copies from this package.
      --remove      Remove existing copies from the selected folders.
      --list        Show agent IDs and their project and user directories.
      --print       Print the skill and guides without installing.
      --guide NAME  With --print, include only the named guide(s) (repeatable or comma-separated).
  -h, --help        Show this help.

Updates and removals skip modified folders and links. Shared paths affect all readers.`)
  if (args.detect) {
    const detected = detectAgents(agents)
    for (const id of detected) console.log([id, agents.get(id)[2]].join('\t'))
    if (!detected.size) console.log('No agents detected. Use --list to see available agents.')
    return
  }
  if (args.list) {
    console.log('ID\tPROJECT\tHOME')
    for (const [id, [project, home]] of agents) console.log([id, project, home ?? '-'].join('\t'))
    return
  }
  if (args.guide && !args.print) throw new Error('Use --guide together with --print.')
  if (args.print) {
    const available = readdirSync(join(source, 'references')).filter(file => file.endsWith('.md')).sort()
    let selected = available
    if (args.guide) {
      const requested = args.guide.flatMap(value => value.split(',')).map(value => value.trim()).filter(Boolean)
      if (!requested.length) throw new Error('Give --guide at least one guide name.')
      const byName = new Map(available.map(file => [file.replace(/\.md$/, ''), file]))
      const seen = new Set()
      selected = []
      for (const name of requested) {
        const file = byName.get(name.replace(/\.md$/, ''))
        if (!file) throw new Error(`Unknown guide "${name}". Available: ${[...byName.keys()].join(', ')}.`)
        if (!seen.has(file)) {
          seen.add(file)
          selected.push(file)
        }
      }
    }
    console.log(readFileSync(join(source, 'SKILL.md'), 'utf8'))
    for (const file of selected) {
      console.log(`\n---\n\n## references/${file}\n\n` + readFileSync(join(source, 'references', file), 'utf8'))
    }
    return
  }

  if (!Object.keys(args).length) {
    if (!process.stdin.isTTY || !process.stdout.isTTY) {
      throw new Error('The menu needs an interactive terminal. Use --agent ID, --all, or --dir PATH.')
    }
    const { chooseInstallation } = await import('./menu.mjs')
    const choice = await chooseInstallation(agents, detectAgents(agents))
    if (!choice) {
      console.log('Cancelled. No files changed.')
      process.exitCode = 130
      return
    }
    Object.assign(args, choice)
  }

  if (args.update && args.remove) throw new Error('Choose either --update or --remove.')
  const action = args.update ? 'update' : args.remove ? 'remove' : 'install'
  if (args.dir !== undefined) {
    if (!args.dir.trim() || args.agent || args.all || args.global) throw new Error('Give --dir a path and omit --agent, --all, and --global.')
    return applyAction(resolve(args.dir), '', action, args['dry-run'])
  }
  if (args.all && args.agent) throw new Error('Choose either --all or individual --agent flags.')
  if (action !== 'install' && !args.all && !args.agent) throw new Error('Specify --agent ID, --all, or --dir PATH.')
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
      applyAction(root, path, action, args['dry-run'])
    } catch (error) {
      console.error(`auth-rev: ${error.message}`)
      process.exitCode = 1
    }
  }
}

try {
  await main()
} catch (error) {
  console.error(`auth-rev: ${error.message}`)
  process.exitCode = 1
}
