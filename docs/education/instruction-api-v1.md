# Instruction API v1 — classroom handoff

The two new launch-protected methods share one resource. Existing classroom teaching, hints, practice, activities and voice routes can continue independently. This is an internal synthetic development contract.

| Method | Path | Success |
|---|---|---|
| GET | `/api/education/v1/sessions/:sessionId/instruction` | 200 `GetInstructionResponse` |
| POST | `/api/education/v1/sessions/:sessionId/instruction` | 200 `PostInstructionResponse` |

Use the existing student client’s launch header and canonical session ID including the literal colon. Omit query strings, trailing slashes and GET bodies. POST uses JSON with the existing 8 KiB body limit. The complete response is at most 32,768 UTF-8 bytes.

The [public TypeScript contract](../../shared/education/instruction.v1.ts) defines both responses as `InstructionView`. The [18 executable synthetic examples](../../fixtures/education/instruction-api.synthetic.ts) include `instructionBody`, a request builder. Each example represents an independent UI state. Use the IDs returned by the running server for actual requests.

## Open, recover and advance

1. GET on classroom open, refresh, reconnect or a stale response. Replace the visible state with the returned view. GET runs in one read transaction. It cannot issue a check, advance instruction, register speech or consume an outcome.
2. At revision zero, choose an authorized objective from the session topic and send `start` only when offered. A synthetic demo with full checks uses `demo:topic:lamp-globe-model` and `demo:objective:describe-light`. For a support detour start `demo:objective:describe-turning`, ask for help, then return.
3. Render only actions in `controls`. These strings indicate availability. The backend rechecks every action. Retain `targetObjectiveId` through a support detour. A `return` control identifies the opportunity to return to the target.
4. Build a POST from the view’s exact `revision` and opaque `stepId`. Keep the entire original payload and UUID in memory for transport retries. A changed answer, doubt or other command needs a fresh UUID. Never send the learner, protection state, grade or strategy. Do not log or persist free text.
5. An eligible retry within the original 60 seconds recovers the original revision, step and public projection subject to current delivery authorization. Discard outdated responses when a newer step has already rendered. GET after a conflict, expired identity or an ambiguous late response. GET reports the current learner progress revision, which can change independently of instruction.
6. Clear old text, check UI, media and speech controls before rendering a notice. Do not cache an explanation for redisplay. A protection change can permanently withhold an older result. After protection ends use only currently offered actions to obtain a fresh step. Completion ends this session’s instructional sequence without awarding mastery.

```ts
const request = instructionBody(view, { kind: 'reply', text: 'I can see the mark.' }, crypto.randomUUID());
// POST the same request again only if delivery of this operation is uncertain.
```

## Displays and assessment

- `uninitialized` has a null step and target. An empty control list can indicate missing admitted content or a pending command.
- `material` preserves the selected record’s text, purpose, requested and actual languages, fallback and trust. Do not infer translation or official publication from the requested language.
- `teaching` wraps a `TeachingResponse` in `response`. Preserve its review status and language. Request speech through the existing speech endpoint only for an eligible turn. The in-memory speech registry is lost on restart. GET and replay never refresh it. Clear playback when authorization is unavailable.
- `assessment` carries `question: GetQuestionResponse`. Submit both original IDs, the answer and a separate UUID to `POST /api/education/v1/sessions/:sessionId/answers`. Never send scored answers through reply or doubt. On 422 `CONTENT_UNAVAILABLE`, GET to recover the same eligible issue and ask for clarification. Use a new answer UUID for corrected wording. Never retarget a retry to a newer issue.
- After a successful answer, GET and display `assessment_recorded`. POST `continue` once when offered. The backend consumes the exact outcome with the next step, or completes at the final revision. Refreshing alone leaves it unconsumed.
- `protected_hold`, `result_expired`, `issue_expired`, `content_unavailable` and `resource_unavailable` are safe notices. Use current controls only. Optional media absence leaves eligible text available. All P3 `resources` arrays are empty.
- `complete` has no actions. Neither completion nor assisted guidance establishes independent understanding.

## Error recovery

