# BIL Observation Lab — beta implementation

The lab adds a standalone practice workspace to Behaviour Engine at `/observation.html`. It combines local facial-landmark measurements with a member-written observation record. Suggested moments are prompts for review, never conclusions about the person.

## Scope

- Recorded practice clips: one adult in one uninterrupted shot, 1–180 seconds, up to 90 MB. Restart the reference after a cut, person or camera change.
- Live self-practice: explicit camera consent, no microphone, no recording and no upload. There is no live replay because the frames are not retained.
- Synthetic walkthrough: generated measurement values demonstrate the review workflow. It is labelled synthetic and is not evidence of vision-model performance.
- Human review: visible evidence, context, an assumption, another explanation and a neutral question. Manual BTE tags remain distinct from automated geometry suggestions.

## Measurements and limits

Google MediaPipe Face Landmarker 0.10.21 runs in the browser using the existing integrity-checked loader. It can estimate landmarks; it does not establish emotion, truthfulness, identity, personality or intent. No embeddings or identity matching are added.

The new `observation-core.js` compares dimensionless mouth and eyelid gaps, plus an optional 2D nose-offset proxy. A head-offset change is not a calibrated head angle. The baseline uses a median and median absolute deviation over an initial continuous window. Initial heuristic defaults require at least four seconds and 24 samples, then at least half a second and four samples of change. Cooldown and rearming reduce repeat suggestions. These are engineering defaults, not validated thresholds.

Invalid readings, missing/multiple faces, backwards time and sampling gaps discard the reference. Camera cuts are not reliably detected; there is no identity continuity check. Head angle, occlusion, glasses, lighting, motion and ordinary speech may change the measurements. Brief movements can be missed at the sampling rate. A mouth-gap reduction is not automatically lip compression; eye-gap reduction is not a blink-rate or emotion measurement.

## Data handling

Media, geometry and notes remain in the current tab. Starting the real measurement model downloads executable/model assets from jsDelivr and Google, which receive ordinary network request metadata, but no frames or notes. The lab makes no remote AI or analytics requests. Downloading a portfolio is an explicit user action. The separate existing AI-review workspace retains its own consent and account requirements.

Camera access is allowed only for this standalone route, with microphone access denied. Other application routes retain camera denial. The browser still asks the person for camera permission. This feature does not alter account entitlements or database access. It does not implement a Skool membership paywall; local practice follows the current publicly accessible tool model.

## Evaluation before a member launch

Automated tests verify state transitions, input handling, cancellation and integration; they cannot establish real-world detection accuracy. Pilot with consented adult role-plays and independent movement annotations. Split evaluation by person and session. Report per-event precision/recall, false candidates per minute, timestamp error, unanalysable footage and performance across lighting, angle, glasses, camera and device conditions. Compare unaided and aided observation quality on different held-out clips. Do not substitute an internal-state label as ground truth.

Test actual webcam start/stop, OS permission denial, leaving the tab, device disconnection, mobile browsers, rotated video and slow model loading. Check that no media leaves the browser. A beta preview is not a validated profiling instrument or production launch.

## Sources and attribution

- [MediaPipe Face Landmarker documentation](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker).
- [Face Mesh V2 model card](https://storage.googleapis.com/mediapipe-assets/Model%20Card%20MediaPipe%20Face%20Mesh%20V2.pdf).
- [MediaPipe Apache 2.0 licence](https://github.com/google-ai-edge/mediapipe/blob/master/LICENSE). Model/library files remain remotely hosted; retain upstream notices if they are redistributed later.
- Tim's BTE reference materials informed the short manual labels. Original PDFs, charts, scoring tables and full descriptions are not included in this repository. The lab's practice prompts use original BIL wording.

See the separately prepared private research and pilot report for source comparisons, curriculum mapping and launch criteria.
