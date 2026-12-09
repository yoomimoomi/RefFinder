// CHANGED (uploads): useRef added, plus the first-page / last-page icons
import { useState, useEffect, useRef } from 'react'

// CHANGED (uploads): ChevronUp and ChevronDown added, for the minimizable "Uploaded photos" section
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, ChevronUp, ChevronDown } from 'lucide-react'

// NEW (uploads): the upload box that sits at the top of the library
import PhotoUpload from './photo-upload'

// NEW (uploads): styles for the "Uploaded photos" section
import './uploaded-section.css'

const PAGE_SIZE = 20

// CHANGED (uploads): was a fixed address. Now VITE_API_URL (in .env.local) can point it at a local server.
const API_URL = import.meta.env.VITE_API_URL ?? 'https://ref-finder-server-flax.vercel.app'

// NEW (uploads) V  a section you can minimize that lists the newest uploaded photos. It is a quick way
// to see that your photo went in. The full library below still has them too, at the end.
const UPLOADED_SHOWN = 8

// "Added Dec 6", or a plain "Uploaded photo" if the date is missing
function addedOn(createdAt) {
  const date = createdAt ? new Date(createdAt) : null
  if (!date || Number.isNaN(date.getTime())) return 'Uploaded photo'
  return `Added ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

function UploadedPhotos({ reload, onOpen, onGoToLast }) {
  const [open, setOpen] = useState(true)
  const [photos, setPhotos] = useState([])
  const [count, setCount] = useState(0)
  const [error, setError] = useState(false)

  useEffect(() => {
    const controller = new AbortController()
    if (reload > 0) setOpen(true) // right after an upload, open it so the new photo is seen

    async function load() {
      try {
        const response = await fetch(
          `${API_URL}/images?kind=uploaded&limit=${UPLOADED_SHOWN}`,
          { signal: controller.signal }
        )
        if (!response.ok) throw new Error('Failed to load uploads')
        const data = await response.json()
        setPhotos(data.images)
        setCount(data.total ?? data.images.length)
        setError(false)
      } catch (err) {
        if (err.name !== 'AbortError') setError(true)
      }
    }

    load()
    return () => controller.abort()
  }, [reload])

  return (
    <div className="uploaded-section">
      <button
        type="button"
        className="uploaded-toggle"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
      >
        <span className="uploaded-title">
          <span className="label">UPLOADED PHOTOS</span>
          <span className="result-count">{count}</span>
        </span>
        {open ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
      </button>

      {open && (
        <div className="uploaded-body">
          {error && <p className="export-error">Could not load the uploaded photos.</p>}

          {!error && photos.length === 0 && (
            <p className="uploaded-empty">No photos have been uploaded yet.</p>
          )}

          {photos.length > 0 && (
            <div className="results-grid library-grid">
              {photos.map((photo) => (
                <article className="result-card" key={photo.path}>
                  <div className="result-image">
                    <img
                      src={photo.url}
                      alt="Uploaded photo"
                      loading="lazy"
                      onClick={() => onOpen({ image: photo.path, url: photo.url, joints: photo.joints })}
                    />
                  </div>
                  <p>{addedOn(photo.created_at)}</p>
                </article>
              ))}
            </div>
          )}

          {count > photos.length && (
            <div className="uploaded-more">
              <span>Showing the newest {photos.length} of {count}.</span>
              <button type="button" className="uploaded-more-btn" onClick={onGoToLast}>
                See them in the library
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
// NEW (uploads) ^

export default function ImageLibrary({ onOpen }) {
  const [images, setImages] = useState([])
  const [page, setPage] = useState(0)
  // NEW (uploads) V  how many images there are in total, and the typed page number
  const [total, setTotal] = useState(0)
  const [pageInput, setPageInput] = useState('1')
  const [reload, setReload] = useState(0) // bump to refetch after an upload
  // NEW (uploads) ^
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const jumpToLast = useRef(false) // NEW (uploads): set after an upload: the new photo is on the last page

  // NEW (uploads): the page count comes from the server's total (it was unknown before)
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // NEW (uploads): keep the page box in step with the page (Next, Last, an upload, ...)
  useEffect(() => {
    setPageInput(String(page + 1))
  }, [page])

  useEffect(() => {
    const controller = new AbortController()

    async function loadImages() {
      setLoading(true)
      setError(null)

      try {
        const offset = page * PAGE_SIZE

        // CHANGED (uploads): kind=all is the dataset images followed by the uploads (was kind=regular)
        const response = await fetch(
          `${API_URL}/images?kind=all&limit=${PAGE_SIZE}&offset=${offset}`,
          { signal: controller.signal }
        )

        if (!response.ok) {
          throw new Error('Failed to load images')
        }

        const data = await response.json()
        // NEW (uploads): remember the total number of images
        const count = data.total ?? 0
        setImages(data.images)
        setTotal(count)

        // NEW (uploads) V  after an upload, or if this page no longer exists, move to the last page
        const last = Math.max(0, Math.ceil(count / PAGE_SIZE) - 1)
        if ((jumpToLast.current || (data.images.length === 0 && page > 0)) && last !== page) {
          setPage(last)
        }
        jumpToLast.current = false
        // NEW (uploads) ^
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError('Could not load images from the server.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    loadImages()

    return () => controller.abort()
    // CHANGED (uploads): also reloads when `reload` changes (was just [page])
  }, [page, reload])

  // NEW (uploads) V  go to a typed page number, kept between the first and last page
  function goToPage(value) {
    const n = parseInt(value, 10)
    if (Number.isNaN(n)) {
      setPageInput(String(page + 1))
      return
    }
    const target = Math.min(Math.max(n, 1), totalPages) - 1
    setPage(target)
    setPageInput(String(target + 1))
  }
  // NEW (uploads) ^

  return (
    <section className="results-panel">
      <div className="results-head">
        <div>
          <span className="label">IMAGE LIBRARY</span>
          <h2>Browse reference images</h2>
        </div>

        {/* CHANGED (uploads): shows "PAGE 2 / 101" (was just "PAGE 2") */}
        <span className="result-count">
          PAGE {page + 1} / {totalPages}
        </span>
      </div>

      {/* NEW (uploads): add a photo to the library; afterwards the list reloads and jumps to the last page */}
      <PhotoUpload
        onUploaded={() => {
          jumpToLast.current = true
          setReload((r) => r + 1)
        }}
      />

      {/* NEW (uploads): the minimizable "Uploaded photos" section. It reloads after every upload, and its
          button jumps to the last page of the library, where the uploads are. */}
      <UploadedPhotos reload={reload} onOpen={onOpen} onGoToLast={() => setPage(totalPages - 1)} />

      {loading && <p>Loading images...</p>}

      {error && <p className="export-error">{error}</p>}

      {!loading && !error && (
        <>
          {images.length === 0 ? (
            <div className="empty-state">
              <p>No images found.</p>
            </div>
          ) : (
            <div className="results-grid library-grid">
              {images.map((image) => (
                <article className="result-card" key={image.path}>
                  <div className="result-image">
                    {/* CHANGED (uploads): uploaded photos get a plain name instead of the long random file name */}
                    <img
                      src={image.url}
                      alt={image.source === 'uploaded' ? 'Uploaded photo' : image.path}
                      loading="lazy"
                      onClick={() =>
                        // CHANGED (uploads): also passes the joints (only uploads have them here)
                        onOpen({ image: image.path, url: image.url, joints: image.joints })
                      }
                    />
                  </div>
                  <p>{image.source === 'uploaded' ? 'Uploaded photo' : image.path}</p>
                </article>
              ))}
            </div>
          )}

          {/* CHANGED (uploads): first / last buttons and a page number you can type into
              (it was just Previous, "Page N" and Next) */}
          <div className="library-pagination">
            {/* NEW (uploads): jump to the first page */}
            <button
              className="pagination-btn"
              onClick={() => setPage(0)}
              disabled={page === 0}
              aria-label="First page"
            >
              <ChevronsLeft size={16} />
            </button>

            <button
              className="pagination-btn"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
            >
              <ChevronLeft size={16} />
              Previous
            </button>

            {/* CHANGED (uploads): the page number is now a box you can type into, with "of N" */}
            <span className="pagination-page">
              Page{' '}
              <input
                type="number"
                min="1"
                max={totalPages}
                value={pageInput}
                aria-label="Page number"
                onChange={(e) => setPageInput(e.target.value)}
                onBlur={(e) => goToPage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
                style={{
                  width: '4.5em',
                  textAlign: 'center',
                  padding: '4px 6px',
                  border: '1px solid var(--line)',
                  background: 'transparent',
                  color: 'var(--ink)',
                  font: 'inherit',
                }}
              />{' '}
              of {totalPages}
            </span>

            {/* CHANGED (uploads): Next stops at the last page (it used to stop when a page came back short) */}
            <button
              className="pagination-btn"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
            >
              Next
              <ChevronRight size={16} />
            </button>

            {/* NEW (uploads): jump to the last page, where the uploads are */}
            <button
              className="pagination-btn"
              onClick={() => setPage(totalPages - 1)}
              disabled={page >= totalPages - 1}
              aria-label="Last page"
            >
              <ChevronsRight size={16} />
            </button>
          </div>
        </>
      )}
    </section>
  )
}