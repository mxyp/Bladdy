# Bladdy

Bladdy is an open-source project for live translated subtitles in Chromium-based browsers on Linux, Windows and macOS.

## How it works

**Live** will show subtitles over the original video while playback continues at its usual pace.

**Sync** gives the translator a head start by delaying audio and video together in a separate window. Bladdy captures the selected tab with `chrome.tabCapture` and keeps uncompressed frames in a circular buffer in RAM to avoid re-encoding the video.

Both modes will stream audio directly to Soniox STT-RT v6 over one WebSocket using your own API key. Soniox will return the transcript and translation as the speaker talks. You'll be able to choose the target language and either select the source language or let Soniox detect it.

## Current status

The prototype supports Sync playback with a configurable delay of 0.5 to 5 seconds. Everything runs locally. No audio leaves your browser and no API key is required.

Live mode, transcription, translation, subtitles and microphone input are planned.

## Installation

1. Open `chrome://extensions` in desktop Chrome 116 or later and enable Developer mode.
2. Click **Load unpacked** and select the `extension` directory.
3. Play a video in a regular tab and click Bladdy in the extensions menu.
4. Choose a delay and click **Start**. Keep the original tab open. Press **Stop** before changing the delay or switching back to normal playback.

The player uses the audio clock to schedule video frames. The delay is approximate. Keep the preview visible, as background windows can throttle rendering. The source tab still controls playback. Protected video may be blank.

The readout shows rendered frames per second, allocated frame storage, queued frames and frames skipped during playback. Frame storage is capped at 512 MiB per window. If it fills up, reduce the delay or shrink the source window.

## Testing

Run `node tests/buffer.test.mjs` with Node.js 22.12 or newer. With `playwright-core` available, set `CHROME_PATH` to a Chrome executable and run `node tests/preview.cjs`. This uses a synthetic stream in place of tab capture.
