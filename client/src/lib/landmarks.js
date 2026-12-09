/**
 * Turn a photo into the 14 LSP joints that POST /pose expects, entirely in the browser.
 *
 * This is the JavaScript version of landmarks.py. MediaPipe's Pose Landmarker returns 33 landmarks;
 * we keep the 12 that exist in the dataset, build the neck and head top (MediaPipe has neither),
 * and drop the rest. The result has the same joint order as the mannequin export, with y pointing up.
 *
 * The pose is found in the browser. Searching sends only the 14 joint positions to the server.
 * Adding a photo to the library also sends the photo itself.
 *
 * NEW: Alongside the 2D joints there is a `depth` value per joint (z), estimated by MediaPipe from the
 * single photo. It points TOWARD the camera (closer to the camera = larger), and it is in the same
 * pixel units as x and y. It is only a rough estimate, and the dataset has no depth at all.
 *
 * Needs: npm install @mediapipe/tasks-vision, plus these files served from /public:
 *   public/models/pose_landmarker_full.task      (the model, ~9 MB)
 *   public/mediapipe/wasm/*                      (copied from node_modules by scripts/copy-mediapipe-wasm.mjs)
 */

// The 14 joints, in the order the search (and pose-export.jsx) uses
export const JOINT_NAMES = [
  'right_ankle', 'right_knee', 'right_hip', 'left_hip', 'left_knee', 'left_ankle',
  'right_wrist', 'right_elbow', 'right_shoulder', 'left_shoulder', 'left_elbow', 'left_wrist',
  'neck', 'head_top',
]
export const IDX = Object.fromEntries(JOINT_NAMES.map((name, i) => [name, i]))

// MediaPipe landmark index for each joint that exists in both. "left" and "right" are the person's
// own sides in both, so nothing is swapped.
const MP_INDEX = {
  right_ankle: 28, right_knee: 26, right_hip: 24, left_hip: 23, left_knee: 25, left_ankle: 27,
  right_wrist: 16, right_elbow: 14, right_shoulder: 12,
  left_shoulder: 11, left_elbow: 13, left_wrist: 15,
}
// Only used to find which way the head points
const EARS = [7, 8]
const EYES = [2, 5]
const NOSE = [0]

// Measured on the 2000 dataset poses (torso length = neck to hip midpoint = 1)
export const NECK_ABOVE_SHOULDERS = 0.151 // neck sits this far past the shoulder midpoint, as a share of shoulder-to-hip distance
export const HEAD_LENGTH = 0.366 // neck to head top (median; middle 80% of people: 0.29 to 0.47)

export const MIN_VISIBILITY = 0.5 // below this, MediaPipe is guessing
const REQUIRED = ['right_shoulder', 'left_shoulder', 'right_hip', 'left_hip'] // needed to scale and center the pose

export const MAX_IMAGE_SIDE = 1600 // photos are shrunk to this before detection; poses are scale-free
export const MAX_FILE_BYTES = 15 * 1024 * 1024 // protects the browser from huge files
export const ALLOWED_TYPES = ['image/jpeg', 'image/png', 'image/webp']

const BASE = (import.meta.env && import.meta.env.BASE_URL) || '/'
const WASM_URL = `${BASE}mediapipe/wasm`
const MODEL_URL = `${BASE}models/pose_landmarker_full.task`

/** Something wrong with the photo or the model. The message is safe to show to the user. */
export class PoseError extends Error {
  constructor(message) {
    super(message)
    this.name = 'PoseError'
  }
}

// --- small vector helpers (they only look at x and y; depth is handled separately) ------------
const sub = (a, b) => [a[0] - b[0], a[1] - b[1]]
const add = (a, b) => [a[0] + b[0], a[1] + b[1]]
const mul = (a, k) => [a[0] * k, a[1] * k]
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2]
const len = (a) => Math.hypot(a[0], a[1])
const unit = (a) => {
  const n = len(a)
  return n > 1e-9 ? [a[0] / n, a[1] / n] : null
}

