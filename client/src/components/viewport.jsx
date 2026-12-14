import { Canvas, useLoader, useThree } from '@react-three/fiber'
import { OrbitControls, PerspectiveCamera } from '@react-three/drei'
import { Suspense, useLayoutEffect, useMemo, useRef } from 'react'
import * as THREE from 'three'
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js'
import mannequinUrl from '@/assets/mannequin.fbx?url'
import { useTheme } from '@/lib/use-theme'

// The FBX is a T-pose ~56 units tall; this maps it onto the scene's joint scale.
const FBX_SCALE = 0.0755, FBX_OFFSET_Y = -0.78
const fromFbx = ([x, y, z]) => [x * FBX_SCALE, y * FBX_SCALE + FBX_OFFSET_Y, z * FBX_SCALE]

const joints = {
  head: [0, 3.35, 0], neck: [0, 2.85, 0], shoulderL: [-0.72, 2.72, 0], elbowL: [-1.35, 2.18, 0], handL: [-1.9, 1.72, 0], shoulderR: [0.72, 2.72, 0], elbowR: [1.35, 2.18, 0], handR: [1.9, 1.72, 0], hipL: [-0.42, 1.45, 0], kneeL: [-0.66, 0.48, 0], footL: [-0.88, -0.55, 0], hipR: [0.42, 1.45, 0], kneeR: [0.66, 0.48, 0], footR: [0.88, -0.55, 0],
}

const pairs = [['neck','head'],['neck','shoulderL'],['shoulderL','elbowL'],['elbowL','handL'],['neck','shoulderR'],['shoulderR','elbowR'],['elbowR','handR'],['neck','hipL'],['neck','hipR'],['hipL','hipR'],['hipL','kneeL'],['kneeL','footL'],['hipR','kneeR'],['kneeR','footR']]

//declare parent child hierarchy
const PARENTS = { neck: null, head: 'neck', shoulderL: 'neck', elbowL: 'shoulderL', handL: 'elbowL', shoulderR: 'neck', elbowR: 'shoulderR', handR: 'elbowR', hipL: 'neck', hipR: 'neck', kneeL: 'hipL', footL: 'kneeL', kneeR: 'hipR', footR: 'kneeR' }
const JOINT_ORDER = Object.keys(PARENTS)
const JOINT_LABELS = { neck: 'Neck', head: 'Head', shoulderL: 'Shoulder L', elbowL: 'Elbow L', handL: 'Hand L', shoulderR: 'Shoulder R', elbowR: 'Elbow R', handR: 'Hand R', hipL: 'Hip L', hipR: 'Hip R', kneeL: 'Knee L', footL: 'Foot L', kneeR: 'Knee R', footR: 'Foot R' }

// Joint centers measured on the FBX mesh. `L` is the viewer's left (the model's r_* parts).
// The head pivots where it meets the neck.
const REST_JOINTS = Object.fromEntries(Object.entries({
  neck: [0, 47, 0], head: [0, 48, 0],
  shoulderL: [-6.5, 44, 0], elbowL: [-17, 42.6, 0], handL: [-26.5, 41.1, 0],
  shoulderR: [6.5, 44, 0], elbowR: [17, 42.6, 0], handR: [26.5, 41.1, 0],
  hipL: [-2.75, 26.5, 0], kneeL: [-2.75, 15, 0], footL: [-2.75, 3, 0],
  hipR: [2.75, 26.5, 0], kneeR: [2.75, 15, 0], footR: [2.75, 3, 0],
}).map(([key, value]) => [key, fromFbx(value)]))

const PART_BONES = { r_arm: ['shoulderL', 'elbowL', 'handL'], l_arm: ['shoulderR', 'elbowR', 'handR'], r_leg: ['hipL', 'kneeL', 'footL'], l_leg: ['hipR', 'kneeR', 'footR'], body: ['neck', 'head'] }

const PRESET_AIMS = ['shoulderL', 'elbowL', 'shoulderR', 'elbowR', 'hipL', 'kneeL', 'hipR', 'kneeR']

const DEG = Math.PI / 180
const ZERO = [0, 0, 0]
const vec = (p) => new THREE.Vector3(...p)

// Lower torso (30% of the way from the hips to the neck), relative to the neck (the root).
// Turning the neck is shown pivoting here, so a flipped body stays in frame instead of
// swinging up above the camera.
const ROOT_PIVOT = vec(REST_JOINTS.hipL).add(vec(REST_JOINTS.hipR)).multiplyScalar(0.5).lerp(vec(REST_JOINTS.neck), 0.3).sub(vec(REST_JOINTS.neck))

