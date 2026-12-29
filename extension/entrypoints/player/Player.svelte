<script lang="ts">
  import Brand from '../../Brand.svelte'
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
  let ratio = $state(16 / 9)
  let fullscreen = $state(false)
  let idle = $state(false)
  let idleTimer: ReturnType<typeof setTimeout>
  // Kept in memory so playback can restart after a stop.
  let start = $state<(() => void) | undefined>()
  const running = $derived(!!stop)

  // In fullscreen the toolbar gets out of the way until the pointer moves.
  function wake() {
    idle = false
    clearTimeout(idleTimer)
    if (fullscreen) idleTimer = setTimeout(() => idle = true, 2500)
  }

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
    start = () => {
      status = 'Connecting…'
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
            ratio = frame.displayWidth / frame.displayHeight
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
    start()
  }
</script>

<svelte:window onpagehide={() => stop?.()} onpointermove={wake} onkeydown={wake} />
<svelte:document onfullscreenchange={() => { fullscreen = !!document.fullscreenElement; wake() }} />

<main bind:this={main} class={{ fullscreen, idle }}>
  <header>
    <div class="mast"><Brand /></div>
    <div class="band">
      <span id="state" data-state={visible ? 'playing' : running ? 'buffering' : 'stopped'}>{visible ? 'Playing' : running ? 'Buffering' : 'Not playing'}</span>
      <button aria-controls="stats" aria-expanded={showStats} onclick={() => showStats = !showStats}>Stats</button>
      {#if captionsEnabled}
        <button aria-controls="controls" aria-expanded={controls} disabled={!running} onclick={() => controls = !controls}>Controls</button>
      {/if}
      <button id="full" disabled={!visible} onclick={() => fullscreen ? document.exitFullscreen() : main.requestFullscreen()}>{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</button>
      <button id="toggle" disabled={!start} onclick={() => running ? stop?.() : start?.()}>{running ? 'Stop' : 'Start'}</button>
    </div>
    <aside id="stats" hidden={!showStats}>{stats}</aside>
  </header>
  <div id="notice" role="status">{notice}</div>
  <section class="stage">
    <div class="screen" style:--ratio={ratio}>
      <canvas bind:this={canvas} hidden={!visible}></canvas>
      <div id="status" role="status" hidden={visible}>{status}</div>
      <div id="captions" dir="auto" style:bottom={`max(${style.position}%, ${fullscreen && controls ? barHeight + 20 : 0}px)`} style:color={style.color}
        style:font-size={`calc(min(2.85cqw, 46px) * ${style.size / 100})`}>
        <bdi id="stable" style:background-color={`rgb(0 0 0 / ${style.opacity}%)`}>{subtitle}</bdi>
      </div>
    </div>
  </section>
  <footer bind:offsetHeight={barHeight} id="controls" hidden={!controls}>
    <label class="field">Size <input id="size" type="range" min="60" max="160" step="5" bind:value={style.size}></label>
    <label class="field">Background <input id="opacity" type="range" min="0" max="100" bind:value={style.opacity}></label>
    <label class="field">Position <input id="position" type="range" min="0" max="75" bind:value={style.position}></label>
    <label class="field">Color <input id="color" type="color" bind:value={style.color}></label>
    <div class="field"><span>Subtitle duration</span>
      <Duration bind:prefs />
    </div>
  </footer>
</main>
