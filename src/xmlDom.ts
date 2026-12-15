import { SaxesParser } from 'saxes'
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
  // xmldom replaces duplicate expanded attributes before we can inspect the
  // DOM and accepts invalid numeric references. Preflight those inputs only.
  if (source.includes('xmlns') || source.includes('&#') || invalidXmlCharacter.test(source)) {
    new SaxesParser({ xmlns: true }).write(source).close()
  }
  const errors: string[] = []
  const parser = new XmldomDOMParser({
    onError(_level, message) { errors.push(message) },
  })
  const document = parser.parseFromString(source, 'application/xml') as unknown as Document
  if (errors.length) throw new Error(errors[0])
  return document
}

export function serializeElement(element: Element): string {
  if (typeof globalThis.XMLSerializer === 'function') return new XMLSerializer().serializeToString(element)
  if (typeof XmldomXMLSerializer !== 'function') throw new Error('This browser build requires XMLSerializer.')
  return new XmldomXMLSerializer().serializeToString(element as unknown as import('@xmldom/xmldom').Element)
}