// The single child each limb joint aims at.
const CHILD = Object.fromEntries(JOINT_ORDER.filter((key) => PARENTS[key] && PARENTS[PARENTS[key]]).map((key) => [PARENTS[key], key]))

// Leaf joints have no child, so they aim at a point past the joint (rest pose, joint-local).
const TIPS = {
  head: vec(fromFbx([0, 52, 0])).sub(vec(REST_JOINTS.head)),
  handL: vec(REST_JOINTS.handL).sub(vec(REST_JOINTS.elbowL)).setLength(0.4),
  handR: vec(REST_JOINTS.handR).sub(vec(REST_JOINTS.elbowR)).setLength(0.4),
  footL: vec(fromFbx([-2.75, 1, 7])).sub(vec(REST_JOINTS.footL)),
  footR: vec(fromFbx([2.75, 1, 7])).sub(vec(REST_JOINTS.footR)),
}

// Top of the head mesh, which is what LSP labels as the head joint.
const HEAD_TOP = vec(fromFbx([0, 56.26, 0])).sub(vec(REST_JOINTS.head))
const quatFromDeg = ([x, y, z] = ZERO) => new THREE.Quaternion().setFromEuler(new THREE.Euler(x * DEG, y * DEG, z * DEG))
const degFromQuat = (q) => { const e = new THREE.Euler().setFromQuaternion(q); return [e.x / DEG, e.y / DEG, e.z / DEG] }

function localOffset(key) {
  const parent = PARENTS[key]
  return parent ? vec(REST_JOINTS[key]).sub(vec(REST_JOINTS[parent])) : vec(REST_JOINTS[key])
}

// Model-space matrix of every joint for a given set of local rotations.
function poseMatrices(rotations) {
  const matrices = {}
  for (const key of JOINT_ORDER) {
    const local = new THREE.Matrix4().compose(localOffset(key), quatFromDeg(rotations[key]), new THREE.Vector3(1, 1, 1))
    matrices[key] = PARENTS[key] ? matrices[PARENTS[key]].clone().multiply(local) : local
  }
  return matrices
}

const positionOf = (m) => new THREE.Vector3().setFromMatrixPosition(m)
const quaternionOf = (m) => { const q = new THREE.Quaternion(); m.decompose(new THREE.Vector3(), q, new THREE.Vector3()); return q }

// eslint-disable-next-line react-refresh/only-export-components
export function poseJointPositions(rotations) {
  const m = poseMatrices(rotations)
  const points = Object.fromEntries(JOINT_ORDER.map((key) => [key, positionOf(m[key]).toArray()]))
  points.headTop = HEAD_TOP.clone().applyMatrix4(m.head).toArray()
  return points
}

function aimPoint(matrices, key) {
  return CHILD[key] ? positionOf(matrices[CHILD[key]]) : TIPS[key].clone().applyMatrix4(matrices[key])
}

// Rotate `key` so the direction from `key` to its aim point becomes `direction` (model space).
function aimJoint(rotations, key, direction) {
  const m = poseMatrices(rotations)
  const from = aimPoint(m, key).sub(positionOf(m[key])).normalize()
  const delta = new THREE.Quaternion().setFromUnitVectors(from, direction.clone().normalize())
  const parentQuat = PARENTS[key] ? quaternionOf(m[PARENTS[key]]) : new THREE.Quaternion()
  const local = parentQuat.invert().multiply(delta.multiply(quaternionOf(m[key])))
  return { ...rotations, [key]: degFromQuat(local) }
}

