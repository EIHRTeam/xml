import { XML_TO_JSON_COLOR } from './colors.js'
import {
  BASE_BLOCK_TAGS,
  INLINE_TAGS,
  TABLE_TOTAL_WIDTH_BY_SIZE,
  VIDEO_KINDS,
} from './constants.js'
import { hasMeta, normalizeMetaRecord, type XmlPublicMeta } from './publicMeta.js'
import { CDATA_SECTION_NODE, ELEMENT_NODE, TEXT_NODE, invalidXmlCharacter, parseXmlDocument, serializeElement } from './xmlDom.js'
import type {
  AudioItem,
  AudioTab,
  Block,
  Chapter,
  ChapterGroup,
  ComplexTableBlock,
  ComplexTableCell,
  DialogEntry,
  DialogMessage,
  DialogMessageContent,
  DocumentModel,
  ImageIntro,
  Inline,
  ListBlock,
  ListItem,
  SubType,
  Tab,
  TableRow,
} from './model.js'
import {
  EndfieldWikitextConversionError,
  HEADER_MODES,
  MAX_TABLE_POSITIONS,
  isComplexTable,
  isExternalVideo,
  isImage,
  isHeaderPosition,
  isRecord,
  isList,
  isParagraph,
  isQuote,
  isTextRun,
  mergeAdjacentTextRuns,
  normalizeBlocks,
  normalizeDialogText,
  paragraph,
  textRun,
  validateComplexTableBlock,
  validateDialogChapter,
  validateDocumentContent,
} from './model.js'

function parseXmlRoot(source: string): Element {
  let xml: Document
  try {
    xml = parseXmlDocument(source)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new EndfieldWikitextConversionError(message || 'Invalid XML.')
  }
  const parserError = Array.from(xml.getElementsByTagName('parsererror')).find(node => node.namespaceURI)
  if (parserError) {
    throw new EndfieldWikitextConversionError(
      normalizedText(parserError.textContent, 'Invalid XML.')
    )
  }
  const root = xml.documentElement
  if (!root || xml.doctype) {
    throw new EndfieldWikitextConversionError('Invalid XML.')
  }
  return root
}

function childElements(element: Element): Element[] {
  const children: Element[] = []
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === ELEMENT_NODE) children.push(node as Element)
  }
  return children
}

function directTextContent(element: Element): string {
  let text = ''
  for (let node = element.firstChild; node; node = node.nextSibling) {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
      text += node.nodeValue || ''
    }
  }
  return text
}

function normalizedText(text: string | null | undefined, defaultValue = '') {
  if (text == null) {
    return defaultValue
  }
  return text.replace(/\s+/g, ' ').trim()
}

function normalizedMultilineText(text: string | null | undefined) {
  if (text == null) {
    return ''
  }

  const lines = text
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n')
    .map((line) => line.trim())

  while (lines.length > 0 && !lines[0]) {
    lines.shift()
  }
  while (lines.length > 0 && !lines[lines.length - 1]) {
    lines.pop()
  }
  return lines.join('\n')
}

function elementHasContent(element: Element) {
  if (directTextContent(element).trim()) {
    return true
  }
  return childElements(element).length > 0
}

function onlyChildren(parent: Element, ...allowed: string[]): void {
  for (const child of childElements(parent)) {
    if (!allowed.includes(child.tagName)) rejectUnexpectedChild(child, parent)
  }
  if (directTextContent(parent).trim()) {
    throw new EndfieldWikitextConversionError(`Unexpected content inside <${parent.tagName}>.`)
  }
}

function rejectUnexpectedChild(child: Element, parent: Element): never {
  if (DIALOG_TAGS.has(child.tagName)) {
    throw new EndfieldWikitextConversionError(`<${child.tagName}> must be inside a dialog chapter.`)
  }
  throw new EndfieldWikitextConversionError(`Unexpected <${child.tagName}> inside <${parent.tagName}>.`)
}

function plainText(element: Element): string {
  if (childElements(element).length) throw new EndfieldWikitextConversionError(`Expected plain text inside <${element.tagName}>.`)
  return directTextContent(element)
}

function requireChild(parent: Element, tag: string): Element {
  const child = optionalChild(parent, tag)
  if (child) return child
  throw new EndfieldWikitextConversionError(`Expected <${tag}> inside <${parent.tagName}>.`)
}

function childrenByTag(parent: Element, tag: string): Element[] {
  return childElements(parent).filter((child) => child.tagName === tag)
}

function optionalChild(parent: Element, tag: string): Element | null {
  const matches = childrenByTag(parent, tag)
  if (matches.length > 1) throw new EndfieldWikitextConversionError(`Duplicate <${tag}> in <${parent.tagName}>.`)
  return matches[0] ?? null
}

function parsePublicMeta(root: Element): Required<XmlPublicMeta> {
  const metaElement = optionalChild(root, 'publicMeta')
  if (!metaElement) {
    return {
      infoRoot: {},
      item: {},
      brief: {},
      documentExtraInfo: {},
    }
  }

  assertAttributes(metaElement, [], 'Public metadata')
  const text = plainText(metaElement).trim()
  if (!text) {
    return {
      infoRoot: {},
      item: {},
      brief: {},
      documentExtraInfo: {},
    }
  }

  let parsed: unknown
  try {
    parsed = JSON.parse(text) as unknown
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new EndfieldWikitextConversionError(`Invalid <publicMeta> JSON: ${message}`)
  }

  if (!isRecord(parsed)) {
    throw new EndfieldWikitextConversionError('<publicMeta> must contain a JSON object.')
  }

  for (const key of ['item', 'infoRoot', 'brief', 'documentExtraInfo']) {
    if (Object.hasOwn(parsed, key) && !isRecord(parsed[key])) {
      throw new EndfieldWikitextConversionError(`Invalid publicMeta field '${key}'.`)
    }
  }
  const itemMeta = normalizeMetaRecord(parsed.item ?? parsed)
  delete itemMeta.commitMsg

  return {
    infoRoot: normalizeMetaRecord(parsed.infoRoot),
    item: itemMeta,
    brief: normalizeMetaRecord(parsed.brief),
    documentExtraInfo: normalizeMetaRecord(parsed.documentExtraInfo),
  }
}

export function documentFromXmlText(source: string): [DocumentModel, string[]] {
  const root = parseXmlRoot(source)
  assertAttributes(root, ['draft'], 'Document')
  if (root.namespaceURI || root.tagName !== 'sklandDocument') {
    throw new EndfieldWikitextConversionError('Expected root element <sklandDocument>.')
  }
  onlyChildren(root, 'itemId', 'commitMsg', 'publicMeta', 'metainfo', 'description', 'chapters')

  if (root.hasAttribute('draft') && !['true', 'false'].includes(root.getAttribute('draft')!)) {
    throw new EndfieldWikitextConversionError('Invalid draft flag.')
  }
  const draft = root.getAttribute('draft') === 'true'
  const publicMeta = parsePublicMeta(root)
  const commitMsgEl = optionalChild(root, 'commitMsg')
  if (commitMsgEl) assertAttributes(commitMsgEl, [], 'Commit message')
  const itemId = requireChild(root, 'itemId')
  assertAttributes(itemId, [], 'Item ID')
  const metainfo = requireChild(root, 'metainfo')
  const name = requireChild(metainfo, 'name')
  assertAttributes(name, [], 'Name')
  assertAttributes(metainfo, [], 'Metadata')
  onlyChildren(metainfo, 'name', 'cover', 'subTypes')
  const cover = requireChild(metainfo, 'cover')
  const subTypesContainer = requireChild(metainfo, 'subTypes')
  assertAttributes(cover, ['showInDetail'], 'Cover')
  assertAttributes(subTypesContainer, [], 'Subtypes')
  onlyChildren(subTypesContainer, 'subType')
  const descriptionElement = requireChild(root, 'description')
  assertAttributes(descriptionElement, ['source'], 'Description')
  const description = parseMixedBlocks(descriptionElement, { allowTables: true })

  const chapterGroups: ChapterGroup[] = []
  for (const group of childrenByTag(root, 'chapters')) {
    assertAttributes(group, ['name'], 'Chapter group')
    onlyChildren(group, 'chapter')
    const title = group.getAttribute('name')
    if (title == null) {
      throw new EndfieldWikitextConversionError('Each <chapters> element must have a name attribute.')
    }
    const chapters = childrenByTag(group, 'chapter').map((chapter) => chapterFromXml(chapter, draft))
    chapterGroups.push({
      title,
      chapters,
    })
  }

  const subTypes: SubType[] = childrenByTag(subTypesContainer, 'subType').map((entry) => {
    assertAttributes(entry, ['id'], 'Subtype')
    const id = entry.getAttribute('id')
    if (id == null) {
      throw new EndfieldWikitextConversionError('<subType> must include an id attribute.')
    }

    return {
      subTypeId: id,
      value: plainText(entry),
    }
  })

  return [
    {
      ...(draft ? { draft: true } : {}),
      itemId: normalizedText(plainText(itemId)),
      infoRootMeta: publicMeta.infoRoot,
      publicMeta: publicMeta.item,
      briefExtra: publicMeta.brief,
      documentExtraInfo: publicMeta.documentExtraInfo,
      name: plainText(name),
      cover: plainText(cover),
      showInDetail: (cover.getAttribute('showInDetail') || 'false').toLowerCase() === 'true',
      subTypes,
      descriptionWasNull:
        (descriptionElement.getAttribute('source') || '').toLowerCase() === 'null',
      description,
      chapterGroups,
      ...(commitMsgEl ? { commitMsg: plainText(commitMsgEl) } : {}),
    },
    [],
  ]
}

