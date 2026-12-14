// What is NEW or CHANGED here compared with the old PhotoUpload (search for "(uploads)"):
//   it used to find the pose and hand it to the search. Now the photo and its joints are uploaded to the library.
// CHANGED (uploads): useEffect added (it asks the server whether a group key is needed)
import { useEffect, useRef, useState } from 'react'
import { Upload } from 'lucide-react'
// CHANGED (uploads): jointsForSearch is no longer imported, because this component does not run the search
import { JOINT_NAMES, PoseError, extractPose, fileToCanvas, overlay } from '@/lib/landmarks'
import './photo-upload.css'

// NEW (uploads): where the server is, and the size and quality of the photo that is sent
const API_URL = import.meta.env.VITE_API_URL ?? 'https://ref-finder-server-flax.vercel.app'
const MAX_DIM = 1600
const JPEG_QUALITY = 0.9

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

// NEW (uploads): the server accepts JPEGs up to 1600 px. Joints are fractions of the photo, so shrinking keeps them valid.
// The photo is always redrawn on a white background, so a PNG or WebP with transparency
// does not turn black when it is saved as a JPEG.
function shrink(source) {
  const scale = Math.min(1, MAX_DIM / Math.max(source.width, source.height))
  const out = document.createElement('canvas')
  out.width = Math.round(source.width * scale)
  out.height = Math.round(source.height * scale)
  const ctx = out.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, out.width, out.height)
  ctx.drawImage(source, 0, 0, out.width, out.height)
  return out
}

// NEW (uploads): what POST /uploads expects: a base64 JPEG, and 14 joints in pixels with y pointing UP.
// detection.joints is already in that form (and detection.depth has a z per joint, larger = closer
// to the camera), so they are only scaled to the size of the photo that is actually sent.
function buildUpload(canvas, detection) {
  const out = shrink(canvas)
  const sx = out.width / detection.width
  const sy = out.height / detection.height
  const joints = detection.joints.map(([x, y], i) => {
    const point = [x * sx, y * sy]
    return detection.depth ? [...point, detection.depth[i] * sx] : point
  })
  const visible = joints.map((_, i) => Boolean(detection.visible[i]))
  const image = out.toDataURL('image/jpeg', JPEG_QUALITY).split(',')[1]
  return { image, joints, visible }
}

// CHANGED (uploads): this used to find the pose and call onPose(...), and the photo never left the device.
// Now it keeps the photo, and 'Add to library' uploads it with its joints. The props are now onUploaded
// (it was onPose and busy).
/**
 * Pick or drop a photo. The pose is found in the browser with MediaPipe and previewed. When the
 * person presses "Add to library", the photo and its 14 joints are sent to POST /uploads and
 * onUploaded() is called. Photos added this way are shown publicly in the library.
 */
