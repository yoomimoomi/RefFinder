import { useState, useEffect } from 'react'
import { Download, X } from 'lucide-react'

// "im0001.jpg" for a dataset image, a uuid for an upload: both get the same prefix on disk
function fileName(path) {
  const name = path?.split(/[\\/]/).pop()
  return name ? `reffinder-${name}` : 'reffinder-image.jpg'
}

export default function ImageViewer({ image, onClose }) {
  const [size, setSize] = useState(null)
  const [downloading, setDownloading] = useState(false)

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

  // the images are on another origin, where the download attribute is ignored,
  // so the file is fetched first and saved from a blob
  const download = async () => {
    if (downloading) return
    setDownloading(true)
    try {
      const response = await fetch(image.url)
      if (!response.ok) throw new Error('Failed to download image')
      const url = URL.createObjectURL(await response.blob())
      const link = document.createElement('a')
      link.href = url
      link.download = fileName(image.image)
      link.click()
      setTimeout(() => URL.revokeObjectURL(url), 1000) // some browsers cancel if it goes too early
    } catch {
      window.open(image.url, '_blank', 'noopener') // they can still save it by hand
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div className="viewer-backdrop" role="dialog" aria-modal="true" aria-label={image.image} onClick={onClose}>
      <button
        className="viewer-download"
        onClick={(e) => { e.stopPropagation(); download() }}
        disabled={downloading}
        aria-label={downloading ? 'Downloading image' : 'Download image'}
      >
        <Download size={18} />
      </button>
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
