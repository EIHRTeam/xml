export type {
  ConversionBatchEntry,
  ConversionBatchItem,
  ConversionBatchResult,
  ConversionResult,
  WikiJsonToXmlBatchEntry,
  WikiJsonToXmlBatchItem,
  WikiJsonToXmlBatchResult,
  XmlWikiFormat,
} from './types.js'
export type {
  AudioItem,
  AudioTab,
  Block,
  Chapter,
  ChapterGroup,
  ComplexTableBlock,
  ComplexTableCell,
  DialogBranch,
  DialogBranches,
  DialogDivider,
  DialogEntry,
  DialogImage,
  DialogMessage,
  DialogMessageContent,
  DialogText,
  DocumentModel,
  EmojiInline,
  AnnotationInline,
  EntryRefInline,
  ExtensionBlock,
  ExternalVideoBlock,
  HorizontalLineBlock,
  ImageBlock,
  ImageIntro,
  Inline,
  LinkCardBlock,
  LinkInline,
  ListBlock,
  ListItem,
  ParagraphBlock,
  PronunciationInline,
  QuoteBlock,
  SubType,
  Tab,
  TableRow,
  TextRunInline,
} from './model.js'
export { XmlWikiConversionError, MAX_TABLE_POSITIONS, isHeaderPosition } from './model.js'
export {
  convert,
  submitJsonToWikiJson,
  submitJsonToXml,
  wikiJsonToSubmitJson,
  wikiJsonToXml,
  wikiJsonToXmlBatch,
  xmlToSubmitJson,
  xmlToWikiJson,
  xmlToWikiJsonBatch,
  type ConvertOptions,
} from './convert.js'
export {
  documentFromJsonText as parseWikiJsonWithWarnings,
  documentToJsonText as renderWikiJson,
  documentToWikiJsonObject,
  parseSubmitJson,
  renderSubmitJson,
  type RenderWikiJsonOptions,
  type RenderJsonOptions,
} from './jsonFormat.js'
export {
  documentFromXmlText as parseXmlWithWarnings,
  documentToXmlText as renderXml,
} from './xmlFormat.js'

export { parseWikiJson, parseXml }

import type { DocumentModel } from './model.js'
import { documentFromJsonText } from './jsonFormat.js'
import { documentFromXmlText } from './xmlFormat.js'

function parseWikiJson(source: string | object): DocumentModel {
  return documentFromJsonText(source)[0]
}

function parseXml(source: string): DocumentModel {
  return documentFromXmlText(source)[0]
}
