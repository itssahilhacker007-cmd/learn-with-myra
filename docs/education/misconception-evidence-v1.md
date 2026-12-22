# Evaluator-bound misconception evidence and corrective teaching v1

MYRA-SAHIL-015D-P3A · Design for independent review · 22 December 2026

Base `69700238d04afc6ea3843c7bc53baa8c480c9aff` · tree `5511429f9066f0c5064af5dfc016e91a16dc91d5` · schema V5. Applies [guided teaching §4](guided-teaching-v1.md) and [accepted classroom boundaries](guided-teaching-acceptance-v1.md). See the [decision traces and P3B plan](misconception-evidence-acceptance-v1.md). Synthetic use only. All changes below are proposals.

## 1. Decision and current gap

**V5 cannot reliably recover which approved wrong-answer mapping fired.** Keep generic P2 guidance until Central approves an additive V6. Recommend one private immutable row per eligible mapped incorrect attempt and one nullable issue seal for ordinary issuance. Reuse the existing definition seal for instructional checks. No new evidence service, status table, learner profile field or public contract.

| Option | Integrity and transaction | Privacy, replay and restart | Deletion, export and effort |
|---|---|---|---|
| Keep V5 and use the immediate decision | Accurate only during evaluation. No durable association. | No extra data. Replays must not regrade. Restarts lose the mapping. | No change, lowest cost. Safe interim behavior only. |
| Encode in feedback code, text or receipt | Generic codes and localized text are ambiguous. Changing the receipt changes replay semantics. | Leaks private scoring data or requires guessing after restart. | Existing learner export includes feedback code. Reject even if initially cheap. |
| Add only a mapping row for V5 instructional issues | Can bind the sealed subset atomically. Ordinary issues lack a comparable issue-time seal. | Small private join survives restart and leaves receipts intact. | Cascade and exclude from export. Less work but silently omits ordinary practice if treated as complete. |
| **V6 issue pin plus sparse mapping row** | Exact definition from issuance through evaluation. One write transaction per submission. | No answers or duplicated context. Rejoin after restart. Original replay remains exact. | One nullable column, one table, integrity guards and no secondary lookup index. Moderate effort. Covers both issue paths. |

### Reusable implementation

- [Assessment catalog](../../education/assessment/catalog.ts) validates synthetic definitions, distinct mapping IDs and patterns, objective, rule and wrong-answer compatibility. [Curriculum validation](../../education/curriculum/validate.ts) and [catalog admission](../../education/instruction/catalogs.ts) tie tagged material to a question, mapping, language and objective on the admitted snapshot. A mapping can legitimately have no teaching material.
- [Question storage](../../education/storage/questionRepo.ts) has two fresh insert paths, `issueQuestion` and `getOrIssueQuestionInTransaction`. Recovery returns the existing issue. [Check storage](../../education/instruction/checkRepo.ts) pins the full instructional definition and later consumes the exact attempt and sequence. Its definition check is conditional on an instruction check row. Ordinary issues carry no full definition digest in [V1](../../education/storage/schema.ts).
- [AssessmentService.submit](../../education/assessment/service.ts) resolves an owned issue, evaluates, selects feedback and derives progress. [evaluateAnswer](../../education/assessment/evaluate.ts) can return `misconceptionId`. [supportedMisconception](../../education/assessment/misconceptions.ts) matches an approved objective and rule. [Feedback](../../education/assessment/feedback.ts) is a presentation decision. The authorized outcome currently retains generic correctness codes and wording, not this mapping.
- [LearningService.recordAssessedAnswer](../../education/storage/learningService.ts) reserves or replays before the synchronous decision. [recordAssessmentInTransaction](../../education/storage/assessmentRepo.ts) checks a private outcome binding, applies optional progress, inserts the attempt and V2 order, transitions the issue and records exposure. The caller finishes the receipt in the same transaction.
- [Evidence](../../education/instruction/evidence.ts) already computes five latest distinct outcomes. Its confirmed field is null. The [controller](../../education/instruction/controller.ts) excludes tagged materials. [Guidance](../../education/instruction/guidance.ts) supplies repetition, support capacity and practice ranking. Preserve the exclusion everywhere except one explicitly authorized corrective selector.

