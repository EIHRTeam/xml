import { expect, test } from 'vitest'
import { parseXml, renderXml } from '../src/index.js'

const source = `<sklandDocument draft="true">
  <itemId>1</itemId>
  <metainfo><name>标题</name><cover showInDetail="true"/><subTypes/></metainfo>
  <description source="null"/>
  <chapters name="draft">
    <chapter name="" size="large" dialog="true">
      <message side="other" avatar=""/><branches><branch name=""/></branches>
    </chapter>
    <chapter name="" size="large" dialog="true"/>
    <chapter name="" size="large" table="true"><table>
      <row><cell label="a&#10;b" xml:space="preserve">  a   b<br/>  </cell></row>
    </table></chapter>
    <chapter name="" size="large" audio="true"><audios>
      <audio name="" src="" xml:space="preserve"> text  <br/> </audio>
    </audios></chapter>
  </chapters>
</sklandDocument>`

test('round trips incomplete authoring content without weakening the default dialogue rules', () => {
  const draft = parseXml(source)
  const chapters = draft.chapterGroups[0]!.chapters
  expect(chapters[2]!.tableRows).toEqual([{ cells: [['a\nb', '  a   b\n  ']] }])
  expect(chapters[3]!.audios[0]!.profile).toBe(' text  \n ')
  expect(parseXml(renderXml(draft))).toEqual(draft)
  delete draft.draft
  expect(() => renderXml(draft)).toThrow(/avatar/)
  expect(() => parseXml(source.replace(' draft="true"', ''))).toThrow(/avatar/)
  chapters.splice(0, 2)
  expect(() => renderXml(draft)).toThrow(/two cells/)
})

test('refuses characters that would make a saved document unreadable', () => {
  const draft = parseXml(source)
  draft.name = 'invalid\u0001'
  expect(() => renderXml(draft)).toThrow(/Invalid XML/)
})

test('preserves tab mode when both label and icon are present', () => {
  const doc = parseXml(source.replace('</chapters>', '<chapter name="A" tabStyle="text" size="large"><tab name="B" icon="cover"/></chapter></chapters>'))
  expect(doc.chapterGroups[0]!.chapters.at(-1)!.tabStyle).toBe('text')
  expect(parseXml(renderXml(doc))).toEqual(doc)
})
