import { TABLE_TOTAL_WIDTH_BY_SIZE, VIDEO_KINDS } from './constants.js'
import { copyIdentity } from './identity.js'

export class XmlWikiConversionError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'XmlWikiConversionError'
  }
}

const EndfieldWikitextConversionError = XmlWikiConversionError
export { XmlWikiConversionError as EndfieldWikitextConversionError }

export const HEADER_MODES: ReadonlySet<string> = new Set(['none', 'row', 'col', 'both'])

export interface SubType {
  subTypeId: string
  value: string
}

export interface TextRunInline {
  inlineType: 'text'
  text: string
  bold: boolean
  italic: boolean
  underline: boolean
  strike: boolean
  color: string | null
}

export interface PronunciationInline {
  attributes?: Record<string, string>
  inlineType: 'pronunciation'
  bold?: boolean
  content: string
}

export interface LinkInline {
  /** Formatted label. Plain links use text alone. */
  runs?: TextRunInline[]
  attributes?: Record<string, string>
  inlineType: 'link'
  href: string
  text: string
}

export interface EntryRefInline {
  attributes?: Record<string, string>
  inlineType: 'entry'
  entryType: string
  targetId: string
  count: string
}

export interface EmojiInline {
  attributes?: Record<string, string>
  inlineType: 'emoji'
  text?: string
  id: string
}

export interface AnnotationInline {
  inlineType: 'annotation'
  title: Inline[]
  content: Block[]
}

export type Inline = TextRunInline | PronunciationInline | LinkInline | EntryRefInline | EmojiInline | AnnotationInline

export interface ParagraphBlock {
  /** Explicit XML paragraph. Preserve whitespace, empty lines and inline breaks. */
  preserve?: boolean
  attributes?: Record<string, string>
  blockType: 'paragraph'
  kind: string
  align: string
  inlines: Inline[]
}

export interface QuoteBlock {
  attributes?: Record<string, string>
  blockType: 'quote'
  children: Block[]
}

export interface ListItem {
  attributes?: Record<string, string>
  blocks: Block[]
}

export interface ListBlock {
  attributes?: Record<string, string>
  blockType: 'list'
  ordered: boolean
  items: ListItem[]
}

export interface ImageBlock {
  isAIGC?: string
  clientWidth?: string
  attributes?: Record<string, string>
  blockType: 'image'
  url: string
  width: string
  height: string
  size: string
  imageId: string
  imageFormat: string
  description: string
}

export interface HorizontalLineBlock {
  attributes?: Record<string, string>
  blockType: 'horizontalLine'
  kind: string
}

export interface ExternalVideoBlock {
  cover?: Record<string, string>
  attributes?: Record<string, string>
  blockType: 'externalVideo'
  videoKind: string
  videoId: string
}

export interface ComplexTableCell {
  attributes?: Record<string, string>
  rowIndex: number
  columnIndex: number
  blocks: Block[]
  rowSpan: number
  colSpan: number
}

export interface ComplexTableBlock {
  rowAttributes?: Record<string, string>[]
  attributes?: Record<string, string>
  blockType: 'complexTable'
  headerMode: string
  columnWidths: number[]
  cells: ComplexTableCell[]
  rowCount: number
  columnCount: number
}

export interface LinkCardBlock {
  attributes?: Record<string, string>
  blockType: 'linkCard'
  href: string
  text: string
}

/** XML for a single unsupported block, retained for forward compatibility. */
export interface ExtensionBlock {
  blockType: 'extension'
  xml: string
}

export type Block =
  | LinkCardBlock
  | ExtensionBlock
  | ParagraphBlock
  | QuoteBlock
  | ListBlock
  | ImageBlock
  | HorizontalLineBlock
  | ComplexTableBlock
  | ExternalVideoBlock

export interface ImageIntro {
  /** Block descriptions preserve paragraph boundaries when authoring. */
  descriptionBlocks?: Block[]
  name: string
  introType: string
  imageUrl: string
  description: Inline[]
}

export interface Tab {
  title: string | null
  icon: string | null
  intro: ImageIntro | null
  content: Block[]
}

