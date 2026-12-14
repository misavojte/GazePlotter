import { refuse } from '../lib/refuse'
import { guidText } from './guid'

/**
 * A small strict XML reader for Pro Lab's files (.NET DataContract XML:
 * tobii.project, .rec, .exp, media .xml, AOI key frames). Elements and
 * attributes go by local name, their namespace prefix dropped; text is
 * entity-decoded. The declaration, comments and processing instructions are
 * skipped; a DOCTYPE, an unclosed or mismatched element, or text outside
 * the root is refused. Runs in workers and Node, where no DOMParser exists.
 */

export interface XmlElement {
  /** Local name, without a namespace prefix. */
  name: string
  /** Attributes by local name; `xmlns` declarations left out. */
  attributes: Map<string, string>
  children: XmlElement[]
  /** The element's own text, entity-decoded, untrimmed. */
  text: string
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }

function decode(raw: string): string {
  if (!raw.includes('&')) return raw
  return raw.replace(/&(#x[0-9a-fA-F]+|#\d+|\w+);/g, (whole, code: string) => {
    if (code[0] === '#') return String.fromCodePoint(code[1] === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10))
    return ENTITIES[code] ?? refuse(`an unknown entity ${whole}`)
  })
}

const local = (name: string): string => name.slice(name.indexOf(':') + 1)

const NAME = /[A-Za-z_][\w.:-]*/y
const ATTRIBUTE = /\s+([A-Za-z_][\w.:-]*)\s*=\s*(?:"([^"<]*)"|'([^'<]*)')/y

/** Parses `text` into its root element. */
export function parseXml(text: string): XmlElement {
  let pos = text.charCodeAt(0) === 0xfeff ? 1 : 0
  const stack: XmlElement[] = []
  let root: XmlElement | null = null
  while (pos < text.length) {
    const lt = text.indexOf('<', pos)
    const chunk = text.slice(pos, lt < 0 ? text.length : lt)
    if (stack.length > 0) stack[stack.length - 1].text += decode(chunk)
    else if (chunk.trim() !== '') refuse('text outside the root element')
    if (lt < 0) break
    if (text.startsWith('<?', lt)) {
      const end = text.indexOf('?>', lt)
      pos = end < 0 ? refuse('an unclosed processing instruction') : end + 2
    } else if (text.startsWith('<!--', lt)) {
      const end = text.indexOf('-->', lt)
      pos = end < 0 ? refuse('an unclosed comment') : end + 3
    } else if (text.startsWith('<![CDATA[', lt)) {
      const end = text.indexOf(']]>', lt)
      if (end < 0 || stack.length === 0) refuse('CDATA outside an element or unclosed')
      stack[stack.length - 1].text += text.slice(lt + 9, end)
      pos = end + 3
    } else if (text.startsWith('<!', lt)) {
      refuse('a DOCTYPE or other declaration')
    } else if (text[lt + 1] === '/') {
      NAME.lastIndex = lt + 2
      const m = NAME.exec(text) ?? refuse(`a closing tag without a name at ${lt}`)
      const open = stack.pop() ?? refuse(`a closing tag </${m[0]}> with nothing open`)
      if (open.name !== local(m[0])) refuse(`</${m[0]}> closes <${open.name}>`)
      const end = text.indexOf('>', NAME.lastIndex)
      if (end < 0 || text.slice(NAME.lastIndex, end).trim() !== '') refuse(`a malformed closing tag </${m[0]}>`)
      pos = end + 1
    } else {
      NAME.lastIndex = lt + 1
      const m = NAME.exec(text) ?? refuse(`a tag without a name at ${lt}`)
      const element: XmlElement = { name: local(m[0]), attributes: new Map(), children: [], text: '' }
      let at = NAME.lastIndex
      for (;;) {
        ATTRIBUTE.lastIndex = at
        const a = ATTRIBUTE.exec(text)
        if (!a) break
        const name = a[1]
        if (name !== 'xmlns' && !name.startsWith('xmlns:')) element.attributes.set(local(name), decode(a[2] ?? a[3]))
        at = ATTRIBUTE.lastIndex
      }
      while (at < text.length && /\s/.test(text[at])) at++
      const selfClosing = text.startsWith('/>', at)
      if (!selfClosing && text[at] !== '>') refuse(`a malformed tag <${m[0]}>`)
      pos = at + (selfClosing ? 2 : 1)
      if (stack.length > 0) stack[stack.length - 1].children.push(element)
      else if (root) refuse('a second root element')
      else root = element
      if (!selfClosing) stack.push(element)
    }
  }
  if (stack.length > 0) refuse(`<${stack[stack.length - 1].name}> is never closed`)
  return root ?? refuse('no root element')
}

/** The first child named `name`, or null. */
export const child = (element: XmlElement, name: string): XmlElement | null => element.children.find(c => c.name === name) ?? null

/** Every child named `name`. */
export const children = (element: XmlElement, name: string): XmlElement[] => element.children.filter(c => c.name === name)

/** The child at `path` (names separated by `/`), refused when missing. */
export function at(element: XmlElement, path: string, what: string): XmlElement {
  let current = element
  for (const name of path.split('/')) current = child(current, name) ?? refuse(`${what} has no <${path}>`)
  return current
}

/** Whether an element is a DataContract null (`i:nil="true"`). */
export const isNil = (element: XmlElement): boolean => element.attributes.get('nil') === 'true'

/** The trimmed text at `path`, refused when missing. */
export const textAt = (element: XmlElement, path: string, what: string): string => at(element, path, what).text.trim()

/** The text at `path`, or null when the element is missing or nil. */
export function optionalTextAt(element: XmlElement, path: string): string | null {
  let current: XmlElement | null = element
  for (const name of path.split('/')) current = current && child(current, name)
  return current === null || isNil(current) ? null : current.text.trim()
}

/** A whole number as text, refused otherwise or beyond 2^53. */
export function wholeText(text: string, what: string): number {
  const n = Number(text)
  return /^-?\d+$/.test(text.trim()) && Number.isSafeInteger(n) ? n : refuse(`${what} is ${text.trim() === '' ? 'empty' : 'not a whole number'}`)
}

/** A finite decimal number as text (invariant culture: point, optional exponent), refused otherwise. */
export function numberText(text: string, what: string): number {
  const n = Number(text)
  return /^-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?$/.test(text.trim()) && Number.isFinite(n) ? n : refuse(`${what} is not a number`)
}

/** `true` or `false`, either case, refused otherwise. */
export function boolText(text: string, what: string): boolean {
  const t = text.trim().toLowerCase()
  return t === 'true' ? true : t === 'false' ? false : refuse(`${what} is not true or false`)
}

export const wholeAt = (e: XmlElement, path: string, what: string): number => wholeText(textAt(e, path, what), `${what} <${path}>`)
export const numberAt = (e: XmlElement, path: string, what: string): number => numberText(textAt(e, path, what), `${what} <${path}>`)
export const boolAt = (e: XmlElement, path: string, what: string): boolean => boolText(textAt(e, path, what), `${what} <${path}>`)
export const guidAt = (e: XmlElement, path: string, what: string): string => guidText(textAt(e, path, what), `${what} <${path}>`)
