import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'

export default function Dropzone({ onFile, disabled }) {
  const input = useRef(null)
  const [over, setOver] = useState(false)

  const pick = (files) => {
    const f = files?.[0]
    if (f) onFile(f)
  }

  return (
    <div
      onDragOver={(e) => {
        e.preventDefault()
        if (!disabled) setOver(true)
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault()
        setOver(false)
        if (!disabled) pick(e.dataTransfer.files)
      }}
      className={`rounded-3xl border-2 border-dashed p-6 text-center transition-colors ${over ? 'border-accent bg-soft' : 'border-line bg-surface'}`}
    >
      <Upload className="mx-auto mb-2 text-accent" size={28} aria-hidden="true" />
      <p className="font-medium">Drop a PDF or EPUB here</p>
      <p className="mt-1 text-sm text-muted">or</p>
      <button
        onClick={() => input.current?.click()}
        disabled={disabled}
        className="mt-2 min-h-12 rounded-full bg-accent px-6 font-semibold text-accent-ink hover:brightness-110"
      >
        Choose a file
      </button>
      <input
        ref={input}
        type="file"
        accept=".pdf,.epub,application/pdf,application/epub+zip"
        className="sr-only"
        tabIndex={-1}
        aria-label="Choose a PDF or EPUB file"
        onChange={(e) => {
          pick(e.target.files)
          e.target.value = '' // allow choosing the same file again
        }}
      />
      <p className="mx-auto mt-4 max-w-md text-xs text-muted">
        Works with <strong>PDFs that have selectable text</strong> and <strong>DRM-free EPUBs</strong>. Scanned (image-only) PDFs and
        DRM-protected books can’t be read aloud. Up to 150&nbsp;MB.
      </p>
    </div>
  )
}