function chapterFromXml(chapter: Element, draft: boolean): Chapter {
  const title = chapter.getAttribute('name')
  if (title == null) {
    throw new EndfieldWikitextConversionError('Each <chapter> element must have a name attribute.')
  }
  const size = chapter.getAttribute('size') || ''

  assertAttributes(chapter, ['name', 'size', 'tabStyle', 'dialog', 'audio', 'table'], 'Chapter')
  const modes = ['audio', 'table', 'dialog'].filter(name => chapter.getAttribute(name) === 'true')
  if (modes.length > 1 || (modes.length && chapter.hasAttribute('tabStyle'))) {
    throw new EndfieldWikitextConversionError(`Chapter '${title}' cannot mix chapter modes.`)
  }
  if (chapter.getAttribute('dialog') === 'true') {
    const location = `Dialog chapter '${title}'`
    const result: Chapter = {
      title,
      size,
      chapterType: 'dialog',
      content: [],
      tabs: [],
      audios: [],
      tableRows: [],
      dialog: dialogChildren(chapter, location).map((entry, index) =>
        dialogEntryFromXml(entry, `${location}.dialogList[${index}]`)
      ),
    }
    validateDialogChapter(result, draft)
    return result
  }

  if (chapter.getAttribute('table') === 'true') {
    onlyChildren(chapter, 'table')
    const table = requireChild(chapter, 'table')
    assertAttributes(table, [], 'Simple table')
    onlyChildren(table, 'row')
    const rows: TableRow[] = []
    for (const [index, row] of childrenByTag(table, 'row').entries()) {
      assertAttributes(row, [], 'Simple table row')
      onlyChildren(row, 'cell')
      const cells = childrenByTag(row, 'cell')
      if (cells.length !== 2 && !(draft && cells.length === 1)) {
        throw new EndfieldWikitextConversionError(
          `Simple table chapter '${title}' row ${index + 1} must contain exactly 2 cells.`
        )
      }

      rows.push({
        cells: cells.map((cell) => {
          assertAttributes(cell, ['label', 'xml:space'], 'Simple table cell')
          return [cell.getAttribute('label') || '', contentTextWithBreaks(cell)]
        }),
      })
    }

    return {
      title,
      size,
      chapterType: 'simple_table',
      content: [],
      tabs: [],
      audios: [],
      tableRows: rows,
    }
  }

  if (chapter.getAttribute('audio') === 'true') {
    onlyChildren(chapter, 'tab', 'audios')
    const tabs = childrenByTag(chapter, 'tab')
    const directAudios = childrenByTag(chapter, 'audios')
    if (tabs.length && directAudios.length) {
      throw new EndfieldWikitextConversionError(
        `Audio chapter '${title}' cannot contain both direct <audios> and <tab> elements.`
      )
    }

    if (tabs.length) {
      const audioTabs: AudioTab[] = tabs.map((tab, index) => {
        assertAttributes(tab, ['name', 'icon'], 'Audio tab')
        onlyChildren(tab, 'audios')
        const audioContainers = childrenByTag(tab, 'audios')
        if (audioContainers.length !== 1) {
          throw new EndfieldWikitextConversionError(
            `Audio chapter '${title}' tab ${index + 1} must contain exactly one <audios> element.`
          )
        }

        return {
          title: tab.getAttribute('name'),
          icon: tab.getAttribute('icon'),
          audios: audioItemsFromXml(audioContainers[0]!),
        }
      })

      return {
        title,
        size,
        chapterType: 'audio',
        content: [],
        tabs: [],
        audios: [],
        audioTabs,
        tableRows: [],
      }
    }

    const audiosContainer = requireChild(chapter, 'audios')
    const audios = audioItemsFromXml(audiosContainer)

    return {
      title,
      size,
      chapterType: 'audio',
      content: [],
      tabs: [],
      audios,
      tableRows: [],
    }
  }

  const style = chapter.getAttribute('tabStyle')
  if (style !== null && style !== 'image' && style !== 'text') {
    throw new EndfieldWikitextConversionError(`Unsupported tab style '${style}'.`)
  }
  const mode: Pick<Chapter, 'tabStyle'> = style ? { tabStyle: style } : {}
  const tabs = childrenByTag(chapter, 'tab')
  if (tabs.length) {
    onlyChildren(chapter, 'tab')
    return {
      title,
      size,
      chapterType: 'common',
      ...mode,
      content: [],
      tabs: tabs.map((tab) => tabFromXml(tab, size)),
      audios: [],
      tableRows: [],
    }
  }

  return {
    title,
    size,
    chapterType: 'common',
    ...mode,
    content: parseMixedBlocks(chapter, { chapterSize: size, allowTables: true }),
    tabs: [],
    audios: [],
    tableRows: [],
  }
}

const DIALOG_TAGS: ReadonlySet<string> = new Set(['message', 'text', 'image', 'branches', 'branch', 'divider'])

function dialogChildren(element: Element, location: string): Element[] {
  if (directTextContent(element).trim()) {
    throw new EndfieldWikitextConversionError(`${location} cannot contain text directly inside <${element.tagName}>.`)
  }
  return childElements(element)
}

function assertAttributes(element: Element, allowed: string[], location: string): void {
  if (element.namespaceURI) throw new EndfieldWikitextConversionError(`Unexpected namespace on <${element.tagName}>.`)
  if (!element.attributes.length) return
  for (const attr of Array.from(element.attributes)) {
    if (!allowed.includes(attr.name) && attr.prefix !== 'xmlns') {
      throw new EndfieldWikitextConversionError(`${location} has unsupported attribute '${attr.name}' on <${element.tagName}>.`)
    }
  }
}

function dialogEntryFromXml(element: Element, location: string): DialogEntry {
  switch (element.tagName) {
    case 'message':
      return dialogMessageFromXml(element, location)
    case 'divider':
      assertAttributes(element, ['kind'], location)
      if (childElements(element).length) {
        throw new EndfieldWikitextConversionError(`${location} <divider> only supports plain text.`)
      }
      return { type: 'divider', kind: element.getAttribute('kind') || '', text: directTextContent(element) }
    case 'branches':
      assertAttributes(element, [], location)
      return {
        type: 'branches',
        branches: dialogChildren(element, location).map((branch, index) => {
          const branchLocation = `${location}.branchList[${index}]`
          if (branch.tagName !== 'branch' || !branch.hasAttribute('name')) {
            throw new EndfieldWikitextConversionError(`${branchLocation} must be a <branch> with a name attribute.`)
          }
          assertAttributes(branch, ['name'], branchLocation)
          return {
            title: branch.getAttribute('name') || '',
            messages: dialogChildren(branch, branchLocation).map((message, messageIndex) =>
              dialogMessageFromXml(message, `${branchLocation}.dialogList[${messageIndex}]`)
            ),
          }
        }),
      }
    default:
      throw new EndfieldWikitextConversionError(`${location} cannot contain <${element.tagName}>.`)
  }
}

function dialogMessageFromXml(element: Element, location: string): DialogMessage {
  const side = element.getAttribute('side')
  if (element.tagName !== 'message' || (side !== 'me' && side !== 'other')) {
    throw new EndfieldWikitextConversionError(`${location} must be a <message> with side 'me' or 'other'.`)
  }
  assertAttributes(element, ['side', 'avatar', 'name'], location)
  return {
    type: 'message',
    side,
    avatarUrl: element.getAttribute('avatar') || '',
    name: element.getAttribute('name') || '',
    contents: dialogChildren(element, location).map((content, index) =>
      dialogContentFromXml(content, `${location}.contents[${index}]`)
    ),
  }
}