export default function PhotoUpload({ onUploaded }) {
  const inputRef = useRef(null)
  const previewRef = useRef(null)
  // NEW (uploads): the photo and pose wait here until 'Add to library' is pressed
  const pending = useRef(null) // { canvas, detection } of the photo waiting to be added
  const latest = useRef(0) // lets a newer photo win if two are chosen quickly
  const [status, setStatus] = useState('idle') // idle | working | ready | uploading | done | error
  const [error, setError] = useState(null)
  const [warnings, setWarnings] = useState([])
  const [dragging, setDragging] = useState(false)
  const [hasPreview, setHasPreview] = useState(false)

  // NEW (uploads): null = not known yet. Until the server answers, assume a group key is needed.
  const [requiresKey, setRequiresKey] = useState(null)
  const [uploadKey, setUploadKey] = useState('')
  const needsKey = requiresKey !== false

  // NEW (uploads): ask the server whether a group key is needed (the key box only shows when it is)
  useEffect(() => {
    fetch(`${API_URL}/uploads/config`)
      .then((r) => (r.ok ? r.json() : null))
      .then((config) => setRequiresKey(config ? Boolean(config.requires_key) : null))
      .catch(() => {})
  }, [])

  const working = status === 'working'
  const uploading = status === 'uploading'
  const disabled = working || uploading

  // CHANGED (uploads): this now only finds the pose and shows the preview. It used to also call onPose(...).
  // The upload itself happens in addToLibrary below.
  const handleFile = async (file) => {
    if (!file || disabled) return
    const id = ++latest.current
    pending.current = null
    setStatus('working')
    setError(null)
    setWarnings([])
    try {
      const canvas = await fileToCanvas(file)
      const detection = await extractPose(canvas)
      if (id !== latest.current) return
      drawPreview(previewRef.current, canvas, detection)
      // NEW (uploads): keep the photo and its pose until the person presses 'Add to library'
      pending.current = { canvas, detection }
      setHasPreview(true)
      setWarnings(warningsFor(detection))
      // CHANGED (uploads): the status is now 'ready' (it was 'done', followed by onPose?.(...))
      setStatus('ready')
    } catch (err) {
      if (id !== latest.current) return
      setHasPreview(false)
      setStatus('error')
      setError(err instanceof PoseError ? err.message : 'Something went wrong reading that photo.')
      if (!(err instanceof PoseError)) console.error(err)
    }
  }

  // NEW (uploads): sends the photo and its joints to POST /uploads, with the group key when one is required
  const addToLibrary = async () => {
    if (!pending.current || uploading) return
    if (needsKey && !uploadKey.trim()) {
      setError('Enter the group upload key first.')
      return
    }

    setStatus('uploading')
    setError(null)
    try {
      const { canvas, detection } = pending.current
      const headers = { 'Content-Type': 'application/json' }
      if (needsKey) headers['X-Upload-Key'] = uploadKey.trim()

      const response = await fetch(`${API_URL}/uploads`, {
        method: 'POST',
        headers,
        body: JSON.stringify(buildUpload(canvas, detection)),
      })

      if (!response.ok) {
        const body = await response.json().catch(() => ({}))
        throw new Error(typeof body.detail === 'string' ? body.detail : 'Upload failed.')
      }

      pending.current = null
      setHasPreview(false)
      setWarnings([])
      setStatus('done')
      onUploaded?.()
    } catch (err) {
      setStatus('ready') // the photo is still there, so they can try again
      setError(err.message || 'Upload failed.')
    }
  }

  return (
    <div className="photo-upload">
      {/* CHANGED (uploads): the title and the button text changed (it was "OR START FROM A PHOTO" and "Upload a photo") */}
      <span className="label">ADD A PHOTO TO THE LIBRARY</span>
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
          <Upload size={16} /> {working ? 'Reading photo…' : 'Choose a photo'}
        </button>
        {/* CHANGED (uploads): the old hint said the photo never leaves the device. Now it is uploaded and shown publicly. */}
        <p className="photo-upload-hint">
          {working
            ? 'Getting things ready (first photo takes a moment)...'
            : 'or drop a photo here. Photos you add are shown publicly in the library.'}
        </p>
      </div>
      <canvas ref={previewRef} className="photo-upload-canvas" hidden={!hasPreview} aria-label="Photo with detected joints" />
      {warnings.map((warning) => <p className="photo-upload-warn" key={warning}>{warning}</p>)}

      {/* NEW (uploads): the "Add to library" row, with the group key field when one is needed */}
      {(status === 'ready' || uploading) && (
        <div className="photo-upload-actions">
          {needsKey && (
            <input
              type="password"
              className="photo-upload-key"
              placeholder="Group upload key"
              value={uploadKey}
              onChange={(e) => setUploadKey(e.target.value)}
              autoComplete="off"
            />
          )}
          <button type="button" className="photo-upload-button" disabled={uploading} onClick={addToLibrary}>
            {uploading ? 'Adding…' : 'Add to library'}
          </button>
        </div>
      )}

      {/* NEW (uploads): shown after a successful upload */}
      {status === 'done' && <p className="photo-upload-done">Added. It now shows under Uploaded.</p>}
      {error && <p className="photo-upload-error" role="alert">{error}</p>}
    </div>
  )
}