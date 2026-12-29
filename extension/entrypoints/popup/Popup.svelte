<script lang="ts">
  import Brand from '../../Brand.svelte'
  import Duration from '../../Duration.svelte'
  import { profiles } from '../../speech.ts'
  import { languages } from '../../languages.ts'
  import { choices, loadPreferences, preferences, savePreferences, keyStorage } from '../../preferences.ts'

  let prefs = $state(preferences())
  let status = $state('')
  let captionsEnabled = $state(false)
  let key = $state('')
  let remember = $state(false)
  let starting = $state(false)
  try {
    prefs = loadPreferences()
    const savedKey = localStorage.getItem(keyStorage) ?? ''
    key = savedKey
    remember = !!savedKey
  } catch {
    status = 'Could not load preferences.'
  }

  $effect(() => {
    try {
      if (remember && key.trim()) localStorage.setItem(keyStorage, key.trim())
      else localStorage.removeItem(keyStorage)
      savePreferences(prefs)
    } catch {
      status = 'Could not update local storage.'
    }
  })

  function changeProfile(event: Event & { currentTarget: HTMLSelectElement }) {
    const profile = event.currentTarget.value as keyof typeof profiles
    prefs.delay = profiles[profile].delay
    if (profile === 'quality' && Number(prefs.memory) < 2048) prefs.memory = '2048'
  }


  async function start() {
    if (captionsEnabled && !/^[a-zA-Z0-9._~-]+$/.test(key.trim())) {
      status = 'Enter a valid OpenRouter API key.'
      return
    }
    if (captionsEnabled && !prefs.model && !prefs.custom.trim()) {
      status = 'Choose an audio model.'
      return
    }
    starting = true
    try {
      const [tab] = await chrome.tabs.query({ active: true, currentWindow: true })
      const opened = await chrome.runtime.sendMessage({
        type: 'start', source: tab.id, session: { prefs, key: captionsEnabled ? key.trim() : undefined }
      })
      if (!opened) throw new Error()
      window.close()
    } catch {
      starting = false
      status = 'Could not open Sync. Try again from the video tab.'
    }
  }
</script>

<header><Brand /></header>
{#snippet languageOptions()}
  {#each languages as { code, name }}
    <option value={code}>{name}</option>
  {/each}
{/snippet}
{#snippet options(list: readonly (readonly [string, string])[])}
  {#each list as [value, label]}
    <option {value}>{label}</option>
  {/each}
{/snippet}

<label class="band"><input id="captions" type="checkbox" bind:checked={captionsEnabled} onchange={() => { if (!remember) key = '' }}> Captions with OpenRouter</label>
<main>
  <fieldset hidden={!captionsEnabled} aria-label="Caption settings">
    <label class="field">Mode
      <select id="mode" bind:value={prefs.mode}>{@render options(choices.mode)}</select>
    </label>
    <label class="field">Audio model
      <select id="model" bind:value={prefs.model}>{@render options(choices.model)}</select>
    </label>
    <label class="field wide" hidden={!!prefs.model}>Custom model ID
      <input id="custom" bind:value={prefs.custom} placeholder="provider/model">
    </label>
    <label class={['field', prefs.mode === 'transcribe' && 'wide']}>Source language
      <select id="source" bind:value={prefs.source}><option value="">Detect language</option>{@render languageOptions()}</select>
    </label>
    {#if prefs.mode === 'translate'}
      <label class="field">Target language
        <select id="target" bind:value={prefs.target}>{@render languageOptions()}</select>
      </label>
    {/if}
    <label class="field">Profile
      <select id="profile" onchange={changeProfile} bind:value={prefs.profile}>{@render options(choices.profile)}</select>
    </label>
    <div class="field"><span>Subtitle duration</span>
      <Duration bind:prefs />
    </div>
    <label class="field">Context
      <select id="preset" bind:value={prefs.preset}>{@render options(choices.preset)}</select>
    </label>
    <label class="field">OpenRouter API key
      <input id="key" bind:value={key} type="password" autocomplete="off">
    </label>
    <label class="check wide"><input id="remember" type="checkbox" bind:checked={remember}> Remember key on this device</label>
    <small>Start Sync sends tab audio to OpenRouter and uses your credits.</small>
  </fieldset>
  <div class="panel">
    <label class="row"><span>Delay</span> <input type="range" min="0.5" max="30" step="0.25" bind:value={prefs.delay}> <output>{prefs.delay.toFixed(2)} s</output></label>
    <label class="row"><span>RAM limit</span> <select id="memory" bind:value={prefs.memory}>{@render options(choices.memory)}</select></label>
  </div>
  <div class="actions">
    <div role="alert">{status}</div>
    <button id="start" class="primary" disabled={starting} onclick={start}>Start Sync</button>
  </div>
</main>
