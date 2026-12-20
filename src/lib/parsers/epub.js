// EPUB -> chapters. An EPUB is a ZIP: container.xml -> OPF (metadata, manifest, spine) -> XHTML files.
// Chapter titles come from the nav document (EPUB 3) or the NCX (EPUB 2); entries that point inside a file
// (file.xhtml#chapter2) split that file into several chapters.
import JSZip from 'jszip'
import { reflowParagraphs } from '../text/cleanup.js'
import { paginateParagraphs } from '../text/paginate.js'
import { detectFromHeadings, rangesFromStarts } from '../text/chapters.js'
import { BookImportError, assembleChapters, yieldToMain, throwIfAborted, thumbnailFromBlob } from './common.js'

const FONT_ENCRYPTION = [
  'http://www.idpf.org/2008/embedding',
  'http://ns.adobe.com/pdf/enc#RC',
]
const BLOCK_SELECTOR = 'p,div,li,blockquote,h1,h2,h3,h4,h5,h6,pre,table,ul,ol,section,article,tr,td,th,dd,dt,figcaption'
const LEAF_TAGS = new Set(['P', 'LI', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'PRE', 'TD', 'TH', 'DD', 'DT', 'FIGCAPTION', 'DIV', 'SECTION', 'ARTICLE', 'TR', 'TABLE', 'UL', 'OL'])
const SKIP_TAGS = new Set(['SCRIPT', 'STYLE', 'NAV', 'SVG', 'IMG', 'AUDIO', 'VIDEO', 'HEAD', 'TITLE', 'MATH'])

const parseXml = (text) => {
  const doc = new DOMParser().parseFromString(text, 'application/xml')
  if (doc.getElementsByTagName('parsererror').length) throw new Error('bad xml')
  return doc
}
const parseHtml = (text) => new DOMParser().parseFromString(text, 'text/html')
const byTag = (doc, name) => Array.from(doc.getElementsByTagNameNS('*', name))

function dirname(path) {
  const i = path.lastIndexOf('/')
  return i < 0 ? '' : path.slice(0, i + 1)
}
function resolvePath(base, href) {
  const [file, fragment = ''] = href.split('#')
  let decoded = file
  try {
    decoded = decodeURIComponent(file)
  } catch {
    /* keep raw */
  }
  const parts = (base + decoded).split('/')
  const out = []
  for (const part of parts) {
    if (part === '..') out.pop()
    else if (part && part !== '.') out.push(part)
  }
  return { path: out.join('/'), fragment }
}

async function readText(zip, path) {
  const f = zip.file(path) || zip.file(decodeURI(path))
  return f ? f.async('string') : null
}

function hasBlockChild(el) {
  return !!el.querySelector(BLOCK_SELECTOR)
}

/** Walks an XHTML document into sections split at the anchor ids in `anchors` (TOC targets). */
function extractSections(doc, anchors) {
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'))
  const sections = [{ anchor: null, paras: [], heading: null }]
  const cur = () => sections[sections.length - 1]
  const pushText = (text, tag) => {
    const paras = reflowParagraphs(text)
    if (!paras.length) return
    if (!cur().heading && /^H[1-3]$/.test(tag || '')) cur().heading = paras[0]
    cur().paras.push(...paras)
  }
  const startsAnchor = (el) => {
    if (!anchors.size) return null
    if (el.id && anchors.has(el.id)) return el.id
    for (const n of el.querySelectorAll('[id]')) if (anchors.has(n.id)) return n.id
    return null
  }
  const walk = (node) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) {
        if (child.textContent.trim()) pushText(child.textContent)
        continue
      }
      if (child.nodeType !== 1 || SKIP_TAGS.has(child.tagName.toUpperCase())) continue
      const tag = child.tagName.toUpperCase()
      if (child.id && anchors.has(child.id)) sections.push({ anchor: child.id, paras: [], heading: null })
      if (LEAF_TAGS.has(tag) && hasBlockChild(child)) {
        walk(child)
      } else if (LEAF_TAGS.has(tag)) {
        const a = startsAnchor(child)
        if (a && a !== child.id) sections.push({ anchor: a, paras: [], heading: null })
        pushText(child.textContent, tag)
      } else {
        // inline element at block level (e.g. <span>, <a>): treat its text as part of the flow
        if (child.textContent.trim()) {
          const a = startsAnchor(child)
          if (a && a !== child.id) sections.push({ anchor: a, paras: [], heading: null })
          pushText(child.textContent)
        }
      }
    }
  }
  walk(doc.body || doc.documentElement)
  return sections
}

