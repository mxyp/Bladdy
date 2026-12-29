import { defaultTarget, languages } from './languages.ts'

export const choices = {
  mode: [
    ['translate', 'Translate'],
    ['transcribe', 'Original language']
  ],
  model: [
    ['google/gemini-3.1-flash-lite', 'Gemini 3.1 Flash Lite'],
    ['google/gemini-3.8-flash', 'Gemini 3.8 Flash'],
    ['qwen/qwen3.8-omni-flash', 'Qwen3.8 Omni Flash'],
    ['openai/gpt-audio-mini', 'GPT Audio Mini'],
    ['', 'Custom model…']
  ],
  profile: [
    ['natural', 'Natural'],
    ['quality', 'Quality'],
    ['fast', 'Fast']
  ],
  preset: [
    ['', 'General'],
    ['Political speech', 'Political speech'],
    ['News', 'News'],
    ['Technology', 'Technology']
  ],
  qualityDuration: [
    ['adaptive', 'Adaptive · 1.5–6 s'],
    ['longer', 'Longer · 3–8 s'],
    ['extra', 'Extra long · 4–12 s']
  ],
  speed: [
    ['14', 'Adaptive'],
    ['10', 'Longer'],
    ['7', 'Extra long']
  ],
  memory: [
    ['512', '512 MiB'],
    ['1024', '1 GiB'],
    ['1536', '1.5 GiB'],
    ['2048', '2 GiB'],
    ['4096', '4 GiB'],
    ['6144', '6 GiB'],
    ['8192', '8 GiB'],
    ['12288', '12 GiB']
  ],
} as const

const storageKey = 'bladdy.preferences'
type Choice = keyof typeof choices
function choice<K extends Choice>(name: K, value: unknown, fallback = 0) {
  const options = choices[name]
  return (options.find(([id]) => id === value) ?? options[fallback])[0] as typeof choices[K][number][0]
}

export function preferences(saved: Record<string, unknown> = {}) {
  const language = (value: unknown, fallback: string) =>
    languages.find(({ code }) => code === value)?.code ?? fallback
  const delay = Number(saved.delay)
  return {
    mode: choice('mode', saved.mode),
    source: language(saved.source, ''),
    target: language(saved.target, defaultTarget),
    model: choice('model', saved.model),
    custom: typeof saved.custom === 'string' ? saved.custom : '',
    preset: choice('preset', saved.preset),
    profile: choice('profile', saved.profile),
    speed: choice('speed', saved.speed),
    qualityDuration: choice('qualityDuration', saved.qualityDuration, 1),
    memory: choice('memory', saved.memory, 2),
    delay: delay >= 0.5 && delay <= 30 ? Math.round(delay * 4) / 4 : 6
  }
}

export function loadPreferences() {
  return preferences(JSON.parse(localStorage.getItem(storageKey) || '{}'))
}

export function savePreferences(values: ReturnType<typeof preferences>) {
  localStorage.setItem(storageKey, JSON.stringify({ ...preferences(values), delay: String(values.delay) }))
}

export interface Session {
  prefs: ReturnType<typeof preferences>
  key?: string
}

export const keyStorage = 'bladdy.openrouter'
export const styleStorage = 'bladdy.subtitles'

export function subtitleStyle(saved: Record<string, unknown> = {}) {
  const within = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && value >= min && value <= max ? value : fallback
  return {
    size: within(saved.size, 60, 160, 100),
    color: typeof saved.color === 'string' && /^#[a-f0-9]{6}$/i.test(saved.color) ? saved.color : '#ffffff',
    opacity: within(saved.opacity, 0, 100, 80),
    position: within(saved.position, 0, 75, 7)
  }
}
