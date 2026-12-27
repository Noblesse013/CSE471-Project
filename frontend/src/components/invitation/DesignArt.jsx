import { DOODLES } from '../doodles.jsx'

// The art of the invitation design collection (lib/invitationDesigns.js), all drawn here in SVG.
// Each motif gives three layers: `top` (a border across the top of the card), `back` (faint
// pattern behind the words) and `bottom` (a border or corner pieces at the foot). The card
// (DesignedCard.jsx) places them; all are decoration, hidden from screen readers.

const range = (n) => Array.from({ length: n }, (_, i) => i)

// A point on a quadratic curve from (x0, y0) to (x1, y1) bending through (cx, cy).
function onCurve(t, x0, y0, cx, cy, x1, y1) {
  const u = 1 - t
  return [u * u * x0 + 2 * u * t * cx + t * t * x1, u * u * y0 + 2 * u * t * cy + t * t * y1]
}

export function Flower({ x, y, r, petal, middle, outline }) {
  return (
    <g>
      {range(10).map((i) => {
        const a = (i / 10) * Math.PI * 2
        return <circle key={i} cx={x + Math.cos(a) * r * 0.62} cy={y + Math.sin(a) * r * 0.62} r={r * 0.46} fill={petal} stroke={outline} strokeWidth={outline ? 0.8 : 0} />
      })}
      <circle cx={x} cy={y} r={r * 0.4} fill={middle} />
    </g>
  )
}

// Marigold swags across the top with strands hanging between them.
function Garland({ colours, swags = 3, sag = 46, width = 400, strand = 5 }) {
  const step = width / swags
  return (
    <g>
      {range(swags).map((s) => {
        const x0 = s * step
        const x1 = x0 + step
        return (
          <g key={s}>
            <path d={`M${x0},6 Q${x0 + step / 2},${6 + sag * 2} ${x1},6`} fill="none" stroke={colours.accent} strokeOpacity="0.5" strokeWidth="1.5" />
            {range(13).map((i) => {
              const [x, y] = onCurve((i + 0.5) / 13, x0, 6, x0 + step / 2, 6 + sag * 2, x1, 6)
              return <Flower key={i} x={x} y={y} r={7.5} petal={i % 2 ? colours.accent : colours.accent2} middle={colours.bg} />
            })}
          </g>
        )
      })}
      {range(swags + 1).map((s) => (
        <g key={`h${s}`} className="inv-sway" style={{ animationDelay: `${-s * 0.7}s` }}>
          {range(strand).map((i) => <Flower key={i} x={s * step} y={10 + i * 13} r={6.5} petal={i % 2 ? colours.accent2 : colours.accent} middle={colours.bg} />)}
          <path d={`M${s * step - 4},${12 + strand * 13} l4,14 l4,-14z`} fill={colours.accent} />
        </g>
      ))}
    </g>
  )
}

// A round mandala of petal rings.
export function Mandala({ cx, cy, r, colour, opacity = 1 }) {
  const rings = [[16, 0.95, 0.16], [12, 0.7, 0.14], [8, 0.45, 0.13]]
  return (
    <g opacity={opacity} fill="none" stroke={colour} strokeWidth="1.6" className="inv-spin">
      {rings.map(([n, at, size]) => range(n).map((i) => (
        <ellipse key={`${at}-${i}`} cx={cx} cy={cy - r * at + r * size} rx={r * size * 0.55} ry={r * size} transform={`rotate(${(i / n) * 360} ${cx} ${cy})`} />
      )))}
      <circle cx={cx} cy={cy} r={r} />
      <circle cx={cx} cy={cy} r={r * 0.25} />
      {range(24).map((i) => {
        const a = (i / 24) * Math.PI * 2
        return <circle key={i} cx={cx + Math.cos(a) * r * 1.08} cy={cy + Math.sin(a) * r * 1.08} r="2" fill={colour} stroke="none" />
      })}
    </g>
  )
}

