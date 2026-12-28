# Bladdy

Bladdy is an open-source project for live translated subtitles in Chromium-based browsers on Linux, Windows and macOS.

## How it works

**Live** will show subtitles over the original video while playback continues at its usual pace.

**Sync** gives the translator a head start by delaying audio and video together in a separate window. Bladdy captures the selected tab with `chrome.tabCapture` and keeps uncompressed frames in a circular buffer in RAM to avoid re-encoding the video.

## Current status

Sync supports local playback with a delay of 0.5 to 30 seconds and optional translated subtitles. Live mode and microphone input are planned.

## Translation

Enable **Translate with OpenRouter**, choose a target language and enter an [OpenRouter key](https://openrouter.ai/keys). Choose an audio model from the list or enter its ID. The default is `google/gemini-3.1-flash-lite`. Source detection is automatic unless you select a language.

Press **Start** to send short mono WAV clips, the selected context and up to five previous subtitles to OpenRouter and its model providers. Usage costs apply. The key stays in the player window until you turn off translation or close it. Leave translation off for local playback without uploads.

Choose **Quality** for longer speeches, **Natural** for everyday use or **Fast** for a shorter delay. Switching profiles sets the suggested playback delay. You can adjust it before starting.

| Profile | Maximum segment | Pause threshold | Default delay |
| --- | --- | --- | --- |
| Quality | 15 s | 600 ms | 20 s |
| Natural | 4.5 s | ~350 ms | 6 s |
| Fast | 2.5 s | 180 ms | 4 s |

Bladdy uses audio levels to skip silence and split speech at pauses. Music and background noise can trigger requests. When a segment ends mid-speech, the next request includes half a second of audio for context.

Bladdy shows one subtitle at a time in a fixed position. Longer translations are split at punctuation or word boundaries. Fast and Natural use up to two lines for 1.5 to 6 seconds. A new segment takes priority when its translation is ready and playback reaches it.

Quality asks the model for individual timestamps within each clip. Timing accuracy depends on the model. Bladdy sorts the cues, removes overlapping audio from the timeline and skips expired cues. If timestamps are missing, it distributes the text across the clip.

In Quality, **Subtitle duration** guides how the model groups speech. The default is **Longer**. Each setting still uses the model's timestamps, so actual durations depend on speech timing.

| Setting | Target duration | Character limit | Maximum lines |
| --- | --- | --- | --- |
| Adaptive | 1.5–6 s | 80 | 2 |
| Longer | 3–8 s | 120 | 3 |
| Extra long | 4–12 s | 160 | 4 |

Changes apply to the next translation request. Quality remembers its setting separately.

In Fast and Natural, **Subtitle duration** adjusts reading time for upcoming translations. Adaptive allows about 14 characters per second, Longer allows 10 and Extra long allows 7. Changing the setting leaves the current translation in place.

The player remembers the model, languages, context, profile, reading speed, delay and memory limit locally. Each new window starts with translation off and a blank API key.

**Late** counts translations received after the start of their segment. **Missed** counts failed, skipped or expired segments. In Fast and Natural, a reply is discarded if a newer subtitle is already due or the segment ended at least 1.2 seconds ago. Increase the delay if subtitles often arrive late.

Requests time out after 20 seconds. Temporary errors and a full request queue skip individual segments while playback continues. Failed clips are never resubmitted. If OpenRouter rejects your key, credits or model, stop the preview, correct the settings and restart.

## Installation

1. Open `chrome://extensions` in desktop Chrome 116 or later and enable Developer mode.
2. Click **Load unpacked** and select the `extension` directory.
3. Play a video in a regular tab and click Bladdy in the extensions menu.
4. Choose a delay and click **Start**. Keep the original tab open. Press **Stop** before changing the delay or switching back to normal playback.

The player uses the audio clock to schedule video frames. The delay is approximate. Keep the preview visible, as background windows can throttle rendering. The source tab still controls playback. Protected video may be blank.

The readout shows rendered frames per second, allocated frame storage, queued frames and frames skipped during playback. During buffering, Bladdy estimates frame storage from captured frames. The limit defaults to 1.5 GiB per window. Choosing Quality raises limits below 2 GiB to 2 GiB. You can adjust it up to 12 GiB before starting. If it fills up, reduce the delay or shrink the source window.

For delays above 8 seconds, Bladdy converts compatible RGB frames to I420, trading CPU time and some color detail for lower memory use. A 20-second buffer at 1080p and 30 fps takes about 1.74 GiB in I420, plus browser overhead. Other capture formats may use more.

## Testing

Run `node --test tests/*.test.mjs` with Node.js 22.12 or newer. With `playwright-core` available, set `CHROME_PATH` to a Chrome executable and run `node tests/preview.cjs`. Add `--quality` for the 20-second buffer test. This uses synthetic audio and video and a simulated OpenRouter response.
