import { defineConfig } from 'wxt'

export default defineConfig({
  srcDir: 'extension',
  modules: ['@wxt-dev/module-svelte'],
  manifest: {
    "name": "Bladdy Sync",
    "description": "Watch a delayed tab with optional original-language or translated subtitles from OpenRouter.",
    "minimum_chrome_version": "116",
    "permissions": [
      "tabCapture",
      "activeTab"
    ],
    "host_permissions": [
      "https://openrouter.ai/*"
    ],
    "action": {
      "default_title": "Open Bladdy Sync for this tab"
    }
  }
})
