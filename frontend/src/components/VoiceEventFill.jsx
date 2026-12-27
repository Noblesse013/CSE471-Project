import { useEffect, useRef, useState } from 'react'
import { ApiError, api } from '../lib/api.js'
import { voiceChoices, voicePatch } from '../lib/voiceEvent.js'
import { MAX_SECONDS, canRecord, formatSeconds, microphoneProblem, startRecording, toWav } from '../lib/voiceRecorder.js'
import AiUsage from './AiUsage.jsx'

// "Speak your event" on the create-event form: the host describes the event out loud, in Bangla or
// English, AI picks out the details (POST /api/ai/event-from-voice), and the host ticks the ones
// that go into the form. Nothing is saved until the host creates the event as usual.
//
//   <VoiceEventFill values={values} dietLabels={{ halal: 'Halal' }} onFill={(patch) => …} />
const EXAMPLE = 'দুইশো জন, চট্টগ্রামে গায়ে হলুদ, ১৫ মার্চ সন্ধ্যা ৭টায়, হোটেল আগ্রাবাদে, তিন লাখ টাকা বাজেট'
const BARS = [0.55, 0.85, 1, 0.75, 0.5]
const FREE_TEXT = new Set(['title', 'venue'])

function MicIcon({ className = 'size-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className}>
      <rect x="9" y="2.5" width="6" height="12" rx="3" />
      <path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21M8.5 21h7" />
    </svg>
  )
}

