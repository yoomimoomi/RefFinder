import { useEffect, useState } from 'react'
import { Search, RotateCcw, Diamond, Bookmark, BookmarkCheck, HelpCircle, Moon, Sun, PersonStanding, X } from 'lucide-react'
import Viewport, { JointControls, presetRotations } from '@/components/viewport'
import { exportPose } from '@/components/pose-export'
import SavedImages, { useSavedImages } from '@/components/saved-images'
import ImageLibrary from '@/components/image-library'
import UploadPage from '@/components/upload-page'
import ImageViewer from '@/components/image-viewer'
import { useTheme } from '@/lib/use-theme'

const PRESETS = ['Neutral', 'Raised', 'Open']
const ZERO = [0, 0, 0]

function HelpModal({ onClose }) {
  useEffect(() => {
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return (
    <div className="help-backdrop" role="dialog" aria-modal="true" aria-label="How the pose editor works" onClick={onClose}>
      <div className="help-modal" onClick={(e) => e.stopPropagation()}>
        <div className="help-modal-head">
          <h2>Posing the mannequin</h2>
          <button className="icon-button small" onClick={onClose} aria-label="Close help"><X size={16} /></button>
        </div>
        <ul>
          <li><b>Drag a joint</b> to bend the limb it belongs to.</li>
          <li><b>Drag the background</b> to orbit around the mannequin.</li>
          <li><b>Click a joint</b> to open its X, Y and Z sliders, or type an exact angle in the boxes.</li>
          <li><b>Presets</b> give you a pose to start from; the diamond clears the selected joint and the arrow clears them all.</li>
          <li><b>Search</b> finds real photos whose pose is closest to yours.</li>
        </ul>
      </div>
    </div>
  )
}

export default function PoseFinder() {
  const [view, setView] = useState('workspace')
  const [searched, setSearched] = useState(false)
  const [pose, setPose] = useState(0)
  const [rotations, setRotations] = useState(() => presetRotations(0))
  const [selected, setSelected] = useState(null)
  const [exporting, setExporting] = useState(false)
  const [exportError, setExportError] = useState(null)
  const [results, setResults] = useState([]) //NEW! Holds search matches
  const [viewing, setViewing] = useState(null)
  const [libraryTotal, setLibraryTotal] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const { theme, toggle: toggleTheme } = useTheme()
  const { saved, isSaved, toggle, remove } = useSavedImages()

  const applyPreset = (index) => {
    setPose(index)
    setRotations(presetRotations(index))
  }

  const editRotations = (update) => {
    setPose(null)
    setRotations(update)
  }

  const resetJoint = () => {
    if (!selected) return
    editRotations((prev) => ({ ...prev, [selected]: ZERO }))
  }

  const findSimilar = async () => {
    setExporting(true)
    setExportError(null)
    try {
      // await exportPose(rotations)
      const data = await exportPose(rotations) //New
      setResults(data.matches) //New 
      // Together, they send the current 3D/2D pose data to backend & store the returned matching images in React state so UI can render them.
      setSearched(true)
    } catch {
      setExportError("Couldn't reach the server")
    } finally {
      setExporting(false)
    }
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <div className="brand">
          <div className="brand-mark">
            <PersonStanding size={26} />
          </div>
          <span>RefFinder</span>
        </div>
        <nav>
          <a
            className={view === 'workspace' ? 'active' : ''}
            onClick={() => setView('workspace')}
          >
            Workspace
          </a>
          <a
            className={view === 'library' ? 'active' : ''}
            onClick={() => setView('library')}>
            Upload
          </a>

          <a
            className={view === 'saved' ? 'active' : ''}
            onClick={() => setView('saved')}>
            Saved
          </a>
        </nav>
        <div className="topbar-actions">
          <button
            className="icon-button"
            onClick={toggleTheme}
            aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the night theme'}
          >
            {theme === 'dark' ? <Sun size={18} /> : <Moon size={18} />}
          </button>
        </div>
      </header>

      {view === 'saved' ? (
        <SavedImages saved={saved} onRemove={remove} onOpen={setViewing} />
      ) : view === 'library' ? (
        <UploadPage onOpen={setViewing} />
      ) : (
        <section className="workspace-grid">
          <div className="model-panel">
            <div className="panel-head">
              <h2>Pose Editor</h2>
              <button className="icon-button small" onClick={() => setHelpOpen(true)} aria-label="How the pose editor works">
                <HelpCircle size={18} />
              </button>
            </div>

            <Viewport
              rotations={rotations}
              onRotationsChange={editRotations}
              selected={selected}
              onSelect={setSelected}
            />

            <div className="control-row">
              <select
                className="select-pill"
                value={pose ?? 'custom'}
                onChange={(e) => applyPreset(Number(e.target.value))}
                aria-label="Preset pose"
              >
                {pose === null && <option value="custom" disabled>Custom pose</option>}
                {PRESETS.map((name, index) => <option key={name} value={index}>{name}</option>)}
              </select>
              <button
                className="icon-button small"
                onClick={resetJoint}
                disabled={!selected}
                aria-label="Reset the selected joint"
                title="Reset the selected joint"
              >
                <Diamond size={16} />
              </button>
              <button
                className="icon-button small"
                onClick={() => applyPreset(0)}
                aria-label="Reset every joint"
                title="Reset every joint"
              >
                <RotateCcw size={16} />
              </button>
            </div>

            <JointControls joint={selected} rotations={rotations} onRotationsChange={editRotations} />

            <button className="search-button panel-search" onClick={findSimilar} disabled={exporting}>
              <Search size={17} /> {exporting ? 'Searching...' : 'Search'}
            </button>

            {exportError && <p className="export-error panel-search">{exportError}</p>}
          </div>

          <div className="results-panel">
            <div className="results-head">
              <span className="result-count">
                {searched
                  ? `${String(results.length).padStart(2, '0')} matches`
                  : libraryTotal
                    ? `${libraryTotal.toLocaleString()} poses`
                    : ''}
              </span>
            </div>

            {!searched ? (
              <ImageLibrary embedded onOpen={setViewing} onTotalChange={setLibraryTotal} />
            ) : (
              <div className="results-grid">
                {results.map((m) => (
                  <article className="result-card" key={m.image}>
                    <div className="result-image">
                      <img src={m.url} alt={m.image} onClick={() => setViewing(m)} />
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

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
    </main>
  )
}
