<script lang="ts">
  import { onMount } from 'svelte'
  import { startPlayback } from '../../playback.ts'
  import { profiles } from '../../speech.ts'
  import { languages, names } from './languages.ts'
  import { choices, loadPreferences, preferences, savePreferences } from './preferences.ts'

  const localStats = 'Local preview · No uploads'
  let main: HTMLElement
  let canvas: HTMLCanvasElement
  let prefs = $state(preferences())
  let status = $state('Start to preview this tab with a delay.')
  let stats = $state(localStats)
  let notice = $state('')
  let subtitle = $state('')
  let visible = $state(false)
  let translate = $state(false)
  let key = $state('')
  let stop = $state<(() => void) | undefined>()
  const running = $derived(!!stop)

  onMount(() => {
    try {
      prefs = loadPreferences()
    } catch {
      status = 'Could not load preferences. Using defaults.'
    }
    return () => stop?.()
  })

  // Only persist the controls in prefs. Translation is opt-in for each window.
  $effect(() => {
    try {
      savePreferences(prefs)
    } catch {
      stats = 'Preferences unavailable in this window.'
    }
  })

  function changeProfile(event: Event & { currentTarget: HTMLSelectElement }) {
    const profile = event.currentTarget.value as keyof typeof profiles
    prefs.delay = profiles[profile].delay
    if (profile === 'quality' && Number(prefs.memory) < 2048) prefs.memory = '2048'
  }

  function toggle() {
    if (stop) return stop()
    const model = prefs.model || prefs.custom.trim()
    if (translate && !/^[a-zA-Z0-9._~-]+$/.test(key.trim())) {
      status = 'Enter a valid OpenRouter API key.'
      return
    }
    if (translate && !model) {
      status = 'Choose an audio model.'
      return
    }
    const ctx = canvas.getContext('2d', { alpha: false })!
    const measure = document.createElement('canvas').getContext('2d')!
    measure.font = '600 100px system-ui'
    status = 'Connecting…'
    if (translate) stats = 'OpenRouter · Waiting for speech'
    stop = startPlayback({
      seconds: prefs.delay,
      memoryMiB: Number(prefs.memory),
      profile: prefs.profile,
      qualityDuration: () => prefs.qualityDuration,
      speed: () => Number(prefs.speed),
      translation: translate ? {
        key: key.trim(), model, preset: prefs.preset,
        source: prefs.source && names.of(prefs.source)!,
        target: names.of(prefs.target)!
      } : undefined
    }, {
      measure: text => measure.measureText(text).width / 100,
      frame(frame) {
        if (canvas.width !== frame.displayWidth || canvas.height !== frame.displayHeight) {
          canvas.width = frame.displayWidth
          canvas.height = frame.displayHeight
        }
        ctx.drawImage(frame, 0, 0)
        visible = true
      },
      status: text => status = text,
      stats: text => stats = text,
      notice: text => notice = text,
      subtitle: text => subtitle = text,
      stopped(message) {
        stop = undefined
        visible = false
        canvas.width = 0
        notice = subtitle = ''
        status = message
        stats = localStats
        if (document.fullscreenElement) void document.exitFullscreen()
      }
    })
  }
</script>

<svelte:window onpagehide={() => stop?.()} />

{#snippet languageOptions()}
  {#each languages as { code, name }}
    <option value={code}>{name}</option>
  {/each}
{/snippet}

<header><strong>Bladdy <span>Sync</span></strong><small id="stats">{stats}</small></header>
<main bind:this={main}>
  <canvas bind:this={canvas} hidden={!visible}></canvas>
  <div id="notice" role="status">{notice}</div>
  <div id="status" role="status">{status}</div>
  <div id="captions" dir="auto"><bdi id="stable">{subtitle}</bdi></div>
</main>
<section>
  <label><input id="translate" type="checkbox" bind:checked={translate} disabled={running} onchange={() => key = ''}> Translate with OpenRouter</label>
  <fieldset hidden={!translate} disabled={running}>
    <select id="source" bind:value={prefs.source} aria-label="Source language"><option value="">Detect language</option>{@render languageOptions()}</select>
    → <select id="target" bind:value={prefs.target} aria-label="Target language">{@render languageOptions()}</select>
    <select id="model" bind:value={prefs.model} aria-label="Audio model">
      {#each choices.model as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <input id="custom" hidden={!!prefs.model} bind:value={prefs.custom} aria-label="Custom model ID" placeholder="provider/model">
    <select id="profile" onchange={changeProfile} bind:value={prefs.profile} aria-label="Translation profile">
      {#each choices.profile as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <select id="preset" bind:value={prefs.preset} aria-label="Context">
      {#each choices.preset as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <input id="key" bind:value={key} type="password" autocomplete="off" placeholder="OpenRouter API key" aria-label="OpenRouter API key">
    <small>Start sends tab audio to OpenRouter and uses your credits. Key kept in this window only.</small>
  </fieldset>
  <div id="reading" hidden={!translate}>Subtitle duration
    <select id="qualityDuration" bind:value={prefs.qualityDuration} aria-label="Subtitle duration" hidden={prefs.profile !== 'quality'}>
      {#each choices.qualityDuration as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <select id="speed" bind:value={prefs.speed} hidden={prefs.profile === 'quality'} aria-label="Subtitle duration">
      {#each choices.speed as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
  </div>
</section>
<footer>
  <label>Delay <input type="range" min="0.5" max="30" step="0.25" bind:value={prefs.delay} disabled={running}> <output>{prefs.delay.toFixed(2)} s</output></label>
  <label>RAM limit <select id="memory" bind:value={prefs.memory} disabled={running}>
    {#each choices.memory as [value, label]}
      <option {value}>{label}</option>
    {/each}
  </select></label>
  <button id="full" disabled={!visible} onclick={() => main.requestFullscreen()}>Fullscreen</button>
  <button id="toggle" onclick={toggle}>{running ? 'Stop' : 'Start'}</button>
</footer>
