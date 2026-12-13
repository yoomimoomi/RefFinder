import { useCallback, useSyncExternalStore } from 'react'

const STORAGE_KEY = 'reffinder.theme'

function systemTheme() {
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'
}

function storedTheme() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY)
    return stored === 'dark' || stored === 'light' ? stored : null
  } catch {
    return null
  }
}

// index.html already put the right theme on <html> before the first paint
let current = document.documentElement.dataset.theme || storedTheme() || systemTheme()
const listeners = new Set()

function subscribe(listener) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

function apply(theme) {
  if (theme === current) return
  current = theme
  document.documentElement.dataset.theme = theme
  try {
    localStorage.setItem(STORAGE_KEY, theme)
  } catch {
    // a blocked localStorage only costs the preference being remembered
  }
  for (const listener of listeners) listener()
}

document.documentElement.dataset.theme = current

/** Light or dark, remembered per browser and shared by every component that asks for it. */
export function useTheme() {
  const theme = useSyncExternalStore(subscribe, () => current)
  const toggle = useCallback(() => apply(current === 'dark' ? 'light' : 'dark'), [])
  return { theme, setTheme: apply, toggle }
}
