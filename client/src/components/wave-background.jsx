const WIDTH = 1000 // one screen-width of the viewBox; the paths are drawn twice this wide
const HEIGHT = 1000
const LINES = 13

// A sine wave sampled across two screen-widths. Its wavelength divides WIDTH, so sliding the
// group left by half its width lands on an identical shape and the loop never shows a seam.
function wavePath(baseY, amplitude, wavelength, phase) {
  const points = []
  for (let x = 0; x <= WIDTH * 2; x += 20) {
    const y = baseY + amplitude * Math.sin((2 * Math.PI * x) / wavelength + phase)
    points.push(`${x},${y.toFixed(1)}`)
  }
  return `M${points.join(' L')}`
}

// The lines sit in the lower part of the page, where the gradient has turned to colour,
// and get stronger towards the bottom edge.
const waves = Array.from({ length: LINES }, (_, i) => {
  const t = i / (LINES - 1)
  return {
    d: wavePath(HEIGHT * 0.5 + t * HEIGHT * 0.52, 12 + t * 22, i % 2 ? WIDTH / 2 : WIDTH, i * 0.7),
    opacity: 0.35 + t * 0.65,
    drift: `${24 + i * 2.5}s`,
    breathe: `${6 + (i % 5) * 1.3}s`,
    delay: `${-i * 1.7}s`,
  }
})

/** The page gradient and the drifting lines over it. Purely decorative, so it is hidden from readers. */
export default function WaveBackground() {
  return (
    <div className="wave-bg" aria-hidden="true">
      <svg viewBox={`0 0 ${WIDTH * 2} ${HEIGHT}`} preserveAspectRatio="none">
        {waves.map((wave) => (
          <g key={wave.d} style={{ animationDuration: wave.drift, animationDelay: wave.delay }}>
            <path d={wave.d} opacity={wave.opacity} style={{ animationDuration: wave.breathe, animationDelay: wave.delay }} />
          </g>
        ))}
      </svg>
    </div>
  )
}