// A paisley (the mango-shaped kolka), drawn upright at the origin, about 60 tall.
function Paisley({ x, y, scale = 1, rotate = 0, colour, fill = 'none' }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) scale(${scale})`} stroke={colour} strokeWidth="2" fill={fill}>
      <path d="M0,30 C-22,30 -26,0 -10,-14 C2,-24 6,-30 2,-40 C24,-30 30,0 18,18 C12,26 6,30 0,30 Z" />
      <path d="M0,20 C-12,20 -14,4 -6,-4 C2,-10 4,-14 3,-20 C14,-12 16,4 10,12 C7,17 4,20 0,20 Z" />
      <circle cx="0" cy="6" r="3" fill={colour} />
      {range(5).map((i) => <circle key={i} cx={-18 + i * 2} cy={-6 - i * 6} r="1.5" fill={colour} stroke="none" />)}
    </g>
  )
}

// An alpona ring: lotus petals, rings and dots, as painted on a floor in rice paste.
function AlponaRing({ cx, cy, r, colour, accent, opacity = 1 }) {
  return (
    <g opacity={opacity} fill="none" stroke={colour} strokeWidth="2" className="inv-spin">
      <circle cx={cx} cy={cy} r={r} />
      <circle cx={cx} cy={cy} r={r * 0.72} />
      <circle cx={cx} cy={cy} r={r * 0.2} fill={accent} />
      {range(12).map((i) => (
        <path key={i} transform={`rotate(${i * 30} ${cx} ${cy})`} d={`M${cx},${cy - r * 0.22} C${cx - r * 0.18},${cy - r * 0.45} ${cx - r * 0.1},${cy - r * 0.66} ${cx},${cy - r * 0.7} C${cx + r * 0.1},${cy - r * 0.66} ${cx + r * 0.18},${cy - r * 0.45} ${cx},${cy - r * 0.22} Z`} />
      ))}
      {range(24).map((i) => (
        <path key={`o${i}`} transform={`rotate(${i * 15} ${cx} ${cy})`} d={`M${cx - r * 0.07},${cy - r * 0.74} Q${cx},${cy - r * 0.96} ${cx + r * 0.07},${cy - r * 0.74}`} />
      ))}
      {range(36).map((i) => {
        const a = (i / 36) * Math.PI * 2
        return <circle key={`d${i}`} cx={cx + Math.cos(a) * r * 1.1} cy={cy + Math.sin(a) * r * 1.1} r="2.4" fill={colour} stroke="none" />
      })}
    </g>
  )
}

// A band of alpona petals and dots across the card.
function AlponaBand({ y, colour, accent, flip = false }) {
  return (
    <g transform={flip ? `translate(0 ${2 * y}) scale(1 -1)` : undefined} fill="none" stroke={colour} strokeWidth="2">
      <path d={`M0,${y} H400`} />
      <path d={`M0,${y + 6} H400`} strokeWidth="1" />
      {range(14).map((i) => {
        const x = 15 + i * 28.5
        return (
          <g key={i}>
            <path d={`M${x},${y + 8} C${x - 9},${y + 20} ${x - 5},${y + 32} ${x},${y + 36} C${x + 5},${y + 32} ${x + 9},${y + 20} ${x},${y + 8} Z`} fill={i % 2 ? 'none' : accent} fillOpacity="0.35" />
            <circle cx={x + 14} cy={y + 16} r="2.4" fill={colour} stroke="none" />
          </g>
        )
      })}
    </g>
  )
}

// A hanging lantern on a cord, with a soft glow.
function HangingLantern({ x, length, colour, glow, outline, scale = 1 }) {
  return (
    <g className="inv-sway" style={{ animationDelay: `${-(x % 7) * 0.5}s` }}>
      <line x1={x} y1="0" x2={x} y2={length} stroke={outline} strokeOpacity="0.7" strokeWidth="1.2" />
      <g transform={`translate(${x} ${length}) scale(${scale})`}>
        <circle cx="0" cy="22" r="26" fill={glow} opacity="0.22" />
        <path d="M-7,0 h14 l3,6 h-20z" fill={colour} />
        <path d="M-12,6 C-18,16 -18,30 -12,40 H12 C18,30 18,16 12,6 Z" fill={colour} stroke={outline} strokeWidth="1.5" />
        <path d="M-6,8 C-9,18 -9,28 -6,38 M0,7 V39 M6,8 C9,18 9,28 6,38" stroke={outline} strokeOpacity="0.5" strokeWidth="1.2" fill="none" />
        <path d="M-8,40 h16 l-3,6 h-10z" fill={colour} />
        <line x1="0" y1="46" x2="0" y2="56" stroke={colour} strokeWidth="2" />
        <circle cx="0" cy="58" r="2.6" fill={colour} />
      </g>
    </g>
  )
}

export function Sparkle({ x, y, r, colour, opacity = 1 }) {
  return <g transform={`translate(${x} ${y})`}><path className="inv-twinkle" style={{ animationDelay: `${-((x + y) % 11) * 0.2}s` }} opacity={opacity} fill={colour} d={`M0,${-r} Q${r * 0.18},${-r * 0.18} ${r},0 Q${r * 0.18},${r * 0.18} 0,${r} Q${-r * 0.18},${r * 0.18} ${-r},0 Q${-r * 0.18},${-r * 0.18} 0,${-r}Z`} /></g>
}

function Balloon({ x, y, r, colour, outline, string = 70 }) {
  return (
    <g className="inv-bob" style={{ animationDelay: `${-(x % 5) * 0.6}s` }}>
      <path d={`M${x},${y + r * 1.25} q-8,${string / 3} 4,${string / 1.6} t-2,${string / 2.4}`} fill="none" stroke={outline} strokeOpacity="0.55" strokeWidth="1.3" />
      <ellipse cx={x} cy={y} rx={r} ry={r * 1.22} fill={colour} stroke={outline} strokeWidth="2" />
      <path d={`M${x - 4},${y + r * 1.3} h8 l-4,-6z`} fill={colour} stroke={outline} strokeWidth="1.5" />
      <ellipse cx={x - r * 0.38} cy={y - r * 0.45} rx={r * 0.18} ry={r * 0.32} fill="#fff" opacity="0.55" transform={`rotate(-20 ${x - r * 0.38} ${y - r * 0.45})`} />
    </g>
  )
}

// Little flags along a dipping string.
function Bunting({ y, colours, outline, sag = 34, flags = 12 }) {
  return (
    <g>
      <path d={`M0,${y} Q200,${y + sag * 2} 400,${y}`} fill="none" stroke={outline} strokeWidth="1.5" />
      {range(flags).map((i) => {
        const t0 = (i + 0.15) / flags
        const t1 = (i + 0.85) / flags
        const [ax, ay] = onCurve(t0, 0, y, 200, y + sag * 2, 400, y)
        const [bx, by] = onCurve(t1, 0, y, 200, y + sag * 2, 400, y)
        return <path key={i} d={`M${ax},${ay} L${bx},${by} L${(ax + bx) / 2},${(ay + by) / 2 + 26}Z`} fill={colours[i % colours.length]} stroke={outline} strokeWidth="1.5" strokeLinejoin="round" />
      })}
    </g>
  )
}

// Confetti scattered in a fixed pattern (so the card looks the same every time).
function Confetti({ colours, count = 36, height = 500, opacity = 0.8 }) {
  return (
    <g opacity={opacity} className="inv-drift">
      {range(count).map((i) => {
        const x = (i * 97) % 400
        const y = (i * 53 + (i % 7) * 31) % height
        const c = colours[i % colours.length]
        return i % 3 === 0
          ? <circle key={i} cx={x} cy={y} r="3" fill={c} />
          : <rect key={i} x={x} y={y} width="9" height="4" rx="1" fill={c} transform={`rotate(${(i * 47) % 180} ${x} ${y})`} />
      })}
    </g>
  )
}

function Cake({ x, y, colours, outline }) {
  // Bottom centre at (x, y); about 150 wide and 140 tall.
  return (
    <g transform={`translate(${x - 75} ${y - 140})`} stroke={outline} strokeWidth="2.5" strokeLinejoin="round">
      <ellipse cx="75" cy="136" rx="82" ry="7" fill={outline} opacity="0.15" stroke="none" />
      <rect x="5" y="88" width="140" height="48" rx="8" fill={colours.accent2} />
      <path d="M5,100 q10,12 20,0 t20,0 t20,0 t20,0 t20,0 t20,0 t20,0 v-6 h-140z" fill="#fff" />
      <rect x="25" y="50" width="100" height="40" rx="7" fill="#fff" />
      <path d="M25,60 q8,10 16,0 t17,0 t16,0 t17,0 t17,0 t17,0 v-4 h-100z" fill={colours.accent2} />
      {[45, 75, 105].map((cx, i) => (
        <g key={cx}>
          <rect x={cx - 4} y="20" width="8" height="30" rx="2" fill={i === 1 ? colours.accent : '#ffd36b'} />
          <path className="inv-flicker" style={{ animationDelay: `${-i * 0.3}s` }} d={`M${cx},6 C${cx - 7},14 ${cx - 3},20 ${cx},20 C${cx + 3},20 ${cx + 7},14 ${cx},6Z`} fill="#ffa812" strokeWidth="1.5" />
        </g>
      ))}
      {range(8).map((i) => <circle key={i} cx={22 + i * 15} cy={120 + (i % 2) * 6} r="2.6" fill={i % 2 ? colours.accent : '#ffd36b'} strokeWidth="1" />)}
    </g>
  )
}

function Rose({ x, y, r, colour, leaf, outline }) {
  return (
    <g>
      <ellipse cx={x - r * 1.05} cy={y + r * 0.6} rx={r * 0.7} ry={r * 0.32} transform={`rotate(-30 ${x - r * 1.05} ${y + r * 0.6})`} fill={leaf} stroke={outline} strokeWidth="1.2" />
      <ellipse cx={x + r * 1.05} cy={y + r * 0.6} rx={r * 0.7} ry={r * 0.32} transform={`rotate(30 ${x + r * 1.05} ${y + r * 0.6})`} fill={leaf} stroke={outline} strokeWidth="1.2" />
      <circle cx={x} cy={y} r={r} fill={colour} stroke={outline} strokeWidth="1.5" />
      <path d={`M${x},${y} m${-r * 0.15},0 a${r * 0.15},${r * 0.15} 0 1,1 ${r * 0.3},0 a${r * 0.35},${r * 0.35} 0 1,1 ${-r * 0.6},${-r * 0.1} a${r * 0.6},${r * 0.6} 0 1,1 ${r * 1.1},${r * 0.2}`} fill="none" stroke={outline} strokeOpacity="0.55" strokeWidth="1.4" />
    </g>
  )
}

function Kite({ x, y, size, colour, colour2, outline, rotate = 0 }) {
  const s = size
  return (
    <g className="inv-bob" style={{ animationDelay: `${-(x % 3)}s` }}><g transform={`translate(${x} ${y}) rotate(${rotate})`} stroke={outline} strokeWidth="1.8" strokeLinejoin="round">
      <path d={`M0,${-s} L${s * 0.75},0 L0,${s * 1.1} L${-s * 0.75},0Z`} fill={colour} />
      <path d={`M0,${-s} L0,${s * 1.1} M${-s * 0.75},0 L${s * 0.75},0`} fill="none" strokeOpacity="0.6" />
      <path d={`M0,${-s} L${s * 0.75},0 L0,0Z`} fill={colour2} />
      <path d={`M0,${s * 1.1} q-10,18 4,30 t-4,30`} fill="none" strokeOpacity="0.6" />
      {[18, 36, 52].map((d, i) => <path key={d} d={`M${i % 2 ? 2 : -4},${s * 1.1 + d} l-6,-4 l0,8z`} fill={i % 2 ? colour : colour2} strokeWidth="1" />)}
    </g></g>
  )
}

function Sun({ x, y, r, colour, outline }) {
  return (
    <g>
      {range(14).map((i) => (
        <path key={i} transform={`rotate(${(i / 14) * 360} ${x} ${y})`} d={`M${x - r * 0.18},${y - r * 1.1} L${x},${y - r * 1.55} L${x + r * 0.18},${y - r * 1.1}Z`} fill={colour} />
      ))}
      <circle cx={x} cy={y} r={r} fill={colour} stroke={outline} strokeWidth="2" />
      <circle cx={x} cy={y} r={r * 0.62} fill="none" stroke={outline} strokeOpacity="0.5" strokeWidth="1.5" />
    </g>
  )
}

// The red-and-white border of a festival sari.
function SareeBand({ y, colour, height = 30 }) {
  return (
    <g>
      <rect x="0" y={y} width="400" height={height} fill={colour} />
      {range(20).map((i) => <path key={i} d={`M${i * 20},${y + height} l10,-12 l10,12z`} fill="#fffdf5" />)}
      <rect x="0" y={y + 4} width="400" height="2.5" fill="#fffdf5" />
    </g>
  )
}

// A string of mango leaves, hung over doors for good luck.
function MangoLeaves({ y, colour, outline }) {
  return (
    <g>
      <path d={`M0,${y} Q200,${y + 18} 400,${y}`} fill="none" stroke={outline} strokeWidth="1.4" />
      {range(15).map((i) => {
        const [x, yy] = onCurve((i + 0.5) / 15, 0, y, 200, y + 18, 400, y)
        return <path key={i} className="inv-sway" style={{ animationDelay: `${-i * 0.35}s` }} d={`M${x},${yy} C${x - 8},${yy + 10} ${x - 6},${yy + 26} ${x},${yy + 34} C${x + 6},${yy + 26} ${x + 8},${yy + 10} ${x},${yy}Z M${x},${yy + 2} V${yy + 30}`} fill={colour} stroke={outline} strokeWidth="1.2" />
      })}
    </g>
  )
}

function MustardField({ y, colours, outline }) {
  return (
    <g>
      <path d={`M0,${y + 20} Q100,${y} 200,${y + 14} T400,${y + 8} V${y + 120} H0Z`} fill={colours.accent2} opacity="0.22" />
      {range(26).map((i) => {
        const x = 8 + i * 15.4
        const top = y + 6 + ((i * 7) % 16)
        return (
          <g key={i}>
            <path d={`M${x},${y + 120} Q${x + 3},${top + 30} ${x},${top}`} fill="none" stroke="#5c7f1f" strokeWidth="1.6" />
            {range(4).map((p) => <circle key={p} cx={x + [0, 4, -4, 0][p]} cy={top + [-4, 0, 0, 4][p]} r="3.2" fill={colours.accent2} stroke={outline} strokeOpacity="0.4" strokeWidth="0.6" />)}
          </g>
        )
      })}
    </g>
  )
}

// A date palm with a clay pot tied under its crown to collect the winter sap.
function DatePalm({ x, y, height, outline, flip = false }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${flip ? -1 : 1} 1)`}><g className="inv-sway-root">
      <path d={`M0,0 C6,${-height * 0.4} 2,${-height * 0.75} 10,${-height}`} fill="none" stroke="#7a4a1d" strokeWidth="9" strokeLinecap="round" />
      {range(7).map((i) => <path key={i} d={`M0,${-i * (height / 8)} l5,-6`} stroke="#5b3410" strokeWidth="2" />)}
      {[-150, -120, -80, -40, -10, 25, 55].map((a) => (
        <path key={a} transform={`translate(10 ${-height}) rotate(${a})`} d="M0,0 Q22,-14 48,-4 Q24,-6 0,0" fill="#3f7d20" stroke={outline} strokeWidth="1" />
      ))}
      <g transform={`translate(14 ${-height + 18})`}>
        <line x1="0" y1="-6" x2="0" y2="2" stroke={outline} strokeWidth="1.2" />
        <path d="M-9,2 h18 c4,6 4,16 -2,20 h-14 c-6,-4 -6,-14 -2,-20z" fill="#b8572a" stroke={outline} strokeWidth="1.5" />
      </g>
    </g></g>
  )
}

