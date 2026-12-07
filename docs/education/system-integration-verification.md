# MYRA-SAHIL-013 independent synthetic system verification

**R2 is ready for focused independent review.** All 30 system requirements passed within the documented synthetic scope on the corrected build. The original run recorded 29 passes and one failure. MYRA-SAHIL-014 remains on hold pending Central authorization.

## Environment and reproduction

The starting checkout was clean at approved main `f81da50713f0d94de77aa04b1ae46cd5272909c0`. The test branch is `test/education-system-integration`. Windows NT 10.0.26300, Node v24.19.0 and npm 11.17.0 were used with the existing installation.

Run from the repository root in the following order:

```powershell
npm run build:student
npm run lint
node --import tsx --test tests/education-system/journeys.test.ts tests/education-system/boundaries.test.ts
```

| Original 013 check, before R1 | Actual outcome |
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
| POST /sessions/:sessionId/messages | SYS03–04,15–18,26 cover validated teaching, protection, replay and shutdown. Post-lifecycle retries return 409 on the R1 build. |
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
| SYS18 | S | B lifecycle checks withhold teaching replay, speech replay, late inference and late synthesis after protection changes. The new restart journey also verifies a stale retry returns 409 after reopening. |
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

## Original 013 failure record (before R1)

**High priority, internal handover blocker — SYS18.** An old unrestricted response can be delivered after the learner enters and leaves a protected activity. The evidence shows disclosure of the earlier explanation. It does not demonstrate exposure of an answer key.

Minimal reproduction is the B test named “SYS18 committed unrestricted teaching replay after an entire activity lifecycle”. Commit an ordinary teaching turn, start an activity, replay the original message, complete the activity as incomplete, then replay the same message and request ID again. The first replay returns 409. The final replay should also withhold the stale explanation. It returns 200 with the original turn ID and explanation.