// PRESET ------------------------------------------------------------
// Target joint positions in `joints` space (+z faces the camera). Only limb directions are used;
// `root` is applied to the neck afterwards and turns the whole body. The search only compares the
// 2D outline, so poses whose motion is front-to-back are turned side-on to the camera.
const SIDE_VIEW = [0, 90, 0]
const PRESET_POSES = [
  {},
  { joints: { handL: [-1.75, 2.65, 0], elbowL: [-1.25, 2.95, 0], handR: [1.75, 2.65, 0], elbowR: [1.25, 2.95, 0] } },
  { joints: { handL: [-1.15, 0.85, 0], elbowL: [-1.9, 1.35, 0], handR: [1.15, 0.85, 0], elbowR: [1.9, 1.35, 0] } },
  { root: SIDE_VIEW, joints: { // running
    kneeL: [-0.5, 0.75, 0.75], footL: [-0.55, -0.15, 0.45], kneeR: [0.5, 0.6, -0.5], footR: [0.55, 0.05, -1.35],
    elbowR: [0.8, 2.25, 0.4], handR: [0.75, 2.55, 0.85], elbowL: [-0.8, 2.2, -0.45], handL: [-0.85, 1.75, -0.25],
  } },
  { root: SIDE_VIEW, joints: { // sitting (chair)
    kneeL: [-0.5, 1.4, 0.97], footL: [-0.55, 0.43, 1.0], kneeR: [0.5, 1.4, 0.97], footR: [0.55, 0.43, 1.0],
    elbowL: [-0.8, 2.15, 0.3], handL: [-0.6, 1.55, 0.8], elbowR: [0.8, 2.15, 0.3], handR: [0.6, 1.55, 0.8],
  } },
  { root: SIDE_VIEW, joints: { // sitting (ground)
    kneeL: [-0.55, 1.55, 0.95], footL: [-0.6, 1.45, 2.0], kneeR: [0.55, 1.55, 0.95], footR: [0.6, 1.45, 2.0],
    elbowL: [-0.85, 2.15, -0.3], handL: [-0.95, 1.5, -0.5], elbowR: [0.85, 2.15, -0.3], handR: [0.95, 1.5, -0.5],
  } },
  { root: [0, 0, 180], joints: { // inversed (straddle handstand): arms overhead, legs apart, then flipped
    elbowL: [-0.85, 3.7, 0], handL: [-0.95, 4.6, 0], elbowR: [0.85, 3.7, 0], handR: [0.95, 4.6, 0],
    kneeL: [-0.9, 0.6, 0], footL: [-1.4, -0.3, 0], kneeR: [0.9, 0.6, 0], footR: [1.4, -0.3, 0],
  } },
  { root: SIDE_VIEW, joints: { // split (front)
    kneeL: [-0.42, 1.45, 0.97], footL: [-0.42, 1.45, 2.0], kneeR: [0.42, 1.45, -0.97], footR: [0.42, 1.45, -2.0],
    elbowL: [-1.4, 2.72, 0], handL: [-2.0, 2.72, 0], elbowR: [1.4, 2.72, 0], handR: [2.0, 2.72, 0],
  } },
]

// eslint-disable-next-line react-refresh/only-export-components
export function presetRotations(pose) {
  const preset = PRESET_POSES[pose] ?? PRESET_POSES[0]
  const targets = { ...joints, ...preset.joints }
  const rotations = PRESET_AIMS.reduce((rotations, key) => aimJoint(rotations, key, vec(targets[CHILD[key]]).sub(vec(targets[key]))), {})
  return preset.root ? { ...rotations, neck: preset.root } : rotations
}

function partSegments(part) {
  const bones = PART_BONES[part]
  return bones.map((key, i) => {
    const start = vec(REST_JOINTS[key])
    const end = i < bones.length - 1 ? vec(REST_JOINTS[bones[i + 1]]) : start.clone().add(TIPS[key])
    return { bone: JOINT_ORDER.indexOf(key), line: new THREE.Line3(start, end) }
  })
}

// Limbs blend between their two nearest bone segments; the body is split rigidly into torso and head.
function skinGeometry(geometry, part) {
  const position = geometry.attributes.position
  const skinIndex = new Uint16Array(position.count * 4), skinWeight = new Float32Array(position.count * 4)
  const v = new THREE.Vector3(), closest = new THREE.Vector3()
  const segments = part === 'body' ? null : partSegments(part)
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i)
    if (!segments) {
      skinIndex[i * 4] = JOINT_ORDER.indexOf(v.y > REST_JOINTS.neck[1] ? 'head' : 'neck')
      skinWeight[i * 4] = 1
      continue
    }
    const [a, b] = segments
      .map(({ bone, line }) => ({ bone, d: line.closestPointToPoint(v, true, closest).distanceTo(v) }))
      .sort((x, y) => x.d - y.d)
    const wa = 1 / (a.d ** 4 + 1e-8), wb = 1 / (b.d ** 4 + 1e-8)
    skinIndex[i * 4] = a.bone; skinIndex[i * 4 + 1] = b.bone
    skinWeight[i * 4] = wa / (wa + wb); skinWeight[i * 4 + 1] = wb / (wa + wb)
  }
  geometry.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4))
  geometry.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4))
}

