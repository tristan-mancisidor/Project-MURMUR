// A small flock of birds behind the greeting. It drifts when all is quiet, circles while the agents work,
// and sweeps away when a person signs. It is decoration only: screen readers skip it.
const COUNT = 130
const canvas = document.getElementById('flock')
const ctx = canvas.getContext('2d')
const still = matchMedia('(prefers-reduced-motion: reduce)')
let w = 0, h = 0, mood = 'drift', sweep = 0, colors = ['#000', '#000'], last = 0

const birds = Array.from({ length: COUNT }, (_, i) => ({
  x: 0, y: 0, vx: 1, vy: 0, size: 2.2 + Math.random() * 2.6, phase: Math.random() * 6.28, clay: i % 9 === 0,
  // Each bird keeps its own place in the cloud, so the flock has a shape and not a clump.
  a: Math.random() * 6.28, r: Math.sqrt(Math.random()),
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
  const cx = w / 2 + Math.sin(t * 0.00021) * w * 0.16, cy = h * 0.5 + Math.sin(t * 0.00034) * h * 0.1
  const wide = Math.min(w * 0.3, 330) * (busy ? 0.55 : 1), tall = h * (busy ? 0.34 : 0.27)
  const x = Math.cos(turn) * b.r * wide
  return [cx + x + sweep * w, cy + Math.sin(turn) * b.r * tall + Math.sin(x * 0.012 + t * 0.0006) * h * 0.13 - sweep * h * 0.25]
}
function paint(t) {
  ctx.clearRect(0, 0, w, h)
  ctx.lineCap = 'round'
  for (const b of birds) {
    const flap = Math.sin(t * 0.009 + b.phase) * 0.55 + 0.25
    const angle = Math.atan2(b.vy, b.vx)
    const s = b.size
    ctx.save()
    ctx.translate(b.x, b.y); ctx.rotate(angle * 0.35)
    ctx.strokeStyle = colors[b.clay ? 1 : 0]; ctx.globalAlpha = b.clay ? 0.95 : 0.3 + s * 0.1; ctx.lineWidth = s * 0.36
    ctx.beginPath()
    ctx.moveTo(-s, -s * flap); ctx.quadraticCurveTo(-s * 0.4, -s * flap * 0.9, 0, 0); ctx.quadraticCurveTo(s * 0.4, -s * flap * 0.9, s, -s * flap)
    ctx.stroke(); ctx.restore()
  }
}
function frame(t) {
  const step = Math.min((t - last) / 16.7, 3); last = t
  if (sweep > 0) { sweep += 0.02 * step; if (sweep > 1.1) { sweep = 0; for (const b of birds) b.x -= w * 1.4 } }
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
