# Bladdy

Bladdy captions videos and livestreams in Chromium browsers. It plays the selected tab in a separate window, delaying audio and video together so subtitles can appear in sync with the speaker.

With captions enabled, Bladdy sends audio to OpenRouter using your API key. Video stays on your device.

## Install

1. Download `bladdy-<version>-chrome.zip` from [Releases](https://github.com/mxyp/Bladdy/releases) and extract it.
2. In Chrome 116 or later, open `chrome://extensions` and enable **Developer mode**.
3. Click **Load unpacked** and select the extracted folder containing `manifest.json`.

If a release ZIP is unavailable, you can build from source with [Bun](https://bun.com/) 1.4.5. Run `bun ci` and `bun run build` from the repository root, then load `.output/chrome-mv3/`.

## Watch a video

1. Click the Bladdy toolbar icon on the video tab. Adjust the delay and RAM limit. For subtitles, enable **Captions with OpenRouter**, choose **Original language** or **Translate** (with a target language) and enter your [API key](https://openrouter.ai/keys).
2. Press **Start Sync**. The popup closes and playback continues in a separate window. Keep the source tab open and use it to pause or seek.
3. Use the toolbar for **Fullscreen** and **Stop**; in fullscreen it reappears when you move the pointer. After stopping, press **Start** in the same window to resume with the same settings. If the source tab has moved to another page, click the Bladdy icon there first. With captions on, toggle **Controls** for subtitle adjustments (size, color, background opacity, vertical position and duration). Toggle **Stats** independently to see playback and caption details.

Both modes use your OpenRouter credits. Bladdy remembers your mode and playback preferences locally. It does not save audio or transcripts. By default the API key lasts only for the session. **Remember key on this device** saves it in the extension’s local storage in plain text. Uncheck it to remove the saved copy.

Bladdy detects the spoken language automatically. You can also select it manually, choose an audio model and set a context such as **Political speech** or **Technology** to guide terminology.

## Playback and subtitles

| Profile | Best for | Max audio per request | Default delay |
| --- | --- | ---: | ---: |
| Fast | Staying close to a livestream | 2.5 s | 4 s |
| Natural | Everyday viewing | 4.5 s | 6 s |
| Quality | Speeches and longer passages | 15 s | 20 s |

**Quality** uses model-generated timestamps to split longer passages into subtitles. **Subtitle duration** controls how much speech the model groups together. The default, **Longer**, targets 3–8 seconds and up to three lines. In Fast and Natural, the same control adjusts reading time locally.

If **Late** keeps rising, increase the playback delay before restarting. Longer delays use more RAM. At 1080p and 30 fps, a 20-second buffer uses about 1.74 GiB. Check the estimate during buffering if the player hits your memory limit.
