export const stripJsonc = (source: string): string => {
  let output = ''
  let quote = false
  let escaped = false
  for (let index = 0; index < source.length; index++) {
    const char = source[index]!
    const next = source[index + 1]
    if (quote) {
      output += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quote = false
      continue
    }
    if (char === '"') {
      quote = true
      output += char
    } else if (char === '/' && next === '/') {
      while (index < source.length && source[index] !== '\n') index++
      output += '\n'
    } else if (char === '/' && next === '*') {
      index += 2
      while (index < source.length && !(source[index] === '*' && source[index + 1] === '/')) {
        if (source[index] === '\n') output += '\n'
        index++
      }
      if (index >= source.length) throw new Error('Unterminated JSONC comment')
      index++
    } else {
      output += char
    }
  }
  if (quote) throw new Error('Unterminated JSONC string')
  let result = ''
  quote = false
  escaped = false
  for (let index = 0; index < output.length; index++) {
    const char = output[index]!
    if (quote) {
      result += char
      if (escaped) escaped = false
      else if (char === '\\') escaped = true
      else if (char === '"') quote = false
    } else if (char === '"') {
      quote = true
      result += char
    } else if (char === ',') {
      let next = index + 1
      while (/\s/.test(output[next] ?? '')) next++
      if (output[next] !== '}' && output[next] !== ']') result += char
    } else {
      result += char
    }
  }
  return result
}
