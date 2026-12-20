import { Moon, Sun } from 'lucide-react'
import { useSettings, updateSettings, toggledTheme } from '../lib/storage/settings.js'

/**
 * Light/dark switch for the header's top-right.
 * Everyone lands on the cream paper (light) by default; flipping this
 * sets an explicit choice that persists across reloads.
 */
export default function ThemeSwitch() {
  const settings = useSettings()
  const dark = settings.theme === 'dark'

  return (
    <button
      type="button"
      role="switch"
      aria-checked={dark}
      aria-label="Dark theme"
      title={dark ? 'Switch to cream paper' : 'Switch to dark (night notebook)'}
      onClick={() => updateSettings({ theme: toggledTheme(settings.theme) })}
      className="relative inline-flex h-11 w-[68px] shrink-0 items-center rounded-full border-2 border-ink/35 bg-soft px-1 shadow-[inset_0_1px_3px_rgba(33,48,74,0.18)] transition-colors hover:border-ink/55"
    >
      <span
        aria-hidden="true"
        className={`grid size-8 place-items-center rounded-full border border-ink/30 bg-[var(--word)] text-[#21304a] shadow-sm transition-transform duration-200 ${
          dark ? 'translate-x-[26px]' : 'translate-x-0'
        }`}
      >
        {dark ? <Moon size={17} /> : <Sun size={17} />}
      </span>
      <span aria-hidden="true" className={`absolute ${dark ? 'left-2.5' : 'right-2.5'} text-muted`}>
        {dark ? <Sun size={15} /> : <Moon size={15} />}
      </span>
    </button>
  )
}