function readNavToc(navDoc, navPath) {
  const navs = Array.from(navDoc.querySelectorAll('nav'))
  const toc = navs.find((n) => (n.getAttribute('epub:type') || n.getAttribute('type') || '').includes('toc')) || navs[0]
  if (!toc) return []
  const base = dirname(navPath)
  return Array.from(toc.querySelectorAll('a[href]'))
    .map((a) => ({ ...resolvePath(base, a.getAttribute('href')), title: a.textContent.replace(/\s+/g, ' ').trim() }))
    .filter((e) => e.title)
}

function readNcxToc(ncxDoc, ncxPath) {
  const base = dirname(ncxPath)
  return byTag(ncxDoc, 'navPoint')
    .map((np) => {
      const label = byTag(np, 'text')[0]?.textContent.replace(/\s+/g, ' ').trim()
      const src = byTag(np, 'content')[0]?.getAttribute('src')
      return label && src ? { ...resolvePath(base, src), title: label } : null
    })
    .filter(Boolean)
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{onProgress?:Function, signal?:AbortSignal}} opts
 */
export async function parseEpub(buffer, { onProgress = () => {}, signal } = {}) {
  onProgress({ phase: 'open', message: 'Opening EPUB…' })
  let zip
  try {
    zip = await JSZip.loadAsync(buffer)
  } catch {
    throw new BookImportError('corrupt', 'This file is not a valid EPUB (it could not be unzipped).')
  }

  const enc = await readText(zip, 'META-INF/encryption.xml')
  if (enc) {
    const algos = [...enc.matchAll(/Algorithm="([^"]+)"/g)].map((m) => m[1])
    if (algos.some((a) => !FONT_ENCRYPTION.includes(a) && !a.endsWith('#sha1') && !a.includes('xmlenc#sha'))) {
      throw new BookImportError('drm', 'This EPUB is DRM-protected, so its text cannot be read. BookVoice only works with DRM-free books.')
    }
  }

  const containerXml = await readText(zip, 'META-INF/container.xml')
  let opfPath
  try {
    opfPath = byTag(parseXml(containerXml), 'rootfile')[0]?.getAttribute('full-path')
  } catch {
    /* handled below */
  }
  if (!opfPath) throw new BookImportError('corrupt', 'This EPUB has no readable package file (container.xml is missing or invalid).')
  const opfText = await readText(zip, opfPath)
  let opf
  try {
    opf = parseXml(opfText)
  } catch {
    throw new BookImportError('corrupt', 'This EPUB’s package file is damaged.')
  }
  const opfDir = dirname(opfPath)

  const title = byTag(opf, 'title')[0]?.textContent.trim() || ''
  const author = byTag(opf, 'creator')[0]?.textContent.trim() || ''

  const manifest = new Map()
  for (const item of byTag(opf, 'item')) {
    manifest.set(item.getAttribute('id'), {
      path: resolvePath(opfDir, item.getAttribute('href') || '').path,
      type: item.getAttribute('media-type') || '',
      props: item.getAttribute('properties') || '',
    })
  }
  const spineEl = byTag(opf, 'spine')[0]
  const spine = byTag(opf, 'itemref')
    .filter((r) => r.getAttribute('linear') !== 'no')
    .map((r) => manifest.get(r.getAttribute('idref')))
    .filter((m) => m && /x?html/.test(m.type))
  if (!spine.length) throw new BookImportError('empty', 'This EPUB has no readable chapters.')

  // ---- table of contents: nav (EPUB 3) first, NCX (EPUB 2) second
  let toc = []
  try {
    const navItem = [...manifest.values()].find((m) => m.props.split(/\s+/).includes('nav'))
    if (navItem) toc = readNavToc(parseHtml(await readText(zip, navItem.path)), navItem.path)
    if (toc.length < 2) {
      const ncxItem = manifest.get(spineEl?.getAttribute('toc')) || [...manifest.values()].find((m) => m.type === 'application/x-dtbncx+xml')
      if (ncxItem) toc = readNcxToc(parseXml(await readText(zip, ncxItem.path)), ncxItem.path)
    }
  } catch {
    toc = []
  }
  const tocByFile = new Map()
  for (const e of toc) {
    if (!tocByFile.has(e.path)) tocByFile.set(e.path, [])
    tocByFile.get(e.path).push(e)
  }
  const hasToc = toc.length >= 2

  // ---- extract text file by file
  const raw = [] // [{title, paras}]
  for (let i = 0; i < spine.length; i++) {
    throwIfAborted(signal)
    onProgress({ phase: 'text', current: i + 1, total: spine.length, message: `Reading section ${i + 1} of ${spine.length}` })
    const html = await readText(zip, spine[i].path)
    if (html == null) continue
    const entries = tocByFile.get(spine[i].path) || []
    const anchors = new Set(entries.filter((e) => e.fragment).map((e) => e.fragment))
    const sections = extractSections(parseHtml(html), anchors)
    const fileTitle = entries.find((e) => !e.fragment)?.title || (entries.length === 1 && !entries[0].fragment ? entries[0].title : null)
    sections.forEach((sec, si) => {
      if (!sec.paras.length) return
      const tocTitle = sec.anchor ? entries.find((e) => e.fragment === sec.anchor)?.title : si === 0 ? fileTitle || entries[0]?.title : null
      const titled = tocTitle || (!hasToc ? sec.heading : null)
      if (!titled && hasToc && raw.length) {
        raw[raw.length - 1].paras.push(...sec.paras) // continuation file not listed in the TOC
      } else {
        raw.push({ title: titled || sec.heading || null, paras: sec.paras })
      }
    })
    if (i % 2 === 1) await yieldToMain()
  }

  onProgress({ phase: 'chapters', message: 'Building chapters…' })
  await yieldToMain()
  let chapterMethod = hasToc ? 'toc' : 'spine'
  let rawChapters = raw
  const totalChars = raw.reduce((n, c) => n + c.paras.reduce((m, p) => m + p.length, 0), 0)
  if (!totalChars) throw new BookImportError('empty', 'No readable text was found in this EPUB.')

  // One giant file with no usable TOC: fall back to heading patterns inside the text.
  if (!hasToc && raw.length <= 2 && totalChars > 30000) {
    const pages = raw.flatMap((c) => paginateParagraphs(c.paras)).map((text) => ({ text }))
    const starts = detectFromHeadings(pages)
    if (starts) {
      const ranges = rangesFromStarts(starts, pages.length)
      rawChapters = ranges.map((r) => ({ title: r.title, pages: pages.slice(r.start, r.end).map((p) => p.text) }))
      chapterMethod = 'headings'
    }
  }

  let label = 0
  const chapters = assembleChapters(
    rawChapters.map((c) => ({
      title: c.title,
      pages: (c.pages || paginateParagraphs(c.paras)).map((text) => ({ label: String(++label), text })),
    })),
  )
  if (!chapters.length) throw new BookImportError('empty', 'No readable text was found in this EPUB.')

  // ---- cover (optional)
  let cover = null
  try {
    const coverId = byTag(opf, 'meta').find((m) => m.getAttribute('name') === 'cover')?.getAttribute('content')
    const item = [...manifest.entries()].find(([id, m]) => m.props.split(/\s+/).includes('cover-image') || id === coverId)?.[1]
    if (item) cover = await thumbnailFromBlob(await zip.file(item.path).async('blob'))
  } catch {
    /* covers are optional */
  }
  return { title, author, cover, chapters, warnings: [], chapterMethod }
}
