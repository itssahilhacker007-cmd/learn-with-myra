# Core educational API v1 (synthetic development)

This is an internal integration slice for the isolated student server. It is **not** approved for real learners. The backend uses a fictional curriculum, fictional assessment definitions, and one backend-selected synthetic learner binding per process. The caller cannot choose a learner ID. The eight routes below are available only when synthetic API configuration is explicitly enabled at server startup. They are not installed on the companion server.

## Frontend request rules

Use the student server's exact `http://127.0.0.1:<port>` origin. Send the per-launch `x-myra-student-launch` header on every `/api/education/v1` request. The Electron launch process supplies this capability; do not put it in a URL, log, persisted store, or screenshot. If an `Origin` header is present, it must exactly match the student server origin. `Host` must match the listener. The launch capability is local process access, **not** learner authentication. Other processes under the same OS user may still be able to interact with local resources; OS controls and production identity remain separate work.

POST requests use `Content-Type: application/json`. The body limit is 8 KiB. Responses have `Cache-Control: no-store`. Use exactly the methods and canonical paths below; `HEAD`, aliases, alternate casing and encoded path segments are rejected. The student server listens only on `127.0.0.1` and rejects WebSocket upgrades.

| Method | Path | Request | Success |
| --- | --- | --- | --- |
| GET | `/api/education/v1/catalog?language=en` | Optional `language`: `en`, `mr`, `mixed` | `GetCatalogResponse` |
| GET | `/api/education/v1/chapters/:chapterId` | No query | `GetChapterResponse` |
| GET | `/api/education/v1/topics/:topicId` | No query | `GetTopicResponse` |
| POST | `/api/education/v1/sessions` | `StartSessionRequest` | `StartSessionResponse` (201) |
| POST | `/api/education/v1/sessions/:sessionId/messages` | `PostMessageRequest` | `TeachingResponse` |
| POST | `/api/education/v1/sessions/:sessionId/teaching` | `RequestTeachingRequest` | `TeachingResponse` |
| GET | `/api/education/v1/sessions/:sessionId/questions?objectiveId=` | Optional objective ID | `GetQuestionResponse` |
| POST | `/api/education/v1/sessions/:sessionId/answers` | `SubmitAnswerRequest` | `SubmitAnswerResponse` |

The exact public types are in [`shared/education/contracts.v1.ts`](../../shared/education/contracts.v1.ts). All IDs come from the catalog or a backend response. A session is active for at most one hour in this synthetic slice. The server generates its ID and binds it to the current curriculum package, content version, digest and backend learner. Expired or terminal sessions reject learning operations. The current synthetic package has no lessons, so `lessonId` is rejected.

Start a fictional session:

```json
{"topicId":"demo:topic:lamp-globe-model","requestedLanguage":"en"}
```

For messages, send a fresh UUID `clientRequestId` with a nonempty message of at most 2,000 characters. Retry the **identical** request with the same ID after a network failure. A different payload with the same ID returns a conflict. During an outstanding assessment, teaching responses are restricted; a previously stored unrestricted response is withheld. Explicit `explain` and `hint` actions follow the existing request contract and have no caller request ID. For a hint, send the catalog concept ID, `intent: "hint"`, and optionally `hintLevel` 1–3. An available approved synthetic hint is delivered verbatim, with the actual response language and fallback flag. If no approved hint exists, the service reports content unavailable. The server cancels in-flight teaching on disconnect, timeout, or controlled shutdown. Local inference may return a safe fallback or an unavailable error; there is no cloud fallback or automatic model download.

**Pre-release v1 assessment amendment for Mahesh:** question GET now returns required `questionIssueId` in addition to the reusable `QuestionDelivery` fields. `questionId` identifies the catalog question; `questionIssueId` identifies one exact issued instance. Keep the two IDs together in UI state. Activity `QuestionDelivery` is unchanged. A question GET changes issue state even though the approved public method is GET; never cache or prefetch it. Repeated GET, a retry after a lost response, or a GET after page refresh recovers the same outstanding question and issue ID without extending its original 15-minute expiry. A new question is selected only when none is outstanding. If an outstanding question belongs to another objective, a filtered GET returns `409 BUSY`; retry the same authorized session GET **without** `objectiveId` to recover it. The server returns only prompts and public options, without scoring rules or answer keys.