function buildRig(fbx) {
  const bones = {}
  for (const key of JOINT_ORDER) {
    const bone = new THREE.Bone()
    bone.name = key
    bone.position.copy(localOffset(key))
    if (PARENTS[key]) bones[PARENTS[key]].add(bone)
    bones[key] = bone
  }
  const inverses = JOINT_ORDER.map((key) => new THREE.Matrix4().makeTranslation(vec(REST_JOINTS[key])).invert())
  const skeleton = new THREE.Skeleton(JOINT_ORDER.map((key) => bones[key]), inverses)
  const material = new THREE.MeshStandardMaterial({ color: '#f4eee8', roughness: 0.7 })
  const toScene = new THREE.Matrix4().makeTranslation(0, FBX_OFFSET_Y, 0).multiply(new THREE.Matrix4().makeScale(FBX_SCALE, FBX_SCALE, FBX_SCALE))
  const meshes = []
  fbx.updateMatrixWorld(true)
  fbx.traverse((object) => {
    if (!object.isMesh || !PART_BONES[object.name]) return
    const geometry = object.geometry.clone().applyMatrix4(object.matrixWorld).applyMatrix4(toScene)
    skinGeometry(geometry, object.name)
    const mesh = new THREE.SkinnedMesh(geometry, material)
    mesh.frustumCulled = false
    mesh.bind(skeleton, new THREE.Matrix4())
    meshes.push(mesh)
  })
  return { root: bones.neck, bones, meshes }
}

// The viewport follows the page theme: warm greys on the light one, cool greys and blue at night.
const PALETTES = {
  light: { clear: '#1b1a18', rim: '#e76f51', bone: '#a3968a', joint: '#6f645a', jointActive: '#f4a261', jointGlow: '#7c3f24', skin: '#f4eee8' },
  dark: { clear: '#0f1216', rim: '#4d8df6', bone: '#878fa0', joint: '#59616e', jointActive: '#6fb0ff', jointGlow: '#1f4d8f', skin: '#dde3ec' },
}

function Bone({ from, to, color }) {
  const direction = new THREE.Vector3().subVectors(to, from)
  const midpoint = new THREE.Vector3().addVectors(from, to).multiplyScalar(0.5)
  return <mesh position={midpoint} quaternion={new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), direction.clone().normalize())} renderOrder={1}><capsuleGeometry args={[0.035, Math.max(direction.length() - 0.07, 0.01), 6, 12]} /><meshStandardMaterial color={color} roughness={0.65} transparent opacity={0.85} depthTest={false} depthWrite={false} /></mesh>
}

function Joint({ position, active, palette, ...handlers }) {
  return <mesh position={position} renderOrder={2} {...handlers}><sphereGeometry args={[active ? 0.1 : 0.07, 20, 20]} /><meshStandardMaterial color={active ? palette.jointActive : palette.joint} emissive={active ? palette.jointGlow : '#000000'} emissiveIntensity={active ? 0.35 : 0} transparent opacity={0.9} depthTest={false} depthWrite={false} /></mesh>
}

