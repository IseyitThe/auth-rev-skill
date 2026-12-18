import { homedir } from 'node:os'
import { join } from 'node:path'
import { emitKeypressEvents } from 'node:readline'

const normalize = text => text.toLowerCase().replace(/[^a-z0-9]/g, '')

export async function chooseInstallation(agents, input = process.stdin, output = process.stdout) {
  const ids = [...agents.keys()]
  const selected = new Set()
  const label = id => agents.get(id)[2]
  let matches = ids
  let query = ''
  let cursor = 0
  let step = 0
  let global = false
  let scroll = 0
  let warning = ''

  const projectOnly = () => [...selected].find(id => !agents.get(id)[1])
  const destinations = () => [...new Set([...selected].map(id => agents.get(id)[Number(global)]))]
  const pageSize = () => Math.max(1, Math.min(12, (output.rows || 24) - 10))

  function filter(text) {
    query = text
    matches = ids.filter(id => normalize(label(id)).includes(text) || normalize(id).includes(text))
    cursor = 0
  }

  function draw() {
    const width = Math.max(1, (output.columns || 80) - 1)
    const lines = []
    function line(text = '', color = '') {
      const clean = text.replace(/[\x00-\x1f\x7f]/g, '?')
      const half = Math.floor((width - 1) / 2)
      const value = clean.length > width ? clean.slice(0, half) + '…' + clean.slice(clean.length - half) : clean
      lines.push(color && !process.env.NO_COLOR ? `\x1b[${color}m${value}\x1b[0m` : value)
    }
    const count = pageSize()
    const names = [...selected].map(label).join(', ')
    line(`  AUTH REV     ${step + 1} / 3   ${['Choose agents', 'Installation scope', 'Review installation'][step]}`, '1;36')
    line()
    if (step === 0) {
      line(`  Search  ${query || 'Type to filter'}`, query ? '1' : '2')
      line(`  ${selected.size} selected   ${matches.length ? cursor + 1 : 0} of ${matches.length}`, '36')
      const start = Math.max(0, Math.min(cursor - Math.floor(count / 2), matches.length - count))
      if (!matches.length) line('  No matches. Press Esc to clear the search.', '33')
      for (const [index, id] of matches.slice(start, start + count).entries()) {
        const focus = index + start === cursor
        const checked = selected.has(id)
        const path = width >= 54 ? '  ' + id : ''
        line(`  ${focus ? '>' : ' '} [${checked ? 'x' : ' '}] ${label(id).padEnd(23)}${path}`, focus ? '1;36' : checked ? '32' : '')
      }
      line()
      line(warning || `  ${names || 'Select one or more agents.'}`, warning ? '33' : '32')
      line('  ↑ ↓ Move   Space Select   Ctrl+A Toggle matches')
      line('  Enter Continue   Esc Clear or cancel   Ctrl+C Quit', '2')
    } else if (step === 1) {
      const limited = projectOnly()
      line(`  ${names}`, '32')
      line()
      line(`  ${global ? ' ' : '>'} Project     Current directory`, global ? '' : '1;36')
      line(`  ${global ? '>' : ' '} Global      ${limited ? 'Unavailable for ' + label(limited) : 'All projects for this user'}`, limited ? '2' : global ? '1;36' : '')
      line()
      line(`  ${global ? homedir() : process.cwd()}`)
      line('  ↑ ↓ Move   Enter Review   Esc Back   Ctrl+C Quit', '2')
    } else {
      const paths = destinations()
      scroll = Math.min(scroll, Math.max(0, paths.length - count))
      line(`  ${global ? 'Global' : 'Project'}   ${selected.size} selected   ${paths.length} ${paths.length === 1 ? 'folder' : 'folders'}`, '32')
      line(`  ${names}`)
      line(`  ${global ? homedir() : process.cwd()}`, '2')
      for (const path of paths.slice(scroll, scroll + count)) line('    ' + join(path, 'auth-rev'))
      if (paths.length > count) line(`  ↑ ↓ Scroll   ${scroll + 1}–${scroll + count} of ${paths.length}`, '2')
      line()
      line('  Existing folders will be skipped.')
      line('  Enter Install   Esc Back   Ctrl+C Cancel', '1;36')
    }
    output.write('\x1b[H\x1b[J' + lines.join('\r\n'))
  }

  let finish
  const result = new Promise(resolve => { finish = resolve })
  function keypress(text, key) {
    const { name, ctrl } = key
    const enter = name === 'return' || name === 'enter'
    const move = name === 'down' ? 1 : name === 'up' ? -1 : 0
    warning = ''
    if (ctrl && (name === 'c' || name === 'd')) return finish(null)
    if (name === 'escape') {
      if (step) step--
      else if (query) filter('')
      else return finish(null)
    } else if (step === 0) {
      if (move && matches.length) cursor = (cursor + move + matches.length) % matches.length
      else if (name === 'space' && matches.length) {
        const id = matches[cursor]
        if (selected.has(id)) selected.delete(id)
        else selected.add(id)
      } else if (ctrl && name === 'a') {
        const clear = matches.every(id => selected.has(id))
        for (const id of matches) clear ? selected.delete(id) : selected.add(id)
      } else if (name === 'backspace') filter(query.slice(0, -1))
      else if (enter) {
        if (!selected.size) warning = '  Press Space to select an agent first.'
        else {
          if (projectOnly()) global = false
          step++
        }
      } else if (!ctrl && !key.meta && text && /^[a-z0-9]$/i.test(text)) filter(query + text.toLowerCase())
    } else if (step === 1) {
      if (move && !projectOnly()) global = !global
      if (enter) {
        scroll = 0
        step++
      }
    } else {
      if (enter) return finish({ agent: [...selected], global })
      scroll = Math.max(0, scroll + move)
    }
    draw()
  }

  const cancel = () => finish(null)
  const wasRaw = input.isRaw
  try {
    emitKeypressEvents(input, { escapeCodeTimeout: 80 })
    input.setRawMode(true)
    input.on('keypress', keypress).once('end', cancel).resume()
    output.on('resize', draw)
    output.write('\x1b[?1049h\x1b[?25l')
    draw()
    return await result
  } finally {
    input.off('keypress', keypress).off('end', cancel)
    input.pause()
    // Let Windows stop the pending terminal read before restoring line mode.
    await new Promise(resolve => setImmediate(resolve))
    input.setRawMode(wasRaw)
    output.off('resize', draw)
    output.write('\x1b[0m\x1b[?25h\x1b[?1049l')
  }
}
