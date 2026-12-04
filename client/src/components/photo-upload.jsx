import { useRef, useState } from 'react'
import { Upload } from 'lucide-react'
import { JOINT_NAMES, PoseError, extractPose, fileToCanvas, jointsForSearch, overlay } from '@/lib/landmarks'
import './photo-upload.css'
const SHOW_JOINTS = new URLSearchParams(window.location.search).has('debug')
// add ?debug to url to see the joints on uploaded photo!

// Pairs of joint indices drawn as bones (order is the same as JOINT_NAMES)
const BONES = [
  [0, 1], [1, 2], [3, 4], [4, 5], [2, 3], // legs and hips
  [6, 7], [7, 8], [9, 10], [10, 11], [8, 9], // arms and shoulders
  [12, 8], [12, 9], [12, 13], [2, 8], [3, 9], // neck, head and torso
]

function drawPreview(target, source, detection) {
  target.width = source.width
  target.height = source.height
  const ctx = target.getContext('2d')
  ctx.drawImage(source, 0, 0)
  if (!SHOW_JOINTS) return

  const points = overlay(detection).map(([x, y]) => [x * source.width, y * source.height])
  const u = Math.max(1, source.width / 240) // line and dot sizes scale with the photo
  ctx.lineWidth = 1.5 * u
  ctx.strokeStyle = 'rgba(255,255,255,0.85)'
  for (const [a, b] of BONES) {
    ctx.beginPath()
    ctx.moveTo(points[a][0], points[a][1])
    ctx.lineTo(points[b][0], points[b][1])
    ctx.stroke()
  }
  points.forEach(([x, y], i) => {
    ctx.beginPath()
    ctx.arc(x, y, 3 * u, 0, 2 * Math.PI)
    ctx.fillStyle = detection.visible[i] ? '#7bd88f' : '#e76f51' // green: seen, red: unsure or estimated
    ctx.fill()
    ctx.lineWidth = u
    ctx.strokeStyle = '#1b1a18'
    ctx.stroke()
  })
}

function warningsFor(detection) {
  const warnings = []
  if (detection.people > 1) warnings.push(`${detection.people} people found. Using the largest.`)
  const unsure = JOINT_NAMES.filter((_, i) => !detection.visible[i]).map((name) => name.replace('_', ' '))
  if (unsure.length) warnings.push(`Not clearly visible: ${unsure.join(', ')}. Matches may be less accurate.`)
  return warnings
}

/**
 * Upload/drop a photo. Pose is found in the browser with MediaPipe, preview with the
 * detected joints is drawn, and onPose(joints, detection) called w/ the 14 [x, y, z] points
 * that POST /pose expects. The photo itself is never sent anywhere.
 */
export default function PhotoUpload({ onPose, busy = false }) {
  const inputRef = useRef(null)
  const previewRef = useRef(null)
  const latest = useRef(0) // lets a newer photo win if two are chosen quickly
  const [status, setStatus] = useState('idle') // idle | working | done | error
  const [error, setError] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [dragging, setDragging] = useState(false)
  const [hasPreview, setHasPreview] = useState(false)

  const working = status === 'working'
  const disabled = busy || working

  const handleFile = async (file) => {
    if (!file || disabled) return
    const id = ++latest.current
    setStatus('working')
    setError(null)
    setWarnings([])
    try {
      const canvas = await fileToCanvas(file)
      const detection = await extractPose(canvas)
      if (id !== latest.current) return
      drawPreview(previewRef.current, canvas, detection)
      setHasPreview(true)
      setWarnings(warningsFor(detection))
      setStatus('done')
      onPose?.(jointsForSearch(detection), detection)
    } catch (err) {
      if (id !== latest.current) return
      setHasPreview(false)
      setStatus('error')
      setError(err instanceof PoseError ? err.message : 'Something went wrong reading that photo.')
      if (!(err instanceof PoseError)) console.error(err)
    }
  }

  return (
    <div className="photo-upload">
      <span className="label">OR START FROM A PHOTO</span>
      <div
        className={`photo-upload-drop${dragging ? ' dragging' : ''}`}
        onDragOver={(e) => { e.preventDefault(); setDragging(true) }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => { e.preventDefault(); setDragging(false); handleFile(e.dataTransfer.files?.[0]) }}
      >
        <input
          ref={inputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          hidden
          data-testid="photo-input"
          onChange={(e) => { handleFile(e.target.files?.[0]); e.target.value = '' }}
        />
        <button type="button" className="photo-upload-button" disabled={disabled} onClick={() => inputRef.current?.click()}>
          <Upload size={16} /> {working ? 'Reading photo…' : 'Upload a photo'}
        </button>
        <p className="photo-upload-hint">
          {working
            ? 'Getting things ready (first photo takes a moment)...'
            : 'or drop a photo here. Your photo never leaves your device.'}
        </p>
      </div>
      <canvas ref={previewRef} className="photo-upload-canvas" hidden={!hasPreview} aria-label="Photo with detected joints" />
      {warnings.map((warning) => <p className="photo-upload-warn" key={warning}>{warning}</p>)}
      {status === 'error' && <p className="photo-upload-error" role="alert">{error}</p>}
    </div>
  )
}