// An art-deco fan in a corner: rays and rings in fine gold lines.
function DecoFan({ x, y, r, colour, rotate = 0 }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate})`} fill="none" stroke={colour} strokeWidth="1.4">
      {[1, 0.8, 0.6, 0.4].map((k) => <path key={k} d={`M${r * k},0 A${r * k},${r * k} 0 0,1 0,${r * k}`} />)}
      {range(7).map((i) => {
        const a = (i / 6) * (Math.PI / 2)
        return <line key={i} x1={Math.cos(a) * r * 0.4} y1={Math.sin(a) * r * 0.4} x2={Math.cos(a) * r} y2={Math.sin(a) * r} />
      })}
      <path d={`M${r * 1.12},0 A${r * 1.12},${r * 1.12} 0 0,1 0,${r * 1.12}`} strokeDasharray="2 5" />
    </g>
  )
}

// A doodle from the app's food and culture set, placed and sized in the 400-wide layout.
function Doodle({ name, x, y, size, rotate = 0 }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${rotate}) translate(${-size / 2} ${-size / 2})`}>
      <svg width={size} height={size} viewBox="0 0 48 48" stroke="#3a144e" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{DOODLES[name]}</svg>
    </g>
  )
}

// ---------- The motifs ----------

const OUTLINE = '#3a144e'

