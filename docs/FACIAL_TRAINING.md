# 3D facial training

Open the member directory, Observation Lab, Behaviour Engine or Training Centre and select **3D facial training**. The direct path is `/facial-training.html`.

## Using the page

- Explore the lip press and brow raise without signing in. Rotate with a drag or the arrow keys. Home resets the view. Compare rest with the peak, toggle the mesh and highlight, then replay at normal, half or quarter speed.
- The challenge asks for the movement first. Then choose one open question for a fictional conversation. The two scores refer only to the examples. Repeat any missed rounds. Results are held in this tab until restart or exit.
- The additional four scenes and the camera mirror use the existing full Training Centre entitlement. The server checks the regular Suite account on GET /api/training?module=face. Only signed-in, active, unexpired full accounts get the extra scenes. The guest page contains the model and its six possible movement controls. No Skool plans, database permissions, or AI entitlements change.
- Camera mirror is optional adult self-practice. It requires consent, browser permission, WebGL and an internet connection for the pinned MediaPipe files. Face the camera in good light. Calibrate at rest, then try one movement at a time. Glasses, angle, lighting and frame rate can affect the result. Recalibration clears the counter. When tracking is ambiguous the model returns to rest.
- The mirror estimates changes. It cannot establish emotion, truthfulness, intent or risk. No audio, recording or upload of frames, landmarks or estimates. It stops on leaving the view, hiding the tab, disconnection, error or after three minutes. Only the signed-in session and the Suite’s ordinary account access checks remain separate.

## Maintenance

The 468-vertex base mesh comes from [MediaPipe canonical face geometry](https://github.com/google-ai-edge/mediapipe/blob/master/mediapipe/modules/face_geometry/data/canonical_face_model.obj), source blob 0e666d1c4e75949d1639c2bcf347a38da4834164. See assets/face-model-licence.txt for the Apache 2.0 licence. The converted geometry strips UVs, rounds coordinates and uses zero-based indices. The face deformations and canvas renderer are local. Reuse the verified video detector loader with blendshapes enabled only in mirror mode.

Run `node --test tests/*.mjs`. The local preview defaults to guest mode. Check the normal member sign-in path with an approved account. In both modes play the full challenge, verify that the highlight is hidden before answering, check feedback and retry. Verify no access to the camera before consent. Test declining permission and leaving the view during model loading. If changing browser permissions, update the policy generator and run its tests before release.
