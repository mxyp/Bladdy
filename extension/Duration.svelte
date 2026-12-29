<script lang="ts">
  import { choices, type Session } from './preferences.ts'
  let { prefs = $bindable() }: { prefs: Session['prefs'] } = $props()
</script>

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