const MOTIFS = {
  garland: (c) => ({
    top: <Garland colours={c} />,
    back: <Mandala cx={200} cy={250} r={150} colour={c.accent} opacity={0.12} />,
    bottom: (
      <>
        <Mandala cx={0} cy={130} r={95} colour={c.accent} opacity={0.55} />
        <Mandala cx={400} cy={130} r={95} colour={c.accent} opacity={0.55} />
        <path d="M110,108 H290" stroke={c.accent} strokeOpacity="0.6" strokeWidth="1.5" />
        <Sparkle x={200} y={108} r={7} colour={c.accent} />
      </>
    ),
  }),
  holud: (c) => ({
    top: (
      <>
        <rect x="0" y="0" width="400" height="7" fill={c.accent} />
        {range(11).map((i) => {
          const length = [6, 4, 7, 5, 8, 4, 8, 5, 7, 4, 6][i]
          return <g key={i} className="inv-sway" style={{ animationDelay: `${-i * 0.45}s` }}>{range(length).map((k) => <Flower key={k} x={10 + i * 38} y={14 + k * 12} r={6.5} petal={k % 2 ? '#e85d04' : '#f08a00'} middle="#ffe390" outline={c.ink} />)}</g>
        })}
      </>
    ),
    back: <AlponaRing cx={200} cy={260} r={120} colour="#fff" accent="#fff" opacity={0.45} />,
    bottom: (
      <>
        <Doodle name="bananaLeaf" x={46} y={96} size={120} rotate={20} />
        <Doodle name="bananaLeaf" x={354} y={96} size={120} rotate={-20} />
        <Doodle name="marigold" x={200} y={110} size={34} />
        <Doodle name="prodip" x={150} y={112} size={30} />
        <Doodle name="prodip" x={250} y={112} size={30} />
      </>
    ),
  }),
  alpona: (c) => ({
    top: <AlponaBand y={14} colour={c.accent} accent={c.accent2} />,
    back: <AlponaRing cx={200} cy={250} r={130} colour={c.accent} accent={c.accent2} opacity={0.14} />,
    bottom: (
      <>
        <AlponaBand y={86} colour={c.accent} accent={c.accent2} flip />
        <Doodle name="shapla" x={36} y={60} size={40} />
        <Doodle name="shapla" x={364} y={60} size={40} />
      </>
    ),
  }),
  mehndi: (c) => ({
    top: (
      <>
        {[[40, 34, 0.8], [120, 58, 1], [200, 26, 0.9], [280, 58, 1], [360, 34, 0.8]].map(([x, l, s]) => (
          <HangingLantern key={x} x={x} length={l} scale={s} colour={c.accent2} glow={c.accent} outline={c.accent} />
        ))}
      </>
    ),
    back: (
      <g opacity="0.13">
        {range(6).map((i) => <Paisley key={i} x={60 + (i % 3) * 140} y={150 + Math.floor(i / 3) * 200} scale={1.2} rotate={i * 40} colour={c.accent} />)}
      </g>
    ),
    bottom: (
      <>
        <Paisley x={46} y={80} scale={1.3} rotate={-35} colour={c.accent} />
        <Paisley x={354} y={80} scale={1.3} rotate={35} colour={c.accent} />
        {range(9).map((i) => <circle key={i} cx={120 + i * 20} cy={110} r={i % 2 ? 2 : 3.5} fill={c.accent} />)}
      </>
    ),
  }),
  balloons: () => ({
    top: (
      <>
        <Bunting y={8} colours={['#ec207a', '#00a9a6', '#ffa812', '#2f9a45', '#7d4bc4']} outline={OUTLINE} sag={30} />
        <Balloon x={34} y={58} r={20} colour="#ec207a" outline={OUTLINE} />
        <Balloon x={66} y={84} r={16} colour="#00a9a6" outline={OUTLINE} />
        <Balloon x={366} y={58} r={20} colour="#ffa812" outline={OUTLINE} />
        <Balloon x={334} y={84} r={16} colour="#7d4bc4" outline={OUTLINE} />
      </>
    ),
    back: <Confetti colours={['#ec207a', '#00a9a6', '#ffa812', '#7d4bc4', '#2f9a45']} opacity={0.45} />,
    bottom: (
      <>
        <Doodle name="invitation" x={46} y={86} size={46} rotate={-12} />
        <Sparkle x={354} y={84} r={12} colour="#ffa812" />
        <Sparkle x={330} y={104} r={7} colour="#ec207a" />
      </>
    ),
  }),
  cake: (c) => ({
    top: (
      <>
        <path d="M0,10 Q200,60 400,10" fill="none" stroke={OUTLINE} strokeOpacity="0.4" strokeWidth="1.2" />
        {range(13).map((i) => {
          const [x, y] = onCurve((i + 0.5) / 13, 0, 10, 200, 60, 400, 10)
          return <g key={i}><circle cx={x} cy={y + 6} r="5" fill={['#ffd36b', '#ec207a', '#00a9a6'][i % 3]} stroke={OUTLINE} strokeWidth="1.2" /><circle className="inv-twinkle" style={{ animationDelay: `${-i * 0.25}s` }} cx={x} cy={y + 6} r="9" fill="#ffd36b" opacity="0.25" /></g>
        })}
        <Sparkle x={36} y={70} r={10} colour="#ec207a" />
        <Sparkle x={364} y={70} r={10} colour="#00a9a6" />
      </>
    ),
    back: <Confetti colours={['#ec207a', '#00a9a6', '#ffd36b']} count={28} opacity={0.35} />,
    bottom: <g transform="translate(200 126) scale(0.78) translate(-200 -126)"><Cake x={200} y={126} colours={c} outline={OUTLINE} /></g>,
  }),
  roses: (c) => ({
    top: (
      <>
        <Rose x={30} y={26} r={20} colour="#c81d4e" leaf={c.accent2} outline={c.ink} />
        <Rose x={68} y={14} r={14} colour="#f27a9b" leaf={c.accent2} outline={c.ink} />
        <Rose x={22} y={66} r={13} colour="#f27a9b" leaf={c.accent2} outline={c.ink} />
        <Rose x={370} y={26} r={20} colour="#c81d4e" leaf={c.accent2} outline={c.ink} />
        <Rose x={332} y={14} r={14} colour="#f27a9b" leaf={c.accent2} outline={c.ink} />
        <Rose x={378} y={66} r={13} colour="#f27a9b" leaf={c.accent2} outline={c.ink} />
      </>
    ),
    back: (
      <g opacity="0.1" fill={c.accent}>
        {range(10).map((i) => <path key={i} transform={`translate(${30 + (i * 83) % 360} ${120 + (i * 61) % 300}) scale(0.9)`} d="M0,6 C-10,-4 -4,-12 0,-6 C4,-12 10,-4 0,6Z" />)}
      </g>
    ),
    bottom: (
      <g fill="none" strokeWidth="4">
        <circle cx="188" cy="90" r="18" stroke={c.accent} />
        <circle cx="212" cy="90" r="18" stroke="#d9a520" />
        <path d="M206,68 l6,-8 l6,8 l-6,6z" fill="#ffffff" stroke={c.ink} strokeWidth="1.5" />
        <Rose x={60} y={100} r={16} colour="#c81d4e" leaf={c.accent2} outline={c.ink} />
        <Rose x={340} y={100} r={16} colour="#c81d4e" leaf={c.accent2} outline={c.ink} />
      </g>
    ),
  }),
  lanterns: (c) => ({
    top: (
      <>
        <HangingLantern x={50} length={30} colour={c.accent} glow={c.accent} outline={c.accent} scale={0.9} />
        <HangingLantern x={100} length={62} colour={c.accent2} glow={c.accent} outline={c.accent} scale={0.75} />
        <HangingLantern x={300} length={62} colour={c.accent2} glow={c.accent} outline={c.accent} scale={0.75} />
        <path d="M360,28 a26,26 0 1,0 22,40 a20,20 0 1,1 -22,-40z" fill={c.accent} />
        <Sparkle x={330} y={34} r={6} colour={c.accent} />
        <Sparkle x={210} y={20} r={5} colour={c.ink} opacity={0.6} />
      </>
    ),
    back: (
      <>
        <path d="M60,500 V200 Q60,120 200,80 Q340,120 340,200 V500" fill="none" stroke={c.accent} strokeOpacity="0.45" strokeWidth="2" />
        <path d="M72,500 V204 Q72,132 200,94 Q328,132 328,204 V500" fill="none" stroke={c.accent} strokeOpacity="0.25" strokeWidth="1" />
        {range(16).map((i) => <Sparkle key={i} x={(i * 71) % 400} y={110 + ((i * 113) % 380)} r={i % 3 ? 2.5 : 4} colour={c.ink} opacity={0.35} />)}
      </>
    ),
    bottom: (
      <>
        {range(19).map((i) => <circle key={i} cx={20 + i * 20} cy={112} r={i % 2 ? 2 : 3} fill={c.accent} />)}
        <path d="M150,100 h100" stroke={c.accent} strokeWidth="1.5" />
        <Sparkle x={200} y={100} r={8} colour={c.accent} />
      </>
    ),
  }),
  boishakh: (c) => ({
    top: (
      <>
        <SareeBand y={0} colour={c.accent} />
        <MangoLeaves y={34} colour={c.accent2} outline="#1d5a2b" />
        <Sun x={350} y={96} r={14} colour="#ffa812" outline={c.ink} />
      </>
    ),
    back: <AlponaRing cx={200} cy={260} r={120} colour={c.accent} accent={c.accent} opacity={0.08} />,
    bottom: (
      <>
        <Kite x={60} y={40} size={22} colour={c.accent} colour2="#ffa812" outline={c.ink} rotate={-14} />
        <Kite x={346} y={34} size={18} colour="#00a9a6" colour2="#ffd36b" outline={c.ink} rotate={12} />
        <Doodle name="ilish" x={200} y={84} size={46} />
        <SareeBand y={100} colour={c.accent} height={26} />
      </>
    ),
  }),
  pitha: (c) => ({
    top: (
      <>
        <path d="M0,20 Q100,6 200,18 T400,12" fill="none" stroke={c.accent} strokeOpacity="0.35" strokeWidth="2" />
        <path d="M0,36 Q120,24 220,34 T400,28" fill="none" stroke={c.accent} strokeOpacity="0.2" strokeWidth="2" />
        <Doodle name="pitha" x={60} y={52} size={46} rotate={-8} />
        <Doodle name="cha" x={340} y={52} size={44} rotate={6} />
        <Doodle name="handi" x={200} y={34} size={36} />
      </>
    ),
    back: (
      <g fill="none" stroke={c.accent} strokeOpacity="0.12" strokeWidth="3" strokeLinecap="round">
        <path d="M100,180 c-12,-20 12,-30 0,-50 M300,200 c-12,-20 12,-30 0,-50 M200,360 c-12,-20 12,-30 0,-50" />
      </g>
    ),
    bottom: (
      <>
        <MustardField y={78} colours={c} outline={c.ink} />
        <DatePalm x={26} y={130} height={92} outline={c.ink} />
        <DatePalm x={374} y={130} height={80} outline={c.ink} flip />
      </>
    ),
  }),
  deco: (c) => ({
    top: (
      <>
        <DecoFan x={0} y={0} r={70} colour={c.accent} />
        <DecoFan x={400} y={0} r={70} colour={c.accent} rotate={90} />
        <path d="M90,18 H310 M110,26 H290" stroke={c.accent} strokeWidth="1.2" />
        <path d="M200,30 l7,8 l-7,8 l-7,-8z" fill={c.accent} />
      </>
    ),
    back: (
      <>
        <rect x="18" y="18" width="364" height="464" fill="none" stroke={c.accent} strokeOpacity="0.5" strokeWidth="1.2" />
        <rect x="26" y="26" width="348" height="448" fill="none" stroke={c.accent} strokeOpacity="0.25" strokeWidth="1" />
        {range(10).map((i) => <Sparkle key={i} x={40 + (i * 89) % 320} y={130 + ((i * 131) % 300)} r={i % 2 ? 3 : 5} colour={c.accent2} opacity={0.4} />)}
      </>
    ),
    bottom: (
      <>
        <DecoFan x={0} y={130} r={70} colour={c.accent} rotate={-90} />
        <DecoFan x={400} y={130} r={70} colour={c.accent} rotate={180} />
        <path d="M110,104 H290 M130,112 H270" stroke={c.accent} strokeWidth="1.2" />
      </>
    ),
  }),
}

