import { useEffect, useRef, useState } from 'react'
import { Search, RotateCcw, Diamond, Bookmark, BookmarkCheck, HelpCircle, Moon, Sun, PersonStanding, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Undo2, Redo2 } from 'lucide-react'
import Viewport, { JointControls, presetRotations } from '@/components/viewport'
import { exportPose } from '@/components/pose-export'
import SavedImages, { useSavedImages } from '@/components/saved-images'
import ImageLibrary from '@/components/image-library'
import UploadPage from '@/components/upload-page'
import ImageViewer from '@/components/image-viewer'
import { useTheme } from '@/lib/use-theme'

const PRESETS = ['Neutral', 'Raised', 'Open', 'Running', 'Sitting (chair)', 'Sitting (ground)', 'Inversed', 'Split']
const PAGE_SIZE = 24
const EDIT_GAP_MS = 500
const HISTORY_LIMIT = 50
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
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(0)
  const [pageInput, setPageInput] = useState('1')
  const [loadingPage, setLoadingPage] = useState(false)
  const [searchedRotations, setSearchedRotations] = useState(null)
  const latestRequest = useRef(0)
  const [viewing, setViewing] = useState(null)
  const [libraryTotal, setLibraryTotal] = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const { theme, toggle: toggleTheme } = useTheme()
  const { saved, isSaved, toggle, remove } = useSavedImages()

  // Undo history of { pose, rotations }. Edits closer together than EDIT_GAP_MS (a joint drag,
  // a slider being moved) share one undo step.
  const [past, setPast] = useState([])
  const [future, setFuture] = useState([])
  const lastEdit = useRef(0)

  const remember = (grouped) => {
    const now = Date.now()
    if (!grouped || now - lastEdit.current > EDIT_GAP_MS) {
      setPast((prev) => [...prev.slice(-(HISTORY_LIMIT - 1)), { pose, rotations }])
      setFuture([])
    }
    lastEdit.current = grouped ? now : 0
  }

  const restore = (from, setFrom, setTo) => {
    if (from.length === 0) return
    const snapshot = from[from.length - 1]
    setFrom(from.slice(0, -1))
    setTo((prev) => [...prev, { pose, rotations }])
    setPose(snapshot.pose)
    setRotations(snapshot.rotations)
    lastEdit.current = 0
  }

  const undo = () => restore(past, setPast, setFuture)
  const redo = () => restore(future, setFuture, setPast)

  const applyPreset = (index) => {
    remember(false)
    setPose(index)
    setRotations(presetRotations(index))
  }

  const editRotations = (update) => {
    remember(true)
    setPose(null)
    setRotations(update)
  }

  const resetJoint = () => {
    if (!selected) return
    remember(false)
    setPose(null)
    setRotations((prev) => ({ ...prev, [selected]: ZERO }))
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  const findSimilar = async () => {
    const request = ++latestRequest.current
    setExporting(true)
    setLoadingPage(false)
    setExportError(null)
    try {
      // await exportPose(rotations)
      const data = await exportPose(rotations, 0, PAGE_SIZE) //New
      if (request !== latestRequest.current) return
      setResults(data.matches) //New 
      // Together, they send the current 3D/2D pose data to backend & store the returned matching images in React state so UI can render them.
      setTotal(data.total ?? data.matches.length)
      setSearchedRotations(rotations)
      setPage(0)
      setPageInput('1')
      setSearched(true)
    } catch {
      setExportError("Couldn't reach the server")
    } finally {
      setExporting(false)
    }
  }

  // pages through the last search, even if the mannequin has moved since
  const goToPage = async (target) => {
    const next = Math.min(Math.max(target, 0), totalPages - 1)
    setPageInput(String(next + 1))
    if (next === page) return
    const request = ++latestRequest.current
    setLoadingPage(true)
    setExportError(null)
    try {
      const data = await exportPose(searchedRotations, next * PAGE_SIZE, PAGE_SIZE)
      if (request !== latestRequest.current) return
      setResults(data.matches)
      setTotal((prev) => data.total ?? prev)
      setPage(next)
    } catch {
      if (request === latestRequest.current) {
        setExportError("Couldn't reach the server")
        setPageInput(String(page + 1))
      }
    } finally {
      if (request === latestRequest.current) setLoadingPage(false)
    }
  }

  const goToTypedPage = (value) => {
    const n = parseInt(value, 10)
    if (Number.isNaN(n)) setPageInput(String(page + 1))
    else goToPage(n - 1)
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
                onClick={undo}
                disabled={past.length === 0}
                aria-label="Undo"
                title="Undo"
              >
                <Undo2 size={16} />
              </button>
              <button
                className="icon-button small"
                onClick={redo}
                disabled={future.length === 0}
                aria-label="Redo"
                title="Redo"
              >
                <Redo2 size={16} />
              </button>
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
                {libraryTotal ? `${libraryTotal.toLocaleString()} poses` : ''}
              </span>
            </div>

            {!searched ? (
              <ImageLibrary embedded onOpen={setViewing} onTotalChange={setLibraryTotal} />
            ) : (
              <>
              <div className="results-grid">
                {results.map((m) => (
                  <article className="result-card" key={m.image}>
                    <div className="result-image">
                      <img src={m.url} alt={m.image} loading="lazy" onClick={() => setViewing(m)} />
                      <span>{m.score}%</span>
                      <button
                        className={isSaved(m.image) ? 'save-button saved' : 'save-button'}
                        onClick={() => toggle(m)}
                        aria-label={isSaved(m.image) ? `Remove ${m.image} from saved` : `Save ${m.image}`}
                      >
                        {isSaved(m.image) ? <BookmarkCheck size={14} /> : <Bookmark size={14} />}
                      </button>
                    </div>
                  </article>
                ))}
              </div>
              {totalPages > 1 && (
                <div className="library-pagination">
                  <button
                    className="pagination-btn"
                    onClick={() => goToPage(0)}
                    disabled={page === 0 || loadingPage}
                    aria-label="First page"
                  >
                    <ChevronsLeft size={16} />
                  </button>

                  <button
                    className="pagination-btn"
                    onClick={() => goToPage(page - 1)}
                    disabled={page === 0 || loadingPage}
                  >
                    <ChevronLeft size={16} />
                    Previous
                  </button>

                  <span className="pagination-page">
                    Page{' '}
                    <input
                      type="number"
                      min="1"
                      max={totalPages}
                      value={pageInput}
                      aria-label="Page number"
                      className="pagination-input"
                      onChange={(e) => setPageInput(e.target.value)}
                      onBlur={(e) => goToTypedPage(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.currentTarget.blur()
                      }}
                    />{' '}
                    of {totalPages}
                  </span>

                  <button
                    className="pagination-btn"
                    onClick={() => goToPage(page + 1)}
                    disabled={page >= totalPages - 1 || loadingPage}
                  >
                    Next
                    <ChevronRight size={16} />
                  </button>

                  <button
                    className="pagination-btn"
                    onClick={() => goToPage(totalPages - 1)}
                    disabled={page >= totalPages - 1 || loadingPage}
                    aria-label="Last page"
                  >
                    <ChevronsRight size={16} />
                  </button>
                </div>
              )}
              </>
            )}
          </div>
        </section>
      )}

      {helpOpen && <HelpModal onClose={() => setHelpOpen(false)} />}
      <ImageViewer image={viewing} onClose={() => setViewing(null)} />
    </main>
  )
}