function dialogContentFromXml(element: Element, location: string): DialogMessageContent {
  if (element.tagName === 'text') {
    if (element.getAttribute('format') === 'blocks') {
      assertAttributes(element, ['format'], location)
      return { type: 'text', blocks: parseMixedBlocks(element, { allowTables: false }) }
    }
    return { type: 'text', blocks: dialogTextFromXml(element, location) }
  }
  if (element.tagName === 'image') {
    assertAttributes(element, ['src'], location)
    if (elementHasContent(element)) {
      throw new EndfieldWikitextConversionError(`${location} <image> cannot contain content.`)
    }
    return { type: 'image', src: element.getAttribute('src') || '' }
  }
  throw new EndfieldWikitextConversionError(`${location} must be <text> or <image>.`)
}

function dialogTextFromXml(element: Element, location: string): Block[] {
  assertAttributes(element, [], location)
  const inlines: Inline[] = []
  let layoutText = ''
  let atLineStart = true

  function flushText(atLineEnd: boolean): void {
    // Trim layout at the edges of <text> and around explicit <br> elements.
    const start = atLineStart ? layoutText.trimStart() : layoutText
    const text = atLineEnd ? start.trimEnd() : start
    if (text) inlines.push(textRun(text))
    layoutText = ''
  }

  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
      layoutText += node.nodeValue ?? ''
    } else if (node.nodeType === ELEMENT_NODE) {
      const child = node as Element
      const isBreak = child.tagName === 'br'
      if (!isBreak && child.tagName !== 'emoji') {
        throw new EndfieldWikitextConversionError(`${location} cannot contain <${child.tagName}> inside <text>.`)
      }
      flushText(isBreak)
      inlines.push(...parseInlineElement(child))
      atLineStart = isBreak
    }
  }
  flushText(true)
  return normalizeDialogText([paragraph(inlines)])
}

function audioItemsFromXml(audiosContainer: Element): AudioItem[] {
  assertAttributes(audiosContainer, [], 'Audio list')
  onlyChildren(audiosContainer, 'audio')
  return childrenByTag(audiosContainer, 'audio').map((audio) => {
    assertAttributes(audio, ['name', 'src', 'xml:space'], 'Audio')
    return {
      title: audio.getAttribute('name') || '',
      profile: contentTextWithBreaks(audio, true),
      resourceUrl: audio.getAttribute('src') || '',
    }
  })
}

function tabFromXml(tab: Element, chapterSize: string): Tab {
  assertAttributes(tab, ['name', 'icon'], 'Tab')
  let intro: ImageIntro | null = null

  const content = parseMixedBlocks(tab, {
    chapterSize,
    allowTables: true,
    specialHandlers: {
      imgIntro: (child) => {
        if (intro) throw new EndfieldWikitextConversionError('Duplicate imgIntro.')
        assertAttributes(child, [], 'Image intro')
        onlyChildren(child, 'name', 'type', 'imgUrl', 'description')
        const description = requireChild(child, 'description')
        assertAttributes(description, ['format'], 'Image intro description')
        const blocks = description.getAttribute('format') === 'blocks'
        if (description.hasAttribute('format') && !blocks) {
          throw new EndfieldWikitextConversionError('Unsupported image intro description format.')
        }
        const field = (name: string) => {
          const fieldElement = requireChild(child, name)
          assertAttributes(fieldElement, [], 'Image intro')
          const text = plainText(fieldElement)
          return blocks ? text : normalizedText(text)
        }
        intro = {
          name: field('name'),
          introType: field('type'),
          imageUrl: field('imgUrl'),
          description: blocks ? [] : parseInlineContainer(description, { preserveNewlines: true }),
          ...(blocks ? { descriptionBlocks: parseMixedBlocks(description, { allowTables: true }) } : {}),
        }
      },
    },
  })

  return {
    title: tab.getAttribute('name'),
    icon: tab.getAttribute('icon'),
    intro,
    content,
  }
}

/** Keep extension attributes separate from fields with a typed representation. */
function extraAttributes(element: Element, ...known: string[]): { attributes?: Record<string, string> } {
  if (!element.attributes.length) return {}
  const attributes: Record<string, string> = Object.create(null)
  for (const { name, value, prefix, namespaceURI } of Array.from(element.attributes)) {
    if (known.includes(name)) continue
    if (prefix && prefix !== 'xmlns' && prefix !== 'xml') {
      if (!namespaceURI) throw new EndfieldWikitextConversionError(`Unbound namespace on '${name}'.`)
      attributes[`xmlns:${prefix}`] = namespaceURI
    }
    attributes[name] = value
  }
  return Object.keys(attributes).length ? { attributes } : {}
}

function parseMixedBlocks(
  container: Element,
  options?: {
    specialHandlers?: Record<string, (element: Element) => void>
    chapterSize?: string | undefined
    allowTables?: boolean
  }
): Block[] {
  const specialHandlers = options?.specialHandlers || {}
  const chapterSize = options?.chapterSize
  const allowTables = options?.allowTables ?? true

  const blocks: Block[] = []
  let currentInlines: Inline[] | null = null
  let lineHasBlock = false

  const ensureCurrent = () => {
    if (!currentInlines) {
      currentInlines = []
    }
    return currentInlines
  }

  const flushCurrent = () => {
    if (!currentInlines) {
      return
    }

    blocks.push(paragraph(mergeAdjacentTextRuns(currentInlines)))
    currentInlines = null
  }

  const consumeText = (text: string | null | undefined) => {
    if (!text) {
      return
    }

    const parts = text.replace(/\r\n|\r/g, '\n').split('\n')
    for (const [index, part] of parts.entries()) {
      if (index > 0) {
        // One layout newline closes a line; each additional newline is an empty line.
        if (currentInlines) flushCurrent()
        else if (!lineHasBlock) blocks.push(paragraph())
        lineHasBlock = false
      }
      if (part.trim() || currentInlines) ensureCurrent().push(textRun(part))
    }
  }

  for (const node of Array.from(container.childNodes)) {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
      consumeText(node.nodeValue)
      continue
    }

    if (node.nodeType !== ELEMENT_NODE) {
      continue
    }

    const child = node as Element
    const tag = child.tagName

    if (child.namespaceURI) {
      flushCurrent()
      blocks.push({ blockType: 'extension', xml: serializeElement(child) })
      lineHasBlock = true
      continue
    }

    if (Object.hasOwn(specialHandlers, tag)) {
      flushCurrent()
      specialHandlers[tag]!(child)
      lineHasBlock = true
      continue
    }

    if (INLINE_TAGS.has(tag)) {
      ensureCurrent().push(...parseInlineElement(child))
      continue
    }

    if (BASE_BLOCK_TAGS.has(tag) || (allowTables && tag === 'table')) {
      flushCurrent()
      blocks.push(
        parseBlockElement(child, {
          chapterSize,
          allowTables,
        })
      )
      lineHasBlock = true
      continue
    }

    if (tag === 'table' && !allowTables) {
      throw new EndfieldWikitextConversionError('Nested tables are not supported inside table cells.')
    }

    if (DIALOG_TAGS.has(tag)) rejectUnexpectedChild(child, container)
    if (['chapter', 'tab', 'audios', 'audio', 'imgIntro', 'tr', 'th', 'td', 'li', 'row', 'cell'].includes(tag)) {
      throw new EndfieldWikitextConversionError(`Misplaced XML tag <${tag}> in content container.`)
    }
    flushCurrent()
    blocks.push({ blockType: 'extension', xml: serializeElement(child) })
    lineHasBlock = true
  }

  flushCurrent()
  return normalizeBlocks(blocks, false, true)
}

