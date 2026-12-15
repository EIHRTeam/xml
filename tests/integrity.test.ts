import { expect, test } from 'vitest'
import {
  documentToWikiJsonObject, parseSubmitJson, parseWikiJson, parseXml, renderSubmitJson,
  renderWikiJson, renderXml, XmlWikiConversionError, type Block, type Chapter,
} from '../src/index.js'
import { paragraph, textRun } from '../src/model.js'

const source = (body = '', chapters = '') => `<sklandDocument draft="true" xmlns:ex="urn:example">
  <itemId>1</itemId><metainfo><name/><cover/><subTypes/></metainfo>
  <description>${body}</description><chapters name="group">${chapters}</chapters></sklandDocument>`
const jsonTargets = [renderWikiJson, renderSubmitJson, documentToWikiJsonObject]
const dialog = (content: string) => parseXml(source('', `<chapter name="chat" dialog="true">${content}</chapter>`))

test.each(['', '<message side="me"/>', '<branches/>', '<branches><branch name=""/></branches>',
  '<message side="other" avatar="x"><image src=""/></message>',
  '<message side="me" avatar="x"><text format="blocks"><p><b>rich</b></p></text></message>',
])('unfinished dialogue survives only draft XML (%s)', content => {
  const doc = dialog(content)
  expect(parseXml(renderXml(doc))).toEqual(doc)
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(XmlWikiConversionError)
  delete doc.draft
  expect(() => renderXml(doc)).toThrow(XmlWikiConversionError)
})

test('empty optional dialog remains a dialog and structural message errors still fail', () => {
  const doc = dialog('')
  const chapter = doc.chapterGroups[0]!.chapters[0]!
  delete chapter.dialog
  expect(parseXml(renderXml(doc)).chapterGroups[0]!.chapters[0]).toMatchObject({ chapterType: 'dialog', dialog: [] })
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(/dialog entry/)
  chapter.dialog = [{ type: 'message', side: 'wrong' as 'me', avatarUrl: '', name: '', contents: [] }]
  expect(() => renderXml(doc)).toThrow(/side/)
})

test('mutually exclusive model fields fail before any renderer chooses a branch', () => {
  const doc = dialog('')
  const group = doc.chapterGroups[0]!
  const base = group.chapters[0]!
  const content = [paragraph([textRun('keep')])]
  const cases: Partial<Chapter>[] = [
    { content }, { audios: [{ title: '', resourceUrl: '', profile: '' }] },
    { tableRows: [{ cells: [['a', 'b']] }] }, { chapterType: 'common' },
    { chapterType: 'unknown' }, { chapterType: 'audio', content },
  ]
  for (const fields of cases) {
    group.chapters = [{ ...base, ...fields }]
    for (const render of [renderXml, ...jsonTargets]) expect(() => render(doc)).toThrow(/chapter/)
  }
})

test.each(['table="true" audio="true"><table/>', 'table="true"><table/><p>lost</p>',
  'audio="true"><audios/><audios/>', '><tab/>lost', '><tab/><p>lost</p>',
])('rejects contradictory XML chapter children %s', fields => {
  expect(() => parseXml(source('', `<chapter name="x" ${fields}</chapter>`))).toThrow(XmlWikiConversionError)
})

test('both JSON targets reload complete drafts, including cover visibility and intro blocks', () => {
  const doc = parseXml(source('', `<chapter name="c"><tab name="t"><imgIntro><name/><type/><imgUrl/>
    <description format="blocks"><quote>details</quote></description></imgIntro></tab></chapter>`))
  for (const model of [parseWikiJson(renderWikiJson(doc)), parseSubmitJson(renderSubmitJson(doc))[0]]) {
    expect(model.showInDetail).toBe(false)
    expect(model.chapterGroups[0]!.chapters[0]!.tabs[0]!.intro).toEqual(doc.chapterGroups[0]!.chapters[0]!.tabs[0]!.intro)
  }
})

test('ordinary paragraphs keep styled labels, literal emoji and inherited prefix bindings', () => {
  const doc = parseXml(source('<a href="u" ex:role="v"><b> A </b><i>B</i></a><emoji id="e" text="label"><![CDATA[ 🙂 ]]></emoji>'))
  expect(doc.description).toEqual([paragraph([
    { inlineType: 'link', href: 'u', text: ' A B', attributes: { 'xmlns:ex': 'urn:example', 'ex:role': 'v' },
      runs: [textRun(' A ', { bold: true }), textRun('B', { italic: true })] },
    { inlineType: 'emoji', id: 'e', text: ' 🙂 ', attributes: { text: 'label' } },
  ])])
  expect(parseXml(renderXml(doc))).toEqual(doc)
})

