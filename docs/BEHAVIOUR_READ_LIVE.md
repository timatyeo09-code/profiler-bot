# Behaviour Read Live

Observation-only practice dashboard adapted from the member-provided interface.

## Member route

Open `/behaviour-read.html` from the portal's **AI Profiling Lab · Start here** button, the Behaviour Engine, Video Analysis, Observation Lab, or the Skool classroom guide. It runs in its own browser tab; it is not embedded in Skool. Existing account and AI access rules elsewhere in the suite are unchanged.

## First practice

1. Open the page in a modern browser with camera and WebGL support.
2. Confirm permission to review the practice material. Use your own camera or one consenting adult.
3. Choose **Start my camera**, **Load video**, or **Capture call window**. Front/webcam and rear-camera preferences are available. The browser asks for permission before opening a camera or shared screen.
4. Keep one face clearly visible and the light steady while the movement reference is collected. A measurement can remain unavailable if its signal is unsuitable.
5. Microphone use is separate. Enable it only when voice-pitch measurements are wanted. Shared-tab audio must be selected both in the app and the browser's sharing picker.
6. Mark a question and close its answer window. Add descriptive observations, another possible explanation and a follow-up question.
7. Download the report or CSV before leaving. Use **Stop feed** when finished.

## What the readings mean

- Blink rate estimates blinks per minute of usable tracked-eye time.
- Heart rate is an experimental camera-derived pulse estimate. It is not clinically validated and is not for health decisions. Movement, lighting, compression, frame rate and skin coverage affect it. Signal screening does not prove accuracy.
- Voice pitch estimates the fundamental frequency of available sound. It does not identify who spoke or infer their state.
- Audio pace counts loudness-envelope peaks, not words or syllables.
- Facial movement coefficients and automatic observation suggestions must be checked against the source. The dashboard does not identify a person or score their emotions, stress, honesty, personality, intent or risk.

## Storage, audio and limits

Video and measurement processing run in the browser. There is no media recording, upload, automatic save or device sync. Reports contain notes and measurements, not video/audio. Optional browser speech transcription is a separate microphone service; it may send audio to the browser vendor and requires its own opt-in. It is supported only for live-camera practice, not uploaded or shared-call audio; checked words may be entered manually for those sources.

Shared-call capture generally needs a supported desktop browser. Model downloads need an internet connection and suitable browser graphics support. Browser and device compatibility varies. The interface describes clip-size, duration and live-session limits; stopping, hiding the page or changing source clears current measurement readings.

If the browser cannot start or run the graphics model, the source keeps playing in manual review mode. Facial and body measurements remain unavailable; the clock, source audio measurements, question markers, notes and exports continue. A new source retries automatic measurements.
