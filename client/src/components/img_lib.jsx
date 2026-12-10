import { useState, useEffect } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'

const PAGE_SIZE = 20
const API_URL = 'https://ref-finder-server-flax.vercel.app'

export default function ImageLibrary({ onOpen, embedded = false }) {
  const [images, setImages] = useState([])
  const [page, setPage] = useState(0)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  useEffect(() => {
    const controller = new AbortController()

    async function loadImages() {
      setLoading(true)
      setError(null)

      try {
        const offset = page * PAGE_SIZE

        const response = await fetch(
          `${API_URL}/images?kind=regular&limit=${PAGE_SIZE}&offset=${offset}`,
          { signal: controller.signal }
        )

        if (!response.ok) {
          throw new Error('Failed to load images')
        }

        const data = await response.json()
        setImages(data.images)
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

  return (
    <section className={embedded ? 'library-embedded' : 'results-panel'}>
      {/* <div className="results-head">
        <div>
          <span className="label">IMAGE LIBRARY</span>
        </div>

        <span className="result-count">
          PAGE {page + 1}
        </span>
      </div> */}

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
                    <img
                      src={image.url}
                      alt={image.path}
                      loading="lazy"
                      onClick={() => onOpen({ image: image.path, url: image.url })}
                    />
                  </div>
                  <p>{image.path}</p>
                </article>
              ))}
            </div>
          )}

          <div className="library-pagination">
            <button
              className="pagination-btn"
              onClick={() => setPage((p) => Math.max(0, p - 1))}
              disabled={page === 0}
            >
              <ChevronLeft size={16} />
              Previous
            </button>

            <span className="pagination-page">
              Page <strong>{page + 1}</strong>
            </span>

            <button
              className="pagination-btn"
              onClick={() => setPage((p) => p + 1)}
              disabled={images.length < PAGE_SIZE}
            >
              Next
              <ChevronRight size={16} />
            </button>
          </div>
        </>
      )}
    </section>
  )
  
}