## 2. Proposed V6 storage boundary

**Illustrative SQL for design review only. Incomplete without the mandatory guards below. Do not run or register in P3A.** Append a new migration only after approval. Never edit V1–V5 SQL or stored checksums.

```sql
ALTER TABLE question_issues ADD COLUMN assessment_definition_seal TEXT
  CHECK (assessment_definition_seal IS NULL OR
    (length(assessment_definition_seal) = 64
     AND assessment_definition_seal NOT GLOB '*[^0-9a-f]*'));

CREATE TABLE assessment_misconception_evidence (
  attempt_id TEXT PRIMARY KEY NOT NULL
    REFERENCES assessment_attempt_order(attempt_id) ON DELETE CASCADE,
  mapping_id TEXT NOT NULL CHECK (
    length(mapping_id) BETWEEN 1 AND 64
    AND mapping_id NOT GLOB '*[^A-Za-z0-9._-]*')
) STRICT, WITHOUT ROWID;

CREATE TRIGGER mapped_attempt_insert BEFORE INSERT ON assessment_misconception_evidence
WHEN EXISTS (SELECT 1 FROM assessment_misconception_evidence
             WHERE attempt_id = NEW.attempt_id)
  OR NOT EXISTS (
    SELECT 1 FROM assessment_attempt_order o
    JOIN assessment_attempts a ON a.attempt_id = o.attempt_id
    JOIN question_issues q USING (learner_id, session_id, issue_id)
    JOIN learning_sessions s USING (learner_id, session_id)
    LEFT JOIN instruction_checks c USING (learner_id, session_id, issue_id)
    WHERE o.attempt_id = NEW.attempt_id AND o.sequence BETWEEN 1 AND 9007199254740991
      AND a.correct = 0 AND a.answer_kind = q.answer_kind
      AND a.assessment_rule_version = q.assessment_rule_version
      AND q.state = 'issued' AND s.state = 'active'
      AND q.curriculum_digest = s.curriculum_digest
      AND (s.objective_id IS NULL OR s.objective_id = q.objective_id)
      AND COALESCE(c.definition_digest, q.assessment_definition_seal) IS NOT NULL
      AND (c.issue_id IS NULL OR q.assessment_definition_seal IS NULL
           OR c.definition_digest = q.assessment_definition_seal))
BEGIN SELECT RAISE(ABORT, 'invalid mapped attempt'); END;

CREATE TRIGGER mapped_attempt_update BEFORE UPDATE ON assessment_misconception_evidence
BEGIN SELECT RAISE(ABORT, 'immutable mapped attempt'); END;

CREATE TRIGGER mapped_attempt_delete BEFORE DELETE ON assessment_misconception_evidence
WHEN EXISTS (SELECT 1 FROM assessment_attempt_order WHERE attempt_id = OLD.attempt_id)
BEGIN SELECT RAISE(ABORT, 'owned evidence'); END;
```

The V2 order table already has a unique, non-null attempt ID and an autoincrement integer primary key. Use its unique key as the parent. No copied sequence or extra index is necessary **only with immutable parents**. Lookup begins with the existing five outcomes and probes the new primary key. No independent scan by mapping or learner. Validate ASCII IDs and hex seals in application code too, rejecting embedded NUL and invalid lengths before binding SQL parameters. Catalog IDs allow dots. The instructional material validator has a narrower alphabet. A valid but unaddressable ID gets generic guidance, never a rewritten ID.

### Binding and mandatory integrity guards

| Authoritative location | Required checks |
|---|---|
| New association | Exact generated attempt ID and evaluator-issued mapping ID only. No caller-supplied evidence. |
| V2 order → V1 attempt | One immutable sequence for that attempt. Require exact learner, session, issue, incorrect outcome, answer kind and matching assessment rule. Use sequence, never timestamps or random ID order. |
| Attempt → issue | Composite owner, session and issue join. Require answered on reads. Issue supplies question, objective, digest and rule. The insert guard intentionally runs while still issued, before the one authorized terminal transition. |
| Issue → session | Join on both owner and session. Match historical chapter, topic, objective restriction if present, package ID, content version and digest against the active authorized scope. Historical sessions need not remain active to read committed results. |
| Issue → definition | For instructional checks use the exact owned check's definition digest. For ordinary eligible issues supply the new seal at initial INSERT. If both exist require equality. Compare to the evaluator definition and fresh admitted pin using [contentSeal('question', definition)](../../education/instruction/exposureRepo.ts), including every language, key, rule, mapping and feedback. Verify publication binding and exact mapping membership. Never trust a digest supplied by the learner. |