export default function VoiceEventFill({ values, dietLabels = {}, onFill }) {
  const [supported] = useState(canRecord)
  // idle | starting (asking for the microphone) | recording | sending | review | done
  const [phase, setPhase] = useState('idle')
  const [seconds, setSeconds] = useState(0)
  const [level, setLevel] = useState(0)
  const [error, setError] = useState(null)
  const [heard, setHeard] = useState(null) // { transcript, fields, message }
  const [ticked, setTicked] = useState(() => new Set())
  const [filledCount, setFilledCount] = useState(0)
  const [aiRuns, setAiRuns] = useState(0)
  const recording = useRef(null)
  const frame = useRef(0)
  const latestValues = useRef(values)

  useEffect(() => { latestValues.current = values }, [values])
  // Leaving the page mid-recording lets go of the microphone.
  useEffect(() => () => {
    cancelAnimationFrame(frame.current)
    recording.current?.cancel()
  }, [])

  if (!supported) {
    return (
      <p className="card-muted flex items-center gap-2 px-4 py-3 text-xs text-gray-600">
        <MicIcon className="size-4 shrink-0" />
        Speaking your event needs a browser that can record sound, on a secure (https) page. You can type the details below.
      </p>
    )
  }

  // Worked out again on every change, so a field the host types in meanwhile drops out or shows what it replaces.
  const choices = heard ? voiceChoices(heard.fields, values, dietLabels) : []

  async function start() {
    setError(null)
    setHeard(null)
    setFilledCount(0)
    setSeconds(0)
    setPhase('starting')
    try {
      recording.current = await startRecording()
    } catch (problem) {
      setPhase('idle')
      setError(microphoneProblem(problem))
      return
    }
    setPhase('recording')
    const tick = () => {
      if (!recording.current) return
      const elapsed = recording.current.elapsed()
      setSeconds(elapsed)
      setLevel(recording.current.level())
      if (elapsed >= MAX_SECONDS) finish()
      else frame.current = requestAnimationFrame(tick)
    }
    tick()
  }

  function cancel() {
    cancelAnimationFrame(frame.current)
    recording.current?.cancel()
    recording.current = null
    setPhase('idle')
  }

  async function finish() {
    cancelAnimationFrame(frame.current)
    const current = recording.current
    recording.current = null
    if (!current) return
    if (current.elapsed() < 1.5) {
      current.cancel()
      setPhase('idle')
      setError('That was too short. Press the button, then say the details of your event.')
      return
    }
    setPhase('sending')
    try {
      const wav = await toWav(await current.stop())
      const form = new FormData()
      form.append('audio', wav, 'event.wav')
      const { data, message } = await api('/api/ai/event-from-voice', { method: 'POST', body: form })
      const offered = voiceChoices(data.fields, latestValues.current, dietLabels)
      setTicked(new Set(offered.filter((choice) => choice.checked).map((choice) => choice.key)))
      setHeard({ ...data, message })
      setPhase('review')
    } catch (problem) {
      setError(problem instanceof ApiError ? problem.message : "That recording couldn't be read. Please try again.")
      setPhase('idle')
    } finally {
      setAiRuns((n) => n + 1)
    }
  }

  function toggle(key) {
    setTicked((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  function use() {
    const patch = voicePatch(choices, ticked)
    onFill(patch)
    setFilledCount(Object.keys(patch).length)
    setHeard(null)
    setPhase('done')
  }

  const pickedCount = choices.filter((choice) => ticked.has(choice.key)).length
  const busy = phase === 'starting' || phase === 'sending'

  return (
    <section aria-labelledby="voice-title" className="ai-surface p-4 sm:p-5">
      <div className="flex flex-wrap items-start gap-3">
        <span
          aria-hidden="true"
          className={`grid size-11 shrink-0 place-items-center rounded-full border-2 border-ink text-white transition-colors ${phase === 'recording' ? 'bg-brand-700 motion-safe:animate-pulse' : 'bg-turquoise-dark'}`}
        >
          <MicIcon />
        </span>
        <div className="min-w-0 flex-1">
          <h2 id="voice-title" className="text-lg">Speak your event</h2>
          <p className="text-sm text-gray-700">
            Say it in Bangla or English: the kind of event, the date, the place, how many guests and the budget. AI fills in the form, and you check it.
          </p>
          <p className="mt-1 text-xs text-gray-600">
            Try: <q lang="bn" data-no-translate className="font-medium text-ink">{EXAMPLE}</q>
          </p>
        </div>
      </div>

      <div className="mt-4" aria-live="polite">
        {(phase === 'idle' || phase === 'done' || phase === 'starting') && (
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" onClick={start} disabled={busy} className="btn btn-ai">
              {phase === 'starting' ? 'Waiting for the microphone…' : phase === 'done' ? 'Speak again' : 'Start speaking'}
            </button>
            {phase === 'starting' && <span className="text-xs text-gray-600">If your browser asks, allow the microphone.</span>}
            {phase === 'done' && (
              <span className="flex items-center gap-1.5 text-sm font-medium text-turquoise-dark">
                <span aria-hidden="true">✓</span>
                <span>Filled {filledCount} details from your recording. Check them before you create the event.</span>
              </span>
            )}
          </div>
        )}

        {phase === 'recording' && (
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-4">
              <span className="flex items-center gap-2 text-sm font-semibold text-brand-800">
                <span aria-hidden="true" className="size-2.5 rounded-full bg-red-600 motion-safe:animate-pulse" />
                Listening… {formatSeconds(seconds)} / {formatSeconds(MAX_SECONDS)}
              </span>
              <span aria-hidden="true" className="flex h-7 items-center gap-1">
                {BARS.map((weight, i) => (
                  <span
                    key={i}
                    className="w-1.5 rounded-full bg-turquoise-dark transition-[height] duration-75"
                    style={{ height: `${Math.max(12, Math.min(100, level * weight * 130))}%` }}
                  />
                ))}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-ink/10" aria-hidden="true">
              <div className="h-full rounded-full bg-turquoise-dark" style={{ width: `${Math.min(100, (seconds / MAX_SECONDS) * 100)}%` }} />
            </div>
            <div className="flex flex-wrap gap-3">
              <button type="button" onClick={finish} className="btn btn-primary">Done, fill the form</button>
              <button type="button" onClick={cancel} className="btn btn-ghost">Cancel</button>
            </div>
          </div>
        )}

        {phase === 'sending' && (
          <p className="flex items-center gap-2 text-sm font-medium text-turquoise-dark">
            <span aria-hidden="true" className="size-4 rounded-full border-2 border-turquoise-dark border-t-transparent motion-safe:animate-spin" />
            AI is listening to your recording…
          </p>
        )}

        {phase === 'review' && heard && (
          <div className="space-y-4">
            <div>
              <p className="text-xs font-semibold tracking-wide text-gray-600 uppercase">AI heard</p>
              <blockquote data-no-translate className="mt-1 rounded-[10px] border-2 border-ink/15 bg-white px-3 py-2 text-sm text-ink italic">
                “{heard.transcript || '…'}”
              </blockquote>
            </div>

            {choices.length === 0 ? (
              <p className="text-sm text-gray-700">
                {heard.found.length ? 'Your form already has everything AI heard.' : heard.message}
              </p>
            ) : (
              <fieldset>
                <legend className="text-sm font-semibold text-ink">Pick what goes into the form</legend>
                <ul className="mt-2 divide-y divide-ink/10 rounded-[10px] border-2 border-ink/15 bg-white">
                  {choices.map((choice) => (
                    <li key={choice.key}>
                      <label className="flex cursor-pointer items-start gap-3 px-3 py-2.5 hover:bg-butter/40">
                        <input
                          type="checkbox"
                          checked={ticked.has(choice.key)}
                          onChange={() => toggle(choice.key)}
                          className="mt-1 size-4 accent-turquoise-dark"
                        />
                        <span className="min-w-0 flex-1 text-sm">
                          <span className="block text-xs text-gray-600">{choice.label}</span>
                          {/* The title and venue are the host's own words: shown exactly as they go into the form. */}
                          <span data-no-translate={FREE_TEXT.has(choice.key) || undefined} className="block font-semibold break-words text-ink">{choice.shown}</span>
                          {choice.current && (FREE_TEXT.has(choice.key) ? (
                            <span className="block text-xs text-gray-500">
                              <span>Replaces:</span> <span data-no-translate>{choice.current}</span>
                            </span>
                          ) : (
                            <span className="block text-xs text-gray-500">Replaces: {choice.current}</span>
                          ))}
                          {choice.timeGuessed && (
                            <span className="block text-xs text-amber-800">No time was said, so 6:00 pm was put in. Change it if needed.</span>
                          )}
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              </fieldset>
            )}

            <div className="flex flex-wrap gap-3">
              {choices.length > 0 && (
                <button type="button" onClick={use} disabled={pickedCount === 0} className="btn btn-primary">
                  Put {pickedCount} in the form
                </button>
              )}
              <button type="button" onClick={start} className="btn btn-secondary">Speak again</button>
              <button type="button" onClick={() => { setHeard(null); setPhase('idle') }} className="btn btn-ghost">Discard</button>
            </div>
          </div>
        )}

        {error && <p role="alert" className="field-error">{error}</p>}
      </div>

      <div className="mt-4 space-y-1 border-t border-dashed border-turquoise-dark/30 pt-3">
        <p className="text-xs text-gray-600">
          Your recording is sent to Google Gemini to be understood. Utshob doesn't keep it. Up to {MAX_SECONDS} seconds.
        </p>
        <AiUsage refreshKey={aiRuns} />
      </div>
    </section>
  )
}
