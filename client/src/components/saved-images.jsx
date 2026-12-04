import { useState, useEffect } from 'react'
import { BookmarkX } from 'lucide-react'

const STORAGE_KEY = 'reffinder.saved'

function loadSaved() {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY))
    return Array.isArray(stored) ? stored : []
  } catch {
    return []
  }
}

export function useSavedImages() {
  const [saved, setSaved] = useState(loadSaved)

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved))
  }, [saved])

  const isSaved = (image) => saved.some((s) => s.image === image)
  const remove = (image) => setSaved((list) => list.filter((s) => s.image !== image))
  const toggle = (match) => setSaved((list) => list.some((s) => s.image === match.image)
    ? list.filter((s) => s.image !== match.image)
    : [{ image: match.image, url: match.url, annotated_url: match.annotated_url, score: match.score, savedAt: Date.now() }, ...list])

  return { saved, isSaved, toggle, remove }
}

export default function SavedImages({ saved, onRemove, onOpen }) {
  return <section className="results-panel">
    <div className="results-head">
      <div>
        <span className="label">SAVED REFERENCES</span>
        <h2>{saved.length ? 'Your saved images' : 'Nothing saved yet'}</h2>
      </div>
      <span className="result-count">{String(saved.length).padStart(2, '0')} SAVED</span>
    </div>
    {!saved.length ? <div className="empty-state">
      <div className="empty-lines">
        <i />
        <i />
        <i />
        <i />
      </div>
      <p>No saved references yet.<br />Save results from the workspace to find them here.</p>
    </div> : <div className="results-grid">
      {saved.map((s) => <article className="result-card" key={s.image}>
        <div className="result-image">
          <img src={s.url} alt={s.image} onClick={() => onOpen(s)} />
          <span>{s.score}%</span>
          <button className="save-button saved" onClick={() => onRemove(s.image)} aria-label={`Remove ${s.image} from saved`}><BookmarkX size={14} /></button>
        </div>
        <p>{s.image}</p>
      </article>)}
    </div>}
  </section>
}
