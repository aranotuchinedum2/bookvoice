// PDF -> chapters. Runs entirely in the browser with pdf.js; the worker is bundled into the app
// (imported with ?worker&inline), nothing is fetched from a CDN and the file is never uploaded.
import { itemsToLines, removeRunningHeadersFooters, linesToParagraphs } from '../text/cleanup.js'
import { planChapters } from '../text/chapters.js'
import { BookImportError, assembleChapters, yieldToMain, throwIfAborted, thumbnailFromSource } from './common.js'

let pdfjsPromise = null
function loadPdfjs() {
  pdfjsPromise ??= Promise.all([
    import('pdfjs-dist/legacy/build/pdf.min.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?worker&inline'),
  ]).then(([pdfjs, worker]) => {
    pdfjs.GlobalWorkerOptions.workerPort = new worker.default()
    return pdfjs
  })
  return pdfjsPromise
}

const SCANNED_MESSAGE =
  'This PDF looks like scanned images with no text layer, so there is nothing to read aloud. BookVoice does not do OCR. ' +
  'Run it through an OCR tool first (for example “OCRmyPDF”, or Adobe Acrobat’s “Recognize Text”), then upload the result.'

async function readOutline(doc) {
  let outline
  try {
    outline = await doc.getOutline()
  } catch {
    return null
  }
  if (!outline?.length) return null
  const entries = []
  let budget = 600
  const walk = async (items, depth) => {
    for (const item of items) {
      if (budget-- <= 0) return
      let pageIndex = null
      try {
        let dest = item.dest
        if (typeof dest === 'string') dest = await doc.getDestination(dest)
        if (Array.isArray(dest) && dest[0] != null) {
          pageIndex = typeof dest[0] === 'object' ? await doc.getPageIndex(dest[0]) : dest[0]
        }
      } catch {
        /* unresolvable destination: skip this entry */
      }
      entries.push({ title: item.title, pageIndex, depth })
      if (item.items?.length && depth < 1) await walk(item.items, depth + 1)
    }
  }
  await walk(outline, 0)
  return entries
}

async function renderCover(doc) {
  try {
    const page = await doc.getPage(1)
    const base = page.getViewport({ scale: 1 })
    const viewport = page.getViewport({ scale: 260 / base.width })
    const canvas = document.createElement('canvas')
    canvas.width = Math.round(viewport.width)
    canvas.height = Math.round(viewport.height)
    await page.render({ canvasContext: canvas.getContext('2d'), viewport, canvas }).promise
    return thumbnailFromSource(canvas, canvas.width, canvas.height)
  } catch {
    return null
  }
}

/**
 * @param {ArrayBuffer} buffer
 * @param {{onProgress?:Function, signal?:AbortSignal}} opts
 */
export async function parsePdf(buffer, { onProgress = () => {}, signal } = {}) {
  onProgress({ phase: 'open', message: 'Opening PDF…' })
  const pdfjs = await loadPdfjs()
  let doc
  try {
    // isEvalSupported:false keeps pdf.js from using eval()/new Function for font programs.
    doc = await pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false }).promise
  } catch (e) {
    if (e?.name === 'PasswordException') {
      throw new BookImportError('encrypted', 'This PDF is password-protected. Remove the password (for example by printing it to a new PDF) and try again.')
    }
    if (e?.name === 'InvalidPDFException' || e?.name === 'MissingPDFException') {
      throw new BookImportError('corrupt', 'This file is not a valid PDF, or it is damaged.')
    }
    throw new BookImportError('corrupt', `Could not open this PDF (${e?.message || 'unknown error'}).`)
  }

  try {
    const total = doc.numPages
    const pagesRaw = []
    let chars = 0
    for (let i = 1; i <= total; i++) {
      throwIfAborted(signal)
      const page = await doc.getPage(i)
      const [, y0, , y1] = page.view
      const content = await page.getTextContent()
      const lines = itemsToLines(content.items).map((l) => ({ ...l, y: l.y - y0 }))
      pagesRaw.push({ height: y1 - y0, lines })
      chars += lines.reduce((n, l) => n + l.text.length, 0)
      page.cleanup()
      onProgress({ phase: 'text', current: i, total, message: `Reading page ${i} of ${total}` })
      if (i % 3 === 0) await yieldToMain()
      // Fail fast on scanned books instead of grinding through hundreds of image-only pages.
      if (i === Math.min(total, 12) && chars < 40) throw new BookImportError('scanned', SCANNED_MESSAGE)
    }

    onProgress({ phase: 'clean', message: 'Removing headers, footers and page numbers…' })
    await yieldToMain()
    const cleaned = removeRunningHeadersFooters(pagesRaw)
    const pages = cleaned.map((p, i) => ({ label: String(i + 1), text: linesToParagraphs(p.lines).join('\n\n') }))

    const withText = pages.filter((p) => p.text.trim().length > 20).length
    if (withText === 0 || withText / total < 0.1) throw new BookImportError('scanned', SCANNED_MESSAGE)
    const warnings = []
    if (withText / total < 0.6) {
      warnings.push(`${total - withText} of ${total} pages have no text layer (images or scans) and will be skipped.`)
    }

    onProgress({ phase: 'chapters', message: 'Detecting chapters…' })
    await yieldToMain()
    const outline = await readOutline(doc)
    const plan = planChapters(pages, outline)
    const chapters = assembleChapters(
      plan.ranges.map((r) => ({ title: r.title, pages: pages.slice(r.start, r.end) })),
    )

    let title = ''
    let author = ''
    try {
      const meta = await doc.getMetadata()
      title = String(meta?.info?.Title || '').trim()
      author = String(meta?.info?.Author || '').trim()
    } catch {
      /* metadata is optional */
    }
    const cover = await renderCover(doc)
    return { title, author, cover, chapters, warnings, chapterMethod: plan.method, sourcePages: total }
  } finally {
    doc.destroy?.()
  }
}