**P3B release condition.** V5 [parent guards](../../education/storage/instructionSchema.ts) cover instructional rows conditionally. Foreign keys alone do not freeze ordinary attempts or their scope. Include the following trigger families in the same approved migration. The example SQL alone must not ship.

1. Freeze the new issue seal from insertion, including NULL. Never attach a new pin on recovery. For sealed issues freeze identity, ownership, question, objective, kind, rule, digest and issue times. Permit only issued to answered or expired under existing rules. Prevent reopening historical terminal issues. Check both issue creation paths, including internal issuance. Require the pinned full definition for fresh eligible questions before insertion. Pass it through private catalog authority, never the public question projection. For instructional issuance preserve the existing check pin in the same transaction.
2. Freeze session identity, learner, topic, chapter, objective restriction, language, package, version and digest for bound sessions while permitting legitimate lifecycle state changes. Protect attempts and order rows for **all sealed outcomes**, including later correct and unmapped attempts that suppress earlier evidence. Reject reassignment, sequence mutation, direct deletion and substitution. Protect learner identity without blocking authorized preference or disable changes.
3. Guard both OLD and colliding NEW identities on INSERT and UPDATE including rowid aliases and all unique keys. Cover learner, session, issue, attempt, order and evidence. Reject duplicate inserts, UPSERT, INSERT OR REPLACE and UPDATE OR REPLACE even with recursive triggers off. Guard child deletes while their immediate parent exists and guard intermediate parent deletion up to the learner root. Allow the foreign-key cascade when the root is deleted through the authorized service. Test actual SQLite cascade order and conflict algorithms. Backend authorization remains required for root deletion.
4. SQL ensures relational consistency. Only the trusted evaluator can attest the mapping. Use one private write path and no general evidence writer. Arbitrary database administrator edits are outside this model. Validate [migration history and actual schema](../../education/storage/migrations.ts) including triggers before use, with existing transactional rollback. On mismatch fail closed without repair, reset or deletion.

Legacy data retains NULL in the new column. No evidence backfill. Existing committed attempts and receipts stay unchanged. For a still-open old instructional issue a valid V5 check pin can support a fresh evaluation. Old unsealed ordinary issues keep legacy scoring eligibility only under existing checks and never create evidence. A missing required seal on a new eligible issuance blocks issuance. Avoid treating corruption as a legacy exemption.

## 3. One answer transaction

1. Resolve backend identity and authorized catalog. In the existing [BEGIN IMMEDIATE transaction](../../education/storage/transaction.ts), reserve the assessment key for the owned session, request UUID and exact question, issue and answer payload. Return an eligible completed receipt before new evaluation, even if current content changed. Preserve conflict, busy, expiry and legacy failure semantics.
2. For a fresh decision revalidate active owned session, unexpired exact issue, package, chapter, topic, objective, rule, language and answer shape. Compare the issue-time seal with the full definition used for grading and the admitted question when available. For instructional selection a matching current instructional authority is mandatory. Reject changed pins before mutation.
3. Evaluate once synchronously. Bind the optional evaluator result privately to the existing trusted outcome identity and canonical answer binding, not to a public field. Only the assessment service path may mint it. Do not let a lower-level caller attach a mapping by passing an ID. Verify the ID matches the unique approved pattern, objective, question, rule and seal. A claimed invalid mapping is an integrity failure. Legitimate absence is different.
4. Preserve [synthetic mastery v2](../../education/assessment/masteryPolicy.ts) and optional progress mutation. Insert the exact attempt and its order row. Read the sequence by that attempt ID within the writer transaction. For an eligible mapped incorrect attempt insert exactly one association now, verify exactly one write and the joined sequence. No ignore or replace. Then transition the exact issue to answered once, record exposure and finish the unchanged response receipt. Commit before delivery. Instructional reconciliation remains a separate later command.
5. Any failure including invalid binding, evidence insertion, issue transition, projection or receipt failure rolls back reservation, progress, revision, attempt, order, association, issue state and exposure together. Never catch a binding failure and retry as unmapped.

