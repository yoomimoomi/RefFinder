import { useState, useEffect, useRef } from 'react'

import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react'

const PAGE_SIZE = 20

const API_URL = import.meta.env.VITE_API_URL ?? 'https://ref-finder-server-flax.vercel.app'

/**
 * Browse the whole library: the dataset images first, then the approved uploads.
 * `embedded` drops the heading and image captions, for when the panel around it already has one.
 * `onTotalChange` reports how many images the library holds, for a count shown elsewhere.
 */
export default function ImageLibrary({ onOpen, embedded = false, onTotalChange }) {
  const [images, setImages] = useState([])
  const [page, setPage] = useState(0)
  const [total, setTotal] = useState(0)
  const [pageInput, setPageInput] = useState('1')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  // held in a ref so an inline callback does not restart the fetch
  const reportTotal = useRef(onTotalChange)

  useEffect(() => {
    reportTotal.current = onTotalChange
  }, [onTotalChange])

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))

  // keep the page box in step with the page (Next, Last, ...)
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

        // kind=all is the dataset images followed by the uploads
        const response = await fetch(
          `${API_URL}/images?kind=all&limit=${PAGE_SIZE}&offset=${offset}`,
          { signal: controller.signal }
        )

        if (!response.ok) {
          throw new Error('Failed to load images')
        }

        const data = await response.json()
        const count = data.total ?? 0
        setImages(data.images)
        setTotal(count)
        reportTotal.current?.(count)

        // if this page no longer exists, move to the last one
        const last = Math.max(0, Math.ceil(count / PAGE_SIZE) - 1)
        if (data.images.length === 0 && page > 0 && last !== page) {
          setPage(last)
        }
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
  }, [page])

  // go to a typed page number, kept between the first and last page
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
    <section className={embedded ? 'library-embedded' : 'results-panel'}>
      {!embedded && (
        <div className="results-head">
          <div>
            <span className="label">Browse reference images</span>
          </div>

          <span className="result-count">
            PAGE {page + 1} / {totalPages}
          </span>
        </div>
      )}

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
                    {/* uploaded photos get a plain name instead of the long random file name */}
                    <img
                      src={image.url}
                      alt={image.source === 'uploaded' ? 'Uploaded photo' : image.path}
                      loading="lazy"
                      onClick={() =>
                        onOpen({ image: image.path, url: image.url, joints: image.joints })
                      }
                    />
                  </div>
                  {!embedded && (
                    <p>{image.source === 'uploaded' ? 'Uploaded photo' : image.path}</p>
                  )}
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