export interface AudioItem {
  title: string
  profile: string
  resourceUrl: string
}

export interface AudioTab {
  title: string | null
  icon: string | null
  audios: AudioItem[]
}

export interface TableRow {
  cells: Array<[string, string]>
}

export interface DialogText {
  type: 'text'
  blocks: Block[]
}

export interface DialogImage {
  type: 'image'
  src: string
}

export type DialogMessageContent = DialogText | DialogImage

export interface DialogMessage {
  type: 'message'
  side: 'me' | 'other'
  name: string
  avatarUrl: string
  contents: DialogMessageContent[]
}

export interface DialogBranch {
  title: string
  messages: DialogMessage[]
}

export interface DialogBranches {
  type: 'branches'
  branches: DialogBranch[]
}

export interface DialogDivider {
  type: 'divider'
  kind: string
  text: string
}

export type DialogEntry = DialogMessage | DialogBranches | DialogDivider

export interface Chapter {
  /** Explicit when both titles and icons are retained while changing display modes. */
  tabStyle?: 'text' | 'image'
  title: string
  size: string
  chapterType: string
  content: Block[]
  tabs: Tab[]
  audios: AudioItem[]
  audioTabs?: AudioTab[]
  tableRows: TableRow[]
  dialog?: DialogEntry[]
}

export interface ChapterGroup {
  title: string
  chapters: Chapter[]
}