function parseBlockElement(
  element: Element,
  options: {
    chapterSize?: string | undefined
    allowTables: boolean
  }
): Block {
  const tag = element.tagName
  if (tag === 'p' || tag === 'align' || tag === 'h1' || tag === 'h2' || tag === 'h3') {
    const preserve = tag === 'p' || element.getAttribute('xml:space') === 'preserve'
    return {
      blockType: 'paragraph',
      kind: tag.startsWith('h') ? `heading${tag[1]}` : 'body',
      align: element.getAttribute('value') || 'left',
      inlines: parseInlineContainer(element, { preserveWhitespace: preserve }),
      ...(preserve ? { preserve: true } : {}),
      ...extraAttributes(element, 'value', 'xml:space'),
    }
  }

  if (tag === 'link-card') {
    return { blockType: 'linkCard', ...extraAttributes(element, 'href'), href: element.getAttribute('href') || '', text: plainText(element) }
  }

  if (tag === 'extension') {
    if (element.attributes.length) throw new EndfieldWikitextConversionError('Unexpected attributes on <extension>.')
    const children = childElements(element)
    if (children.length === 1 && !directTextContent(element).trim()) {
      return { blockType: 'extension', xml: serializeElement(children[0]!) }
    }
    const xml = plainText(element)
    parseXmlRoot(xml)
    return { blockType: 'extension', xml }
  }

  if (element.tagName === 'quote') {
    return {
      blockType: 'quote',
      ...extraAttributes(element),
      children: parseMixedBlocks(element, {
        chapterSize: options.chapterSize,
        allowTables: options.allowTables,
      }),
    }
  }

  if (element.tagName === 'ul') {
    return parseListElement(element, {
      ordered: false,
      chapterSize: options.chapterSize,
      allowTables: options.allowTables,
    })
  }

  if (element.tagName === 'ol') {
    return parseListElement(element, {
      ordered: true,
      chapterSize: options.chapterSize,
      allowTables: options.allowTables,
    })
  }

  if (element.tagName === 'img') {
    onlyChildren(element, 'url', 'id', 'format', 'width', 'height', 'size', 'description', 'clientWidth', 'isAIGC')
    const field = (child: Element) => {
      assertAttributes(child, ['xml:space'], 'Image')
      const text = plainText(child)
      return child.getAttribute('xml:space') === 'preserve' ? text : normalizedText(text)
    }
    const url = field(requireChild(element, 'url'))
    const explicitId = optionalChild(element, 'id')
    const explicitFormat = optionalChild(element, 'format')
    const clientWidth = optionalChild(element, 'clientWidth')
    const isAIGC = optionalChild(element, 'isAIGC')
    const description = requireChild(element, 'description')
    for (const child of [clientWidth, isAIGC, description]) {
      if (child) assertAttributes(child, ['xml:space'], 'Image')
    }
    const inferredParts = explicitId && explicitFormat ? null : inferImageParts(url)
    return {
      blockType: 'image',
      ...extraAttributes(element),
      ...(clientWidth ? { clientWidth: plainText(clientWidth) } : {}),
      ...(isAIGC ? { isAIGC: plainText(isAIGC) } : {}),
      url,
      width: field(requireChild(element, 'width')),
      height: field(requireChild(element, 'height')),
      size: field(requireChild(element, 'size')),
      imageId: explicitId ? field(explicitId) : inferredParts![0],
      imageFormat: explicitFormat ? field(explicitFormat) : inferredParts![1],
      description: contentTextWithBreaks(description),
    }
  }

  if (element.tagName === 'line') {
    onlyChildren(element)
    return {
      ...extraAttributes(element, 'kind'),
      blockType: 'horizontalLine',
      kind: element.getAttribute('kind') || '',
    }
  }

  if (element.tagName === 'video') {
    const videoKind = element.getAttribute('kind')
    if (!videoKind) {
      throw new EndfieldWikitextConversionError('<video> must include a kind attribute.')
    }
    onlyChildren(element, 'cover')
    const cover = optionalChild(element, 'cover')
    if (cover) onlyChildren(cover)
    const embedded = (videoKind === 'youtube' || videoKind === 'tiktok') &&
      element.getAttribute('url') && cover?.getAttribute('url')
    if (!VIDEO_KINDS.has(videoKind) && !embedded) {
      throw new EndfieldWikitextConversionError(`Unsupported external video kind '${videoKind}'.`)
    }
    const videoId = element.getAttribute('id')
    if (!videoId) {
      throw new EndfieldWikitextConversionError('<video> must include an id attribute.')
    }
    return {
      blockType: 'externalVideo',
      ...extraAttributes(element, 'kind', 'id'),
      ...(cover ? { cover: extraAttributes(cover).attributes ?? {} } : {}),
      videoKind,
      videoId,
    }
  }

  if (element.tagName === 'table') {
    if (!options.allowTables) {
      throw new EndfieldWikitextConversionError('Nested tables are not supported inside table cells.')
    }
    return parseComplexTable(element, options.chapterSize)
  }

  throw new EndfieldWikitextConversionError(`Unsupported block tag <${element.tagName}>.`)
}

function parseComplexTable(element: Element, chapterSize?: string): ComplexTableBlock {
  const headerMode = (element.getAttribute('header') || 'none').trim() || 'none'
  if (!HEADER_MODES.has(headerMode)) {
    throw new EndfieldWikitextConversionError(`Unsupported table header mode '${headerMode}'.`)
  }

  onlyChildren(element, 'tr')
  const rowElements = childrenByTag(element, 'tr')
  if (!rowElements.length) {
    throw new EndfieldWikitextConversionError('Complex tables must contain at least one <tr>.')
  }

  const occupied = new Set<number>()
  const rowAttributes: Record<string, string>[] = []
  const parsedCells: ComplexTableCell[] = []
  let columnCount = 0

  for (const [rowIndex, rowElement] of rowElements.entries()) {
    rowAttributes.push(extraAttributes(rowElement).attributes ?? {})
    const rowWidth = (rowElement.getAttribute('width') || '').trim()
    if (rowWidth) {
      throw new EndfieldWikitextConversionError(
        'Row-level width is not supported; use the table widths attribute instead.'
      )
    }

    let seenElement = false
    let columnIndex = 0

    for (const node of Array.from(rowElement.childNodes)) {
      if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
        const text = (node.nodeValue || '').trim()
        if (text) {
          throw new EndfieldWikitextConversionError(
            seenElement
              ? 'Unexpected trailing text inside a table row.'
              : 'Unexpected text directly inside a table row.'
          )
        }
        continue
      }

      if (node.nodeType !== ELEMENT_NODE) {
        continue
      }

      seenElement = true
      const child = node as Element
      if (child.tagName !== 'td' && child.tagName !== 'th') {
        rejectUnexpectedChild(child, rowElement)
      }

      while (occupied.has(columnIndex * rowElements.length + rowIndex)) {
        columnIndex += 1
      }
      const explicitColumn = child.getAttribute('col')
      if (explicitColumn !== null) {
        columnIndex = parsePositiveInt(explicitColumn, `row ${rowIndex + 1} col`) - 1
      }

      const rowSpan = parsePositiveInt(
        (child.getAttribute('rowspan') || '1').trim(),
        `row ${rowIndex + 1} rowspan`
      )
      const colSpan = parsePositiveInt(
        (child.getAttribute('colspan') || '1').trim(),
        `row ${rowIndex + 1} colspan`
      )

      if (rowIndex + rowSpan > rowElements.length || (columnIndex + colSpan) * rowElements.length > MAX_TABLE_POSITIONS) {
        throw new EndfieldWikitextConversionError('Complex table span exceeds the table bounds or maximum grid size.')
      }
      const blocks = parseMixedBlocks(child, {
        chapterSize,
        allowTables: false,
      })

      const isHeader = child.tagName === 'th'
      const expectedHeader = isHeaderPosition(headerMode, rowIndex, columnIndex)
      if (isHeader !== expectedHeader) {
        throw new EndfieldWikitextConversionError(
          `Table header mode '${headerMode}' conflicts with cell at row ${rowIndex + 1}, column ${columnIndex + 1}.`
        )
      }

      parsedCells.push({
        ...extraAttributes(child, 'col', 'rowspan', 'colspan'),
        rowIndex,
        columnIndex,
        rowSpan,
        colSpan,
        blocks,
      })

      for (let rowOffset = 0; rowOffset < rowSpan; rowOffset += 1) {
        for (let columnOffset = 0; columnOffset < colSpan; columnOffset += 1) {
          const key = (columnIndex + columnOffset) * rowElements.length + rowIndex + rowOffset
          if (occupied.has(key)) throw new EndfieldWikitextConversionError('Complex table contains overlapping cells.')
          occupied.add(key)
        }
      }

      columnIndex += colSpan
      columnCount = Math.max(columnCount, columnIndex)
    }

    while (occupied.has(columnIndex * rowElements.length + rowIndex)) {
      columnIndex += 1
    }
    columnCount = Math.max(columnCount, columnIndex)
  }

  const widths = parseColumnWidths(element.getAttribute('widths'), chapterSize, columnCount)
  const table: ComplexTableBlock = {
    blockType: 'complexTable',
    ...extraAttributes(element, 'header', 'widths'),
    ...(rowAttributes.some(attrs => Object.keys(attrs).length) ? { rowAttributes } : {}),
    headerMode,
    columnWidths: widths,
    cells: parsedCells,
    rowCount: rowElements.length,
    columnCount,
  }
  validateComplexTableBlock(table)
  return table
}

