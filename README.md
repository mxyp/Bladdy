# Bladdy

Bladdy translates videos and livestreams in Chromium browsers. It plays the selected tab in a separate window, delaying audio and video together so subtitles can appear in sync with the speaker.

Audio is processed through OpenRouter using your own API key. Video stays local.

## Quick start

1. In Chrome 116 or later, open `chrome://extensions`, enable **Developer mode** and use **Load unpacked** to select the `extension/` directory.
2. Launch Bladdy from the video tab, enable **Translate with OpenRouter** and enter your [API key](https://openrouter.ai/keys).
3. Choose a target language and press **Start**. Keep the source tab open and use it to pause or seek.

Bladdy detects the spoken language automatically. You can also select it manually, choose an audio model and set a context such as **Political speech** or **Technology** to guide terminology.

## Playback and subtitles

| Profile | Best for | Max audio per request | Default delay |
| --- | --- | ---: | ---: |
| Fast | Staying close to a livestream | 2.5 s | 4 s |
| Natural | Everyday viewing | 4.5 s | 6 s |
| Quality | Speeches and longer passages | 15 s | 20 s |

**Quality** uses model-generated timestamps to split longer passages into subtitles. **Subtitle duration** controls how much speech the model groups together. The default, **Longer**, targets 3–8 seconds and up to three lines. In Fast and Natural, the same control adjusts reading time locally.

If **Late** keeps rising, increase the playback delay before restarting. Longer delays use more RAM. At 1080p and 30 fps, a 20-second buffer uses about 1.74 GiB in I420 format. Check the estimate during buffering if the player hits your memory limit.
