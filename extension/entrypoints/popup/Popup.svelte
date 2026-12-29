<script lang="ts">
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

<header>Bladdy <span>Sync</span></header>
{#snippet languageOptions()}
  {#each languages as { code, name }}
    <option value={code}>{name}</option>
  {/each}
{/snippet}

<section>
  <label><input id="captions" type="checkbox" bind:checked={captionsEnabled} onchange={() => { if (!remember) key = '' }}> Captions with OpenRouter</label>
  <fieldset hidden={!captionsEnabled}>
    <select class="wide" id="mode" bind:value={prefs.mode} aria-label="Caption mode">
      {#each choices.mode as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <select class={{ wide: prefs.mode === 'transcribe' }} id="source" bind:value={prefs.source} aria-label="Source language"><option value="">Detect language</option>{@render languageOptions()}</select>
    {#if prefs.mode === 'translate'}
      <select id="target" bind:value={prefs.target} aria-label="Target language">{@render languageOptions()}</select>
    {/if}
    <select id="model" bind:value={prefs.model} aria-label="Audio model">
      {#each choices.model as [value, label]}
        <option {value}>{label}</option>
      {/each}
    </select>
    <input id="custom" hidden={!!prefs.model} bind:value={prefs.custom} aria-label="Custom model ID" placeholder="provider/model">
    <select id="profile" onchange={changeProfile} bind:value={prefs.profile} aria-label="Caption profile">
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
    <label class="wide"><input id="remember" type="checkbox" bind:checked={remember}> Remember key on this device</label>
    <small>Start Sync sends tab audio to OpenRouter and uses your credits.</small>
  </fieldset>
  <div id="reading" hidden={!captionsEnabled}><span>Subtitle duration</span>
    <Duration bind:prefs />
  </div>
</section>
<footer>
  <label>Delay <input type="range" min="0.5" max="30" step="0.25" bind:value={prefs.delay}> <output>{prefs.delay.toFixed(2)} s</output></label>
  <label>RAM limit <select id="memory" bind:value={prefs.memory}>
    {#each choices.memory as [value, label]}
      <option {value}>{label}</option>
    {/each}
  </select></label>
</footer>
<div role="alert">{status}</div>
<button id="start" disabled={starting} onclick={start}>Start Sync</button>
