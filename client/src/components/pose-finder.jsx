import { useState, useEffect } from 'react'
import { Search, RotateCcw, SlidersHorizontal, Sparkles, Move3d, Bookmark, BookmarkCheck } from 'lucide-react'
import Viewport, { JointControls, presetRotations, rotationsFromPose } from '@/components/viewport'
import { exportPose, searchByJoints } from '@/components/pose-export'
import PhotoUpload from '@/components/photo-upload'
import SavedImages, { useSavedImages } from '@/components/saved-images'


export default function PoseFinder() {
  const [view, setView] = useState('workspace')
  const [searched, setSearched] = useState(false)
  const [pose, setPose] = useState(0)
  const [rotations, setRotations] = useState(() => presetRotations(0))
  const [selected, setSelected] = useState(null)
  const [query, setQuery] = useState('')
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(null)
  const [results, setResults] = useState([]) //NEW! Holds search matches
  const { saved, isSaved, toggle, remove } = useSavedImages()

  const applyPreset = (index) => {
    setPose(index)
    setRotations(presetRotations(index))
  }

  const editRotations = (update) => {
    setPose(null)
    setRotations(update)
  }

  // Shared by both searches: run one, show the matches, handle loading and errors
  // NEW CODE
  const runSearch = async (search) => {
    setExporting(true)
    setExportError(null)
    try {
      const data = await search()
      setResults(data.matches)
      setSearched(true)
    } catch (err) {
      console.error('search failed', err)
      setExportError("Couldn't reach the server")
    } finally {
      setExporting(false)
    }
  }

  // Search from the mannequin's current pose
  // NEW MODIFIEDD
  const findSimilar = () => runSearch(() => exportPose(rotations))

  // Pose the mannequin from the photo, then search with the photo's joints
  // NEW MODIFIED
  const searchFromPhoto = (joints, detection) => {
    editRotations(rotationsFromPose(joints, detection.visible))
    return runSearch(() => searchByJoints(joints))
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <Move3d size={18} />
          </div>
          <span>REFFINDER</span>
        </div>
        <nav>
          <a className={view === 'workspace' ? 'active' : ''} onClick={() => setView('workspace')}>Workspace</a>
          <a>Library</a>
          <a className={view === 'saved' ? 'active' : ''} onClick={() => setView('saved')}>Saved</a>
        </nav>
      </header>

      {view === 'saved' ? (
        <SavedImages saved={saved} onRemove={remove} />
      ) : (
        <section className="workspace-grid">
          <div className="model-panel">
            <div className="panel-head">
              <div>
                <span className="label">POSE EDITOR</span>
                <h2>Mannequin</h2>
              </div>
              <button className="reset" onClick={() => applyPreset(0)}><RotateCcw size={14} /> Reset</button>
            </div>

            <Viewport
              rotations={rotations}
              onRotationsChange={editRotations}
              selected={selected}
              onSelect={setSelected}
            />
            <JointControls joint={selected} rotations={rotations} onRotationsChange={editRotations} />

            <div className="pose-controls">
              <span>PRESETS</span>
              <button className={pose === 0 ? 'selected' : ''} onClick={() => applyPreset(0)}>Neutral</button>
              <button className={pose === 1 ? 'selected' : ''} onClick={() => applyPreset(1)}>Raised</button>
              <button className={pose === 2 ? 'selected' : ''} onClick={() => applyPreset(2)}>Open</button>
            </div>

            <PhotoUpload onPose={searchFromPhoto} busy={exporting} />
          </div>

          <div className="results-panel">
            <div className="results-head">
              <div>
                <span className="label">MATCHING REFERENCES</span>
                <h2>{searched ? 'Your results' : ''}</h2>
              </div>
              {searched && (
                <span className="result-count">{String(results.length).padStart(2, '0')} MATCHES</span>
              )}
              <button className="search-button" onClick={findSimilar} disabled={exporting}>
                <Search size={17} /> {exporting ? 'Exporting...' : 'Find similar poses'}
              </button>
            </div>

            {exportError && <p className="export-error">{exportError}</p>}

            {!searched ? (
              <div className="empty-state">
                <div className="empty-lines">
                  <i />
                  <i />
                  <i />
                  <i />
                </div>
                <p>Move the limbs into a pose<br />and search for similar images.</p>
              </div>
            ) : (
              <div className="results-grid">
                {results.map((m) => (
                  <article className="result-card" key={m.image}>
                    <div className="result-image">
                      <img src={m.url} alt={m.image} />
                      <span>{m.score}%</span>
                      <button
                        className={isSaved(m.image) ? 'save-button saved' : 'save-button'}
                        onClick={() => toggle(m)}
                        aria-label={isSaved(m.image) ? `Remove ${m.image} from saved` : `Save ${m.image}`}
                      >
                        {isSaved(m.image) ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                      </button>
                    </div>
                    <p>{m.image}</p> {/* (This line and the 2 above) 3 new lines here. Now gets and displays all the images we have stored */}
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>
      )}
    </main>
  )
}