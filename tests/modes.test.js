import { expect, test } from 'bun:test'
import { qualityStyles } from '../extension/captions.ts'
import { translator } from '../extension/openrouter.ts'
import { loadPreferences, preferences, savePreferences } from '../extension/preferences.ts'
import { profiles, Segmenter, wav } from '../extension/speech.ts'

const presets = [
  ['', 'conversation'],
  ['News', 'attributions'],
  ['Political speech', 'party names'],
  ['Technology', 'code identifiers']
]

for (const [profile, settings] of Object.entries(profiles)) {
  for (const target of [undefined, 'Italian']) {
    test(`${profile} ${target ? 'translation' : 'transcription'} preserves language, context and timing`, async () => {
      const speech = new Segmenter(settings)
      const data = new Float32Array(320).fill(0.1).buffer
      let segment
      for (let start = 1000; start < 1000 + settings.maxMs; start += 20) {
        segment = speech.push({ start, data })
      }
      const timed = profile === 'quality'
      if (timed) segment.style = qualityStyles.longer
      const text = target ? 'Ciao' : 'Hello'
      const output = timed ? JSON.stringify([{ start: 0.2, end: 1.5, text }]) : text
      const encode = async frames => Buffer.from(wav(frames[0])).toString('base64')
      for (const [preset, hint] of presets) {
        const source = preset ? 'English' : ''
        let body
        const request = async (_, options) => {
          body = JSON.parse(options.body)
          return Response.json({ output: [{ content: [{ type: 'output_text', text: output }] }] })
        }
        const generate = translator({ key: 'dummy', model: 'custom/audio', rate: 16000, source, target, preset }, request, encode)
        const result = await generate(segment, ['Earlier'], new AbortController().signal)
        expect(body.store).toBe(false)
        expect(body.model).toBe('custom/audio')
        expect(body.instructions).toContain(hint)
        const language = source || 'the detected language'
        if (target) {
          expect(body.instructions).toContain('Translate speech from ' + language + ' into Italian')
        } else {
          expect(body.instructions).toContain('Transcribe ' + language + ' speech in the original language')
          expect(body.instructions).toContain('Do not translate')
          expect(body.instructions).not.toMatch(/Italian|target language|idiomatic/)
        }
        if (timed) {
          expect(body.instructions).toContain('JSON array')
          expect(body.instructions).toContain('3 to 8 seconds')
          expect(result).toEqual([{ start: 1200, end: 2500, text }])
        } else {
          expect(body.instructions).toContain('Return only the subtitle')
          expect(result).toBe(text)
        }
      }
    })
  }
}

test('mode switches retain preferences and exclude session data from storage', () => {
  const storage = new Map()
  const previous = globalThis.localStorage
  globalThis.localStorage = { getItem: key => storage.get(key), setItem: (key, value) => storage.set(key, value) }
  try {
    let prefs = preferences({ source: 'en', target: 'it', preset: 'News', profile: 'quality', model: '', custom: 'custom/audio' })
    expect(prefs.mode).toBe('translate')
    expect(preferences({ mode: 'invalid' }).mode).toBe('translate')
    for (const mode of ['transcribe', 'translate']) {
      const expected = { ...prefs, mode }
      savePreferences({ ...expected, audio: 'samples', transcript: 'Hello', key: 'dummy' })
      expect([...storage.values()].map(value => JSON.parse(value))).toEqual([{ ...expected, delay: String(expected.delay) }])
      prefs = loadPreferences()
      expect(prefs).toEqual(expected)
    }
  } finally {
    if (previous === undefined) delete globalThis.localStorage
    else globalThis.localStorage = previous
  }
})