function parseListElement(
  element: Element,
  options: {
    ordered: boolean
    chapterSize?: string | undefined
    allowTables: boolean
  }
): ListBlock {
  const headText = directTextContent(element).trim()
  if (headText) {
    throw new EndfieldWikitextConversionError('Unexpected text directly inside a list container.')
  }

  const items: ListItem[] = []
  let currentItem: ListItem | null = null

  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
      const text = (node.nodeValue || '').trim()
      if (text) {
        throw new EndfieldWikitextConversionError('Unexpected trailing text after a list child element.')
      }
      continue
    }

    if (node.nodeType !== ELEMENT_NODE) {
      continue
    }

    const child = node as Element
    if (child.tagName === 'li') {
      let blocks = parseMixedBlocks(child, {
        chapterSize: options.chapterSize,
        allowTables: options.allowTables,
      })
      if (!blocks.length) {
        blocks = [paragraph()]
      }
      currentItem = { blocks, ...extraAttributes(child) }
      items.push(currentItem)
      continue
    }

    if (child.tagName === 'ul' || child.tagName === 'ol') {
      if (!currentItem) {
        throw new EndfieldWikitextConversionError('Nested list must follow a list item.')
      }
      currentItem.blocks.push(
        parseListElement(child, {
          ordered: child.tagName === 'ol',
          chapterSize: options.chapterSize,
          allowTables: options.allowTables,
        })
      )
      continue
    }

    rejectUnexpectedChild(child, element)
  }

  return {
    blockType: 'list',
    ...extraAttributes(element),
    ordered: options.ordered,
    items,
  }
}

interface InlineParseState {
  bold?: boolean
  italic?: boolean
  underline?: boolean
  strike?: boolean
  color?: string | null
  preserveNewlines?: boolean
  /** Annotation titles retain their own text independently of outer layout. */
  preserveWhitespace?: boolean
}

function parseInlineContainer(
  element: Element,
  state?: InlineParseState,
): Inline[] {
  const bold = state?.bold ?? false
  const italic = state?.italic ?? false
  const underline = state?.underline ?? false
  const strike = state?.strike ?? false
  const color = state?.color ?? null
  const preserveNewlines = state?.preserveNewlines ?? false
  const preserveWhitespace = state?.preserveWhitespace ?? false

  const inlines: Inline[] = []

  for (const node of Array.from(element.childNodes)) {
    if (node.nodeType === TEXT_NODE || node.nodeType === CDATA_SECTION_NODE) {
      appendInlineText(inlines, node.nodeValue, {
        bold,
        italic,
        underline,
        strike,
        color,
        preserveNewlines,
        preserveWhitespace,
      })
      continue
    }

    if (node.nodeType !== ELEMENT_NODE) {
      continue
    }

    inlines.push(
      ...parseInlineElement(node as Element, {
        bold,
        italic,
        underline,
        strike,
        color,
        preserveNewlines,
        preserveWhitespace,
      })
    )
  }

  return mergeAdjacentTextRuns(inlines)
}

function parseInlineElement(
  element: Element,
  state?: InlineParseState,
): Inline[] {
  const bold = state?.bold ?? false
  const italic = state?.italic ?? false
  const underline = state?.underline ?? false
  const strike = state?.strike ?? false
  const color = state?.color ?? null
  const preserveNewlines = state?.preserveNewlines ?? false
  const preserveWhitespace = state?.preserveWhitespace ?? false

  if (element.namespaceURI) throw new EndfieldWikitextConversionError('Unsupported namespaced inline element.')
  if (element.tagName === 'emoji') {
    const id = element.getAttribute('id')
    if (!id?.trim()) throw new EndfieldWikitextConversionError('Emoji must include a nonempty id.')
    const text = plainText(element)
    return [{ inlineType: 'emoji', id, ...extraAttributes(element, 'id'), ...(text ? { text } : {}) }]
  }

  if (element.tagName === 'annotation') {
    return [annotationFromXml(element)]
  }

  if (element.tagName === 'br') {
    assertEmptyLineBreak(element)
    return [textRun('\n', { bold, italic, underline, strike, color })]
  }

  if (element.attributes.length && ['b', 'i', 'u', 's'].includes(element.tagName)) {
    assertAttributes(element, [], 'Text formatting')
  }
  if (element.tagName === 'b') {
    return parseInlineContainer(element, { bold: true, italic, underline, strike, color, preserveNewlines, preserveWhitespace })
  }

  if (element.tagName === 'i') {
    return parseInlineContainer(element, { bold, italic: true, underline, strike, color, preserveNewlines, preserveWhitespace })
  }

  if (element.tagName === 'u') {
    return parseInlineContainer(element, { bold, italic, underline: true, strike, color, preserveNewlines, preserveWhitespace })
  }

  if (element.tagName === 's') {
    return parseInlineContainer(element, { bold, italic, underline, strike: true, color, preserveNewlines, preserveWhitespace })
  }

  if (element.tagName === 'color') {
    assertAttributes(element, ['value'], 'Text color')
    const colorValue = element.getAttribute('value')
    if (!colorValue) {
      throw new EndfieldWikitextConversionError('<color> must include a value attribute.')
    }
    if (!preserveWhitespace && !Object.hasOwn(XML_TO_JSON_COLOR, colorValue)) {
      throw new EndfieldWikitextConversionError(`Unsupported XML color '${colorValue}'.`)
    }
    return parseInlineContainer(element, {
      bold,
      italic,
      underline,
      strike,
      color: colorValue,
      preserveNewlines,
      preserveWhitespace,
    })
  }

  if (element.tagName === 'pron') {
    if (italic || underline || strike || color !== null) {
      throw new EndfieldWikitextConversionError('Pronunciation only supports bold formatting.')
    }
    return [
      {
        inlineType: 'pronunciation',
        ...extraAttributes(element),
        content: contentTextWithBreaks(element, false, preserveWhitespace),
        ...(bold ? { bold: true } : {}),
      },
    ]
  }

  if (element.tagName === 'a') {
    const href = element.getAttribute('href') || ''
    const attrs = extraAttributes(element, 'href')
    const runs = parseInlineContainer(element, { ...state, preserveWhitespace: true })
    if (!runs.every(isTextRun)) {
      throw new EndfieldWikitextConversionError('Unsupported component inside text-only <a>.')
    }
    const styled = runs.some(run => run.bold || run.italic || run.underline || run.strike || run.color)
    const text = styled || preserveWhitespace ? runs.map(run => run.text).join('') : contentTextWithBreaks(element)
    return [{ inlineType: 'link', href, text, ...attrs, ...(styled ? { runs } : {}) }]
  }

  if (element.tagName === 'entry') {
    onlyChildren(element)
    const entryType = element.getAttribute('type')
    if (!entryType) {
      throw new EndfieldWikitextConversionError('<entry> must include a type attribute.')
    }
    return [
      {
        inlineType: 'entry',
        entryType,
        targetId: element.getAttribute('id') || '',
        count: element.getAttribute('count') ?? (preserveWhitespace ? '' : '0'),
        ...extraAttributes(element, 'type', 'id', 'count'),
      },
    ]
  }

  throw new EndfieldWikitextConversionError(`Unsupported inline tag <${element.tagName}>.`)
}

function annotationFromXml(element: Element): Inline {
  if (element.getElementsByTagName('annotation').length) {
    throw new EndfieldWikitextConversionError('Nested annotations are not supported.')
  }
  assertAttributes(element, [], 'Annotation')
  const children = childElements(element)
  const titles = childrenByTag(element, 'title')
  const contents = childrenByTag(element, 'content')
  if (titles.length !== 1 || contents.length !== 1 || children.length !== 2 || directTextContent(element).trim()) {
    throw new EndfieldWikitextConversionError('<annotation> must contain exactly one <title> and one <content>.')
  }
  for (const child of children) assertAttributes(child, ['xml:space'], 'Annotation')
  // Read the DOM ancestry so every inline entry point inherits its block context.
  let allowTables = true
  let chapterSize: string | undefined
  for (let parent = element.parentNode; parent; parent = parent.parentNode) {
    if (parent.nodeType !== ELEMENT_NODE) continue
    const ancestor = parent as Element
    if (ancestor.tagName === 'annotation') {
      throw new EndfieldWikitextConversionError('Nested annotations are not supported.')
    }
    if (ancestor.tagName === 'td' || ancestor.tagName === 'th') allowTables = false
    if (ancestor.tagName === 'chapter') chapterSize = ancestor.getAttribute('size') || undefined
  }
  return {
    inlineType: 'annotation',
    title: parseInlineContainer(titles[0]!, { preserveWhitespace: true }),
    content: parseMixedBlocks(contents[0]!, { allowTables, chapterSize }),
  }
}

