# BIL Observation Lab — beta implementation

The lab adds a standalone practice workspace to Behaviour Engine at `/observation.html`. It shares pitch, voice activity, close-ups, transcript and a linked timeline with Video Analysis at `/video.html`. Training Mode reveals the instruments only after the first independent attempt. The guided demo has simulated data and needs no device permissions. Suggested moments are prompts for review, never conclusions about the person.

## Scope

- Recorded practice clips: one adult in one uninterrupted shot, 1–180 seconds, up to 90 MB. Restart the reference after a cut, person or camera change.
- Live self-practice: explicit camera consent, with separate optional microphone access for pitch and delayed English captions. Neither stream is recorded or uploaded. There is no live replay because the frames are not retained.
- Shared call practice uses a single app window or browser tab with one consenting adult. The chooser rejects whole displays and unknown display types. Only a browser tab can supply optional sound. The overlay appears in the Lab and is not sent back into the meeting.
- The guided walkthrough animates Tim Atyeo’s photograph using scripted mouth and eyelid movements. All displayed ratios, speech, pitch and timings are simulated. No face detection or measurement is performed on the photograph.
- Human review: visible evidence, context, an assumption, another explanation and a neutral question. Manual BTE tags remain distinct from automated geometry suggestions.

## Measurements and limits

Google MediaPipe Face Landmarker 0.10.21 runs in the browser using the existing integrity-checked loader. It can estimate landmarks; it does not establish emotion, truthfulness, identity, personality or intent. No embeddings or identity matching are added.

The new `observation-core.js` compares dimensionless mouth and eyelid gaps, plus an optional 2D nose-offset proxy. A head-offset change is not a calibrated head angle. The baseline uses a median and median absolute deviation over an initial continuous window. Initial heuristic defaults require at least four seconds and 24 samples, then at least half a second and four samples of change. Cooldown and rearming reduce repeat suggestions. These are engineering defaults, not validated thresholds.

Invalid readings, missing/multiple faces, backwards time and sampling gaps discard the reference. Camera cuts are not reliably detected; there is no identity continuity check. Head angle, occlusion, glasses, lighting, motion and ordinary speech may change the measurements. Brief movements can be missed at the sampling rate. A mouth-gap reduction is not automatically lip compression; eye-gap reduction is not a blink-rate or emotion measurement.

## Eye detail and playback

The guided example at `/observation.html#eyes` opens one second before a scripted change. Press **Play** to see it. The full portrait and both close-ups share a frame. The mouth narrows at 6 seconds and the eyelids at 11 seconds. A missing portrait leaves the timeline and other practice modes usable. For a clip in Video Analysis, select **Show facial landmarks & close-ups**. In the Observation Lab, select **Start measurement**. Training Mode keeps the instruments hidden until the learner saves an independent attempt.

**Both**, **Left** and **Right** select a region by its position in the picture. **Guides** marks the scripted eyelid points for the animation or tracked points for a clip or camera. **Contrast** changes only the eye display. **Expand** opens the same view with a larger crop. Playback and seek controls are available for the demo and recorded clips. Live camera practice has no replay.

The moving traces show the last five seconds of available eyelid and mouth gap ratios. Each value is divided by the corresponding width. The eyelid value remains the average of both eyes when one is enlarged. Missing faces and multiple faces clear the close-ups and traces. The original pixels determine the available detail. The lens does not read reflections, reconstruct text or infer gaze.

## Using the dashboard

