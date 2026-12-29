<script lang="ts">
  import Duration from '../../Duration.svelte'
  import { onMount } from 'svelte'
  import { startPlayback } from '../../playback.ts'
  import { names } from '../../languages.ts'
  import { preferences, styleStorage, subtitleStyle, type Session } from '../../preferences.ts'

  const localStats = 'Local preview · No uploads'
  let main: HTMLElement
  let canvas: HTMLCanvasElement
  let prefs = $state(preferences())
  let status = $state('Connecting…')
  let stats = $state(localStats)
  let notice = $state('')
  let subtitle = $state('')
  let visible = $state(false)
  let captionsEnabled = $state(false)
  let barHeight = $state(0)
  let controls = $state(false)
  let showStats = $state(false)
  let style = $state(subtitleStyle())
  let stop = $state<(() => void) | undefined>()
  const running = $derived(!!stop)

  onMount(() => {
    try {
      style = subtitleStyle(JSON.parse(localStorage.getItem(styleStorage) || '{}'))
    } catch {
      notice = 'Could not load subtitle settings.'
    }
    void connect()
    return () => stop?.()
  })

  $effect(() => {
    try {
      localStorage.setItem(styleStorage, JSON.stringify(style))
    } catch {
      notice = 'Could not save subtitle settings.'
    }
  })

  async function connect() {
    const session: Session | undefined = await chrome.runtime.sendMessage('session').catch(() => undefined)
    if (!session) {
      status = 'Start Sync again from the video tab.'
      return
    }
    prefs = session.prefs
    const key = session.key
    captionsEnabled = !!key
    const model = prefs.model || prefs.custom.trim()
    const ctx = canvas.getContext('2d', { alpha: false })!
    const measure = document.createElement('canvas').getContext('2d')!
    measure.font = '600 100px system-ui'
    if (captionsEnabled) stats = 'OpenRouter · Waiting for speech'
    stop = startPlayback({
      seconds: prefs.delay,
      memoryMiB: Number(prefs.memory),
      profile: prefs.profile,
      qualityDuration: () => prefs.qualityDuration,
      speed: () => Number(prefs.speed),
      translation: key ? {
        key, model, preset: prefs.preset,
        source: prefs.source && names.of(prefs.source)!,
        target: prefs.mode === 'translate' ? names.of(prefs.target)! : undefined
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
        controls = false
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

<main bind:this={main}>
  <canvas bind:this={canvas} hidden={!visible}></canvas>
  <div id="status" role="status">{status}</div>
  <div id="captions" dir="auto" style:bottom={`max(${style.position}%, ${controls ? barHeight + 20 : 0}px)`} style:color={style.color}
    style:font-size={`calc(min(2.85vw, 46px) * ${style.size / 100})`}>
    <bdi id="stable" style:background-color={`rgb(0 0 0 / ${style.opacity}%)`}>{subtitle}</bdi>
  </div>
  <header>
    <button aria-controls="controls" aria-expanded={controls} onclick={() => controls = !controls}>Controls</button>
    <button aria-controls="stats" aria-expanded={showStats} onclick={() => showStats = !showStats}>Stats</button>
  </header>
  <aside id="stats" hidden={!showStats}>{stats}</aside>
  <div id="notice" role="status">{notice}</div>
  <footer bind:offsetHeight={barHeight} id="controls" hidden={!controls}>
    {#if captionsEnabled}
      <label>Size <input id="size" type="range" min="60" max="160" step="5" bind:value={style.size}></label>
      <label>Color <input id="color" type="color" bind:value={style.color}></label>
      <label>Background <input id="opacity" type="range" min="0" max="100" bind:value={style.opacity}></label>
      <label>Position <input id="position" type="range" min="0" max="75" bind:value={style.position}></label>
      <label>Duration
        <Duration bind:prefs />
      </label>
    {/if}
    <button id="full" disabled={!visible} onclick={() => document.fullscreenElement ? document.exitFullscreen() : main.requestFullscreen()}>Fullscreen</button>
    <button id="toggle" disabled={!running} onclick={() => stop?.()}>Stop</button>
  </footer>
</main>
