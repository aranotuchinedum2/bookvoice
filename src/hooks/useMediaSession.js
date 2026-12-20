// Lockscreen / notification / headset controls via the MediaSession API.
// Works reliably with AI voices (a real <audio> element is playing). The browser voice uses
// speechSynthesis, which most browsers do NOT surface in the lockscreen and which often stops when the
// screen locks: that is a platform limitation, not something we can fake.
import { useEffect } from 'react'
import { usePlayback } from './playback.jsx'

export function useMediaSession() {
  const pb = usePlayback()
  const { book, chapter, status } = pb

  useEffect(() => {
    if (!('mediaSession' in navigator) || !book) return
    const artwork = book.cover
      ? [{ src: book.cover, sizes: '220x300', type: 'image/jpeg' }]
      : [
          { src: '/icons/icon-192.png', sizes: '192x192', type: 'image/png' },
          { src: '/icons/icon-512.png', sizes: '512x512', type: 'image/png' },
        ]
    navigator.mediaSession.metadata = new MediaMetadata({
      title: chapter?.title || book.title,
      artist: book.author || 'BookVoice',
      album: book.title,
      artwork,
    })
  }, [book, chapter])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    navigator.mediaSession.playbackState = !pb.book ? 'none' : status === 'playing' || status === 'loading' ? 'playing' : 'paused'
  }, [status, pb.book])

  useEffect(() => {
    if (!('mediaSession' in navigator)) return
    const set = (name, fn) => {
      try {
        navigator.mediaSession.setActionHandler(name, fn)
      } catch {
        /* action not supported in this browser */
      }
    }
    set('play', () => pb.play())
    set('pause', () => pb.pause())
    set('previoustrack', () => pb.goChapter(-1))
    set('nexttrack', () => pb.goChapter(1))
    set('seekbackward', () => pb.skip(-10))
    set('seekforward', () => pb.skip(10))
    return () => ['play', 'pause', 'previoustrack', 'nexttrack', 'seekbackward', 'seekforward'].forEach((n) => set(n, null))
  })
}
