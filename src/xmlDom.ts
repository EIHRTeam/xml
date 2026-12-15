import { DOMParser as XmldomDOMParser, XMLSerializer as XmldomXMLSerializer } from '@xmldom/xmldom'

export const invalidXmlCharacter: RegExp = /[^\u0009\u000a\u000d\u0020-\ud7ff\ue000-\ufffd\u{10000}-\u{10ffff}]/u

export const ELEMENT_NODE = 1
export const TEXT_NODE = 3
export const CDATA_SECTION_NODE = 4

type ParserCtor = new () => DOMParser

function getNativeDOMParser(): ParserCtor | null {
  const parser = (globalThis as { DOMParser?: ParserCtor }).DOMParser
  return typeof parser === 'function' ? parser : null
}

export function parseXmlDocument(source: string): Document {
  const NativeDOMParser = getNativeDOMParser()
  if (NativeDOMParser) {
    return new NativeDOMParser().parseFromString(source, 'application/xml')
  }

  if (typeof XmldomDOMParser !== 'function') {
    throw new Error('This browser build requires DOMParser. Use the default Node entry without browser mapping for SSR or workers.')
  }
  // xmldom can decode forbidden XML characters without a diagnostic. Check
  // decoded values so escaped examples in CDATA or comments remain literal.
  const errors: string[] = []
  const parser = new XmldomDOMParser({
    onError(_level, message) { errors.push(message) },
  })
  const document = parser.parseFromString(source, 'application/xml') as unknown as Document
  if (errors.length) throw new Error(errors[0])
  if (source.includes('&#') || invalidXmlCharacter.test(source)) {
    const check = (node: Node): void => {
      if (node.nodeValue && invalidXmlCharacter.test(node.nodeValue)) throw new Error('Invalid XML character.')
      if (node.nodeType === ELEMENT_NODE) {
        for (const attr of Array.from((node as Element).attributes)) check(attr)
      }
      for (let child = node.firstChild; child; child = child.nextSibling) check(child)
    }
    check(document)
  }
  return document
}

export function serializeElement(element: Element): string {
  if (typeof globalThis.XMLSerializer === 'function') return new XMLSerializer().serializeToString(element)
  if (typeof XmldomXMLSerializer !== 'function') throw new Error('This browser build requires XMLSerializer.')
  return new XmldomXMLSerializer().serializeToString(element as unknown as import('@xmldom/xmldom').Element)
}