| Evaluator outcome | Persistence |
|---|---|
| Incorrect choice matching option ID, normalized text matching an approved wrong variant, or exact ordered item sequence | Store the association only under the validated pin. Preserve order, negation, units and numbers under existing rules. |
| Incorrect choice or arrangement without mapping | Ordinary conclusive incorrect attempt only. |
| Unsupported free text | Preserve HTTP 422 CONTENT_UNAVAILABLE. No conclusive write, receipt, issue consumption or evidence change. Invalid shape follows existing validation. |
| Correct | Existing scored attempt only. No association. |
| Previously committed retry | Original eligible response only. No regrade, new sequence, mapping or repair. |

Concurrent writers serialize. A second key for an already answered issue cannot score it again. A crash before commit leaves no partial evidence. After commit a lost response uses the receipt. Reopen from verified storage, never an in-memory evaluator cache. Deletion first invalidates ownership. Scoring first allows later root deletion to cascade the committed result. Never recreate a deleted learner or deliver stale teaching after authority is lost.

## 4. Derive evidence, never diagnose

Extend the private projection of `readObjectiveEvidenceSnapshot` in its existing transaction. Preserve its compatibility predicates, including owned source session, topic, chapter, package/version/digest, objective, answered issue and matching rule on both attempt and issue. Keep the active requesting session authorized. Carry attempt and issue IDs internally through the ranking query.

1. Rank **all compatible conclusive results** per question by descending authoritative sequence. Keep position one, then the newest five distinct questions. Only then LEFT JOIN the association and optional check pin. Never filter for mappings before ranking or refill an evicted slot.
2. Revalidate the complete current pin and exact mapping membership for each candidate. A missing, changed or unsupported binding yields no corrective observation. Never search backwards for an older mapping. Suppress corrective use on incomplete ordering or an inconsistent join. Distinguish absent evidence from a storage failure, which aborts the operation.
3. Use the following derived statuses only in the backend. Keep the existing generic planning signals, progress and v2 mastery independent of this selector.

| State | Deterministic effect |
|---|---|
| Supported observation | Latest eligible mapped incorrect result within the five. Authorizes considering the exact paired material only. |
| Repeated pattern | Two distinct retained questions must share an explicitly reviewed association of exact question, definition seal and mapping tuples within this scope. V1 has no such group authority. Disable aggregation until approved. Equivalent groups, exposure families, matching IDs and text are insufficient. |
| Superseded | A later compatible conclusive result on that question removes the earlier prompt. A different valid mapping replaces it. An unmapped incorrect result leaves no prompt. Repetition on one ID remains one observation. |
| Resolved for guidance | A later correct result for the same compatible definition retires that question's prompt only. If the seal changed, classify the old observation as ineligible instead. No claim of mastery or independence. |
| Ineligible | Missing association, learner or scope mismatch, changed seal, invalid mapping, deletion or window eviction. Skip without attributing resolution. Uncertainty never replaces a conclusive result. |

## 5. Corrective decision and delivery

Keep the P2 controller. Add a separate backend selector for explicitly tagged `alternative_explanation` material only. Do not remove the existing general exclusion of tagged material. Apply the following order.

