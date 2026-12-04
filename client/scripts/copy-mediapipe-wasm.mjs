// Copies MediaPipe's WebAssembly files into public/ so they always match the installed npm version.
// Runs automatically after `npm install` (see "postinstall" in package.json).
import { cpSync, existsSync, mkdirSync } from 'node:fs'

const from = 'node_modules/@mediapipe/tasks-vision/wasm'
const to = 'public/mediapipe/wasm'

if (!existsSync(from)) {
  console.warn(`copy-mediapipe-wasm: ${from} not found. Run "npm install @mediapipe/tasks-vision" first.`)
} else {
  mkdirSync(to, { recursive: true })
  cpSync(from, to, { recursive: true })
  console.log(`copy-mediapipe-wasm: copied ${from} to ${to}`)
}