The [replay branch](https://github.com/itssahilhacker007-cmd/learn-with-myra/blob/d067749e8e63183d464c831b81f277ca5493a571/education/storage/learningService.ts#L208) checks current active IDs and policy. It does not bind delivery of a committed response to its original protection epoch. The [finalization check](https://github.com/itssahilhacker007-cmd/learn-with-myra/blob/d067749e8e63183d464c831b81f277ca5493a571/education/storage/learningService.ts#L245) and [speech authorization](../../education/api/voiceRoutes.ts) compare snapshots, explaining their distinct observed outcomes.

**Requested Central decision:** authorize a narrow correction binding committed teaching replay to the protection epoch captured at successful finalization. Preserve immutable idempotency results and same-epoch retries. Fail closed when a historic result lacks sufficient provenance. A durable association is needed across restarts. Decide its storage and migration scope under separate authorization. Retain the failing test as the acceptance case.

## R1 correction and verification

Central authorized forward migration v4 and retained the original failing assertion. Each committed teaching success now carries its authoritative learner-wide epoch and a flag recording whether both policy and the active-ID set permitted unrestricted delivery. The stored flag is sufficient because a protected response is always ineligible for replay. The existing ledger primary key binds these fields to the learner, operation, session and request. The lease-checked terminal UPDATE commits them with the exact serialized response. No transaction spans inference. Speech registration still follows the successful commit.

The replay transaction reads the owned ledger result and the authoritative snapshot together. An unchanged eligible retry returns the exact committed response without another model call. Missing metadata, an original restriction, a current restriction or a changed epoch withholds delivery. A different payload conflicts before disclosure. A new request is evaluated afresh. Information delivered before a protection transition cannot be retroactively revoked.

Migration v4 checksum is `8d36aa56a98ce9a42d2858adeab0600958a177cded8a791d98f3990990969a81`. The v3 upgrade test checks all three prior checksums against fixed approved values, compares the historical row before and after, and exercises rollback after the v4 DDL. The new columns remain NULL on historical records. Eligible replay requires positive provenance. The immutable result and expiry survive refusal.

| R1 requirement | Status | Evidence |
|---|---|---|
| R1-01 Same epoch | PASS | Learning-service exact replay and B restart journey compare the entire response and provider call count. |
| R1-02 Current protection | PASS | B question and activity cases refuse replay during protection. |
| R1-03 Intervening protection | PASS | Original SYS18 case and the new second-session question lifecycle return 409 after completion. |
| R1-04 Restart | PASS | B restart journey reopens before and after the epoch change. An unrelated learner's completed activity leaves replay eligible. |
| R1-05 Historical teaching | PASS | Foundation v3 upgrade presents a real pre-migration committed result to the teaching service and observes refusal. |
| R1-06 Ledger preservation | PASS | Foundation compares all original row fields; learning-service tests verify denial leaves the result intact. |
| R1-07 Atomic commit | PASS | Forced SQLite authorization-write failure yields a terminal failure without either authorization field. |
| R1-08 Ownership, lease, payload | PASS | Idempotency and learning-service tests cover changed payload, cross-owner access, lease expiry, cancellation and stale-worker rejection. |
| R1-09 Other replay | PASS | J assessment retry and activity completion compare exact responses. The foundation upgrade also replays a historical activity result. |
| R1-10 Prior checksums | PASS | Foundation v3 upgrade verifies the approved v1, v2 and v3 SHA-256 values. |
| R1-11 Migration and deletion | PASS | Foundation exercises fresh creation, v3 rollback and successful upgrade. Learning-service test deletes the learner and checks the ledger and foreign keys. |
| R1-12 Original regression | PASS | The original SYS18 committed teaching replay assertion runs unchanged against the rebuilt server. |
| R1-13 System register | PASS | All 17 integrated tests passed. The 30 rows above retain the scope of their evidence. |
| R1-14 Endpoint compatibility | PASS | The integrated endpoint matrix covers all fourteen routes. Stale teaching replay uses the existing HTTP 409 error contract. |

### Reproduction and actual R1 results

| Command | Reason | Result |
|---|---|---|
| `npm run build:student` | Rebuild the server with production storage changes | PASS, two existing CommonJS import.meta warnings |
| `npm run lint` | Check changed storage and test interfaces | PASS |
| `node --import tsx --test tests/storage/learning-service.test.ts tests/storage/idempotency.test.ts` | Changed shared finalization and replay lookup | 21 passed |
| `node --import tsx --test --test-name-pattern='fresh schema\|v1 learner\|v2 historical\|draft-v3\|migration checksum\|missing required index\|v3 teaching history' tests/storage/foundation.test.ts` | Verify v4 and prior migration integrity | 7 passed |
| `node --import tsx --test tests/education-system/journeys.test.ts tests/education-system/boundaries.test.ts` | Exercise the rebuilt backend, original SYS18, late speech/inference and all routes once | 17 passed |
| `git diff --check` | Check correction whitespace | PASS |

Total across the three Node runs: 45 passed, 0 failed, 0 skipped and 0 cancelled. The integrated result is 17 tests for 30 requirements. Remaining external capabilities retain their prior status.

## Deferred capabilities

Verified textbook rights and publication, qualified English and Marathi educational review, factual accuracy, final frontend, game rendering, actual multimedia delivery, teaching asset/activity candidate wiring, MISS. MYRA character integration, character animation and lip synchronization remain outstanding. Controlled providers establish orchestration only.

Offline Whisper and live English, Marathi or mixed recognition, joint voice/Ollama hardware feasibility, Marathi and mixed synthesis, English pronunciation listening review, microphone capture and final audio playback remain deferred.

Production identity, retention and privacy approval, same-user operating system isolation, classroom companion-helper isolation, packaged installer verification and real-student deployment remain outstanding. Historical unbound activity recovery, incompatible draft-v3 recovery and delayed activity-start ambiguity retain their accepted limitations.

## R2 independent finding and focused verification

The independent R1 review found that the v4 update trigger allowed a historical terminal teaching row with NULL authorization to return to pending. A later finalization could then assign current authorization to the old request. Central authorized amending the unreleased v4 migration. The original SYS18 fix and failing-before/passing-after evidence above are retained.

The corrected trigger freezes the complete terminal teaching row, including its original identity, result, expiry, payload MAC and authorization. The additional guards cover conflicting writes to the destination row or its learner and direct removal before recreation. An authorized learner deletion still cascades. Tests use isolated databases and compare complete ledger snapshots after each refused mutation.

Approved v1–v3 migration SQL and checksums are unchanged. Corrected draft-v4 SHA-256 is `85a485485794471e252ba8c738cd2b53eb90e3038e039e048a4d0ef343d4a828`. The prior draft checksum `8d36aa56a98ce9a42d2858adeab0600958a177cded8a791d98f3990990969a81` produces SCHEMA_MISMATCH. The regression compares the entire migration history before and after rejection and reads the existing learner. Recovery of such databases requires separate authorization.

| Requirement | Status | Evidence |
|---|---|---|
| R2-01 | PASS | Foundation mutation test migrates an actual completed v3 teaching row, rejects its reset to pending and compares the whole row. |
| R2-02 | PASS | The same test covers migrated and newly failed teaching rows. |
| R2-03 | PASS | Attempts to assign authorization to historical terminal records are rejected. Unbound historical teaching replay remains withheld. |
| R2-04 | PASS | Tests compare original identities, response content, timestamps, expiry, MAC and authorization after rejected changes. The learning-service test covers a newly authorized success. |
| R2-05 | PASS | SQLite rejects direct updates and deletes, conflicting UPSERT, INSERT OR REPLACE, UPDATE OR REPLACE, rowid collisions and replacement of the owning learner. |
| R2-06 | PASS | Pending lease recovery, stale-worker rejection, completed and failed finalization, cancellation and atomic authorization-write rollback passed. |
| R2-07 | PASS | Authorized learner deletion removed terminal history, retained the other learner and passed the foreign-key check. |
| R2-08 | PASS | Exact assessment and activity retries replayed their committed results without additional scoring or revision. |
| R2-09 | PASS | The v3 upgrade regression compares all three approved migration checksums to fixed values. |
| R2-10 | PASS | Fresh and upgraded schemas passed. The incompatible draft was rejected without rewriting its history. |
| R2-11 | PASS | The original SYS18 assertion passed against the rebuilt student backend. The restart journey verified same-epoch and stale replay. |
| R2-12 | PASS | R1-05 and R1-06 pass with the added database-level evidence. SYS18 was rerun; all other accepted SYS results retain their prior evidence. |

### Commands and counts

```powershell
npm run build:student
npm run lint
node --import tsx --test --test-name-pattern='R2 |v3 teaching history|fresh schema|v2 historical|authorized export' tests/storage/foundation.test.ts
node --import tsx --test --test-name-pattern='malformed stored|pending duplicates|authorization write failure|failure and cancellation|mocked inference' tests/storage/idempotency.test.ts tests/storage/learning-service.test.ts
node --import tsx --test --test-name-pattern='backend-authorized assessment persists|complete scores deterministically' tests/storage/transactional-learning.test.ts tests/education-api/extended.test.ts
node --import tsx --test --test-name-pattern='SYS18 committed unrestricted|SYS18 exact teaching replay' tests/education-system/boundaries.test.ts
git diff --check
```

The foundation group passed 6/6, teaching and idempotency 5/5, assessment and activity compatibility 2/2, and built-backend SYS18 2/2. Total 15 passed, zero failed, skipped or cancelled. TypeScript lint and student build passed; the build emitted the two previously documented CommonJS warnings. Whitespace validation passed. These checks target the amended SQLite triggers, their legitimate callers and the affected replay boundary. All 30 SYS requirements retain their synthetic-scope acceptance. Administrative schema tampering, previously delivered text and the deferred capabilities listed above remain outside these guarantees.
