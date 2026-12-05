# MYRA-SAHIL-013 independent synthetic system verification

**Handover recommendation — hold MYRA-SAHIL-014 pending Central’s decision on SYS18.** The integrated run exercised all fourteen HTTP endpoints. Of thirty acceptance requirements, twenty-nine passed within the scope described below. Teaching-message replay failed after a completed protection lifecycle. The other three SYS18 delivery paths withheld the stale output.

## Environment and reproduction

The starting checkout was clean at approved main `f81da50713f0d94de77aa04b1ae46cd5272909c0`. The test branch is `test/education-system-integration`. Windows NT 10.0.26300, Node v24.19.0 and npm 11.17.0 were used with the existing installation.

Run from the repository root in the following order:

```powershell
npm run build:student
npm run lint
node --import tsx --test tests/education-system/journeys.test.ts tests/education-system/boundaries.test.ts
```

| Final check | Actual outcome |
|---|---|
| Student build | PASS. The generated CommonJS backend served the suite despite the existing build warnings about import.meta. |
| TypeScript lint | PASS, exit 0. |
| Integrated Node run | 16 executed, 15 passed, 1 failed, 0 skipped, 0 cancelled. Exit 1. Each framework test may exercise several requirements. |

During harness development the five learning tests passed. The first eleven-test boundary run had two failures. One was a test-provider setup error: the mixed-language mock included an extra field outside the explanation schema. Removing that field yielded a genuine mixed-language turn and verified speech denial. The other failure persisted in the final combined run. The shared fixture also changed to use a read-only SQLite observer so the restart test could close **all** database handles before reopening. These changes warranted the final combined run. Development runs are excluded from the final count.

## Architecture and evidence

[Harness](../../tests/education-system/harness.ts) loads the built backend, listens on an ephemeral loopback port, provisions synthetic identities and uses a new temporary directory per test. The real router, services, SQLite transactions, curriculum retrieval, teaching engine and public projections run together. A read-only observer checks selected durable effects. Test cleanup closes listeners and database handles, removes only the owned temporary root and checks that it has disappeared.

The existing synthetic curriculum, assessment, asset and activity catalogs supply the data. The harness reuses the existing minimal WAV fixture format, supplies only generated silent PCM, and injects controlled providers. The no-recognizer test omits the recognition provider. No standalone curriculum or media fixtures were added. The two files below use the SYS identifiers in their test names. In the register, **S** means PASS WITH SYNTHETIC COVERAGE and **P** means PASS for a directly observed runtime behavior.

- **J** — [Learning and activity journeys](../../tests/education-system/journeys.test.ts)
- **B** — [Protection, voice, persistence and isolation journeys](../../tests/education-system/boundaries.test.ts)

## HTTP coverage

Routes are relative to `/api/education/v1`. An endpoint may have both passing and failing behaviors.

| Method and route | Integrated evidence |
|---|---|
| GET /catalog | SYS01 traverses a synthetic subject to its chapter. |
| GET /chapters/:chapterId | SYS01 matches the chapter's subject and topic objectives. |
| GET /topics/:topicId | SYS01 compares objective IDs and checks the empty verified-reference projection. |
| POST /sessions | SYS02 checks server identity, active state and exact persisted curriculum binding. |
| POST /sessions/:sessionId/messages | SYS03–04,15–18,26 cover validated teaching, protection, replay and shutdown. Post-lifecycle replay fails. |
| POST /sessions/:sessionId/teaching | SYS04–06,15–17 check unavailable evidence, exact localized hints and protected delivery. |
| POST /assets/select | SYS11 compares deterministic selection and language fallback. |
| POST /activities/start | SYS12–14 recover the same run and inspect its persisted binding. |
| POST /activities/:activityRunId/complete | SYS12–14 cover scoring, uncertain retry, incomplete closure and committed replay. |
| GET /sessions/:sessionId/questions | SYS07–09 recover an exact outstanding issue following uncertainty. |
| POST /sessions/:sessionId/answers | SYS06–10,21 cover deterministic grading, definite and uncertain outcomes, retries and explicit confirmation. |
| GET /progress | SYS09–10,24–27 check revisions, objective, ownership and restart persistence. |
| POST /sessions/:sessionId/voice/transcriptions | SYS19–21 check default unavailability, simulated previews and lack of automatic grading. |
| POST /sessions/:sessionId/voice/speech | SYS17–18,22–23,25,27 check authorized words, WAV bytes and withholding across protection, language, ownership, expiry and restart. |

## Acceptance register

