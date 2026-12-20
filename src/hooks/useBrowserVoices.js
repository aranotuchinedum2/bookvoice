import { useEffect, useState } from 'react'
import { speechSupported } from '../lib/audio/speechPlayer.js'

/** Device voices for the free browser voice. The list loads asynchronously in most browsers. */
export function useBrowserVoices() {
  const [voices, setVoices] = useState(() => (speechSupported() ? speechSynthesis.getVoices() : []))
  useEffect(() => {
    if (!speechSupported()) return
    const update = () => setVoices(speechSynthesis.getVoices())
    update()
    speechSynthesis.addEventListener('voiceschanged', update)
    return () => speechSynthesis.removeEventListener('voiceschanged', update)
  }, [])
  return { supported: speechSupported(), voices }
}
