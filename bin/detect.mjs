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

export function detectAgents(agents, home = homedir(), env = process.env) {
  const found = new Set()
  const dirs = [...new Set((env.PATH || '').split(delimiter).map(dir => dir.replace(/^"|"$/g, ''))
    .filter(dir => isAbsolute(dir) && !dir.startsWith('\\\\')))]
  const extensions = process.platform === 'win32' ? ['.exe', '.cmd', '.bat', '.ps1', ''] : ['']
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
  if (executable(join(home, 'AppData/Local/omp/omp.exe'))) found.add('omp')
  if (executable(join(programs, 'Antigravity/Antigravity.exe')) || hasProfile(join(home, '.gemini/antigravity-ide'))) found.add('antigravity')
  if (executable(join(programs, 'Cursor/Cursor.exe'))) found.add('cursor')
  return found
}