Synthetic delivery example (the ID is fictional):

```json
{"questionId":"demo:question:lamp-a","questionIssueId":"issue:00000000-0000-4000-8000-000000000105","objectiveId":"demo:objective:describe-light","prompt":"Which side faces the fixed lamp?","answerKind":"choice","options":[{"optionId":"marked-side","label":"Marked side"},{"optionId":"far-side","label":"Other side"}]}
```

Submit the exact `questionId` **and** `questionIssueId`, a discriminated `answer` (`choice`, `text`, or ordered `arrangement`), and a fresh UUID `clientRequestId`. Example: `{"questionId":"demo:question:lamp-a","questionIssueId":"issue:00000000-0000-4000-8000-000000000105","answer":{"kind":"choice","optionId":"marked-side"},"clientRequestId":"00000000-0000-4000-8000-000000000104"}`. After a lost answer response, retry the **identical** payload and ID; a committed retry replays the original result even if a newer question is outstanding. A different answer or issue ID with the same request ID returns `409 IDEMPOTENCY_CONFLICT`. An expired, answered, unrelated or stale issue rejects a fresh answer and cannot consume a newer issue of the same question. Never substitute a newer issue ID into an earlier pending submission. A newly issued question requires a new logical submission and request ID. The backend grades, records the attempt and progress in one transaction under synthetic assessment/mastery v2. Never send or display a client-supplied score as authoritative.

The v1 `SubmitAnswerResponse` can describe only a conclusively graded answer. An uncertain text answer returns `422 CONTENT_UNAVAILABLE` with “Answer could not be graded. Please clarify and retry.” An invalid answer returns `400 INVALID_REQUEST`. Neither consumes the issued question or creates an authoritative attempt, progress change, or committed replay result. The frontend can GET the question again to recover the **same** issue while it remains valid, then submit a clarified answer with that issue ID and a **new** UUID. It must not display either case as incorrect.

Errors use `{ "error": { "code": "...", "message": "..." } }`. Treat `409 BUSY` as a pending request or outstanding question; `504 TIMEOUT` as a cancelled local teaching request; and `503 SERVICE_UNAVAILABLE` or `MODEL_UNAVAILABLE` as unavailable local services. Show short retry guidance, without displaying raw provider or database errors. Missing launch capability returns 401 and invalid Host or Origin returns 403 from the access boundary. Unknown or other-learner resources use the same unavailable-resource response. Loading states should prevent accidental duplicate question GETs and answer POSTs.

Catalog labels in this development fixture are fictional. The public contract has no per-label language fallback metadata; subject, chapter and topic labels remain the synthetic fixture wording for English, Marathi and mixed requests. Teaching and assessment responses report their actual language and fallback where those contracts provide fields. The synthetic topic `references` arrays are empty because no reviewer-verified citation has been published. No textbook content, official citation, approved translation, or learner-specific access control is implied.

## Backend startup and limitations

The existing student Electron process supplies its dedicated `MYRA_STUDENT_DATA_DIR`. To enable this synthetic API in a controlled development environment, set `MYRA_STUDENT_SYNTHETIC_API=1` and provide backend-only `MYRA_STUDENT_SYNTHETIC_BINDING`, `MYRA_STUDENT_SYNTHETIC_IDENTITY_SECRET`, and `MYRA_STUDENT_SYNTHETIC_LEDGER_SECRET` (each secret at least 32 bytes). `MYRA_STUDENT_SYNTHETIC_PROVISION=1` explicitly creates a fictional learner binding if absent. Do not ship these development values as production credentials. Invalid configuration or database migration failure prevents startup. The database is closed at controlled shutdown.

P1 assets, activity completion, progress, learner export, production authentication, and student interface integration are not implemented here. The existing companion application and desktop helper remain separate processes; this API imports neither. Same-user process isolation, packaged Electron behavior, guardian or school authorization, retention, backup, and real-student deployment still require separate approval and testing.

### Teaching message retries

Retry a lost teaching response with its original payload and clientRequestId. HTTP 409 BUSY can mean that a protected question or activity intervened after the original response. Finishing that activity does not restore replay eligibility. Keep previously displayed text historical. A learner who requests fresh teaching after protection ends needs a new clientRequestId. A changed payload under the original ID still yields IDEMPOTENCY_CONFLICT.