// A design's three art layers, placed on a 400 x 500 card: the faint pattern behind the words, the
// top border and the bottom border (each scales to the card's width).
export function DesignLayers({ design }) {
  const art = MOTIFS[design.motif](design.colours)
  return (
    <>
      <svg aria-hidden="true" viewBox="0 0 400 500" preserveAspectRatio="xMidYMid slice" className="pointer-events-none absolute inset-0 h-full w-full">{art.back}</svg>
      <svg aria-hidden="true" viewBox="0 0 400 130" preserveAspectRatio="xMidYMin meet" className="pointer-events-none absolute inset-x-0 top-0 w-full">{art.top}</svg>
      <svg aria-hidden="true" viewBox="0 0 400 130" preserveAspectRatio="xMidYMax meet" className="pointer-events-none absolute inset-x-0 bottom-0 w-full">{art.bottom}</svg>
    </>
  )
}

// The small ornament between the title and the date.
export function Divider({ colour, className = '' }) {
  return (
    <svg viewBox="0 0 160 16" aria-hidden="true" className={className}>
      <path d="M4,8 H62 M98,8 H156" stroke={colour} strokeWidth="1.5" />
      <path d="M80,1 L87,8 L80,15 L73,8Z" fill={colour} />
      <circle cx="66" cy="8" r="2.2" fill={colour} />
      <circle cx="94" cy="8" r="2.2" fill={colour} />
    </svg>
  )
}