| ID | Result | Observation and evidence |
|---|---|---|
| SYS01 | S | J discovery traverses catalog, chapter and topic and checks consistent objectives and empty references. |
| SYS02 | S | J discovery compares the stored owner, topic, language, state, package ID, version and digest. Unknown topic rejected. |
| SYS03 | S | J discovery verifies retrieved model evidence, explain intent, exact controlled output, session/topic/language and unreviewed status. Progress stayed unchanged. |
| SYS04 | S | J fallback checks malformed JSON, offline provider, language mismatch and a concept without evidence. All withhold verified citations. |
| SYS05 | S | J localization checks exact English and Marathi approved wording plus honest English fallback for mixed requests. B speech also exercises a genuinely mixed turn. |
| SYS06 | S | J localized hints check the requested level and exact wording. J assessment observes the mapped facing-side corrective feedback. B protected teaching keeps private grading separate from generation. |
| SYS07 | S | J assessment obtains a server issue ID, submits both correct and incorrect answers and reads the objective state. |
| SYS08 | S | J assessment observes 422 for unrecognized text, identical recovered issue, unchanged attempt count and progress. |
| SYS09 | S | J assessment receives an identical replay, conflict for a changed payload and one stored attempt. |
| SYS10 | S | J mastery uses five distinct questions. Repeating an easy correct answer keeps three-of-five below mastery. Updating a formerly incorrect question to four-of-five reaches mastery with a higher revision. |
| SYS11 | S | J asset selection returns only the expected fictional asset ID, English language, fallback flag and reason, identically on retry. |
| SYS12 | S | J activity completes a three-question run for 3/3 and unchanged progress with no unlock. |
| SYS13 | S | J activity observes 422 and recovers the same active run, then verifies an incomplete run has no score. |
| SYS14 | S | J activity checks persisted fingerprint stability, identical recovery, identical committed replay and a distinct subsequent run. Accepted historical-run coverage remains in [activity integrity tests](../../tests/storage/activity-integrity.test.ts). |
| SYS15 | S | B learner-wide question blocks unrestricted model access in a second session for both teaching routes. |
| SYS16 | S | B learner-wide activity applies the same boundary. Provider count remains one, from the pre-protection turn. |
| SYS17 | S | B speech uses the authorized turn text, then rejects synthesis under question or activity protection. |
| SYS18 | **FAIL** | B lifecycle checks block late inference, late synthesis and speech replay. The committed message replay returns HTTP 200 with the original unrestricted response after the epoch changes. |
| SYS19 | P | B default recognition requires authorization and returns 503 SERVICE_UNAVAILABLE for a valid silent WAV in an owned session. No ledger operation results. |
| SYS20 | S | B recognition obtains simulated, confirmation-required previews. Teaching begins only on explicit submission of corrected text. |
| SYS21 | S | B recognition verifies no-speech, uncertain and accepted previews leave the same question outstanding. Submission requires the issue ID and records one confirmed attempt. |
| SYS22 | S | B speech checks the exact input text, en-US header and identical controlled WAV bytes. Prior Zira verification remains separate. |
| SYS23 | S | B speech refuses actual Marathi and mixed turns, missing, expired and cross-session turns. B learner isolation rejects a foreign turn. Text remains available. |
| SYS24 | S | J assessment reads stable progress across teaching and activity, unchanged state on uncertainty, increasing revision on mastery and the expected objective. The existing progress route reads rows and revision within one SQLite transaction. |
| SYS25 | P | B restart closes all handles, reopens the same temporary database and reads identical progress and migration history. The active session remains usable, the old speech turn is gone and an overdue session is rejected after another restart. |
| SYS26 | P | B shutdown aborts a pending controlled provider, returns 504, persists a failed terminal result, closes the listener and successfully reopens storage with unchanged progress. |
| SYS27 | S | B learner isolation uses two separately provisioned runtimes sharing one synthetic database. Foreign question, answer, activity completion and speech are refused. Progress remains learner-specific. |
| SYS28 | P | B HTTP isolation checks loopback, capability, Host, Origin, method, path, companion helper denial and WebSocket closure. Renderer bridge and microphone denial rely on accepted [Electron security evidence](../../electron/student-main.test.cjs); Electron was not relaunched. |
| SYS29 | S | J public projection checks representative question, activity, asset and progress responses for private keys, fingerprints, secret and path exposure. J fallback checks a private synthetic provider-error marker is absent from returned text. |
| SYS30 | P | Harness cleanup verifies removal of each isolated database root, including during failing tests. Audio and provider inputs are synthetic. The test clients send requests only to the local listener. |

## New defect and correction decision

**High priority, internal handover blocker — SYS18.** An old unrestricted response can be delivered after the learner enters and leaves a protected activity. The evidence shows disclosure of the earlier explanation. It does not demonstrate exposure of an answer key.

Minimal reproduction is the B test named “SYS18 committed unrestricted teaching replay after an entire activity lifecycle”. Commit an ordinary teaching turn, start an activity, replay the original message, complete the activity as incomplete, then replay the same message and request ID again. The first replay returns 409. The final replay should also withhold the stale explanation. It returns 200 with the original turn ID and explanation.

The [replay branch](../../education/storage/learningService.ts#L208) checks current active IDs and policy. It does not bind delivery of a committed response to its original protection epoch. The [finalization check](../../education/storage/learningService.ts#L245) and [speech authorization](../../education/api/voiceRoutes.ts) compare snapshots, explaining their distinct observed outcomes.

**Requested Central decision:** authorize a narrow correction binding committed teaching replay to the protection epoch captured at successful finalization. Preserve immutable idempotency results and same-epoch retries. Fail closed when a historic result lacks sufficient provenance. A durable association is needed across restarts. Decide its storage and migration scope under separate authorization. Retain the failing test as the acceptance case.

## Deferred capabilities

Verified textbook rights and publication, qualified English and Marathi educational review, factual accuracy, final frontend, game rendering, actual multimedia delivery, teaching asset/activity candidate wiring, MISS. MYRA character integration, character animation and lip synchronization remain outstanding. Controlled providers establish orchestration only.

Offline Whisper and live English, Marathi or mixed recognition, joint voice/Ollama hardware feasibility, Marathi and mixed synthesis, English pronunciation listening review, microphone capture and final audio playback remain deferred.

Production identity, retention and privacy approval, same-user operating system isolation, classroom companion-helper isolation, packaged installer verification and real-student deployment remain outstanding. Historical unbound activity recovery, incompatible draft-v3 recovery and delayed activity-start ambiguity retain their accepted limitations.