test('raw future blocks and nested extensions preserve their entire element across repeated saves', () => {
  const doc = parseXml(source('<ex:future ex:id="a"><nested><!--hi-->text &amp; more</nested></ex:future><extension><other a="1"/></extension><empty/>'))
  expect(doc.description).toHaveLength(3)
  expect(doc.description[0]).toMatchObject({ blockType: 'extension', xml: expect.stringContaining('xmlns:ex="urn:example"') })
  expect(doc.description[0]).toMatchObject({ xml: expect.stringContaining('<!--hi-->text &amp; more') })
  expect(doc.description[1]).toMatchObject({ xml: expect.stringContaining('a="1"') })
  expect(parseXml(renderXml(doc))).toEqual(doc)
})

test.each(['<p>&#0;</p>', '<line kind="&#1;"/>', '<extension/>', '<extension>&lt;broken&gt;</extension>', '<extension>text<x/></extension>',
  '<extension><a/><b/></extension>', '<line><x/></line>', '<p><emoji id="1"><x/></emoji></p>',
  '<img><extra/></img>', '<video kind="bilibili" id="x"><cover><url/></cover></video>',
  '<table widths="10px"><tr><td/></tr></table>', '<p ex:bad=unquoted/>',
])('rejects malformed or unrepresentable XML %s', content => {
  expect(() => parseXml(source(content))).toThrow(XmlWikiConversionError)
})

test('invalid model extensions, reserved attributes and unbound names cannot produce corrupt XML', () => {
  const blocks: Block[] = [
    { blockType: 'extension', xml: '<broken>' },
    { blockType: 'horizontalLine', kind: '', attributes: { 'xmlns:x': 'urn:test', 'xmlns:y': 'urn:test', 'x:id': 'a', 'y:id': 'b' } },
    ...['x:attr', 'x:y:z', 'kind'].map(name => ({ blockType: 'horizontalLine' as const, kind: '1', attributes: { [name]: 'x' } })),
    paragraph([{ inlineType: 'link', href: 'u', text: 'wrong', runs: [textRun('label')] }]),
  ]
  for (const block of blocks) expect(() => renderXml({ ...parseXml(source()), description: [block] })).toThrow(XmlWikiConversionError)
})

test.each(['<emoji id="e">label</emoji>', '<a href="u"><b>text</b></a>', '<b><pron>word</pron></b>',
  '<p>  literal </p>', '<p/>', '<line kind="1" ex:key="v"/>', '<unknown/>', '<link-card/>',
  '<table widths=""><tr><td/></tr></table>', '<video kind="bilibili" id="x"><cover url="x"/></video>',
])('authoring data outside the target schema fails explicitly for both JSON formats %s', content => {
  const doc = parseXml(source(content))
  expect(parseXml(renderXml(doc))).toEqual(doc)
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(XmlWikiConversionError)
})

test('opaque descendants are independent of dialog vocabulary and namespace scope', () => {
  const doc = parseXml(source('<ex:future><text>label</text><image/></ex:future><extension><x xmlns="urn:other"><text/></x></extension>'))
  expect(doc.description.map(block => block.blockType)).toEqual(['extension', 'extension'])
  expect(parseXml(renderXml(doc))).toEqual(doc)
})

test('explicit media fields retain whitespace and optional metadata', () => {
  const image: Block = { blockType: 'image', url: '  x\ny ', width: '', height: '', size: '  12 ', imageFormat: '', imageId: ' a ',
    description: '  caption\n', clientWidth: '', isAIGC: 'false' }
  const doc = { ...parseXml(source()), description: [image] }
  expect(parseXml(renderXml(doc))).toEqual(doc)
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(/image metadata/)
})

test('duplicate fixed video IDs do not silently replace the first JSON block', () => {
  const doc = parseXml(source('<video kind="skland" id="1"/><video kind="bilibili" id="1"/>'))
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(/Duplicate fixed video/)
})


test.each(['<b data-extra="x">word</b>', '<br ex:id="x"/>', '<color value="r_3" source="x">word</color>',
  '<i><pron>word</pron></i>', '<img><id/><format/><url/><width/><height/><size/><description ex:label="x"/></img>',
])('rejects unsupported fields instead of flattening %s', body => {
  expect(() => parseXml(source(body))).toThrow(XmlWikiConversionError)
})

test('layout normalization preserves word boundaries between formatted runs', () => {
  const doc = parseXml(source('<h2>  Hello <b>wide </b><i>world</i> !  </h2>'))
  expect(doc.description).toEqual([paragraph([
    textRun('Hello '), textRun('wide ', { bold: true }), textRun('world', { italic: true }), textRun(' !'),
  ], 'heading2')])
  expect(parseXml(renderXml(doc))).toEqual(doc)
})