| HTTP | Existing error code | Client behavior |
|---|---|---|
| 400, 413, 415 | INVALID_REQUEST | Correct the shape, body size or content type. Reply and doubt require 1–2,000 UTF-16 units with nonblank text. |
| 404 | UNKNOWN_ID | Reopen a valid owned session and objective. |
| 409 | SESSION_NOT_ACTIVE | Start an authorized new session. |
| 409 | IDEMPOTENCY_CONFLICT | GET and discard stale controls. Never recycle the request ID. |
| 409 | BUSY | Wait for pending work or the protected assessment to finish, then GET. |
| 503 | CONTENT_UNAVAILABLE, MODEL_UNAVAILABLE, SERVICE_UNAVAILABLE | Clear unavailable content. Recover current state before a new attempt. |
| 504 | TIMEOUT | Recover before retrying. A terminal failure keeps its original identity. |

Launch, origin and raw route failures retain the existing student access responses. Instruction POST reserves the final transition for completion or reconciliation with completion. Up to 128 successful transitions and 256 command identities are available per session.

## Synthetic curriculum compatibility

Adding the admitted companion changes the synthetic package digest. At startup a learner with a still-active original synthetic session stays on the original catalog for that server lifetime. Its existing teaching and question authority remain valid. An original package has no instructional materials, so it offers no start. Use a fresh isolated synthetic learner for immediate P3 verification, or restart after all original sessions expire. Evidence from a different digest is never relabeled.

The controller selects guides, reinforcement, examples or diagnostic prompts from bounded compatible evidence. Help proceeds through a clue, detail and guided steps where available. Missing support can lead to one admitted same-topic detour. Replies are ungraded. The learner’s independence remains unknown. The following P2 behavior uses the existing v1 contract and V5 database.

## Guided teaching controls (015D-P2)

- Treat the current controls as authoritative. Never infer buttons from revision alone. On a fresh synthetic light objective, two generic explanations can show guided steps and then a different worked example. Exact level-specific help and required return guidance remain available under their own rules. When an alternative is missing, use the offered actions. No new repeat or pause command exists.
- After two committed generic explanations, hide explain. A new doubt remains a separate question when offered. Successful doubt, reply, return or exact answer reconciliation resets the limit. Ordinary continue, retries, failed generation and recovery do not. Reread eligible content through GET without generating again or extending speech authorization.
- In a topic-wide turning session, help may enter the admitted light prerequisite. With two remaining steps or identities the detour can offer only eligible return and finish. With one, only finish is available. Never submit either automatically. A pending command or protection can temporarily remove controls. Refresh after failure because a retained reservation costs an identity.
- Present check as practice. The server considers family disclosures, equivalent groups, compatible previous use, session issues and difficulty. The item may differ across learners or restarts with new evidence. Never preselect an ID or infer independent understanding. If no check is offered, keep available guidance and finish. Preserve the exact issue and answer flow above.
- After restart discard stale displays and use GET. A generated explanation can count even after its text expires. Offer a fresh eligible action instead of reconstructing the wording. Do not expose internal history, ranking or assistance metadata to the student.

### Doubt redirection (015D-P2-R1)

An authorized instruction POST with a doubt outside the current lesson, insufficient grounding or a safety concern can return HTTP 422 with the existing `CONTENT_UNAVAILABLE` error and a short public message. Present the message as plain text. Keep the same objective and refresh controls through GET. This is separate from assessment uncertainty. Do not submit an answer, auto-retry, advance, generate another explanation or request speech. Use a fresh UUID for a clarified question.

The refusal happens before reservation. It creates no durable turn, command, grade or explanation reset. An unchanged retry is evaluated again against current authorization. A stale request can conflict or be blocked. Previously committed commands keep their usual replay and protection checks. A successful related doubt still resets the generic explanation limit.

The backend uses bounded English and Devanagari wording, admitted objective evidence and a small set of contextual follow-up forms. A detour uses its active support scope. Unrecognized phrasing, multiple questions, transliteration, spelling variants or unsupported vocabulary may need clarification. Word overlap cannot establish full semantic relevance. Marathi sessions receive Marathi notices, English and mixed sessions receive English notices. No automatic translation or external lookup occurs. The v1 error carries a message only. It cannot carry a new lesson view, a typed redirect reason or a speech turn.
