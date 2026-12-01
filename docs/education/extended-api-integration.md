# Extended educational API (internal synthetic development)

The dedicated student server now exposes twelve educational routes. These four additions require the existing per-launch `x-myra-student-launch` capability, exact loopback Host and Origin, canonical method/path, and backend-selected fictional learner. All personalized responses are `no-store`. The capability is process access, not production learner authentication. No real student deployment is approved.

| Method | Path | Request | Response |
| --- | --- | --- | --- |
| POST | `/api/education/v1/assets/select` | `SelectAssetRequest`: `topicId`, `requestedLanguage`, `purpose`, optional `conceptId` | `SelectAssetResponse`: `assetId`, `selectedLanguage`, `languageFallback`, `reason` |
| POST | `/api/education/v1/activities/start` | `StartActivityRequest`: `sessionId`, `activityId` | `StartActivityResponse`: `activityRunId`, `sessionId`, `activityId`, `gameId`, public `questions`, `state` |
| POST | `/api/education/v1/activities/:activityRunId/complete` | `CompleteActivityRequest`: `clientRequestId`, `completion`, `responses` | `CompleteActivityResponse`: state, feedback, remaining IDs, revision, optional backend score |
| GET | `/api/education/v1/progress?subjectId=...` | Optional catalog `subjectId` | `GetProgressResponse`: revision, stored objective states, empty `unlockedActivityIds` |

## For Mahesh

Asset selection is a deterministic **metadata match** only. `matched` means the requested language was selected; `fallback` reports the actual available language and sets `languageFallback: true`; `none` returns null IDs. The synthetic registry has no playable file or URL, so do not render a selected ID as media availability. A language-neutral rendition is not expressible in the existing `AssetRendition.language` contract and is deferred.

Start an activity with the owned session and catalog activity ID. Retain the backend-issued `activityRunId`. If the start response is lost or the page refreshes, retry the same start while the run is active: it returns the original ID, public questions, and lifecycle. A terminal run is not revived; a new start may create a new run. Because `StartActivityRequest` has no request ID, a delayed start arriving after terminal completion cannot be distinguished from an intentional new start. Avoid automatic delayed retries after a terminal result.

Each completion response item has `{ "questionId": "...", "answer": { "kind": "choice" | "text" | "arrangement", ... } }`. For `complete`, submit one answer for every issued question. The server calculates correctness and score. For `incomplete`, an authorized subset is allowed, the run becomes terminal incomplete, and the response has remaining IDs but **no score** or unlock. Resume is not implemented. An uncertain text answer on a requested completion returns `422 CONTENT_UNAVAILABLE` and leaves the run active; malformed or invalid answers return `400 INVALID_REQUEST` without finalizing. Keep the run visible so the learner can clarify.

Use one UUID `clientRequestId` per logical completion. After a lost completion response, retry the **identical** body and ID; a committed result replays even though the run is terminal. A changed body with the same ID returns `409 IDEMPOTENCY_CONFLICT`. A new ID against a terminal run is rejected. Do not send scores, correctness, mastery, feedback, or progress fields: the request validator rejects them. Score is synthetic practice evidence and never establishes mastery or unlocks activities automatically.

Progress GET returns the learner's global monotonic revision with objective records for the current curriculum digest, optionally filtered to a valid subject. An objective without a stored row is omitted and should be presented as `not_started`; opening progress does not create rows. The revision and records come from one read snapshot. `unlockedActivityIds` remains empty because no unlock policy is approved. Handle 400 validation, 404 unknown/other-learner resource, 409 inactive or conflicting run, 422 uncertain answer, and 503 unavailable service with brief retry guidance. Never display internal database errors.

The pre-release 011A `questionIssueId` requirement remains unchanged. Activity questions use plain `QuestionDelivery` and have no assessment issue ID.

Teaching-response asset and activity candidate wiring is deferred: the existing curriculum teaching adapter owns those bounded candidates, and changing it requires separate authorization. The four new endpoints do not add model-generated identifiers or imply playable media.

## For Sanika

`AssetManifest` is backend metadata, not a media-serving contract. The registry validates unique asset and rendition IDs, topic/concept scope, rendition role and language, media type, bounded duration, scene and animation IDs, playback/highlight metadata, and static fallback references. Registry keys are synthetic identifiers; they are never client-supplied paths or URLs. Draft assets are not selectable. The current fixture uses `fictional_fixture` evidence only: its approval flag permits internal synthetic selection and **does not establish real usage rights**. Real media requires a separate rights and publication review with source, owner, license ID, evidence, rendition mapping, and fallback validation. No frontend, renderer, animation, video, or download integration is included here.
