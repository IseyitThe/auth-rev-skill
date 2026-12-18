import { accessSync, constants, readdirSync, statSync } from 'node:fs'
import { homedir } from 'node:os'
import { delimiter, dirname, isAbsolute, join } from 'node:path'

// Agent IDs sometimes differ from both the command and the profile directory.
const commands = {
  'claude-code': ['claude'], antigravity: ['agy', 'antigravity'],
  'antigravity-cli': ['antigravity-cli'], cursor: ['cursor', 'cursor-agent'],
  'github-copilot': ['copilot'], 'gemini-cli': ['gemini'], 'kiro-cli': ['kiro-cli', 'kiro'],
  'qwen-code': ['qwen'], 'kimi-code-cli': ['kimi'], 'mistral-vibe': ['vibe'],
  'hermes-agent': ['hermes'], 'iflow-cli': ['iflow'],
  'autohand-code': ['autohand'], 'tabnine-cli': ['tabnine'], 'kilo': ['kilo', 'kilocode'],
}
const profiles = {
  codex: '.codex', cline: '.cline', pi: '.pi/agent', amp: '.config/amp',
  antigravity: '.gemini/antigravity', 'antigravity-cli': '.gemini/antigravity-cli',
  'gemini-cli': '.gemini', dexto: '.dexto', fx: '.fx', loaf: '.loaf',
  'kimi-code-cli': '.kimi', 'sarvam-code': '.sarvam', zed: '.config/zed',
  zencoder: '.zencoder', promptscript: '.promptscript', replit: '.replit',
}

function hasProfile(path) {
  try {
    const entries = readdirSync(path)
    // Bulk skill and MCP installers also create profiles for absent agents.
    return entries.some(entry => !['skills', 'mcp.json', 'mcp_config.json', '.DS_Store'].includes(entry))
  } catch {
    return false
  }
}

function executable(path) {
  try {
    if (!statSync(path, { throwIfNoEntry: false })?.isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

function hasBundle(path) {
  try {
    return Boolean(statSync(path, { throwIfNoEntry: false })?.isDirectory())
  } catch {
    return false
  }
}

export function detectAgents(agents, home = homedir(), env = process.env, options = {}) {
  const platform = options.platform ?? process.platform
  const found = new Set()
  const dirs = [...new Set((env.PATH || '').split(delimiter).map(dir => dir.replace(/^"|"$/g, ''))
    .filter(dir => isAbsolute(dir) && !dir.startsWith('\\\\')))]
  const extensions = platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1', ''] : ['']
  const onPath = command => dirs.some(dir => extensions.some(ext => executable(join(dir, command + ext))))
  const programs = join(home, 'AppData', 'Local', 'Programs')

  for (const [id, [, global]] of agents) {
    if (id === 'universal') continue
    const profile = profiles[id] ?? (global && dirname(global))
    if (profile && profile !== '.agents' && profile !== '.config/agents' && hasProfile(join(home, profile))) {
      found.add(id)
    } else if ([id, ...(commands[id] || [])].some(onPath)) {
      found.add(id)
    }
  }
  if (executable(join(home, '.local/bin/claude')) || executable(join(home, '.local/bin/claude.exe'))) found.add('claude-code')
  if (executable(join(home, '.local/bin/omp')) || executable(join(home, 'AppData/Local/omp/omp.exe'))) found.add('omp')
  if (hasProfile(join(home, '.gemini/antigravity-ide'))) found.add('antigravity')
  if (platform === 'win32') {
    if (executable(join(programs, 'Antigravity/Antigravity.exe'))) found.add('antigravity')
    if (executable(join(programs, 'Cursor/Cursor.exe'))) found.add('cursor')
    if (executable(join(programs, 'Windsurf/Windsurf.exe'))) found.add('windsurf')
  } else if (platform === 'darwin') {
    const appRoots = options.applications ?? ['/Applications', join(home, 'Applications')]
    const apps = [
      ['antigravity', 'Antigravity.app'],
      ['cursor', 'Cursor.app'],
      ['windsurf', 'Windsurf.app'],
      ['zed', 'Zed.app'],
    ]
    for (const [id, bundle] of apps) {
      if (appRoots.some(root => hasBundle(join(root, bundle)))) found.add(id)
    }
  } else {
    const linuxBins = [
      ['antigravity', ['/opt/Antigravity/antigravity', '/usr/share/antigravity/antigravity']],
      ['cursor', ['/opt/cursor/cursor', join(home, '.local/bin/cursor')]],
      ['windsurf', ['/opt/Windsurf/windsurf', '/usr/share/windsurf/windsurf']],
    ]
    for (const [id, paths] of linuxBins) {
      if (paths.some(executable)) found.add(id)
    }
  }
  return found
}
