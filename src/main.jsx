import { createRoot } from 'react-dom/client'
import './index.css'
import App from './App.jsx'

// No <StrictMode>: the audio engine owns a real <audio> element and speechSynthesis, and the dev-only
// double render would create two of them.
createRoot(document.getElementById('root')).render(<App />)

// The service worker is network-first for HTML (see public/sw.js), so a new deploy is picked up on the next load.
if ('serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {})
  })
}