// CHANGED (uploads): this also takes the depth of each landmark (zs) and returns the face points' depth
// as a third value. It used to return [x, y] only.
/** A point on the head: the ears if seen, otherwise the eyes, otherwise the nose. Returns [x, y, depth]. */
function headReference(xy, zs, vis, minVisibility) {
  for (const group of [EARS, EYES, NOSE]) {
    const seen = group.filter((i) => vis[i] >= minVisibility)
    if (seen.length) {
      const average = (values) => seen.reduce((sum, i) => sum + values[i], 0) / seen.length
      return [
        seen.reduce((sum, i) => sum + xy[i][0], 0) / seen.length,
        seen.reduce((sum, i) => sum + xy[i][1], 0) / seen.length,
        average(zs),
      ]
    }
  }
  return null
}

function boxArea(landmarks, width, height, minVisibility = MIN_VISIBILITY) {
  const pts = landmarks.filter((lm) => (lm.visibility || 0) >= minVisibility)
  if (pts.length < 2) return 0
  const xs = pts.map((lm) => lm.x * width)
  const ys = pts.map((lm) => lm.y * height)
  return (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys))
}

// CHANGED (uploads): this also returns `depth` (one value per joint). It used to return { joints, visible } only.
/**
 * 33 MediaPipe landmarks (normalized x, y, z) -> 14 joints as [x, y] pixels with y pointing UP,
 * a visibility flag per joint, and a depth per joint. Throws PoseError if the torso can't be found.
 *
 * MediaPipe's z is measured from the middle of the hips and is on about the same scale as x, so
 * multiplying by the image width puts it in pixels. Smaller z is closer to the camera, so it is
 * negated here: in `depth`, closer to the camera is larger (x right, y up, z toward the viewer).
 */
export function lsp14FromLandmarks(landmarks, width, height, minVisibility = MIN_VISIBILITY) {
  if (!landmarks || landmarks.length < 33) {
    throw new PoseError('Unexpected number of landmarks from the pose model')
  }

  // Multiply by the image size first: x and y are 0-1 of different lengths, and the torso scale
  // used for matching would be distorted on a non-square photo if we skipped this.
  const xy = landmarks.map((lm) => [lm.x * width, -lm.y * height]) // minus: image y points down
  // NEW (uploads): the depth of every landmark in pixels, flipped so that closer to the camera is larger
  const zs = landmarks.map((lm) => -(lm.z ?? 0) * width)
  const vis = landmarks.map((lm) => (lm.visibility == null ? 1 : lm.visibility))

  const joints = Array.from({ length: 14 }, () => [0, 0])
  // NEW (uploads): one depth per joint, in the same order as `joints`
  const depth = new Array(14).fill(0)
  const visible = new Array(14).fill(false)
  for (const [name, i] of Object.entries(MP_INDEX)) {
    joints[IDX[name]] = xy[i]
    // NEW (uploads): the depth of the 12 joints MediaPipe has
    depth[IDX[name]] = zs[i]
    visible[IDX[name]] = vis[i] >= minVisibility
  }

  if (!REQUIRED.every((name) => visible[IDX[name]])) {
    throw new PoseError('Both shoulders and both hips need to be visible in the photo')
  }

  const shoulders = mid(joints[IDX.right_shoulder], joints[IDX.left_shoulder])
  const hips = mid(joints[IDX.right_hip], joints[IDX.left_hip])
  if (len(sub(shoulders, hips)) < 1e-6) {
    throw new PoseError('Could not tell the torso apart from a single point')
  }

  const neck = add(shoulders, mul(sub(shoulders, hips), NECK_ABOVE_SHOULDERS))
  const torso = len(sub(neck, hips))

  const ref = headReference(xy, zs, vis, minVisibility)
  let direction = ref ? unit(sub(ref, neck)) : null
  if (!direction) direction = unit(sub(neck, hips)) // no usable face points: assume the head follows the torso

  joints[IDX.neck] = neck
  visible[IDX.neck] = true
  joints[IDX.head_top] = add(neck, mul(direction, HEAD_LENGTH * torso))
  visible[IDX.head_top] = ref !== null

  // NEW (uploads): depth of the two built joints: the neck follows the torso line like it does in x and y,
  // and the head top takes the depth of the face points (a rough guess).
  const shoulderDepth = (depth[IDX.right_shoulder] + depth[IDX.left_shoulder]) / 2
  const hipDepth = (depth[IDX.right_hip] + depth[IDX.left_hip]) / 2
  depth[IDX.neck] = shoulderDepth + (shoulderDepth - hipDepth) * NECK_ABOVE_SHOULDERS
  depth[IDX.head_top] = ref ? ref[2] : depth[IDX.neck]

  // CHANGED (uploads): depth is returned too (it was { joints, visible })
  return { joints, visible, depth }
}

