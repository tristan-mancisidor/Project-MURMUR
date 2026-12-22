// A small flock of birds behind the greeting. It drifts when all is quiet, circles while the agents work,
// and sweeps away when a person signs. It is decoration only: screen readers skip it.
const canvas = document.getElementById('flock')
const COUNT = canvas.clientWidth < 600 ? 420 : 1000
const ctx = canvas.getContext('2d')
const still = matchMedia('(prefers-reduced-motion: reduce)')
let w = 0, h = 0, mood = 'drift', sweep = 0, colors = ['#000', '#000'], last = 0

const birds = Array.from({ length: COUNT }, (_, i) => ({
  x: 0, y: 0, vx: 1, vy: 0, size: 1.3 + Math.random() ** 2 * 2.7, phase: Math.random() * 6.28, clay: i % 11 === 0,
  // Each bird keeps its own place in the cloud, so the flock has a shape and not a clump.
  a: Math.random() * 6.28, r: Math.random() ** 0.62,
}))

function resize() {
  const scale = Math.min(devicePixelRatio || 1, 2)
  w = canvas.clientWidth; h = canvas.clientHeight
  canvas.width = w * scale; canvas.height = h * scale
  ctx.setTransform(scale, 0, 0, scale, 0, 0)
}
/** Where one bird wants to be now. The whole cloud bends and turns slowly. */
function goal(b, t) {
  const busy = mood === 'work'
  const turn = b.a + t * (busy ? 0.0016 : 0.00022)
  const cx = w / 2 + Math.sin(t * 0.00021) * w * 0.07, cy = h * 0.5 + Math.sin(t * 0.00034) * h * 0.1
  const wide = Math.min(w * 0.4, 470) * (busy ? 0.6 : 1), tall = h * (busy ? 0.36 : 0.25)
  // Slow waves run through the cloud. They pull it thin in some places and thick in others, like a real murmuration.
  const r = b.r * (1 + 0.28 * Math.sin(turn * 3 + t * 0.0007))
  const x = Math.cos(turn) * r * wide
  const pinch = 0.62 + 0.38 * Math.sin(x * 0.011 - t * 0.0005)
  return [cx + x + sweep * w * 1.3, cy + Math.sin(turn) * r * tall * pinch + Math.sin(x * 0.0085 + t * 0.0006) * h * 0.15 - sweep * h * 0.25]
}
function paint(t) {
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = 'round'
  for (const b of birds) {
    const s = b.size, flap = (Math.sin(t * 0.009 + b.phase) * 0.55 + 0.25) * s
    // Birds lean into a climb or a dive, but never fly on their side.
    const lean = Math.atan2(b.vy, Math.abs(b.vx) + 0.4) * 0.5 * (b.vx < 0 ? -1 : 1)
    const c = Math.cos(lean) * s, n = Math.sin(lean) * s
    ctx.strokeStyle = colors[b.clay ? 1 : 0]; ctx.globalAlpha = b.clay ? 0.9 : 0.25 + s * 0.14; ctx.lineWidth = 0.5 + s * 0.24
    ctx.beginPath()
    ctx.moveTo(b.x - c, b.y - n - flap)
    ctx.quadraticCurveTo(b.x - c * 0.4, b.y - n * 0.4 - flap * 0.9, b.x, b.y)
    ctx.quadraticCurveTo(b.x + c * 0.4, b.y + n * 0.4 - flap * 0.9, b.x + c, b.y + n - flap)
    ctx.stroke()
  }
}
function frame(t) {
  const step = Math.min((t - last) / 16.7, 3); last = t
  if (sweep > 0) { sweep += 0.02 * step; if (sweep > 1.1) { sweep = 0; for (const b of birds) b.x -= w * 1.7 } }
  for (const b of birds) {
    const [gx, gy] = goal(b, t)
    b.vx += ((gx - b.x) * 0.0022 - b.vx * 0.055) * step
    b.vy += ((gy - b.y) * 0.0022 - b.vy * 0.055) * step
    b.x += b.vx * step; b.y += b.vy * step
  }
  paint(t)
  if (!still.matches) requestAnimationFrame(frame)
}
function settle() { for (const b of birds) [b.x, b.y] = goal(b, 4000) }

export const flock = {
  work: (on) => { mood = on ? 'work' : 'drift' },
  sweep: () => { if (!still.matches && !sweep) sweep = 0.01 },
  recolor: () => {
    const css = getComputedStyle(document.documentElement)
    colors = [css.getPropertyValue('--ink').trim(), css.getPropertyValue('--clay').trim()]
    if (still.matches) paint(4000)
  },
}
addEventListener('resize', () => { resize(); if (still.matches) { settle(); paint(4000) } })
still.addEventListener('change', () => { if (!still.matches) requestAnimationFrame(frame) })
resize(); settle(); flock.recolor()
requestAnimationFrame((t) => { last = t; frame(t) })