function appendInlineText(
  inlines: Inline[],
  text: string | null | undefined,
  state: {
    bold: boolean
    italic: boolean
    underline: boolean
    strike: boolean
    color: string | null
    preserveNewlines?: boolean
    preserveWhitespace?: boolean
  }
) {
  if (!text) {
    return
  }

  let collapsed: string
  if (state.preserveWhitespace) {
    collapsed = text
  } else if (state.preserveNewlines) {
    // imgIntro description path: preserve newlines (they separate logical
    // lines), but collapse all other whitespace runs to a single space.
    // Whitespace at the join between two runs belongs to the label.
    collapsed = text
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .replace(/[^\S\n]+/g, ' ')
  } else {
    // Default path (headings, align blocks, inline formatting tags):
    // collapse all whitespace including newlines into a single space.
    collapsed = text.replace(/\s+/g, ' ')
  }

  if (!collapsed) {
    return
  }

  inlines.push(
    textRun(collapsed, {
      bold: state.bold,
      italic: state.italic,
      underline: state.underline,
      strike: state.strike,
      color: state.color,
    })
  )
}

export function documentToXmlText(document: DocumentModel): string {
  validateDocumentContent(document, 'xml')
  const lines = ['<?xml version="1.0" encoding="UTF-8"?>', document.draft === true ? '<sklandDocument draft="true">' : '<sklandDocument>']
  lines.push(`    <itemId>${escapeXmlText(document.itemId)}</itemId>`)
  if (document.commitMsg !== undefined) {
    lines.push(`    <commitMsg>${escapeXmlText(document.commitMsg)}</commitMsg>`)
  }
  const meta = {
    infoRoot: document.infoRootMeta,
    item: document.publicMeta,
    brief: document.briefExtra,
    documentExtraInfo: document.documentExtraInfo,
  }
  if (
    hasMeta(meta.infoRoot) ||
    hasMeta(meta.item) ||
    hasMeta(meta.brief) ||
    hasMeta(meta.documentExtraInfo)
  ) {
    lines.push(`    <publicMeta>${escapeXmlText(JSON.stringify(meta))}</publicMeta>`)
  }
  lines.push('    <metainfo>')
  lines.push(`        <name>${escapeXmlText(document.name)}</name>`)
  lines.push(
    `        <cover showInDetail="${String(document.showInDetail).toLowerCase()}">${escapeXmlText(document.cover)}</cover>`
  )
  lines.push('        <subTypes>')
  for (const subType of document.subTypes) {
    lines.push(
      `            <subType id=${quoteAttr(subType.subTypeId)}>${escapeXmlText(subType.value)}</subType>`
    )
  }
  lines.push('        </subTypes>')
  lines.push('    </metainfo>')
  lines.push(
    ...renderBlockContainer(
      'description',
      document.descriptionWasNull && document.description.length === 0 ? { source: 'null' } : {},
      document.description,
      4
    )
  )
  for (const group of document.chapterGroups) {
    lines.push(...renderChapterGroup(group, 4, document.draft === true))
  }
  lines.push('</sklandDocument>')
  return `${lines.join('\n')}\n`
}

function renderChapterGroup(group: ChapterGroup, indent: number, draft: boolean) {
  const pad = ' '.repeat(indent)
  const lines = [`${pad}<chapters name=${quoteAttr(group.title)}>`]
  for (const chapter of group.chapters) {
    lines.push(...renderChapter(chapter, indent + 4, draft))
  }
  lines.push(`${pad}</chapters>`)
  return lines
}

function renderChapter(chapter: Chapter, indent: number, draft: boolean) {
  const attrs: Record<string, string> = {
    size: chapter.size,
    name: chapter.title,
  }

  if (chapter.chapterType === 'simple_table') {
    attrs.table = 'true'
  } else if (chapter.chapterType === 'audio') {
    attrs.audio = 'true'
  } else if (chapter.chapterType === 'dialog') {
    attrs.dialog = 'true'
  }

  if (chapter.tabStyle) attrs.tabStyle = chapter.tabStyle
  const audioTabs = chapter.audioTabs ?? []
  const lines = openContainer('chapter', attrs, indent)

  if (chapter.chapterType === 'dialog') {
    for (const entry of chapter.dialog ?? []) lines.push(...renderDialogEntry(entry, indent + 4, draft))
  } else if (chapter.chapterType === 'simple_table') {
    lines.push(...renderSimpleTable(chapter.tableRows, indent + 4))
  } else if (chapter.chapterType === 'audio') {
    if (audioTabs.length) {
      for (const tab of audioTabs) {
        lines.push(...renderAudioTab(tab, indent + 4))
      }
    } else {
      lines.push(...renderAudioList(chapter.audios, indent + 4))
    }
  } else if (chapter.tabs.length) {
    for (const tab of chapter.tabs) {
      lines.push(...renderTab(tab, indent + 4))
    }
  } else {
    lines.push(...renderBlocks(chapter.content, indent + 4))
  }

  lines.push(`${' '.repeat(indent)}</chapter>`)
  return lines
}

function renderDialogEntry(entry: DialogEntry, indent: number, draft: boolean): string[] {
  const pad = ' '.repeat(indent)
  switch (entry.type) {
    case 'message':
      return renderDialogMessage(entry, indent, draft)
    case 'divider':
      return [`${pad}<divider kind=${quoteAttr(entry.kind)}>${escapeXmlText(entry.text)}</divider>`]
    case 'branches': {
      const lines = [`${pad}<branches>`]
      for (const branch of entry.branches) {
        lines.push(...openContainer('branch', { name: branch.title }, indent + 4))
        for (const message of branch.messages) lines.push(...renderDialogMessage(message, indent + 8, draft))
        lines.push(`${pad}    </branch>`)
      }
      lines.push(`${pad}</branches>`)
      return lines
    }
  }
}

function renderDialogMessage(message: DialogMessage, indent: number, draft: boolean): string[] {
  const attrs: Record<string, string> = { side: message.side, avatar: message.avatarUrl }
  if (message.name) attrs.name = message.name
  const pad = ' '.repeat(indent)
  const lines = openContainer('message', attrs, indent)
  for (const content of message.contents) {
    if (content.type === 'text') {
      if (draft || content.blocks.some(block => isParagraph(block) && (block.preserve || block.attributes))) {
        lines.push(...renderBlockContainer('text', { format: 'blocks' }, content.blocks, indent + 4))
        continue
      }
      const paragraphs = normalizeDialogText(content.blocks).flatMap((block) => renderBlock(block, 0))
      lines.push(`${pad}    <text>${paragraphs.join('<br></br>')}</text>`)
    } else {
      lines.push(`${pad}    <image src=${quoteAttr(content.src)}/>`)
    }
  }
  lines.push(`${pad}</message>`)
  return lines
}

function renderAudioTab(tab: AudioTab, indent: number) {
  const attrs: Record<string, string> = {}
  if (tab.title !== null) {
    attrs.name = tab.title
  }
  if (tab.icon !== null) {
    attrs.icon = tab.icon
  }

  const lines = openContainer('tab', attrs, indent)
  lines.push(...renderAudioList(tab.audios, indent + 4))
  lines.push(`${' '.repeat(indent)}</tab>`)
  return lines
}

function renderTab(tab: Tab, indent: number) {
  const attrs: Record<string, string> = {}
  if (tab.title !== null) {
    attrs.name = tab.title
  }
  if (tab.icon !== null) {
    attrs.icon = tab.icon
  }

  const lines = openContainer('tab', attrs, indent)
  if (tab.intro !== null) {
    lines.push(...renderImageIntro(tab.intro, indent + 4))
  }
  lines.push(...renderBlocks(tab.content, indent + 4))
  lines.push(`${' '.repeat(indent)}</tab>`)
  return lines
}

function renderImageIntro(intro: ImageIntro, indent: number) {
  const pad = ' '.repeat(indent)
  return [
    `${pad}<imgIntro>`,
    `${pad}    <name>${escapeXmlText(intro.name)}</name>`,
    `${pad}    <type>${escapeXmlText(intro.introType)}</type>`,
    `${pad}    <imgUrl>${escapeXmlText(intro.imageUrl)}</imgUrl>`,
    ...(intro.descriptionBlocks
      ? renderBlockContainer('description', { format: 'blocks' }, intro.descriptionBlocks, indent + 4)
      : [`${pad}    <description>${renderInlines(intro.description)}</description>`]),
    `${pad}</imgIntro>`,
  ]
}

function renderAudioList(audios: AudioItem[], indent: number) {
  const pad = ' '.repeat(indent)
  const lines = [`${pad}<audios>`]

  for (const audio of audios) {
    const attrs = `name=${quoteAttr(audio.title)} src=${quoteAttr(audio.resourceUrl)}`
    if (audio.profile.split('\n').some(line => line !== line.trim())) {
      lines.push(`${pad}    <audio ${attrs} xml:space="preserve">${renderTextWithBreaks(audio.profile)}</audio>`)
      continue
    }
    lines.push(`${pad}    <audio ${attrs}>`)
    if (audio.profile) lines.push(`${pad}        ${renderTextWithBreaks(audio.profile)}`)
    lines.push(`${pad}    </audio>`)
  }

  lines.push(`${pad}</audios>`)
  return lines
}