export interface DocumentModel {
  /** Editable XML may contain incomplete dialog sequences and unpaired table cells. */
  draft?: boolean
  itemId: string
  infoRootMeta: Record<string, unknown>
  publicMeta: Record<string, unknown>
  briefExtra: Record<string, unknown>
  documentExtraInfo: Record<string, unknown>
  name: string
  cover: string
  showInDetail: boolean
  subTypes: SubType[]
  descriptionWasNull: boolean
  description: Block[]
  chapterGroups: ChapterGroup[]
  commitMsg?: string
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function isParagraph(block: Block): block is ParagraphBlock {
  return block.blockType === 'paragraph'
}

export function isQuote(block: Block): block is QuoteBlock {
  return block.blockType === 'quote'
}

export function isList(block: Block): block is ListBlock {
  return block.blockType === 'list'
}

export function isImage(block: Block): block is ImageBlock {
  return block.blockType === 'image'
}

export function isComplexTable(block: Block): block is ComplexTableBlock {
  return block.blockType === 'complexTable'
}

export function isExternalVideo(block: Block): block is ExternalVideoBlock {
  return block.blockType === 'externalVideo'
}

export function isTextRun(inline: Inline): inline is TextRunInline {
  return inline.inlineType === 'text'
}

export function isStyledTextRun(run: TextRunInline): boolean {
  return run.bold || run.italic || run.underline || run.strike || run.color !== null
}

export function textRun(text: string, options?: Partial<Omit<TextRunInline, 'inlineType' | 'text'>>): TextRunInline {
  return {
    inlineType: 'text',
    text,
    bold: options?.bold ?? false,
    italic: options?.italic ?? false,
    underline: options?.underline ?? false,
    strike: options?.strike ?? false,
    color: options?.color ?? null,
  }
}

export function paragraph(inlines: Inline[] = [], kind = 'body', align = 'left'): ParagraphBlock {
  return {
    blockType: 'paragraph',
    kind,
    align,
    inlines,
  }
}

export function isHeaderPosition(
  headerMode: string,
  rowIndex: number,
  columnIndex: number,
): boolean {
  if (headerMode === 'none') {
    return false
  }
  if (headerMode === 'row') {
    return rowIndex === 0
  }
  if (headerMode === 'col') {
    return columnIndex === 0
  }
  if (headerMode === 'both') {
    return rowIndex === 0 || columnIndex === 0
  }
  throw new EndfieldWikitextConversionError(`Unsupported table header mode '${headerMode}'.`)
}

export function inlineHasContent(inline: Inline): boolean {
  if (isTextRun(inline)) {
    return Boolean(inline.text)
  }
  if (inline.inlineType === 'pronunciation') {
    return Boolean(inline.content)
  }
  if (inline.inlineType === 'link') {
    return Boolean(inline.text || inline.href)
  }
  if (inline.inlineType === 'emoji' || inline.inlineType === 'annotation') {
    return true
  }
  return Boolean(inline.targetId)
}

export function isEmptyParagraph(block: Block): boolean {
  return (
    isParagraph(block) &&
    !block.preserve && !block.attributes &&
    block.kind === 'body' &&
    !block.inlines.some((inline) => inlineHasContent(inline))
  )
}

export function mergeAdjacentTextRuns(inlines: Inline[]): Inline[] {
  const merged: Inline[] = []
  for (const inline of inlines) {
    const last = merged[merged.length - 1]
    if (
      last &&
      isTextRun(last) &&
      isTextRun(inline) &&
      last.bold === inline.bold &&
      last.italic === inline.italic &&
      last.underline === inline.underline &&
      last.strike === inline.strike &&
      last.color === inline.color
    ) {
      last.text += inline.text
      continue
    }
    merged.push(inline)
  }
  return merged
}

/** Split textual inlines into lines without trimming boundaries (imgIntro needs them). */
export function splitInlinesByNewline(inlines: TextRunInline[]): TextRunInline[][]
export function splitInlinesByNewline(inlines: Inline[]): Inline[][]
export function splitInlinesByNewline(inlines: Inline[]): Inline[][] {
  const lines: Inline[][] = [[]]
  for (const inline of inlines) {
    if (inline.inlineType === 'entry' || inline.inlineType === 'emoji' || inline.inlineType === 'annotation') {
      lines[lines.length - 1]!.push(inline)
      continue
    }
    if (inline.inlineType === 'link' && inline.runs) {
      const { runs, ...link } = inline
      for (const [index, line] of splitInlinesByNewline(runs).entries()) {
        if (index > 0) lines.push([])
        if (!line.length) continue
        lines[lines.length - 1]!.push({
          ...link,
          text: line.map(run => run.text).join(''),
          ...(line.some(isStyledTextRun) ? { runs: line } : {}),
        })
      }
      continue
    }
    const value = inline.inlineType === 'pronunciation' ? inline.content : inline.text
    const parts = value.replace(/\r\n|\r/g, '\n').split('\n')
    for (const [index, part] of parts.entries()) {
      if (index > 0) lines.push([])
      if (!part) continue
      lines[lines.length - 1]!.push(inline.inlineType === 'pronunciation'
        ? { ...inline, content: part }
        : { ...inline, text: part })
    }
  }
  return lines
}

// XML parsing already handles each nested container independently. Skip
// descending again when only layout whitespace at this level needs cleanup.
export function normalizeBlocks(blocks: Block[], preserveBoundaryParagraphs = false, shallow = false): Block[] {
  const normalized: Block[] = []

  for (const block of blocks) {
    if (shallow && !isParagraph(block)) {
      normalized.push(block)
      continue
    }
    if (isParagraph(block)) {
      if (block.preserve) {
        normalized.push(block)
        continue
      }
      const inlines = block.inlines.map((inline) => {
        if (shallow || inline.inlineType !== 'annotation') return inline
        return copyIdentity(inline, {
          ...inline,
          title: mergeAdjacentTextRuns(inline.title.map((entry) => ({ ...entry }))),
          content: normalizeBlocks(inline.content),
        })
      })
      const lines = splitInlinesByNewline(inlines).map(mergeAdjacentTextRuns)
      // Match XML layout-line whitespace normalization, including imgIntro blocks.
      for (const line of lines) {
        while (line[0] && isTextRun(line[0])) {
          line[0].text = line[0].text.trimStart()
          if (line[0].text) break
          line.shift()
        }
        while (line.length && isTextRun(line[line.length - 1]!)) {
          const last = line[line.length - 1] as TextRunInline
          last.text = last.text.trimEnd()
          if (last.text) break
          line.pop()
        }
      }
      if (!preserveBoundaryParagraphs && lines.length > 1) {
        while (lines.length && !lines[0]!.length) lines.shift()
        while (lines.length && !lines[lines.length - 1]!.length) lines.pop()
      }
      for (const [index, line] of lines.entries()) {
        // Empty lines are always ordinary, left-aligned body blocks.
        const next = line.length ? paragraph(line, block.kind, block.align) : paragraph()
        if (block.attributes) next.attributes = block.attributes
        normalized.push(index === 0 ? copyIdentity(block, next) : next)
      }
      continue
    }

    if (isQuote(block)) {
      const children = normalizeBlocks(block.children)
      if (children.length) {
        normalized.push(copyIdentity(block, {
          ...block,
          children,
        }))
      }
      continue
    }

    if (isList(block)) {
      const items: ListItem[] = []
      for (const item of block.items) {
        const itemBlocks = normalizeBlocks(item.blocks)
        if (itemBlocks.length) {
          items.push(copyIdentity(item, { ...item, blocks: itemBlocks }))
        }
      }
      if (items.length) {
        normalized.push(copyIdentity(block, {
          ...block,
          items,
        }))
      }
      continue
    }

    if (isComplexTable(block)) {
      const cells = [...block.cells]
        .sort((a, b) => {
          if (a.rowIndex !== b.rowIndex) {
            return a.rowIndex - b.rowIndex
          }
          return a.columnIndex - b.columnIndex
        })
        .map((cell) => ({
          ...cell,
          blocks: normalizeBlocks(cell.blocks),
        }))

      const nextTable: ComplexTableBlock = {
        ...block,
        cells,
      }
      validateComplexTableBlock(nextTable)
      normalized.push(copyIdentity(block, nextTable))
      continue
    }

    normalized.push(block)
  }

  if (!preserveBoundaryParagraphs) {
    while (normalized.length > 0 && isEmptyParagraph(normalized[0]!)) {
      normalized.shift()
    }

    while (normalized.length > 0 && isEmptyParagraph(normalized[normalized.length - 1]!)) {
      normalized.pop()
    }
  }

  return copyIdentity(blocks, normalized)
}

export function normalizeDialogText(blocks: Block[]): Block[] {
  const normalized = normalizeBlocks(blocks, true)
  // An empty <text> represents a single empty line.
  if (!normalized.length) normalized.push(paragraph())
  return normalized
}

export function blocksToPlainText(blocks: Block[]): string {
  const lines: string[] = []
  for (const block of normalizeBlocks(blocks)) {
    if (isParagraph(block)) {
      lines.push(inlinesToPlainText(block.inlines))
    }
  }
  return lines.join('\n')
}

/**
 * Extract a flat Inline[] from paragraph blocks, inserting `\n` text runs
 * between paragraphs. This preserves inline formatting (bold, italic, color,
 * etc.) that {@link blocksToPlainText} discards. Used when importing imgIntro
 * descriptions from JSON, where each line is stored as a separate paragraph
 * block.
 */
export function blocksToInlines(blocks: Block[]): Inline[] {
  const inlines: Inline[] = []
  for (const block of normalizeBlocks(blocks)) {
    if (isParagraph(block)) {
      inlines.push(...block.inlines)
      inlines.push(textRun('\n'))
    }
  }
  // Drop trailing `\n` separator added after the last paragraph.
  const last = inlines[inlines.length - 1]
  if (last && isTextRun(last) && last.text === '\n') {
    inlines.pop()
  }
  return mergeAdjacentTextRuns(inlines)
}

export function inlinesToPlainText(inlines: Inline[]): string {
  const parts: string[] = []
  for (const inline of inlines) {
    if (isTextRun(inline)) {
      parts.push(inline.text)
    } else if (inline.inlineType === 'pronunciation') {
      parts.push(inline.content)
    } else if (inline.inlineType === 'link') {
      parts.push(inline.text)
    } else if (inline.inlineType === 'annotation') {
      parts.push(inlinesToPlainText(inline.title))
    } else {
      parts.push('')
    }
  }
  return parts.join('')
}

export function* iterImageBlocks(blocks: Block[]): Generator<ImageBlock> {
  for (const block of blocks) {
    if (isParagraph(block)) {
      for (const inline of block.inlines) {
        if (inline.inlineType === 'annotation') yield* iterImageBlocks(inline.content)
      }
      continue
    }
    if (isImage(block)) {
      yield block
      continue
    }

    if (isQuote(block)) {
      yield* iterImageBlocks(block.children)
      continue
    }

    if (isList(block)) {
      for (const item of block.items) {
        yield* iterImageBlocks(item.blocks)
      }
      continue
    }

    if (isComplexTable(block)) {
      for (const cell of block.cells) {
        yield* iterImageBlocks(cell.blocks)
      }
    }
  }
}

export function validateDialogText(blocks: Block[], location: string): void {
  for (const block of blocks) {
    if (!isParagraph(block) || block.kind !== 'body' || block.align !== 'left') {
      throw new XmlWikiConversionError(`${location} only supports left-aligned body paragraphs.`)
    }
    for (const inline of block.inlines) {
      if (inline.inlineType === 'emoji') {
        if (typeof inline.id !== 'string' || !inline.id.trim()) {
          throw new XmlWikiConversionError(`${location} emoji must include a nonempty id.`)
        }
      } else if (!isTextRun(inline) || isStyledTextRun(inline)) {
        throw new XmlWikiConversionError(`${location} only supports unstyled text and emoji.`)
      }
    }
  }
}

function validateDialogMessage(message: DialogMessage, location: string, draft: boolean): void {
  if (message.type !== 'message' || (message.side !== 'me' && message.side !== 'other')) {
    throw new XmlWikiConversionError(`${location} must be a message with side 'me' or 'other'.`)
  }
  if (typeof message.avatarUrl !== 'string' || (!draft && !message.avatarUrl.trim())) {
    throw new XmlWikiConversionError(`${location} must include a nonempty avatar.`)
  }
  for (const [index, content] of message.contents.entries()) {
    const contentLocation = `${location}.contents[${index}]`
    if (content.type === 'text') {
      if (!draft) validateDialogText(content.blocks, contentLocation)
    } else if (content.type === 'image') {
      if (typeof content.src !== 'string' || (!draft && !content.src.trim())) {
        throw new XmlWikiConversionError(`${contentLocation} must include a nonempty image src.`)
      }
    } else {
      throw new XmlWikiConversionError(`${contentLocation} must be text or an image.`)
    }
  }
}

export function validateDialogChapter(chapter: Chapter, draft = false): void {
  const location = `Dialog chapter '${chapter.title}'`
  if (chapter.chapterType !== 'dialog' || chapter.content.length || chapter.tabs.length || chapter.audios.length ||
    chapter.audioTabs?.length || chapter.tableRows.length) {
    throw new XmlWikiConversionError(`${location} cannot mix chapter modes.`)
  }
  if (draft && chapter.dialog === undefined) return
  if (!Array.isArray(chapter.dialog) || (!draft && !chapter.dialog.length)) {
    throw new XmlWikiConversionError(`${location} must contain at least one dialog entry.`)
  }

  for (const [index, entry] of chapter.dialog.entries()) {
    const entryLocation = `${location}.dialogList[${index}]`
    switch (entry.type) {
      case 'message':
        validateDialogMessage(entry, entryLocation, draft)
        break
      case 'divider':
        if (typeof entry.kind !== 'string' || !entry.kind.trim()) {
          throw new XmlWikiConversionError(`${entryLocation} must include a nonempty divider kind.`)
        }
        break
      case 'branches':
        if (!draft && !entry.branches.length) {
          throw new XmlWikiConversionError(`${entryLocation} must contain at least one branch.`)
        }
        for (const [branchIndex, branch] of entry.branches.entries()) {
          const branchLocation = `${entryLocation}.branchList[${branchIndex}]`
          for (const [messageIndex, message] of branch.messages.entries()) {
            validateDialogMessage(message, `${branchLocation}.dialogList[${messageIndex}]`, draft)
          }
          if (draft) continue
          const first = branch.messages[0]
          if (first?.side !== 'me' || branch.messages.at(-1)?.side !== 'other') {
            throw new XmlWikiConversionError(`${branchLocation} must start with 'me' and end with 'other'.`)
          }
          if (first.contents.some((content) => content.type === 'image')) {
            throw new XmlWikiConversionError(`${branchLocation} first message cannot contain an image.`)
          }
        }
        break
      default:
        throw new XmlWikiConversionError(`${entryLocation} must be a message, a divider or a branch group.`)
    }
  }
}

function validateChapterMode(chapter: Chapter, draft: boolean): void {
  const { chapterType: mode, content, tabs, audios, audioTabs, tableRows } = chapter
  if (!['dialog', 'common', 'simple_table', 'audio'].includes(mode)) {
    throw new XmlWikiConversionError(`Unsupported chapter type '${mode}'.`)
  }
  if ((mode !== 'common' && (content.length || tabs.length || chapter.tabStyle !== undefined)) ||
    (mode !== 'audio' && (audios.length || audioTabs?.length)) ||
    (mode !== 'simple_table' && tableRows.length) ||
    (mode !== 'dialog' && chapter.dialog !== undefined) || (tabs.length && content.length)) {
    throw new XmlWikiConversionError(`Chapter '${chapter.title}' cannot mix chapter modes.`)
  }
  if (audios.length && audioTabs?.length) {
    throw new XmlWikiConversionError(`Audio chapter '${chapter.title}' cannot contain both flat audios and audio tabs.`)
  }
  if (chapter.tabStyle !== undefined && chapter.tabStyle !== 'image' && chapter.tabStyle !== 'text') {
    throw new XmlWikiConversionError(`Unsupported tab style '${chapter.tabStyle}'.`)
  }
  for (const row of tableRows) {
    if (row.cells.length !== 2 && !(draft && row.cells.length === 1)) {
      throw new XmlWikiConversionError('Simple table rows must contain exactly two cells.')
    }
    if (row.cells.some(cell => !Array.isArray(cell) || cell.length !== 2 || cell.some(value => typeof value !== 'string'))) {
      throw new XmlWikiConversionError('Expected a label and value for each simple table cell.')
    }
  }
  if (mode === 'dialog') validateDialogChapter(chapter, draft)
}

export function defaultColumnWidth(size: string | undefined, columns: number): number {
  if (!size) throw new XmlWikiConversionError('Complex tables require a chapter size to derive default widths.')
  if (!Object.hasOwn(TABLE_TOTAL_WIDTH_BY_SIZE, size)) {
    throw new XmlWikiConversionError(`Unsupported chapter size '${size}' for default table widths.`)
  }
  return TABLE_TOTAL_WIDTH_BY_SIZE[size]! / columns
}

/** Only XML can opt in to incomplete authoring states. Check before normalization or ID seeding. */
export function validateDocumentContent(document: DocumentModel, target: 'xml' | 'json'): void {
  const draft = target === 'xml' && document.draft === true
  const json = target === 'json'
  function rejectLoss(field: string): never {
    throw new XmlWikiConversionError(`Cannot represent ${field} in Wiki or Submit JSON.`)
  }
  function checkAttributes(value: { attributes?: Record<string, string> }): void {
    if (json && value.attributes && Object.keys(value.attributes).length) rejectLoss('extension attributes')
  }
  const active = new Set<object>()
  function visitBlocks(blocks: Block[], inAnnotation: boolean, allowTables: boolean): void {
    for (const block of blocks) {
      if (active.has(block)) throw new XmlWikiConversionError('Cyclic block reference.')
      active.add(block)
      if ('attributes' in block && !isComplexTable(block)) checkAttributes(block)
      if (json) {
        if (block.blockType === 'extension') rejectLoss(block.blockType)
        if (isExternalVideo(block) && (block.cover || !VIDEO_KINDS.has(block.videoKind))) rejectLoss('embedded video')
        if (isImage(block)) {
          if (block.isAIGC !== undefined && !['true', 'false'].includes(block.isAIGC)) rejectLoss('image metadata isAIGC')
          if (block.clientWidth !== undefined && (!Number.isFinite(Number(block.clientWidth)) || Number(block.clientWidth) < 0 ||
            String(Number(block.clientWidth)) !== block.clientWidth)) rejectLoss('image metadata clientWidth')
        }
      }
      if (isParagraph(block)) {
        visitInlines(block.inlines, inAnnotation, allowTables)
        if (json && block.preserve) {
          // Normalization drops empty labels without changing the paragraph's plain text.
          for (const inline of block.inlines) {
            if (inline.inlineType === 'link' && !inline.text) rejectLoss('an empty link label')
            if (inline.inlineType === 'pronunciation' && !inline.content) rejectLoss('an empty pronunciation')
          }
          const { preserve: _, ...plain } = block
          const [normalized] = normalizeBlocks([plain], false, true)
          if (!normalized || !isParagraph(normalized) ||
            inlinesToPlainText(normalized.inlines) !== inlinesToPlainText(block.inlines)) rejectLoss('literal paragraph whitespace')
        }
      } else if (isQuote(block)) visitBlocks(block.children, inAnnotation, allowTables)
      else if (isList(block)) {
        for (const item of block.items) {
          checkAttributes(item)
          visitBlocks(item.blocks, inAnnotation, allowTables)
        }
      } else if (isComplexTable(block)) {
        if (!allowTables) throw new XmlWikiConversionError('Nested tables are not supported inside table cells.')
        if (json && block.attributes) {
          const { horizontalBorders, verticalBorders, description, ...extra } = block.attributes
          if (Object.keys(extra).length) rejectLoss('table attributes')
          if (horizontalBorders !== undefined && (horizontalBorders.length !== (block.rowCount + 1) * block.columnCount ||
            /[^01]/.test(horizontalBorders))) rejectLoss('invalid horizontal borders')
          if (verticalBorders !== undefined && (verticalBorders.length !== block.rowCount * (block.columnCount + 1) ||
            /[^01]/.test(verticalBorders))) rejectLoss('invalid vertical borders')
        }
        if (json && block.rowAttributes?.some(row => Object.keys(row).length)) rejectLoss('table row attributes')
        for (const cell of block.cells) {
          checkAttributes(cell)
          visitBlocks(cell.blocks, inAnnotation, false)
        }
        validateComplexTableBlock(block)
      }
      active.delete(block)
    }
  }
  function visitInlines(inlines: Inline[], inAnnotation: boolean, allowTables: boolean): void {
    if (active.has(inlines)) {
      throw new XmlWikiConversionError('Cyclic inline reference.')
    }
    active.add(inlines)
    for (const inline of inlines) {
      if ('attributes' in inline) checkAttributes(inline)
      if (inline.inlineType === 'link' && inline.runs) {
        if (!inline.runs.every(isTextRun) || inline.runs.map(run => run.text).join('') !== inline.text) {
          throw new XmlWikiConversionError('Link runs must be text and match the link label.')
        }
        const first = inline.runs[0]
        if (json && first && inline.runs.some(run => run.bold !== first.bold || run.italic !== first.italic ||
          run.strike !== first.strike || run.underline || run.color !== null)) rejectLoss('mixed or unsupported link formatting')
      }
      if (json && inline.inlineType === 'emoji' && inline.text) rejectLoss('emoji text')
      if (inline.inlineType === 'emoji' && (typeof inline.id !== 'string' || !inline.id.trim())) {
        throw new XmlWikiConversionError('Emoji must include a nonempty id.')
      }
      if (inline.inlineType === 'annotation') {
        if (inAnnotation) throw new XmlWikiConversionError('Nested annotations are not supported.')
        visitInlines(inline.title, true, allowTables)
        visitBlocks(inline.content, true, allowTables)
      }
    }
    active.delete(inlines)
  }
  visitBlocks(document.description, false, true)
  for (const group of document.chapterGroups) {
    for (const chapter of group.chapters) {
      validateChapterMode(chapter, draft)
      // The JSON tab list selects its display mode from the first icon.
      if (json && chapter.tabStyle && chapter.tabStyle !== (chapter.tabs[0]?.icon ? 'image' : 'text')) {
        rejectLoss('explicit tab style conflicting with the first tab icon')
      }
      const visitMessage = (message: DialogMessage) => {
        for (const content of message.contents) {
          if (content.type === 'text') visitBlocks(content.blocks, false, false)
        }
      }
      for (const item of chapter.dialog ?? []) {
        if (item.type === 'message') visitMessage(item)
        if (item.type === 'branches') {
          for (const branch of item.branches) branch.messages.forEach(visitMessage)
        }
      }
      visitBlocks(chapter.content, false, true)
      for (const tab of chapter.tabs) {
        visitBlocks(tab.content, false, true)
        if (tab.intro?.descriptionBlocks) {
          if (tab.intro.description.length) throw new XmlWikiConversionError('Cannot mix inline and block intro descriptions.')
          visitBlocks(tab.intro.descriptionBlocks, false, true)
        } else if (tab.intro) visitInlines(tab.intro.description, false, true)
      }
    }
  }
}

export const MAX_TABLE_POSITIONS = 100_000

export function validateComplexTableBlock(block: ComplexTableBlock): void {
  if (!HEADER_MODES.has(block.headerMode)) {
    throw new EndfieldWikitextConversionError(`Unsupported table header mode '${block.headerMode}'.`)
  }
  if (!Number.isSafeInteger(block.rowCount) || !Number.isSafeInteger(block.columnCount) || block.rowCount <= 0 || block.columnCount <= 0) {
    throw new EndfieldWikitextConversionError(
      'Complex tables must contain at least one row and one column.'
    )
  }
  if (block.rowCount * block.columnCount > MAX_TABLE_POSITIONS) {
    throw new EndfieldWikitextConversionError('Complex table exceeds the maximum grid size.')
  }
  if (block.rowAttributes && block.rowAttributes.length !== block.rowCount) {
    throw new XmlWikiConversionError('Table row attributes must match the row count.')
  }
  if (block.columnWidths.length && block.columnWidths.length !== block.columnCount) {
    throw new EndfieldWikitextConversionError(
      `Complex table column widths length ${block.columnWidths.length} does not match column count ${block.columnCount}.`
    )
  }

  for (let i = 0; i < block.columnWidths.length; i += 1) {
    const width = block.columnWidths[i]!
    if (!Number.isFinite(width) || width <= 0) {
      throw new EndfieldWikitextConversionError(
        `Complex table column ${i + 1} width ${width} must be a positive number.`
      )
    }
  }

  const occupied = new Uint8Array(block.rowCount * block.columnCount)

  for (const cell of block.cells) {
    if (!Number.isSafeInteger(cell.rowIndex) || !Number.isSafeInteger(cell.columnIndex) || cell.rowIndex < 0 || cell.columnIndex < 0) {
      throw new EndfieldWikitextConversionError('Complex table cell positions must be non-negative.')
    }
    if (!Number.isSafeInteger(cell.rowSpan) || !Number.isSafeInteger(cell.colSpan) || cell.rowSpan < 1 || cell.colSpan < 1) {
      throw new EndfieldWikitextConversionError(
        'Complex table cell spans must be positive integers.'
      )
    }
    if (cell.rowIndex + cell.rowSpan > block.rowCount) {
      throw new EndfieldWikitextConversionError('Complex table cell row span exceeds the table bounds.')
    }
    if (cell.columnIndex + cell.colSpan > block.columnCount) {
      throw new EndfieldWikitextConversionError(
        'Complex table cell column span exceeds the table bounds.'
      )
    }

    for (let rowIndex = cell.rowIndex; rowIndex < cell.rowIndex + cell.rowSpan; rowIndex += 1) {
      for (
        let columnIndex = cell.columnIndex;
        columnIndex < cell.columnIndex + cell.colSpan;
        columnIndex += 1
      ) {
        const key = rowIndex * block.columnCount + columnIndex
        if (occupied[key]) throw new EndfieldWikitextConversionError('Complex table contains overlapping cells.')
        occupied[key] = 1
      }
    }
  }

  if (occupied.includes(0)) {
    throw new EndfieldWikitextConversionError('Complex table contains uncovered grid positions.')
  }

  for (const cell of block.cells) {
    for (const image of iterImageBlocks(cell.blocks)) {
      const imageWidth = Number.parseFloat(image.width)
      if (!Number.isFinite(imageWidth)) {
        throw new EndfieldWikitextConversionError(`Image width '${image.width}' is not numeric.`)
      }
    }
  }
}
