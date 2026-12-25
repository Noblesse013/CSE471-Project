// Soft background music for an opened invitation: a gentle bell tune on a five-note scale, made in
// the browser with the Web Audio API (no sound file, nothing downloaded). It only plays after the
// guest presses Play, and stops when they press it again or leave the page.

// The tune: note numbers on the scale (0 = the home note), or null for a rest. Eight bars of four.
export const TUNE = [
  0, 2, 4, null, 3, 4, 2, null, 0, 2, 3, 4, 5, null, 4, null,
  4, 3, 2, null, 3, 2, 0, null, 1, 2, 4, 2, 0, null, null, null,
]
const SCALE = [0, 2, 4, 7, 9, 12] // a major pentatonic, in semitones above the home note
const HOME_HZ = 293.66 // D4
const STEP_S = 0.36

// The frequency of a scale note.
export function noteHz(note) {
  return HOME_HZ * 2 ** (SCALE[note] / 12)
}

export function createMusic() {
  const AudioContext = window.AudioContext || window.webkitAudioContext
  if (!AudioContext) return null
  let context = null
  let timer = null
  let step = 0
  let nextAt = 0

  function bell(hz, at) {
    const gain = context.createGain()
    gain.gain.setValueAtTime(0.0001, at)
    gain.gain.exponentialRampToValueAtTime(0.09, at + 0.02)
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.4)
    gain.connect(context.destination)
    for (const [type, mult, level] of [['sine', 1, 1], ['triangle', 2, 0.25]]) {
      const osc = context.createOscillator()
      const g = context.createGain()
      osc.type = type
      osc.frequency.value = hz * mult
      g.gain.value = level
      osc.connect(g).connect(gain)
      osc.start(at)
      osc.stop(at + 1.5)
    }
  }

  // Schedules the notes due in the next half second, a little ahead, so the timing stays even.
  function schedule() {
    while (nextAt < context.currentTime + 0.5) {
      const note = TUNE[step % TUNE.length]
      if (note !== null) bell(noteHz(note), nextAt)
      if (step % 4 === 0) bell(noteHz(0) / 2, nextAt) // a low note on each beat
      nextAt += STEP_S
      step += 1
    }
  }

  return {
    start() {
      if (!context) context = new AudioContext()
      context.resume()
      nextAt = context.currentTime + 0.05
      clearInterval(timer)
      timer = setInterval(schedule, 120)
      schedule()
    },
    stop() {
      clearInterval(timer)
      timer = null
      if (context) context.suspend()
    },
    close() {
      clearInterval(timer)
      if (context) context.close()
      context = null
    },
  }
}