- Choose a clip and tap any word, repeated phrase or moment on the timeline to inspect it. Measure pitch in hertz relative to the clip median. Blank pitch segments mean there is no reliable estimate. Quiet sections, overlapping voices and background sounds all need a human check.
- Select **Transcribe in English** for automatic local recognition of a recorded clip. Adjust the words if needed. Matching word counts preserve timings. Other manual transcripts are spaced evenly across the clip. The repeat finder groups nearby words and phrases and filters common filler words. The model can omit, invent or mistime words, especially repetitions.
- Start facial measurement for linked eye and mouth crops, or use manual zoom to inspect another region without the face model. Choose a moment, record what you saw or heard, consider an alternative explanation and write a neutral question.
- Open [Live self-practice](/observation.html#live) to preview your camera. For [Shared call](/observation.html#share), place the Lab and a practice call in separate windows, side by side. Get permission from everyone, hide private material and show one adult. Choose a call tab or window. For voice analysis enable tab sound in both the Lab and browser picker. If unavailable, use a recorded practice clip. The Lab never substitutes microphone audio for missing call audio.
- Select **Start measurement**. Choose **3D mesh**, **Contours** or **Clean**. The model estimates depth from the picture. The inset is a view of the estimated geometry. **Enlarge** uses full screen in supported browsers.
- Choose **Enable live pitch** for your camera or **Enable tab pitch** for shared sound, then **Start live captions**. Captions arrive in batches, usually several seconds behind speech. They can lag longer on slower hardware. Verify names, fillers and repeated words. Highlighting marks possible repeat phrases, fillers and qualifiers.
- In **Face & speech**, select a moment to compare nearby wording, face measurements, changes in pitch and quiet intervals. Local questions work without an account. Background noise, overlapping speakers and recognition errors can produce misleading matches. The Lab cannot tell who spoke or why a movement occurred.
- A live preview stops after three minutes, when the Lab is hidden, when permission is withdrawn or when the user stops it. There is no replay. Clear the session to remove local notes and words.

## Data handling

Media, geometry and notes remain in the current tab. Starting the real measurement model downloads executable/model assets from jsDelivr and Google, which receive ordinary network request metadata, but no frames or notes. Optional English transcription loads about 65 MB of integrity-checked runtime and model files from jsDelivr and Hugging Face. A dedicated worker loads these before it receives local audio. The optional **Ask AI for a question** action requires an authorised account. Choose a focus, review and edit up to 500 characters of fictional practice text and confirm consent before sending. Only the approved extract and question focus inform the Anthropic request through BIL. The app records its usual usage event. No video, audio, landmark arrays or automatic transcript feed are sent. Never include real case details. Downloading a portfolio is an explicit user action. The separate existing AI-review workspace retains its own consent and account requirements.

The browser permissions policy allows camera and display capture only on the standalone Observation Lab route. In the lab, microphone access requires an independent user action after starting the camera. Existing microphone support for voice notes elsewhere in the app is unchanged. This feature does not alter account entitlements or database access. It does not implement a Skool membership paywall; local practice follows the current publicly accessible tool model.

## Evaluation before a member launch

Automated tests verify state transitions, input handling, cancellation and integration; they cannot establish real-world detection accuracy. Pilot with consented adult role-plays and independent movement annotations. Split evaluation by person and session. Report per-event precision/recall, false candidates per minute, timestamp error, unanalysable footage and performance across lighting, angle, glasses, camera and device conditions. Compare unaided and aided observation quality on different held-out clips. Do not substitute an internal-state label as ground truth.

Test actual webcam start/stop, OS permission denial, leaving the tab, device disconnection, mobile browsers, rotated video and slow model loading. Check that no media leaves the browser. A beta preview is not a validated profiling instrument or production launch.

## Sources and attribution

- [MediaPipe Face Landmarker documentation](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker).
- [Face Mesh V2 model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf).
- [MediaPipe Apache 2.0 licence](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). Model/library files remain remotely hosted; retain upstream notices if they are redistributed later.
- [Whisper tiny.en](https://huggingface.co/Xenova/whisper-tiny.en) with [Transformers.js](https://github.com/huggingface/transformers.js) for recorded speech and delayed live captions.
- Tim's BTE reference materials informed the short manual labels. Original PDFs, charts, scoring tables and full descriptions are not included in this repository. The lab's practice prompts use original BIL wording.

See the separately prepared private research and pilot report for source comparisons, curriculum mapping and launch criteria.