1. Enforce authorization, replay, fresh revision and step, protection and capacity before selection. Never disclose during an active protected assessment or activity. A pending instructional answer must be consumed exactly once through the existing check join, not by the evidence reader. At the last reconciliation complete without extra teaching.
2. Honor voluntary finish, return, explicit check, scoped doubt and level-specific help without substitution. Keep prerequisite entry and return capacity, one detour and no recursion. Do not import target corrections into support. Keep replies ungraded. A rejected doubt cannot create evidence or reset a counter.
3. Consider a correction during normal target guidance on start or continue, eligible generic explain, or after an answered check on its explicit reconciliation. On reconciliation require **that exact** latest attempt, issue and sequence, never a different historical error. Preserve committed progress even when no correction is selected. Keep all existing action and stage types. No automatic command.
4. For ordinary guidance prefer the newest eligible observation by sequence, then an exact admitted language rendition, permitted fallback and ordinal material ID. For mixed requests use the approved English then Marathi material fallback. Check question ID, mapping ID, objective, topic, applicable concept, digest, full pinned definition, reviewed association, source record, trust, exposure declaration and language. Never derive associations from wording. Reject text revealing protected answers. Admission of a mapping alone does not certify safe wording. Require separately approved learner-safe corrective wording before enabling delivery.
5. Apply P2's last-three material rotation and exact wording exclusions to optional corrections. Keep the two-explanation cap and original reset events, including exact reconciliation. No extra reset for seeing a correction. If no deliverable correction remains, resume the existing signal-based guide, example, other eligible explanation, assistance or approved support path. Never generate a substitute diagnosis. If no content remains, use existing unavailable behavior or eligible finish.
6. Share eligibility across GET controls, POST authorization and finalization. Revalidate in [checkRepo](../../education/instruction/checkRepo.ts) for both material and consume paths, including internal callers. Record the existing exposure in the disclosure transaction. Use only the public material projection with exact wording, purpose, requested/actual language, fallback and trust. No mapping, sequence, diagnosis, protected answer, internal reason or new DTO.

### Scoped dependencies and stale delivery

Extend [command dependencies](../../education/instruction/commandRepo.ts) only for objectives consulted by the decision. Use a canonical ordered private vector of the retained attempt IDs, sequences, issue and question IDs, compatibility scope, pin or unavailable marker, mapping ID or absence, current validated definition seal and status. Include the applicable policy version, eligible association and selected [material seal](../../education/instruction/exposureRepo.ts), including for consume-with-material. Bind rotation inputs if consulted. Any future shared-group authority needs its own validated seal. Never hash unrelated learner progress into this scope.

Recompute under the writer transaction on reservation, reclaim and finalization using the same inputs. Preserve existing dependency MAC, lease token, cancellation and learner-wide protection epoch checks. A relevant change invalidates a pending decision even if active IDs later match. Unrelated objective progress alone must not. A changed dependency must not be silently rebound to the old key. Do not hold a write transaction across inference.

For a committed corrective display, bind the chosen attempt and evidence snapshot to an internal versioned digest in the existing sealed result descriptor, within its size limit. Use only the evidence and selection facts needed for continuing eligibility, excluding the command's own new exposure, rotation position and consumed flag. [Recovery](../../education/instruction/stateRepo.ts) must recheck authority, delivery epoch, material seal and continued observation eligibility. If stale, withhold via the existing notice path without replacing the terminal receipt, reranking a replay, renewing speech or writing on GET. Legacy generic descriptors remain readable. A tagged locator lacking proof cannot be delivered. Keep teaching finalization atomic and speech expiry unchanged.

Preserve 128 transitions, 256 retained identities, one pending command, help depth 0–3, one support detour, 128 named families per objective/digest, five distinct outcomes, 60-second command and 30-second lease maxima, 2,000 UTF-16 units for reply/doubt and 32,768 UTF-8 bytes per view. Do not send private evidence to the model. Routes, assessment policy and frontend remain unchanged. C16 remains partial. No positive independence inference.

## 6. Privacy and retention decision

Keep only the opaque linkage and approved mapping ID in the private row. The issue pin is a digest, never the definition. Mapping IDs can indirectly identify a wrong answer and must remain private. No new raw answer, conversation, audio, model reasoning, contact data, diagnosis labels or analytics stream. Do not log or add IDs to feedback codes, model prompts or public errors. Keep [authorized export and deletion](../../education/storage/learnerRepo.ts) on explicit allowlists. Exclude the new table, seal and private descriptor metadata from export. Preserve existing generic attempt summaries.

Proposed synthetic retention policy, subject to Central approval: keep associations only for the lifetime of their authoritative attempts, bounded by authorized learner deletion. Limit actionable use to the current five-result window. Window eviction is logical suppression, not erasure. No independent cleanup job. Any shorter production retention period needs a separately authorized parent-retention and replay policy, including backups. Deletion guarantees logical cascade only. No assertion of physical erasure from SQLite pages, WAL or backups.
