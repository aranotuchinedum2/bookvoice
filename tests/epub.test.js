// @vitest-environment jsdom
import { describe, it, expect } from 'vitest'
import JSZip from 'jszip'
import { parseEpub } from '../src/lib/parsers/epub.js'

const para = (n) => `<p>${'This is a sentence in the story. '.repeat(n)}</p>`

async function makeEpub({ nav = true, drm = false } = {}) {
  const zip = new JSZip()
  zip.file('mimetype', 'application/epub+zip')
  zip.file('META-INF/container.xml', `<?xml version="1.0"?><container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`)
  if (drm) zip.file('META-INF/encryption.xml', `<encryption><EncryptedData><EncryptionMethod Algorithm="http://www.w3.org/2001/04/xmlenc#aes128-cbc"/></EncryptedData></encryption>`)
  zip.file('OEBPS/content.opf', `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Test Book</dc:title><dc:creator>Ann Author</dc:creator></metadata>
    <manifest><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/><item id="copy" href="text/copyright.xhtml" media-type="application/xhtml+xml"/><item id="c1" href="text/ch1.xhtml" media-type="application/xhtml+xml"/><item id="c1b" href="text/ch1b.xhtml" media-type="application/xhtml+xml"/><item id="c2" href="text/ch2.xhtml" media-type="application/xhtml+xml"/></manifest>
    <spine><itemref idref="copy"/><itemref idref="c1"/><itemref idref="c1b"/><itemref idref="c2"/></spine></package>`)
  zip.file('OEBPS/nav.xhtml', `<html xmlns:epub="http://www.idpf.org/2007/ops"><body><nav epub:type="toc"><ol><li><a href="text/copyright.xhtml">Copyright</a></li><li><a href="text/ch1.xhtml">The Beginning</a></li><li><a href="text/ch2.xhtml#part">The Middle</a></li><li><a href="text/ch2.xhtml#end">The End</a></li></ol></nav></body></html>`)
  zip.file('OEBPS/text/copyright.xhtml', `<html><body><p>Copyright © 2020 Ann Author. All rights reserved.</p></body></html>`)
  zip.file('OEBPS/text/ch1.xhtml', `<html><body><h1>The Beginning</h1>${para(30)}${para(30)}</body></html>`)
  zip.file('OEBPS/text/ch1b.xhtml', `<html><body>${para(20)}</body></html>`)
  zip.file('OEBPS/text/ch2.xhtml', `<html><body><section id="part"><h2>The Middle</h2>${para(30)}</section><section id="end"><h2>The End</h2>${para(25)}</section></body></html>`)
  return zip.generateAsync({ type: 'arraybuffer' })
}

describe('parseEpub', () => {
  it('reads metadata, nav titles, splits at anchors, merges untitled continuation files, flags front matter', async () => {
    const book = await parseEpub(await makeEpub())
    expect(book.title).toBe('Test Book')
    expect(book.author).toBe('Ann Author')
    expect(book.chapters.map((c) => c.title)).toEqual(['Copyright', 'The Beginning', 'The Middle', 'The End'])
    expect(book.chapters.map((c) => c.front)).toEqual([true, false, false, false])
    // ch1b (not in the TOC) was appended to "The Beginning", so it has the most text
    const beginning = book.chapters[1]
    expect(beginning.totalChars).toBeGreaterThan(book.chapters[2].totalChars)
    expect(beginning.pages.length).toBeGreaterThan(1)
    expect(beginning.pages[0].text).not.toMatch(/<|&lt;/)
  })
  it('rejects DRM-protected books with a clear message', async () => {
    await expect(parseEpub(await makeEpub({ drm: true }))).rejects.toMatchObject({ code: 'drm' })
  })
  it('rejects non-zip data honestly', async () => {
    await expect(parseEpub(new TextEncoder().encode('not a zip').buffer)).rejects.toMatchObject({ code: 'corrupt' })
  })
})
