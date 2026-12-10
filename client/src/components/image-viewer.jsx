import { useState, useEffect } from 'react'
import { X } from 'lucide-react'

export default function ImageViewer({ image, onClose }) {
  const [size, setSize] = useState(null)

  useEffect(() => {
    if (!image) return
    const onKeyDown = (e) => { if (e.key === 'Escape') onClose() }
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    window.addEventListener('keydown', onKeyDown)
    return () => {
      document.body.style.overflow = previousOverflow
      window.removeEventListener('keydown', onKeyDown)
    }
  }, [image, onClose])

  if (!image) return null

  return (
    <div className="viewer-backdrop" role="dialog" aria-modal="true" aria-label={image.image} onClick={onClose}>
      <button className="viewer-close" onClick={onClose} aria-label="Close image">
        <X size={18} />
      </button>
      <figure className="viewer-content" onClick={(e) => e.stopPropagation()}>
        <img
          className="viewer-image"
          src={image.url}
          alt={image.image}
          onLoad={(e) => setSize({ url: image.url, width: e.target.naturalWidth, height: e.target.naturalHeight })}
        />
        <figcaption className="viewer-caption">
          {image.image}
          {size?.url === image.url && <span>{size.width} x {size.height} px</span>}
        </figcaption>
      </figure>
    </div>
  )
}