/** Joints as 0-1 image coordinates with y pointing down, for drawing over the photo. */
export function overlay({ joints, width, height }) {
  return joints.map(([x, y]) => [x / width, -y / height])
}

// --- images -----------------------------------------------------------------------------------

/**
 * A File -> a canvas, shrunk if huge. Browsers apply the photo's rotation tag when decoding,
 * so a phone photo taken sideways arrives upright. Throws PoseError for files we can't use.
 */
export async function fileToCanvas(file, maxSide = MAX_IMAGE_SIDE) {
  if (!ALLOWED_TYPES.includes(file.type)) {
    throw new PoseError('Upload a JPEG, PNG or WebP image')
  }
  if (file.size > MAX_FILE_BYTES) {
    throw new PoseError('That image is larger than 15 MB')
  }
  let bitmap
  try {
    bitmap = await createImageBitmap(file)
  } catch {
    throw new PoseError('That file could not be read as an image')
  }
  const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height))
  const canvas = document.createElement('canvas')
  canvas.width = Math.max(1, Math.round(bitmap.width * scale))
  canvas.height = Math.max(1, Math.round(bitmap.height * scale))
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
  bitmap.close?.()
  return canvas
}

// --- the model (loaded once, on first use) --------------------------------------------------------
let landmarkerPromise = null

async function getLandmarker() {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      // Loaded on demand so MediaPipe isn't part of the page until someone uploads a photo
      const { FilesetResolver, PoseLandmarker } = await import('@mediapipe/tasks-vision')
      const vision = await FilesetResolver.forVisionTasks(WASM_URL)
      return PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_URL },
        runningMode: 'IMAGE',
        numPoses: 3, // find several people so we can pick the main one
        minPoseDetectionConfidence: 0.5,
        minPosePresenceConfidence: 0.5,
      })
    })().catch((err) => {
      landmarkerPromise = null // allow a retry
      console.error('MediaPipe failed to load:', err)
      throw new PoseError(
        'Could not load the pose model. Check that public/models/pose_landmarker_full.task and public/mediapipe/wasm exist.',
      )
    })
  }
  return landmarkerPromise
}

/** For tests: replace the model with a stand-in that has a detect(canvas) method. Pass null to reset. */
export function setLandmarker(landmarker) {
  landmarkerPromise = landmarker ? Promise.resolve(landmarker) : null
}

// CHANGED (uploads): the result now also has `depth` (it was { joints, visible, people, width, height })
/**
 * Run the model on a canvas and return the 14 joints for the largest person in frame.
 * Returns { joints, visible, depth, people, width, height }; joints are pixels with y up,
 * depth is one value per joint (larger = closer to the camera).
 */
export async function extractPose(canvas) {
  const landmarker = await getLandmarker()
  const result = landmarker.detect(canvas)
  const people = result?.landmarks ?? []
  if (!people.length) throw new PoseError('No person found in the photo')

  const { width, height } = canvas
  const main = people.reduce((best, lms) => (boxArea(lms, width, height) > boxArea(best, width, height) ? lms : best))
  const { joints, visible, depth } = lsp14FromLandmarks(main, width, height)
  return { joints, visible, depth, people: people.length, width, height }
}