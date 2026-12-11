// Розбір списків для скриптів check-*: значення enum-класу Python і масив рядків TypeScript.
//
// Обидва розбирачі суворі: рядок, який вони не впізнали, валить перевірку з поясненням, а не
// випадає зі списку мовчки (інакше CI пройшов би, хоча списки вже різні).

/**
 * Логічні рядки Python від позиції start: коментарі прибрано, рядки в дужках, після «\» і
 * всередині багаторядкових літералів склеєно. indent — відступ першого фізичного рядка.
 */
function* logicalLines(source, start) {
  let text = ''
  let indent = 0
  let atLineStart = true
  let depth = 0
  let i = start
  while (i < source.length) {
    if (atLineStart) {
      const spaces = /^[ \t]*/.exec(source.slice(i))[0]
      indent = spaces.length
      i += spaces.length
      atLineStart = false
      continue
    }
    const ch = source[i]
    if (ch === '#') {
      while (i < source.length && source[i] !== '\n') i++
      continue
    }
    if (ch === '\\' && source[i + 1] === '\n') {
      text += ' '
      i += 2
      continue
    }
    if (ch === '"' || ch === "'") {
      const quote = source.startsWith(ch.repeat(3), i) ? ch.repeat(3) : ch
      let end = i + quote.length
      while (end < source.length && !source.startsWith(quote, end)) {
        if (source[end] === '\\') end++
        else if (source[end] === '\n' && quote.length === 1) {
          throw new Error(`незакритий рядок: ${source.slice(i, end)}`)
        }
        end++
      }
      if (end >= source.length) throw new Error('незакритий рядок')
      end += quote.length
      text += source.slice(i, end)
      i = end
      continue
    }
    if ('([{'.includes(ch)) depth++
    if (')]}'.includes(ch)) depth--
    if (ch === '\n' && depth === 0) {
      yield { indent, text: text.trim() }
      text = ''
      atLineStart = true
    } else {
      text += ch === '\n' ? ' ' : ch
    }
    i++
  }
  yield { indent, text: text.trim() }
}

/** Рядок складається лише з рядкових літералів: докстрінг чи рядок-«коментар» */
const isStringStatement = (text) =>
  /^(?:[rRuUbBfF]{0,2}(?:"""[\s\S]*?"""|'''[\s\S]*?'''|"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')\s*)+$/.test(
    text,
  )

/** Простий рядковий літерал без екранування; кілька поспіль Python склеює */
const STRING_LITERAL = /[rRuU]?(?:"([^"\\\n]*)"|'([^'\\\n]*)')/y

/** «"a"», «'a'» чи кілька літералів поспіль («"a" "b"») → їхній текст; інакше null */
const stringValue = (expression) => {
  let value = expression.trim()
  if (value.startsWith('(') && value.endsWith(')')) value = value.slice(1, -1)
  value = value.trim()
  let result = ''
  let pos = 0
  while (pos < value.length) {
    STRING_LITERAL.lastIndex = pos
    const match = STRING_LITERAL.exec(value)
    if (!match) return null
    result += match[1] ?? match[2]
    pos = STRING_LITERAL.lastIndex
    while (value[pos] === ' ' || value[pos] === '\t') pos++
  }
  return pos > 0 ? result : null
}

/**
 * Значення членів enum-класу className у порядку оголошення, як list(Enum) у Python:
 * рядкові значення, auto() у StrEnum (ім'я малими літерами), без псевдонімів. Члени з будь-
 * яким ім'ям (зокрема з цифрами); значення іншого виду — помилка.
 */
export const readPythonEnum = (source, className) => {
  const header = new RegExp(`^class ${className}\\b`, 'm').exec(source)
  if (!header) throw new Error(`немає класу ${className}`)
  const lines = logicalLines(source, header.index)
  const headerLine = lines.next().value.text
  const isStrEnum = /\bStrEnum\b/.test(headerLine)

  const values = []
  let baseIndent = null
  for (const { indent, text } of lines) {
    if (text === '') continue
    if (indent === 0) break
    baseIndent ??= indent
    // Тіла методів і вкладених класів
    if (indent > baseIndent) continue
    // Докстрінг, pass, методи, декоратори, вкладені класи, анотація без значення
    if (
      isStringStatement(text) ||
      /^(?:pass|\.\.\.)$/.test(text) ||
      /^(?:@|(?:async\s+)?def\s|class\s)/.test(text) ||
      /^\w+\s*:[^=]*$/.test(text)
    ) {
      continue
    }
    const member = /^(\w+)\s*(?::[^=]*)?=(?!=)\s*(.+)$/.exec(text)
    if (!member) {
      throw new Error(`незрозумілий рядок у ${className}: ${text}`)
    }
    const [, name, expression] = member
    // _sunder_ і __dunder__ — службові імена enum, не члени
    if (/^_\w*_$/.test(name) || name.startsWith('__')) continue
    let value
    if (/^(?:enum\.)?auto\(\s*\)$/.test(expression)) {
      if (!isStrEnum) {
        throw new Error(
          `${className}.${name} = auto() не в StrEnum: значення не рядок`,
        )
      }
      value = name.toLowerCase()
    } else {
      value = stringValue(expression)
      if (value === null) {
        throw new Error(
          `${className}.${name}: значення не рядок і не auto(): ${expression}`,
        )
      }
    }
    // Однакове значення робить член псевдонімом першого, у list(Enum) його немає
    if (!values.includes(value)) values.push(value)
  }
  return values
}

/**
 * Рядки масиву `${name} = [...] as const` у TypeScript. Між рядками дозволено лише коми,
 * пробіли й коментарі: змінна, spread чи шаблонний рядок — помилка.
 */
export const readTsStringList = (source, name) => {
  const body = new RegExp(`\\b${name} = \\[([\\s\\S]*?)\\] as const`).exec(
    source,
  )?.[1]
  if (body === undefined) throw new Error(`немає масиву ${name}`)
  const token = /\s+|,|\/\/[^\n]*|\/\*[\s\S]*?\*\/|'([^'\\]*)'|"([^"\\]*)"/y
  const values = []
  let pos = 0
  while (pos < body.length) {
    token.lastIndex = pos
    const match = token.exec(body)
    if (!match) {
      throw new Error(
        `незрозумілий елемент у ${name}: ${body.slice(pos).trim().split('\n')[0]}`,
      )
    }
    const value = match[1] ?? match[2]
    if (value !== undefined) {
      if (values.includes(value)) {
        throw new Error(`значення '${value}' повторюється в ${name}`)
      }
      values.push(value)
    }
    pos = token.lastIndex
  }
  return values
}
