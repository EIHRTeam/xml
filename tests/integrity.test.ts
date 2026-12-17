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

test('draft messages retain blank lines, empty text and rich blocks in the same message', () => {
  const doc = dialog(`<message side="me"><text><br/>hello<br/></text><text/><text><br/></text>
    <text format="blocks"><b>rich</b></text><text format="blocks"/></message>`)
  expect(parseXml(renderXml(doc))).toEqual(doc)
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

test('block-based intro tables inherit the enclosing chapter size', () => {
  const doc = parseXml(source('', `<chapter name="c" size="large"><tab name="t"><imgIntro><name/><type/><imgUrl/>
    <description format="blocks"><quote><table><tr><td>A</td><td>B</td></tr></table></quote></description>
    </imgIntro></tab></chapter>`))
  const intro = doc.chapterGroups[0]!.chapters[0]!.tabs[0]!.intro!
  expect(intro.descriptionBlocks).toMatchObject([{ children: [{ columnWidths: [580, 580] }] }])
  for (const model of [parseXml(renderXml(doc)), ...reloadJson(doc)]) {
    expect(model.chapterGroups[0]!.chapters[0]!.tabs[0]!.intro).toEqual(intro)
  }
})

test('explicit empty entry counts stay distinct from omitted counts', () => {
  const doc = parseXml(source('<entry type="card-big" id="1" count=""/><entry type="card-big" id="2"/>'))
  expect(doc.description).toMatchObject([{ inlines: [{ count: '' }, { count: '0' }] }])
  for (const model of [parseXml(renderXml(doc)), ...reloadJson(doc)]) expect(model.description).toEqual(doc.description)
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

test.each(['<emoji id="e">label</emoji>', '<a href="u"><b>text</b>plain</a>', '<a href="x"><u>text</u></a>',
  '<p>before<a href="u"/>after</p>', '<p>before<pron/>after</p>',
  '<p>  literal </p>', '<p/>', '<line kind="1" ex:key="v"/>', '<unknown/>', '<link-card extra="unsupported"/>',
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


function reloadJson(doc: ReturnType<typeof parseXml>) {
  return [parseWikiJson(renderWikiJson(doc)), parseSubmitJson(renderSubmitJson(doc))[0]]
}

test('styled links split at line breaks and keep the formatting of each line', () => {
  const doc = parseXml(source('start<a href="u"><b>A<br/><br/></b><i>B</i></a>end'))
  const expected = [
    paragraph([textRun('start'), { inlineType: 'link', href: 'u', text: 'A', runs: [textRun('A', { bold: true })] }]),
    paragraph(),
    paragraph([{ inlineType: 'link', href: 'u', text: 'B', runs: [textRun('B', { italic: true })] }, textRun('end')]),
  ]
  expect(doc.description).toEqual(expected)
  for (const model of [parseXml(renderXml(doc)), ...reloadJson(doc)]) expect(model.description).toEqual(expected)
})

test('a styled link in an inline image intro produces one JSON block per line', () => {
  const doc = parseXml(source('', `<chapter name="c"><tab name="t"><imgIntro><name/><type/><imgUrl/>
    <description><a href="u"><b>A<br/>B</b></a></description></imgIntro></tab></chapter>`))
  for (const model of reloadJson(doc)) {
    expect(model.chapterGroups[0]!.chapters[0]!.tabs[0]!.intro!.description).toEqual([
      { inlineType: 'link', href: 'u', text: 'A', runs: [textRun('A', { bold: true })] },
      textRun('\n'),
      { inlineType: 'link', href: 'u', text: 'B', runs: [textRun('B', { bold: true })] },
    ])
  }
})

test('JSON preserves image metadata, card links, bold pronunciation and uniformly styled links', () => {
  const doc = parseXml(source('<img><id>a</id><format>png</format><width>90</width><height>60</height><size>40</size>' +
    '<url>u</url><description>caption</description><isAIGC>false</isAIGC><clientWidth>47.5</clientWidth></img>' +
    '<link-card href="https://test/">label</link-card><b><pron>word</pron></b><a href="u"><i><s>text</s></i></a>'))
  for (const model of reloadJson(doc)) expect(model.description).toEqual(doc.description)
  const payload = JSON.parse(renderSubmitJson(doc)).item.brief.description
  const [image, card, paragraph] = payload.blockIds.map((id: string) => payload.blockMap[id])
  expect(image.image).toMatchObject({ clientWidth: 47.5, isAIGC: false })
  expect(card.cardLink).toEqual({ link: 'https://test/', text: 'label' })
  expect(paragraph.text.inlineElements).toMatchObject([{ bold: true }, { italic: true, strikeThrough: true }])
  for (const invalid of [{ isAIGC: 'true' }, { clientWidth: -1 }, { clientWidth: 'broken' }]) {
    const item = JSON.parse(renderWikiJson(doc))
    const data = item.brief.description
    Object.assign(data.blockMap[data.blockIds[0]].image, invalid)
    expect(() => parseWikiJson(item)).toThrow(/image/)
    expect(() => parseSubmitJson({ item })).toThrow(/image/)
  }
})

test.each([['text', ''], ['image', 'icon']])('explicit %s mode can be inferred from the first JSON tab', (style, icon) => {
  const doc = parseXml(source('', '<chapter name="c" tabStyle="' + style + '"><tab name="a" icon="' + icon + '"/></chapter>'))
  const chapter = doc.chapterGroups[0]!.chapters[0]!
  for (const model of reloadJson(doc)) expect(model.chapterGroups[0]!.chapters[0]!.tabs).toEqual(chapter.tabs)
  chapter.tabStyle = style === 'text' ? 'image' : 'text'
  for (const render of jsonTargets) expect(() => render(doc)).toThrow(/tab style/)
})

test('chapter widths apply recursively and table borders survive both JSON targets', () => {
  const table = '<table widths="" description="a" horizontalBorders="1100" verticalBorders="101"><tr><td colspan="2">Text</td></tr></table>'
  const doc = parseXml(source('', '<chapter name="c" size="large"><quote>' + table + '</quote></chapter>'))
  const expected = parseXml(renderXml(doc).replace('widths=""', 'widths="580,580"'))
  for (const model of reloadJson(doc)) expect(model.chapterGroups).toEqual(expected.chapterGroups)
  expect(renderXml(doc)).toContain('widths=""')
  const bad = parseXml(renderXml(doc).replace('1100', '1x'))
  for (const render of jsonTargets) expect(() => render(bad)).toThrow(/borders/)
})

test('opaque content inherits namespace declarations on its wrapper without losing nested markup', () => {
  const doc = parseXml(source('<extension xmlns:q="urn:local"><q:future><!--keep--><?info retained?></q:future></extension>'))
  expect(doc.description[0]).toMatchObject({ xml: expect.stringContaining('xmlns:q="urn:local"') })
  expect(parseXml(renderXml(doc))).toEqual(doc)
  expect(() => parseXml(source('<extension><!--lost--><other/></extension>'))).toThrow(XmlWikiConversionError)
})

test.each([
  '<p xmlns:y="urn:example" ex:k="1" y:k="2"/>',
  '<future xmlns:a="urn:x" xmlns:b="urn:x"><other a:id="1" b:id="2"/></future>',
  '<future xmlns:xml="urn:wrong"/>', '<future xmlns:y=""/>',
])('rejects invalid namespaces before DOM construction can lose attributes %s', body => {
  expect(() => parseXml(source(body))).toThrow(XmlWikiConversionError)
})

test('different namespaces and literal character references survive the Node parser', () => {
  const doc = parseXml(source('<future xmlns:y="urn:y" y:k="1" ex:k="2"><![CDATA[&#0;]]></future>'))
  expect(doc.description[0]).toMatchObject({ xml: expect.stringContaining('y:k="1"') })
  expect(doc.description[0]).toMatchObject({ xml: expect.stringContaining('ex:k="2"') })
  expect(parseXml(renderXml(doc))).toEqual(doc)
})