function renderSimpleTable(rows: TableRow[], indent: number) {
  const pad = ' '.repeat(indent)
  const lines = [`${pad}<table>`]

  for (const row of rows) {
    lines.push(`${pad}    <row>`)
    for (const [label, value] of row.cells) {
      const preserve = value !== normalizedText(value) && value.split('\n').some(part => part !== normalizedText(part))
      const space = preserve ? ' xml:space="preserve"' : ''
      lines.push(`${pad}        <cell label=${quoteAttr(label)}${space}>${renderTextWithBreaks(value)}</cell>`)
    }
    lines.push(`${pad}    </row>`)
  }

  lines.push(`${pad}</table>`)
  return lines
}

function renderBlockContainer(
  tag: string,
  attrs: Record<string, string>,
  blocks: Block[],
  indent: number
) {
  const lines = openContainer(tag, attrs, indent)
  lines.push(...renderBlocks(blocks, indent + 4))
  lines.push(`${' '.repeat(indent)}</${tag}>`)
  return lines
}

function renderBlocks(blocks: Block[], indent: number) {
  const lines: string[] = []
  for (const block of normalizeBlocks(blocks, false, true)) {
    lines.push(...renderBlock(block, indent))
  }
  return lines
}

function renderAttributes(attrs?: Record<string, string>, ...reserved: string[]): string {
  if (!attrs) return ''
  let result = ''
  let expandedNames: Set<string> | undefined
  for (const [name, value] of Object.entries(attrs)) {
    if (!/^[\p{L}_][\p{L}\p{N}\p{M}_.-]*(?::[\p{L}_][\p{L}\p{N}\p{M}_.-]*)?$/u.test(name) || reserved.includes(name)) {
      throw new EndfieldWikitextConversionError(`Invalid XML attribute name '${name}'.`)
    }
    const prefix = name.includes(':') ? name.split(':')[0] : null
    if (prefix && prefix !== 'xml' && prefix !== 'xmlns' && !attrs[`xmlns:${prefix}`]) {
      throw new EndfieldWikitextConversionError(`Unbound namespace on '${name}'.`)
    }
    if (prefix && prefix !== 'xmlns' && prefix !== 'xml') {
      const expanded = `${attrs[`xmlns:${prefix}`]}#${name.slice(prefix.length + 1)}`
      expandedNames ??= new Set<string>()
      if (expandedNames.has(expanded)) throw new EndfieldWikitextConversionError(`Duplicate XML attribute '${name}'.`)
      expandedNames.add(expanded)
    }
    if (name === 'xmlns' && value) throw new EndfieldWikitextConversionError('Default namespaces on schema elements are unsupported.')
    if (prefix === 'xmlns' && (!value || name === 'xmlns:xmlns' ||
      (name === 'xmlns:xml') !== (value === 'http://www.w3.org/XML/1998/namespace') || value === 'http://www.w3.org/2000/xmlns/')) {
      throw new EndfieldWikitextConversionError(`Invalid XML namespace declaration '${name}'.`)
    }
    result += ` ${name}=${quoteAttr(value)}`
  }
  return result
}

function renderBlock(block: Block, indent: number): string[] {
  const pad = ' '.repeat(indent)

  if (isParagraph(block)) {
    const headingTagMap: Record<string, string> = {
      heading1: 'h1',
      heading2: 'h2',
      heading3: 'h3',
    }
    let tag: string
    if (block.kind === 'body') {
      if (!block.preserve && block.align === 'left' && !block.attributes) {
        return [block.inlines.length ? `${pad}${renderInlines(block.inlines)}` : '']
      }
      tag = block.align === 'left' ? 'p' : 'align'
    } else if (Object.hasOwn(headingTagMap, block.kind)) {
      tag = headingTagMap[block.kind]!
    } else {
      throw new EndfieldWikitextConversionError(`Unsupported paragraph kind '${block.kind}' for XML rendering.`)
    }
    const align = block.align === 'left' ? '' : ` value=${quoteAttr(block.align)}`
    const space = block.preserve ? ' xml:space="preserve"' : ''
    return [`${pad}<${tag}${align}${space}${renderAttributes(block.attributes, 'value', 'xml:space')}>${renderInlines(block.inlines)}</${tag}>`]
  }

  if (block.blockType === 'linkCard') {
    return [`${pad}<link-card href=${quoteAttr(block.href)}${renderAttributes(block.attributes, 'href')}>${escapeXmlText(block.text)}</link-card>`]
  }

  if (block.blockType === 'extension') {
    parseXmlRoot(block.xml)
    return [`${pad}<extension>${escapeXmlText(block.xml)}</extension>`]
  }

  if (isQuote(block)) {
    const lines = [`${pad}<quote${renderAttributes(block.attributes)}>`]
    lines.push(...renderBlocks(block.children, indent + 4))
    lines.push(`${pad}</quote>`)
    return lines
  }

  if (isList(block)) {
    const tag = block.ordered ? 'ol' : 'ul'
    const lines = [`${pad}<${tag}${renderAttributes(block.attributes)}>`]

    for (const item of block.items) {
      lines.push(...renderListItem(item, indent + 4))
    }

    lines.push(`${pad}</${tag}>`)
    return lines
  }

  if (isImage(block)) {
    const field = (name: string, value: string) => {
      const preserve = normalizedText(value) === value ? '' : ' xml:space="preserve"'
      return `${pad}    <${name}${preserve}>${escapeXmlText(value)}</${name}>`
    }
    const space = block.description.split('\n').some(line => normalizedText(line) !== line) ? ' xml:space="preserve"' : ''
    return [
      `${pad}<img${renderAttributes(block.attributes)}>`,
      field('id', block.imageId),
      field('format', block.imageFormat),
      field('width', block.width),
      field('height', block.height),
      field('size', block.size),
      field('url', block.url),
      ...(block.isAIGC === undefined ? [] : [`${pad}    <isAIGC>${escapeXmlText(block.isAIGC)}</isAIGC>`]),
      ...(block.clientWidth === undefined ? [] : [`${pad}    <clientWidth>${escapeXmlText(block.clientWidth)}</clientWidth>`]),
      `${pad}    <description${space}>${renderTextWithBreaks(block.description)}</description>`,
      `${pad}</img>`,
    ]
  }

  if (block.blockType === 'horizontalLine') {
    return [`${pad}<line kind=${quoteAttr(block.kind)}${renderAttributes(block.attributes, 'kind')}></line>`]
  }

  if (isExternalVideo(block)) {
    if (!block.videoId || (!VIDEO_KINDS.has(block.videoKind) &&
      !(['youtube', 'tiktok'].includes(block.videoKind) && block.attributes?.url && block.cover?.url))) {
      throw new EndfieldWikitextConversionError('Invalid external video kind, id or cover.')
    }
    const cover = block.cover ? `<cover${renderAttributes(block.cover)}/>` : ''
    return [`${pad}<video kind=${quoteAttr(block.videoKind)} id=${quoteAttr(block.videoId)}${renderAttributes(block.attributes, 'kind', 'id')}>${cover}</video>`]
  }

  if (isComplexTable(block)) {
    return renderComplexTable(block, indent)
  }

  throw new EndfieldWikitextConversionError(`Unsupported block type '${(block as Block).blockType}'.`)
}

function renderComplexTable(block: ComplexTableBlock, indent: number) {
  const pad = ' '.repeat(indent)
  const widths = block.columnWidths.map((width) => formatWidth(width)).join(',')
  const lines = [`${pad}<table header=${quoteAttr(block.headerMode)} widths=${quoteAttr(widths)}${renderAttributes(block.attributes, 'header', 'widths')}>`]
  const cellsByRow = new Map<number, ComplexTableCell[]>()
  for (const cell of block.cells) {
    const rowCells = cellsByRow.get(cell.rowIndex) || []
    rowCells.push(cell)
    cellsByRow.set(cell.rowIndex, rowCells)
  }

  for (let rowIndex = 0; rowIndex < block.rowCount; rowIndex += 1) {
    lines.push(`${pad}    <tr${renderAttributes(block.rowAttributes?.[rowIndex], 'width')}>`)
    const rowCells = (cellsByRow.get(rowIndex) || []).sort((a, b) => a.columnIndex - b.columnIndex)

    for (const cell of rowCells) {
      const columnIndex = cell.columnIndex
      const tag = isHeaderPosition(block.headerMode, rowIndex, columnIndex) ? 'th' : 'td'
      const attrs: Record<string, string> = {
        col: String(cell.columnIndex + 1),
      }
      if (cell.rowSpan !== 1) {
        attrs.rowspan = String(cell.rowSpan)
      }
      if (cell.colSpan !== 1) {
        attrs.colspan = String(cell.colSpan)
      }

      const renderedAttrs = renderAttributes(attrs) + renderAttributes(cell.attributes, 'col', 'colspan', 'rowspan')
      const renderedBlocks = renderBlocks(cell.blocks, indent + 12)

      if (renderedBlocks.length) {
        lines.push(`${pad}        <${tag}${renderedAttrs}>`)
        lines.push(...renderedBlocks)
        lines.push(`${pad}        </${tag}>`)
      } else {
        lines.push(`${pad}        <${tag}${renderedAttrs}></${tag}>`)
      }
    }

    lines.push(`${pad}    </tr>`)
  }

  lines.push(`${pad}</table>`)
  return lines
}