function Mannequin({ rotations, onRotationsChange, selected, onSelect, palette }) {
  const fbx = useLoader(FBXLoader, mannequinUrl)
  const rig = useMemo(() => buildRig(fbx), [fbx])
  // The head's marker sits mid-head rather than on its pivot, which is right next to the neck.
  const positions = useMemo(() => {
    const matrices = poseMatrices(rotations)
    return Object.fromEntries(JOINT_ORDER.map((key) => [key, key === 'head' ? aimPoint(matrices, key) : positionOf(matrices[key])]))
  }, [rotations])
  const groupPosition = useMemo(() => {
    const shift = ROOT_PIVOT.clone().sub(ROOT_PIVOT.clone().applyQuaternion(quatFromDeg(rotations.neck)))
    return [shift.x, shift.y - 0.2, shift.z]
  }, [rotations.neck])
  const getState = useThree((state) => state.get)
  const setOrbit = (enabled) => { const { controls } = getState(); if (controls) controls.enabled = enabled }
  const group = useRef()
  const drag = useRef(null)

  useLayoutEffect(() => {
    for (const key of JOINT_ORDER) rig.bones[key].quaternion.copy(quatFromDeg(rotations[key]))
  }, [rig, rotations])

  useLayoutEffect(() => {
    for (const mesh of rig.meshes) mesh.material.color.set(palette.skin)
  }, [rig, palette])

  const startDrag = (key) => (e) => {
    e.stopPropagation()
    onSelect(key)
    if (!PARENTS[key]) return
    e.target.setPointerCapture(e.pointerId)
    setOrbit(false)
    const jointWorld = group.current.localToWorld(positions[key].clone())
    drag.current = { key, plane: new THREE.Plane().setFromNormalAndCoplanarPoint(getState().camera.getWorldDirection(new THREE.Vector3()), jointWorld) }
  }

  const moveDrag = (key) => (e) => {
    if (drag.current?.key !== key) return
    const hit = e.ray.intersectPlane(drag.current.plane, new THREE.Vector3())
    if (!hit) return
    const target = group.current.worldToLocal(hit)
    onRotationsChange((prev) => aimJoint(prev, key, target.clone().sub(positionOf(poseMatrices(prev)[key]))))
  }

  const endDrag = (e) => {
    if (!drag.current) return
    e.target.releasePointerCapture(e.pointerId)
    setOrbit(true)
    drag.current = null
  }

  return <group ref={group} position={groupPosition}>
    <primitive object={rig.root} />
    {rig.meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
    {pairs.map(([a, b]) => <Bone key={`${a}-${b}`} from={positions[a]} to={positions[b]} color={palette.bone} />)}
    {JOINT_ORDER.map((key) => <Joint key={key} position={positions[key]} active={key === selected} palette={palette}
      onPointerDown={startDrag(key)} onPointerMove={moveDrag(key)} onPointerUp={endDrag}
      onPointerOver={() => { document.body.style.cursor = 'grab' }} onPointerOut={() => { document.body.style.cursor = '' }} />)}
  </group>
}

function Scene({ palette, ...props }) {
  const { gl } = useThree(); gl.setClearColor(palette.clear, 1)
  return <><PerspectiveCamera makeDefault position={[0, 1.5, 8.5]} fov={35} /><ambientLight intensity={2.2} /><directionalLight position={[3, 5, 6]} intensity={3.4} color="#fff4e8" /><pointLight position={[-4, 2, 2]} intensity={5} color={palette.rim} /><Suspense fallback={null}><Mannequin {...props} palette={palette} /></Suspense><OrbitControls makeDefault enablePan={false} minDistance={6} maxDistance={11} target={[0,1.4,0]} /></>
}

const clampAngle = (value) => Math.min(180, Math.max(-180, value))

// Nothing is rendered until a joint is picked, so the panel below stays tight against the presets.
export function JointControls({ joint, rotations, onRotationsChange }) {
  if (!joint) return null
  const rotation = rotations[joint] ?? ZERO
  const setRotation = (value) => onRotationsChange((prev) => ({ ...prev, [joint]: value }))
  const setAxis = (i, value) => setRotation(rotation.map((current, j) => (j === i ? value : current)))
  return <div className="joint-controls">
    <div className="rotate-card">
      <div className="joint-controls-head"><span>ROTATE</span><b>{JOINT_LABELS[joint]}</b></div>
      {['X', 'Y', 'Z'].map((axis, i) => <label key={axis}>
        <span>{axis}</span>
        <input type="range" min={-180} max={180} step={1} value={Math.round(rotation[i])} onChange={(e) => setAxis(i, Number(e.target.value))} />
        <input
          className="rotate-input"
          type="number"
          min={-180}
          max={180}
          step={1}
          value={Math.round(rotation[i])}
          aria-label={`${JOINT_LABELS[joint]} ${axis} rotation in degrees`}
          onChange={(e) => { if (e.target.value !== '') setAxis(i, clampAngle(Number(e.target.value))) }}
          onBlur={(e) => { if (e.target.value === '') setAxis(i, 0) }}
        />
      </label>)}
    </div>
  </div>
}

export default function Viewport({ rotations, onRotationsChange, selected, onSelect }) {
  const { theme } = useTheme()
  const palette = PALETTES[theme] ?? PALETTES.light
  return <div className="canvas-wrap">
    <Canvas dpr={[1, 2]}><Scene rotations={rotations} onRotationsChange={onRotationsChange} selected={selected} onSelect={onSelect} palette={palette} /></Canvas>
  </div>
}
