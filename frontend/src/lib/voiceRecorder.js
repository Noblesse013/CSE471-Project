// Records the host's voice for "Speak your event" and turns it into the WAV file the server reads
// (backend/utils/aiVoiceEvent.js).
//
//   const recording = await startRecording()        // asks for the microphone
//   recording.level()                               // 0..1, for the sound bars
//   recording.elapsed()                             // seconds since it started
//   const blob = await recording.stop()             // what the browser recorded (WebM, MP4, Ogg…)
//   const wav = await toWav(blob)                   // 16 kHz mono WAV, about 2 MB a minute
//
// Browsers record in their own formats (Chrome WebM, Safari MP4), and not all of them are formats
// Gemini reads, so the recording is decoded and saved again as plain WAV before it is sent.

export const MAX_SECONDS = 60
export const WAV_SAMPLE_RATE = 16000

// The microphone works only on a secure page (https, or localhost while developing).
export function canRecord() {
  return typeof window !== 'undefined' && window.isSecureContext && Boolean(navigator.mediaDevices?.getUserMedia)
    && typeof window.MediaRecorder === 'function'
}

// What went wrong with the microphone, in words a host understands.
export function microphoneProblem(error) {
  const name = error && error.name
  if (name === 'NotAllowedError' || name === 'SecurityError') {
    return 'The microphone is blocked for this site. Allow it in the address bar, or type the details below.'
  }
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return 'No microphone was found on this device.'
  if (name === 'NotReadableError') return 'Another app is using the microphone. Close it and try again.'
  return "The recording didn't work. Try again, or type the details below."
}

export async function startRecording() {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } })
  const recorder = new MediaRecorder(stream)
  const chunks = []
  recorder.ondataavailable = (event) => { if (event.data && event.data.size) chunks.push(event.data) }

  // The sound bars: how loud the microphone is right now.
  const context = new AudioContext()
  const analyser = context.createAnalyser()
  analyser.fftSize = 512
  context.createMediaStreamSource(stream).connect(analyser)
  const samples = new Float32Array(analyser.fftSize)

  const release = () => {
    stream.getTracks().forEach((track) => track.stop())
    context.close().catch(() => {})
  }
  const finished = new Promise((resolve, reject) => {
    recorder.onstop = () => { release(); resolve(new Blob(chunks, { type: recorder.mimeType || 'audio/webm' })) }
    recorder.onerror = (event) => { release(); reject(event.error || new Error('recording failed')) }
  })
  recorder.start(250)
  const startedAt = performance.now()

  return {
    elapsed: () => (performance.now() - startedAt) / 1000,
    level() {
      analyser.getFloatTimeDomainData(samples)
      let sum = 0
      for (const sample of samples) sum += sample * sample
      return Math.min(1, Math.sqrt(sum / samples.length) * 4)
    },
    stop() {
      if (recorder.state !== 'inactive') recorder.stop()
      return finished
    },
    // Throws the recording away.
    cancel() {
      recorder.onstop = release
      if (recorder.state !== 'inactive') recorder.stop()
      else release()
    },
  }
}

// A browser recording -> a 16 kHz mono WAV Blob.
export async function toWav(blob, sampleRate = WAV_SAMPLE_RATE) {
  const decoder = new AudioContext()
  let audio
  try {
    audio = await decoder.decodeAudioData(await blob.arrayBuffer())
  } finally {
    decoder.close().catch(() => {})
  }
  const length = Math.max(1, Math.ceil(audio.duration * sampleRate))
  const offline = new OfflineAudioContext(1, length, sampleRate)
  const source = offline.createBufferSource()
  source.buffer = audio
  source.connect(offline.destination)
  source.start()
  const rendered = await offline.startRendering()
  return new Blob([encodeWav(rendered.getChannelData(0), sampleRate)], { type: 'audio/wav' })
}

// Samples from -1 to 1 -> the bytes of a 16-bit mono PCM WAV file.
export function encodeWav(samples, sampleRate) {
  const dataBytes = samples.length * 2
  const buffer = new ArrayBuffer(44 + dataBytes)
  const view = new DataView(buffer)
  const text = (offset, value) => { for (let i = 0; i < value.length; i++) view.setUint8(offset + i, value.charCodeAt(i)) }
  text(0, 'RIFF')
  view.setUint32(4, 36 + dataBytes, true)
  text(8, 'WAVE')
  text(12, 'fmt ')
  view.setUint32(16, 16, true) // the size of this format block
  view.setUint16(20, 1, true) // plain PCM
  view.setUint16(22, 1, true) // mono
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * 2, true) // bytes per second
  view.setUint16(32, 2, true) // bytes per sample
  view.setUint16(34, 16, true) // bits per sample
  text(36, 'data')
  view.setUint32(40, dataBytes, true)
  for (let i = 0; i < samples.length; i++) {
    const sample = Math.max(-1, Math.min(1, samples[i]))
    view.setInt16(44 + i * 2, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true)
  }
  return buffer
}

// 75 -> "1:15"
export function formatSeconds(seconds) {
  const whole = Math.max(0, Math.floor(seconds))
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`
}
