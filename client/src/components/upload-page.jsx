import { useState, useEffect } from 'react'

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'

import PhotoUpload from './photo-upload'

const PAGE_SIZE = 20

const API_URL = import.meta.env.VITE_API_URL ?? 'https://ref-finder-server-flax.vercel.app'

// "Added Dec 6", or a plain "Uploaded photo" if the date is missing
function addedOn(createdAt) {
  const date = createdAt ? new Date(createdAt) : null
  if (!date || Number.isNaN(date.getTime())) return 'Uploaded photo'
  return `Added ${date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}`
}

/** Add a photo to the library, and browse the photos that have been added, newest first. */
export default function UploadPage({ onOpen }) {
  const [photos, setPhotos] = useState([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [pageInput, setPageInput] = useState('1')
  const [reload, setReload] = useState(0) // bump to refetch after an upload
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  useEffect(() => {
    setPageInput(String(page + 1))
  }, [page])

  useEffect(() => {
    const controller = new AbortController()

    async function loadPhotos() {
      setLoading(true)
      setError(null)

      try {
        const offset = page * PAGE_SIZE

        const response = await fetch(
          `${API_URL}/images?kind=uploaded&limit=${PAGE_SIZE}&offset=${offset}`,
          { signal: controller.signal }
        )

        if (!response.ok) {
          throw new Error('Failed to load uploads')
        }

        const data = await response.json()
        const count = data.total ?? data.images.length
        setPhotos(data.images)
        setTotal(count)

        const last = Math.max(0, Math.ceil(count / PAGE_SIZE) - 1)
        if (data.images.length === 0 && page > 0 && last !== page) {
          setPage(last)
        }
      } catch (err) {
        if (err.name !== 'AbortError') {
          setError('Could not load the uploaded photos.')
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false)
        }
      }
    }

    loadPhotos()

    return () => controller.abort()
  }, [page, reload])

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

  return (
    <section className="results-panel">
      <div className="results-head">
        <div>
          <span className="label">UPLOADS</span>
          <h2>Add your own photos</h2>
        </div>

        <span className="result-count">
          {total} PHOTO{total === 1 ? '' : 'S'}
        </span>
      </div>

      {/* the newest photo sorts first, so an upload sends the list back to page 1 */}
      <PhotoUpload
        onUploaded={() => {
          setPage(0)
          setReload((r) => r + 1)
        }}
      />

      {loading && <p>Loading photos...</p>}

      {error && <p className="export-error">{error}</p>}

      {!loading && !error && (
        <>
          {photos.length === 0 ? (
            <div className="empty-state">
              <p>No photos have been uploaded yet.</p>
            </div>
          ) : (
            <div className="results-grid library-grid">
              {photos.map((photo) => (
                <article className="result-card" key={photo.path}>
                  <div className="result-image">
                    <img
                      src={photo.url}
                      alt="Uploaded photo"
                      loading="lazy"
                      onClick={() =>
                        onOpen({ image: photo.path, url: photo.url, joints: photo.joints })
                      }
                    />
                  </div>
                  <p>{addedOn(photo.created_at)}</p>
                </article>
              ))}
            </div>
          )}

          <div className="library-pagination">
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
                onBlur={(e) => goToPage(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur()
                }}
              />{' '}
              of {totalPages}
            </span>

            <button
              className="pagination-btn"
              onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
              disabled={page >= totalPages - 1}
            >
              Next
              <ChevronRight size={16} />
            </button>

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
