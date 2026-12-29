# Bladdy

Bladdy captions videos and livestreams in Chromium browsers. It plays the selected tab in a separate window, delaying audio and video together so subtitles can appear in sync with the speaker.

Audio is processed through OpenRouter using your own API key. Video stays local.

## Build and install

Use [Bun](https://bun.com/) 1.4.5, the version pinned in `package.json`. From the repository root, run

```sh
bun ci
bun run build
```

`bun ci` installs the versions recorded in `bun.lock`. When adding or updating
dependencies, Bun waits seven days after publication before selecting a release.
The project uses Bun’s default list of trusted packages for install scripts.

1. In Chrome 116 or later, open `chrome://extensions`, enable **Developer mode** and use **Load unpacked** to select the generated `.output/chrome-mv3/` directory.
2. Click the Bladdy toolbar icon on the video tab. Adjust the delay and RAM limit. For subtitles, enable **Captions with OpenRouter**, choose **Original language** or **Translate** (with a target language) and enter your [API key](https://openrouter.ai/keys).
3. Press **Start Sync**. The popup closes and playback continues in a separate window. Keep the source tab open and use it to pause or seek.
4. Toggle **Controls** for fullscreen, stop and subtitle adjustments (size, color, background opacity, vertical position and duration). Toggle **Stats** independently to see playback and caption details.

Both modes use your OpenRouter credits. Bladdy remembers your mode and playback preferences locally. It does not save audio or transcripts. By default the API key lasts only for the session. **Remember key on this device** saves it in the extension’s local storage in plain text. Uncheck it to remove the saved copy.

Bladdy detects the spoken language automatically. You can also select it manually, choose an audio model and set a context such as **Political speech** or **Technology** to guide terminology.

## Playback and subtitles

| Profile | Best for | Max audio per request | Default delay |
| --- | --- | ---: | ---: |
| Fast | Staying close to a livestream | 2.5 s | 4 s |
| Natural | Everyday viewing | 4.5 s | 6 s |
| Quality | Speeches and longer passages | 15 s | 20 s |

**Quality** uses model-generated timestamps to split longer passages into subtitles. **Subtitle duration** controls how much speech the model groups together. The default, **Longer**, targets 3–8 seconds and up to three lines. In Fast and Natural, the same control adjusts reading time locally.

If **Late** keeps rising, increase the playback delay before restarting. Longer delays use more RAM. At 1080p and 30 fps, a 20-second buffer uses about 1.74 GiB in I420 format. Check the estimate during buffering if the player hits your memory limit.

## Development

WXT builds the Manifest V3 extension from TypeScript. The service worker in
`extension/entrypoints/background.ts` opens the Svelte player and requests a
stream ID when playback starts. The player renders frames and controls, while
`extension/playback.ts` coordinates capture, delayed playback and cleanup.

- `capture.ts` opens the tab stream. `buffer.ts` queues video frames against the audio clock.
- `entrypoints/pcm.ts` runs in an AudioWorklet. `speech.ts` segments speech and encodes mono WAV audio.
- `openrouter.ts` sends requests and normalizes timestamps. `captions.ts` schedules and lays out subtitles.

Run `bun run dev` for WXT development mode. After a production rebuild, reload
the extension in `chrome://extensions` and reopen the player.

```sh
bun run check
bun test
CHROME_PATH=/path/to/chrome bun run test:preview
```

The unit tests include a simulated hour of frame buffer reuse. The browser suite
requires a recent desktop Chrome with support for the DevTools extension commands
(tested with Chrome 159). Set `CHROME_PATH` to the browser executable.

The suite builds the extension and checks playback, audio and subtitle timing,
repeated starts and stops, and preference storage using synthetic media and
simulated OpenRouter replies. It also loads the unpacked extension in a temporary
profile, triggers the toolbar action on a local test page, captures that tab
and checks that closing it stops playback. Allow several GiB of free RAM for
the 1080p Quality test. No API key is required.

## License

[MIT](LICENSE)