/** String-valued audio profiles and image descriptions retain explicit breaks. */
function renderTextWithBreaks(value: string): string {
  return escapeXmlText(value).replace(/\r\n|\r|\n/g, '<br></br>')
}

function assertEmptyLineBreak(element: Element): void {
  assertAttributes(element, [], 'Line break')
  if (Array.from(element.childNodes).some((child) =>
    child.nodeType === ELEMENT_NODE || Boolean(child.nodeValue?.trim())
  )) {
    throw new EndfieldWikitextConversionError('<br> must not contain content.')
  }
}

/** Normalize layout whitespace without collapsing explicit br elements. */
function contentTextWithBreaks(element: Element, multiline = false, preserve = false): string {
  const parts = ['']
  for (let child = element.firstChild; child; child = child.nextSibling) {
    if (child.nodeType === TEXT_NODE || child.nodeType === CDATA_SECTION_NODE) {
      parts[parts.length - 1] += child.nodeValue ?? ''
    } else if (child.nodeType === ELEMENT_NODE) {
      const nested = child as Element
      if (nested.tagName !== 'br') {
        throw new EndfieldWikitextConversionError(`Unsupported <${nested.tagName}> inside text-only <${element.tagName}>.`)
      }
      assertEmptyLineBreak(nested)
      parts.push('')
    }
  }
  if (preserve || element.getAttribute('xml:space') === 'preserve') return parts.join('\n')
  return parts.map((part) => multiline ? normalizedMultilineText(part) : normalizedText(part)).join('\n')
}

function renderInlines(inlines: Inline[]): string {
  return inlines.map((inline) => renderInline(inline)).join('')
}

function renderInline(inline: Inline): string {
  if (inline.inlineType === 'emoji') {
    return `<emoji id=${quoteAttr(inline.id)}${renderAttributes(inline.attributes, 'id')}>${escapeXmlText(inline.text ?? '')}</emoji>`
  }

  if (inline.inlineType === 'annotation') {
    const content = renderBlocks(inline.content, 0).join('\n')
    return `<annotation><title>${renderInlines(inline.title)}</title><content>\n${content}\n</content></annotation>`
  }
  if (isTextRun(inline)) {
    let value = renderTextWithBreaks(inline.text)
    if (inline.color !== null) {
      if (!inline.color) throw new EndfieldWikitextConversionError('Empty text color.')
      value = `<color value=${quoteAttr(inline.color)}>${value}</color>`
    }
    if (inline.underline) {
      value = `<u>${value}</u>`
    }
    if (inline.strike) {
      value = `<s>${value}</s>`
    }
    if (inline.italic) {
      value = `<i>${value}</i>`
    }
    if (inline.bold) {
      value = `<b>${value}</b>`
    }
    return value
  }

  if (inline.inlineType === 'pronunciation') {
    const pron = `<pron${renderAttributes(inline.attributes)}>${renderTextWithBreaks(inline.content)}</pron>`
    return inline.bold ? `<b>${pron}</b>` : pron
  }

  if (inline.inlineType === 'link') {
    const label = inline.runs ? renderInlines(inline.runs) : renderTextWithBreaks(inline.text)
    return `<a href=${quoteAttr(inline.href)}${renderAttributes(inline.attributes, 'href')}>${label}</a>`
  }

  if (inline.inlineType === 'entry') {
    if (!inline.entryType) throw new EndfieldWikitextConversionError('Missing entry type.')
    const count = inline.count ? ` count=${quoteAttr(inline.count)}` : ''
    return `<entry type=${quoteAttr(inline.entryType)}${count} id=${quoteAttr(inline.targetId)}${renderAttributes(inline.attributes, 'id', 'count', 'type')}></entry>`
  }

  throw new EndfieldWikitextConversionError('Unsupported inline type.')
}

function renderListItem(item: ListItem, indent: number): string[] {
  const blocks = normalizeBlocks(item.blocks, false, true)
  const attrs = renderAttributes(item.attributes)
  if (!blocks.length) {
    return [`${' '.repeat(indent)}<li${attrs}></li>`]
  }

  if (blocks.length === 1 && isParagraph(blocks[0]!) && !blocks[0]!.preserve && !blocks[0]!.attributes && blocks[0]!.kind === 'body' && blocks[0]!.align === 'left') {
    return [`${' '.repeat(indent)}<li${attrs}>${renderInlines(blocks[0]!.inlines)}</li>`]
  }
  return [
    `${' '.repeat(indent)}<li${attrs}>`,
    ...blocks.flatMap(block => renderBlock(block, indent + 4)),
    `${' '.repeat(indent)}</li>`,
  ]
}

function openContainer(tag: string, attrs: Record<string, string>, indent: number) {
  const pad = ' '.repeat(indent)
  const renderedAttrs = renderAttributes(attrs)
  return [`${pad}<${tag}${renderedAttrs}>`]
}

function inferImageParts(url: string): [string, string] {
  const filename = url.split('/').pop() || ''
  if (!filename.includes('_') || !filename.includes('.')) {
    throw new EndfieldWikitextConversionError(
      `Could not infer image id and format from url '${url}'.`
    )
  }

  const separatorIndex = filename.indexOf('_')
  const dotIndex = filename.lastIndexOf('.')
  return [filename.slice(0, separatorIndex), filename.slice(dotIndex + 1)]
}

function parseColumnWidths(widthsAttr: string | null, chapterSize: string | undefined, columnCount: number) {
  if (columnCount <= 0) {
    throw new EndfieldWikitextConversionError('Complex tables must contain at least one column.')
  }

  // An explicitly empty width list means an auto-sized authoring table.
  if (widthsAttr === '') return []
  let widths: number[]
  if (!widthsAttr || !widthsAttr.trim()) {
    if (!chapterSize) {
      throw new EndfieldWikitextConversionError(
        'Complex tables require a chapter size to derive default widths.'
      )
    }
    const totalWidth = TABLE_TOTAL_WIDTH_BY_SIZE[chapterSize]
    if (totalWidth == null) {
      throw new EndfieldWikitextConversionError(
        `Unsupported chapter size '${chapterSize}' for default table widths.`
      )
    }
    const width = totalWidth / columnCount
    widths = Array.from({ length: columnCount }, () => width)
  } else {
    const parts = widthsAttr.split(',').map((part) => part.trim())
    if (parts.length !== columnCount) {
      throw new EndfieldWikitextConversionError(
        `Table widths count ${parts.length} does not match logical column count ${columnCount}.`
      )
    }

    widths = parts.map((part, index) => {
      const parsed = Number(part)
      if (!Number.isFinite(parsed)) {
        throw new EndfieldWikitextConversionError(
          `Table width '${part}' for column ${index + 1} is not numeric.`
        )
      }
      return parsed
    })
  }

  for (let index = 0; index < widths.length; index += 1) {
    const width = widths[index]!
    if (!Number.isFinite(width) || width <= 0) {
      throw new EndfieldWikitextConversionError(
        `Table column ${index + 1} width ${width} must be a positive number.`
      )
    }
  }

  return widths
}

function parsePositiveInt(value: string, location: string) {
  const parsed = Number(value)
  if (!Number.isSafeInteger(parsed)) {
    throw new EndfieldWikitextConversionError(`Expected integer for ${location}.`)
  }
  if (parsed < 1) {
    throw new EndfieldWikitextConversionError(`Expected positive integer for ${location}.`)
  }
  return parsed
}

function formatWidth(width: number) {
  const text = Number(width).toString()
  if (text.endsWith('.0')) {
    return text.slice(0, -2)
  }
  return text
}

function escapeXmlText(value: string) {
  if (invalidXmlCharacter.test(value)) {
    throw new EndfieldWikitextConversionError('Invalid XML character.')
  }
  return value.replaceAll('&', '&amp;').replaceAll('\r', '&#13;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
}

function escapeXmlAttr(value: string) {
  return escapeXmlText(value).replaceAll('\n', '&#10;').replaceAll('\t', '&#9;').replaceAll('"', '&quot;').replaceAll("'", '&apos;')
}

function quoteAttr(value: string) {
  return `"${escapeXmlAttr(value)}"`
}
