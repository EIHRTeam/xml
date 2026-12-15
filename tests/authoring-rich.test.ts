import { expect, test } from 'vitest'
import { parseXml, renderXml, type Block } from '../src/index.js'
import { paragraph, textRun } from '../src/model.js'

const blank = `<sklandDocument><itemId>1</itemId><metainfo><name>x</name><cover/><subTypes/></metainfo><description/></sklandDocument>`
function check(blocks: Block[]) {
  const document = { ...parseXml(blank), description: blocks }
  const before = structuredClone(document)
  const xml = renderXml(document)
  const reloaded = parseXml(xml)
  expect(document).toEqual(before)
  expect(reloaded).toEqual(before)
  expect(renderXml(reloaded)).toBe(xml)
}

test('preserves explicit paragraphs, whitespace and breaks, including in nested and formatted content', () => {
  const empty = { ...paragraph(), preserve: true }
  const runs = [textRun('  test', { bold: true }), textRun(' \nlink ', { italic: true, underline: true })]
  const heading = {
    ...paragraph([
      textRun(' \n\n  a  &  <b>\t\n', { color: '#f0f', strike: true }),
      { inlineType: 'link', href: 'https://example.org/?a=2&b=1', attributes: { target: 'new' }, text: '  test \nlink ', runs },
      { inlineType: 'pronunciation', bold: true, content: '  a|b\n ' },
      { inlineType: 'entry', targetId: '123', entryType: 'card-big', count: '', attributes: { name: 'a \n & b' } },
      { inlineType: 'emoji', id: 'emoji1', text: '微笑' },
      { inlineType: 'annotation', title: [textRun('  标题 \n')], content: [empty, empty] },
    ], 'heading1', 'center'),
    attributes: { 'data-extra': 'value' },
    preserve: true,
  }
  check([empty, heading, {
    blockType: 'quote', attributes: { test: 'quote' }, children: [{
      blockType: 'list', ordered: true, attributes: { test: 'list' }, items: [
        { blocks: [empty], attributes: { key: 'item' } }, { blocks: [heading] },
      ],
    }],
  }, empty])
})

test('keeps image metadata, video covers, cards and unrecognized atom XML', () => {
  check([
    {
      blockType: 'image', imageId: '', imageFormat: 'png', width: '100', height: '55', size: '230',
      description: '  caption\n   next  ', url: 'data:image/png;base64,AA', isAIGC: 'false', clientWidth: '75',
      attributes: { 'data-test': 'img' },
    },
    {
      blockType: 'externalVideo', videoId: 'id', videoKind: 'youtube',
      attributes: { width: '300', height: '200', url: 'https://example.org/watch' },
      cover: { url: 'https://example.org/cover', description: 'caption\nnext' },
    },
    { blockType: 'linkCard', href: 'https://example.org/', text: ' caption & <preview> ' },
    { blockType: 'extension', xml: '<future attr="x"><!--info--><?test retained?></future>' },
  ])
})

test('preserves merged cells, headers, table borders, attributes and automatic or precise widths', () => {
  for (const columnWidths of [[], [72.66666666666667, 231.3]]) {
    check([{
      blockType: 'complexTable', headerMode: 'col', columnWidths, rowCount: 2, columnCount: 2,
      attributes: { description: ' x\n ', horizontalBorders: '111100', verticalBorders: '011111' },
      rowAttributes: [{ 'data-row': 'row 1' }, {}],
      cells: [
        {
          rowIndex: 0, rowSpan: 2, columnIndex: 0, colSpan: 2,
          attributes: { valign: 'top', background: '#fcf' },
          blocks: [{ ...paragraph([textRun('  content  ')]), preserve: true }],
        },
      ],
    }])
  }
})

test.each(['colspan="999999999"', 'rowspan="2"', 'col="900000"', 'colspan="1.2"'])(
  'rejects invalid spans before allocating the grid (%s)', attrs => {
    const table = `<table widths=""><tr><td ${attrs}/></tr></table>`
    expect(() => parseXml(blank.replace('<description/>', `<description>${table}</description>`))).toThrow(/bounds|size|integer/)
  },
)
