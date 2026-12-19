# Guided teaching v1 — decision specification

MYRA-SAHIL-015D-P1 · Central Development Control V2 · 19 December 2026
Internal synthetic development. Proposed behavior below requires separate implementation approval. No learner deployment. See the [acceptance register and teaching sequences](guided-teaching-acceptance-v1.md).

Base `f3170d95ea4d2cbaffb5a8fa213e34bcafb275c0`, tree `5eb94bb97dfae638c135fdf62415767ca19d73f5`. The P3 controller owns progression. MISS. MYRA offers one manageable idea and one opportunity to respond at a time. The learner may pause, ask for help or request another explanation. Understanding requires evidence beyond participation.

## 1. Implementation delta

Paths below are relative to the repository. [Classroom handoff](instruction-api-v1.md), [evidence](instructional-evidence-v1.md), [assessment](assessment-intelligence.md) and [voice](voice-integration.md) describe the baseline. Later P3 source supersedes earlier planning notes.

| Status | Source and usable behavior | Decision |
|---|---|---|
| Existing and sufficient | `education/instruction/{stateRepo,commandRepo,projection}.ts` stores one current step, sealed dependencies, command outcomes and bounded public views. `checkRepo.ts` binds the issue and consumes its ordered attempt once. | Keep these as the only instructional commit and recovery paths. |
| Existing and sufficient | `education/instruction/{types,relationships,exposureRepo}.ts` resolves one admitted hop, exact records, resource associations, pinned definitions and family/unknown disclosures. | Keep original return objective, scope and trust. No inferred edges. |
| Existing but incomplete | `controller.ts` in that directory chooses by signal, purpose, language and ID, excludes misconception materials, selects a fixed priority for reply regardless of text and ranks checks by session uses, difficulty and ID. Generation uses explain, in-scope, unknown last answer, zero hints and difficulty one. | Add bounded choice and scope rules below before generation. A reply cannot grade or prove comprehension. |
| Existing but incomplete | `education/instruction/evidence.ts` uses latest distinct outcomes. Confirmed misconception is null. Check issue and consumption use legacy unknown. | Keep C16 partial. Separate a mapped error from a durable learner inference. |
| Existing but incomplete | `education/assessment/{evaluate,misconceptions,feedback,adaptivePolicy,service,masteryPolicy}.ts` provides deterministic marking, mapped feedback, three approved hint levels (service currently selects level one when recommended) and synthetic v2 mastery. | Preserve decisions and exact hint wording. The public result has no mapping ID or feedback language field. |
| Existing and sufficient for bounded drafting | `education/teaching/{engine,strategies,policy}.ts`, `education/teacher.ts` and `education/storage/learningService.ts` provide scoped strategies, structured local generation, fallback and transactional finalization. | Reuse the existing teacher. A model draft cannot authorize a transition, resource, assessment or factual claim. |
| Missing | [Instruction v1](../../shared/education/instruction.v1.ts) and [education v1](../../shared/education/contracts.v1.ts) have no dedicated preference command, complete disclosure history, per-attempt mapping or automatic strategy rotation. | Use the compatible subset first. Separate proposals in §8. |
| Externally gated | Reviewed translations, equivalent variants, corrective mappings, licensed assets, verified curriculum and exam evidence require qualified admission. | Synthetic stays synthetic. Missing content stays unavailable. |
| Deferred | Media orchestration, natural voice approval, full journey evaluation and production identity, consent and retention. | No new runtime, public route or permission in P1. |

## 2. One decision loop

For a fixed authorized snapshot, command and policy version choose the same action and source IDs. Generated prose may vary before commit. Replay uses the committed projection. The numbered phases are educational roles, not new database stages. A single display may serve multiple roles. An arrow requires an offered command and server revalidation, never an automatic write.

```mermaid
flowchart TD
  Entry[1 Entry] --> Prior[2 Prior evidence]
  Prior --> Hook[3 Optional curiosity]
  Prior --> Teach[4 Explain]
  Hook --> Teach
  Teach --> Talk[5 Participate]
  Talk --> Aid[6 Assistance]
  Aid --> Alt[7 Another representation]
  Alt --> Talk
  Aid --> Support[8 Authorized detour]
  Support --> Back[9 Return]
  Back --> Talk
  Talk --> Check[10 Issue check]
  Check -->|422 or recover live issue| Check
  Check -->|answered| Consume[11 Reconcile once]
  Check -->|expired| Next[12 Reinforce or continue]
  Consume --> Next
  Next --> Talk
  Next --> End[13 Complete]
  Consume -->|last transition| End
  Talk -->|finish offered| End
```

```mermaid
flowchart LR
  Any[Any live phase] -->|interrupt| Pause[14 Stop presentation]
  Pause -->|GET| Read[Owned snapshot]
  Read -->|eligible| Restore[Current view and controls]
  Read -->|changed protection| Hold[Withhold and clear]
  Hold -->|new GET| Read
  Read -->|inactive| New[New authorized session]
```

Priority order on every turn is authority and replay, protection and outstanding issues, available capacity, explicit learner choice, applicable reviewed correction, planning signal, then stable catalog tie-break. A pause stops presentation immediately even during a pending call. It cannot cancel an already committed outcome.

| Phase and P3 representation | Entry and evidence | Permitted exit and fallback |
|---|---|---|
| 1 Entry / uninitialized | Active owned session, zero revision, null step, authorized topic and target | Offered start enters 2. No admitted start means wait or change authorized session. |
| 2 Prior / selection only | Read compatible evidence once within the decision snapshot | §3 selects 3 or 4, or 12 for prior success. Missing history uses unknown. |
| 3 Curiosity / guide | Optional approved observation or diagnostic | Reply goes to 5, continue skips to 4. Omit missing hook. Neither grants credit. |
| 4 Explain / guide or explain | Target or resumed concept, scoped record or eligible draft | Invite 5. On failure offer existing approved material or withhold, never invent a source. |
| 5 Participate / guide | One observation, reply or related doubt | Offer 4, 6, 7, 10 or finish as eligible. Ambiguous scope gets one clarification. |
| 6 Help / assist | Explicit help, depth below three | Exact next clue, detail or guided steps, then 5. Missing level may enter 8 with room, otherwise offer 7 or pause. |
| 7 Alternative / guide or explain | Simplification request or unsuccessful representation | Different approved approach then 5. Exhaustion offers a break or eligible check. |
| 8 Support / detour | Missing help and eligible same-topic supports or prerequisite edge with return and material | Teach only destination concept, local help stays in detour. Return via 9 or finish. No check or nested hop. If unauthorized stay on target. |
| 9 Return / guide | Offered return and valid original target | Re-read target evidence, connect the supporting idea to 5. If unavailable retain safe state and recover. |
| 10 Check / check | Explicit check, eligible candidate and reserved budget | Live issue stays protected. Answered goes to 11. Expired allows offered continue to guidance or finish. No candidate means practice guidance only. |
| 11 Reconcile / reinforce or complete | Exact answered, unconsumed instructional issue and compatible sealed attempt | One continue consumes it atomically into 12 or final completion. No matching attempt means no advance. |
| 12 Reinforce / reinforce or guide | Latest compatible evidence plus consumed outcome if any | Confirm reasoning, vary practice or revisit 5. Neutral display if no reinforcement after consumption. Never auto-start a new objective. |
| 13 Complete / complete | Offered finish or final reconciliation | Terminal instructional sequence, no controls. No implied pass, unlock or mastery. Further work needs an eligible session. |
| 14 Recover / existing view | Interruption, break, restart, stale result or protection change | Read current view, resume only authorized step or hold. No fabricated history. See §7. |

## 3. Select an explanation

Use the backend learner, chapter, topic, target, package ID, version, digest and matching assessment rule. For planning take the latest conclusive result per question by database sequence, then the newest five distinct questions. Read progress separately. These signals describe this evidence window only.

| Signal | Exact input | First choice, then fallbacks |
|---|---|---|
| unknown | None or one incorrect | Guide, optional diagnostic, example |
| recent_success | At least one, all correct | Reinforcement, example, guide. Offer concise revision or transfer practice. |
| recent_difficulty | Two or more, all incorrect | Alternative explanation, example, guide. Check an approved prerequisite if assistance runs out. |
| mixed_evidence | Both correct and incorrect | Diagnostic, guide, example. Ask about one distinction. |

An introductory question such as “What do you notice about the mark on the toy globe?” is optional, ungraded and skippable via offered continue. A skipped question leaves the evidence window unchanged. A learner can end a lesson without satisfying a check. Never convert that exit into a successful check.

| Request or observation | Proposed response policy |
|---|---|
| New idea or simpler wording | One simple sentence, then one guided question. If still unclear, split into two small steps and wait after the first. |
| “I don't understand” or repeated help | Try the next authorized assistance level on help. On explain switch representation, then a reviewed worked example with a different task. No solution during protection. |
| Example or alternative | Prefer a real-life example, then an admitted analogy with its limits, then a comparison of one relevant difference. Never invent equivalence. |
| Repeated supported mistake | Use §4 only when the latest binding remains valid. Ask a contrast question, then offer reviewed correction and a fresh practice opportunity. |
| Related doubt | Anchor to current evidence and answer one point. Return to the same goal. Detour doubts stay on admitted support material. |
| Unrelated, unsafe or ambiguous doubt | Apply safety rules first. Redirect unrelated content. If the connection is unclear ask once which part of the lesson it concerns. No new topic from model inference. |
| Previous objective successful | Offer reinforcement or short revision. Suggest a next objective only through an admitted relation and authorized new selection. |
| Language change, interruption, break, boredom or voluntary media request | Apply §§6–8. Do not infer traits or adjust grades. |

**Proposed bounded selection.** Filter by trusted snapshot, topic, objective, active concept if constrained, authorized purpose, protection, language permission and mapping eligibility. For each purpose in order rank exact language before permitted fallback, then stable material ID. For mixed records lacking a mixed rendition use English then Marathi when allowed. Require author-reviewed variant associations for analogy, comparison, worked example or equivalent paraphrase. A common topic or similar model text cannot establish equivalence. Without tags use existing purposes only.

### Repetition and participation (D1-F02)

Use [command records](../../education/instruction/commandRepo.ts) for the owned session and unchanged target and digest. Derive a counter from completed rows in result revision order, starting at zero on start. Count committed selections, since v1 cannot prove whether a learner read a delivered response. Never derive intent by comparing UUIDs, payload MACs or learner text.

| Observable event | Counter and action |
|---|---|
| Successful `explain` selecting a material or generated teaching locator | Add one, capped at two. With count two, withhold another generic explain before reservation. Offer reply to a guiding prompt, an available alternative control or pause. No substitute command or automatic step. |
| Committed `doubt` with text | Always consider as a potential new question, including at count two. Apply scope, protection, detour and budget rules. Reset to zero on success even when the result is explanatory. If context is insufficient ask for clarification or offer an admitted guide. |
| Committed `reply`, `return` or exact assessment consumption | Reset to zero for new participation, return or reconciliation. A reply carries no grade. Identify a consuming continue by the matching owned `instruction_checks.consumed_request` in [checkRepo](../../education/instruction/checkRepo.ts), never by guessing from a neutral locator. |
| Other successful commands | Preserve the count across ordinary continue, help including detour entry, issue and expiry. Detour assistance depth resets independently. Finish ends the sequence. |
| Transport retry, replay, GET, pause, failed or rolled-back command | Neither increment nor reset. A reclaimed reservation counts only on its first successful commit. Retained failures still cost identities under §7. |

The [v1 commands](../../shared/education/instruction.v1.ts) cannot distinguish “say that again” from “explain differently” in a textless explain, or establish whether two doubts are semantically distinct. Do not refuse a doubt solely on the counter, even if similar. Never store raw conversations for comparison. An explicit request to reread the current display uses authorized recovery only. Do not invent a repeat command, regenerate automatically, renew speech or replay expired content.

For optional explanation selection inspect the last three committed material locators in this session and target context, after verifying scope and seals. Exclude the last such record and exact duplicate wording, then prefer unused eligible records in the window. If none qualify, offer a choice instead of looping. Never filter out a required return, exact recovery, level-specific hint or assessment wording. A genuine doubt can receive clarification even when no alternate material exists.

After restart reconstruct from the latest provable reset through the current revision. A generated locator still counts by command kind even if its prose expired. Do not infer textual novelty, fetch expired prose or regenerate to fill gaps. If revisions or command kinds needed for the count are missing, conservatively suppress generic explain until a provable reset. Preserve eligible doubts, replies, recovery and finish. An expired teaching locator yields the existing notice. No new history store.

## 4. Evaluator-bound corrective evidence

Today an approved definition can map an exact choice, normalized text or ordered arrangement to a misconception for its objective and rule. The evaluator can return an incorrect result with a mapping ID. Unmapped wrong choices or arrangements can still be incorrect. Unsupported free text is uncertain. Feedback may use the mapping's wording. The committed service outcome carries generic correctness codes. Neither generated explanations, feedback wording nor those codes identify the mapping reliably. The evidence reader returns null and the controller excludes tagged material.

**Proposed minimal durable addition, approval required.** Only if corrective selection must survive the scoring transaction, store one immutable backend-only association per mapped incorrect attempt. Key it by owned committed attempt, referencing its authoritative sequence and issue. Join immutable learner, session, question, objective, package/version/digest and assessment rule through existing rows. Bind the complete pinned definition seal and exact approved mapping ID at evaluation. If any join is unstable or missing, withhold evidence. No raw answer, prompt, transcript, diagnosis label or extra personal identifier. Never reconstruct from feedback. No backfill.

Write in the same scoring transaction as attempt, sequence, progress and replay result. A failed association rolls back the whole operation. Exact retries cannot add evidence. Derive status at read time within the same five-result window. Include any newly consulted evidence and definition seals in command dependencies.

| Status | Rule and permitted use |
|---|---|
| Supported observation | Latest eligible result for that question is mapped incorrect, seal still matches and mapping still exists. Select only the exact question plus mapping material in scope. One event supports a response, never a persistent diagnosis. |
| Repeated pattern | Two distinct current questions share an explicitly reviewed common corrective association. Without that link do not combine identical strings or IDs across questions. Same-item repetition cannot add distinct evidence. |
| Superseded | A later conclusive attempt on the same question replaces the earlier observation. A different mapping supersedes the old one. Uncertainty does nothing. |
| Resolved for guidance | Later correct on that exact compatible question retires its corrective prompt. It does not establish independent understanding or resolve other questions. |
| Ineligible | Seal, digest, rule, ownership or scope mismatch, missing history, deletion or window eviction. Suppress rather than claim resolution. |

Before any storage approval continue generic guidance. Authorized deletion must cascade, minimized export must exclude scoring secrets, and retention needs explicit approval. No migration or historical rewrite in P1.

## 5. Understanding checks and independence

**C16 remains PARTIAL.** A task-equivalence group identifies comparable practice. An exposure family identifies material that might disclose a solution. Neither implies the other. In the synthetic lamp fixture, `demo:question:lamp-a` and `demo:question:lamp-order` share `demo:equivalent:observe` but have different families. A different ID alone proves nothing.

| Origin | Required evidence and consequence |
|---|---|
| ungraded | Conversation, optional diagnostic, demonstration or activity as teaching. No scored assessment attempt from participation. |
| known_assisted | Future classification requires a positive, authorized relevant disclosure before scoring, such as the exact solution, linked worked example or direct hint. Correctness can stand but cannot demonstrate independent transfer. |
| legacy_independence_unknown | Current issue and final origin. Also the fallback for missing, old, ambiguous, changed or incomplete records. Never upgrade from an empty exposure query. |
| known_independent | Future only. Requires positive proof of complete trusted provenance across relevant sessions, channels, prior equivalents and family disclosures, a fresh sealed item, no relevant aid through commit and revalidation at scoring. No such positive path is authorized today. |

Evaluate at issue before the question's own disclosure and again at commitment. Prior display of the same question prevents a fresh claim. An alternative explanation, hint, game or future visual must declare reviewed families or unknown. A recorded disclosure is conservative even after a lost response. Treat positive linked aid as disqualifying, uncertain relevance as unknown. Unknown objective/global markers dominate absence. Generated instruction currently records unknown. Never reset exposure on restart, digest change or missing lineage. Do not import old success into a changed digest. No `coverage_from_creation`. No new independence flag, score adjustment or mastery override.

**Proposed check order**

**Proposed practice ordering (D1-F03).** After eligibility filtering, minimize the following tuple from left to right. This replaces the baseline session-count sort only in a future implementation.

`(familyRisk, groupOverlap, previouslyUsed, sessionUses, abs(difficulty − target), difficulty, questionId)`

| Key | Exact comparison |
|---|---|
| familyRisk | 2 for a positively recorded matching family even if an unknown marker also exists. Otherwise 1 for global unknown, scoped objective/digest unknown or missing relevant history. Otherwise 0 means no match in the available records only. |
| groupOverlap | 1 if a question in the latest five distinct compatible outcomes or already issued in this session shares the admitted equivalent group, including the same item. Otherwise 0. |
| previouslyUsed | 1 if this ID occurs in either of those sets, otherwise 0. This is a bounded observation, never proof of first use. |
| sessionUses | Count owned current-session issue rows for this ID, including expired and answered rows. Recovery of an issue adds no row. |
| Difficulty and ID | Prefer shortest distance, then lower numeric difficulty, then ascending full stable question ID by ordinal code units, never locale or insertion order. |

Read the [exposure rows](../../education/instruction/exposureRepo.ts) and [compatible outcomes](../../education/instruction/evidence.ts) in the authorized decision snapshot. A global unknown applies across all objectives and digests for that learner. A scoped unknown affects only its matching objective and digest. No scoped history, a known gap or an unresolved historical group makes the entire target pool uncertain except for known matches, which retain risk 2. With readable scoped records and no such indicators use 0 for unmatched families, even though historical coverage remains unproven. If an old group cannot be resolved, compare only known group matches. Never default a failed database read or missing current alignment to a favorable key. Fail closed on read failure and exclude invalid candidates. Neither risk 0 nor winning the sort authorizes independence. C16 remains partial.

1. Recover or reconcile any existing issue before selecting. Require the active owned target outside detour, no learner-wide conflict, explicit offered check and the capacity in §7.
2. Keep only admitted aligned definitions matching the exact session, objective, rule, pinned seal and deliverable language. Return from prerequisite support before checking the target. Do not issue a support check for a target-bound session.
3. Apply the tuple above. Target difficulty is 1 for unknown or recent_difficulty and 2 for mixed_evidence or recent_success. Difficulty 3 remains eligible but targeting 3 requires a future authorized challenge request and approved material.
4. With no provably independent item, offer ordinary practice only, explicitly without independence credit. With no eligible definition, withhold check and offer guidance or finish. Never invent questions, options, keys or grades. A conversational follow-up is ungraded.
5. Use the existing atomic issuer, preserve the original issue ID, question ID and expiry. Keep question and activity deliveries distinct. Score only through the dedicated answer service.

| Event | Required behavior |
|---|---|
| Correct | Acknowledge the reasoning when actually shown. After GET and offered continue, consume the exact committed attempt and sequence once. Reinforce or complete. |
| Incorrect | Preserve truthful assessment feedback. Invite one guided retry on a later eligible issue. Use only confirmed mappings after protection clears. |
| Uncertain | HTTP 422 `CONTENT_UNAVAILABLE`. No attempt, score, consumption or progress revision. Recover the same live issue and clarify with a new answer UUID. Invalid shape follows ordinary validation. |
| Help or interruption during a check | No instructional help or unrestricted draft. Offer pause or neutral procedural guidance only. Use only separately authorized assessment assistance if available. No revealing solution or extending expiry. |
| Expired | Discard stale input, GET, use offered continue or finish. No score and no retargeting. |
| Already consumed | Eligible exact replay recovers its authorized projection. A new stale continue cannot consume again. GET the current step. |

Keep synthetic assessment/mastery v2. Five scored attempts, five distinct scored questions, at least three distinct latest correct and at least 80% latest-per-question accuracy remain separate from the five-item planning window. No game, explanation or model belief awards mastery.

## 6. Participation and language

Offer one choice per explicit signal. A request for shorter teaching gets one idea and a short question. Boredom permits a different example, a voluntary eligible demonstration or a pause. Repeated help or compatible difficulty changes representation. After a declined offer wait for a new request. Silence alone causes no transition, notification loop or inference. No camera, emotion classification, background monitoring or durable engagement profile. A break stops audio and presentation without changing the objective, check deadline or score.

Use natural Standard 5 speech, one concrete object and one short question. Praise observable effort specifically. Invite comparison before explaining a mistake. After bounded unsuccessful guidance, give a clear approved explanation outside protection. Preserve scientific terms, units, negation and numbers. In Marathi use a reviewed familiar phrase with the technical term. For mixed requests pair terms only when supported. Never label monolingual material as mixed. Preserve requested language, actual language, fallback, trust and review status separately. No invented translation, verified citation or exam prediction.

Session language is fixed in v1. Do not reinterpret a text message as a persisted language change. Offer an authorized new language session when safe or continue with disclosed permitted fallback. Do not abandon a live issue to change language. Current question and feedback selection prefers Marathi for mr and English otherwise, then the other available approved language. Instructional material uses its own purpose and language ordering. Generated drafts require matching delivered language validation. Explain unavailable wording honestly. A verified reference identifies evidence, never guarantees generated wording.

Future natural speech needs approved voice rights, local operation, verified English/Marathi pronunciation, intelligible switching, cancellation and synchronized text fallback. Zira is an interim English option only. Existing speech is turn-bound, up to 32 registered turns for at most 60 seconds, with a 20-second provider deadline. No renewal by GET or replay. Clear playback on stale authorization, pause, restart or protection change. Recognition remains unavailable in normal operation, microphone denied. No external provider.

## 7. Transaction, recovery and frontend handoff

| Boundary | Preserved rule |
|---|---|
| Per session | 128 successful transitions, 256 reserved command identities, one pending command. Count failed reservations where retained. Never recycle IDs. |
| P3-R1 completion capacity | Normally reserve issue, reconciliation and finish. At revision 126 two slots suffice because revision 127 reconciliation completes at 128. At 127 or with one slot, ordinary controls reduce to finish. An answered issue requires continue. Never spend the last reconciliation on optional teaching. |
| P3-R1 support | One active detour, zero recursive detours. Enter at depth zero and reset on return. Assistance depth 0 through 3. Offer detour only below revision 126 with more than two slots and an authorized return. |
| Evidence | Five relevant distinct outcomes. 128 named exposure families per learner/objective/digest, then conservative unknown. Preserve global unknown. |
| Timing | Command at most 60 seconds, lease at most 30 seconds, bounded by command and session expiry. Existing check issuance requests 900,000 ms. Actual stored expiry governs. |
| Transport | Reply and doubt 1–2,000 nonblank UTF-16 code units subject to 8 KiB JSON request limit. Public view at most 32,768 UTF-8 bytes. Reject overflow without cropping evidence. |

### Return capacity inside support (D1-F01)

For each proposed decision compute T = 128 − current revision and I = 256 − all retained session command identities. For a new command use C = min(T, I) before reservation. A legal reclaim of the same pending identity gets its already reserved slot once, never an extra free slot for other actions. Resolve terminal replay first. Block competing work while pending. Recompute from durable rows after restart, failure and at authorization and finalization. Inside the transaction account for the proposed successful step once and project controls from the remaining capacity.

A valid return requires the authorized source, destination, same-topic relation, original target and a resolvable admitted target guidance record under current language and trust rules. Prefer ascending eligible relation ID. A record alone cannot supply capacity. Capacity alone cannot authorize content.

| Proposed action under ordinary P3 gates | Minimum C before action | Effect or refusal |
|---|---|---|
| Enter support on eligible help | 3 | Require valid return, available destination and no existing detour. Entry at depth zero leaves return plus finish. |
| Additional detour help, explain, doubt, reply or continue | 3 | Require valid return and exact eligible support material. Apply depth and repetition limits. No unrestricted detour generation. Leave at least two transitions and two identities. |
| Explicit return | 2 | Require valid return. Restore original objective at depth zero and leave finish available. |
| Voluntary finish, including inside support | 1 | Where authorized, allow even without return material. End only on explicit choice. Never convert it to return or credit. |
| Either budget exhausted | 0 | No fresh transition, even finish. Recover authorized current state or offer a separately authorized session. No silent completion. |

At C = 2 inside support, withhold all optional steps. Offer valid return and voluntary finish. At C = 1 offer only eligible finish. If the return record becomes unavailable, suppress optional detour work and return, preserving authorized finish. Protection, pending commands and session invalidation still take precedence. A rolled-back insertion costs nothing. A retained failed, cancelled or expired reservation costs one identity and no transition. Never refund it on restart. Apply these rules to control projection and POST authorization. They do not alter the P3-R1 outstanding-check exception or final reconciliation.

### Client and transaction rules

- Keep exact launch-protected GET and POST instruction routes. Backend derives learner, session, topic and target authority. No companion access, new permissions or arbitrary tools. GET reads a single snapshot without advancing. Render only current controls. Require revision, opaque step and UUID. Same transport retry uses identical payload and ID within its lifetime. Changed intent gets a new ID. Never persist child text in browser storage.
- Resolve replay before new choices. Within a write transaction bind the policy, relevant evidence, exposures, selected definitions and learner-wide protection snapshot. Any new selector inputs must enter the same dependency validation. Run inference outside writes. Before atomic finalization recheck lease ownership, cancellation, session, revision, dependencies and protection epoch even if active IDs match again. Reject stale workers and preserve terminal results. No partial progress on failure.
- Unrestricted delivery requires a matching epoch and no protection. An eligible exact issue alone may be recovered under its own protection. Other protected issues or activities withhold it. Never reuse old content when protection ends. Clear cached displays, controls, pending media and audio on invalidation. An expired retry identity does not erase current durable state.
- After refresh, stale response, transport ambiguity, timeout or restart, GET before acting. Ignore late older revisions. On BUSY wait for pending work or protection to resolve. On conflict discard stale controls. Inactive sessions need new authorization. Never restore a prior draft from local history. Do not replay prior speech automatically.
- Questions use the existing answers route with both original IDs and a separate request UUID. After commit GET then continue when offered. Do not present a reply box as a scoring route. Keep mapping IDs, answer keys, exposure records, ledger tokens and internal decision reasons private.

On a recovered teaching locator, an expired teaching ledger returns `result_expired`. A missing or changed material seal withholds that content. Do not recreate either from a cached model response. Recheck current controls after a hold even when the active set is empty.

## 8. Decisions and implementation order

| Gate | Scope for separate approval | Verification before advancing |
|---|---|---|
| 015D-P2 compatible guided teaching controller | Use V5 storage and current v1 contracts. Rank practice, limit repetition, preserve return capacity and retain conservative evidence. | Fixed-snapshot ties, new doubts, absent records, revisions 125–128, expiry, replay, concurrent protection and restart. |
| 015D-P3 evaluator-bound misconception evidence | §4 association only with separate storage approval. No V6 authorized here. | Atomic rollback, sequence ties, seal changes, cross-learner exclusion and deletion. |
| 015D-P4 independent understanding provenance and contract extensions | Require separate approval for provenance and any typed example, simplify, repeat, language or challenge requests. Durable cross-session pause requires storage review. | Unknown history, compatibility with old clients, language metadata and unsupported commands. No scoring change. |
| 015D-P5 teaching quality and behavioral verification | Evaluate reviewed variants, corrective links and translations against the approved behavior. | Check clarity, participation, exact hints, safe recovery and absence of unsupported learning claims. |
| Frontend coordination | Mahesh renders one current view, accessible keyboard controls, cancel/stop and explicit resume via GET. Local pause is presentation only. | Refresh during check, lost response, multilingual labels, stale audio and denied microphone. |
| 015E and 015F | Gate media control and subsequent journey evaluation separately. | Rights, protection, recovery and scenario checks before any learner trial. |

**015E decision boundary.** Current instructional resources are empty. Future backend decisions must bind an admitted asset or activity ID to learner authority, authorized step and revision, digest, language, rights, exposure family, protection epoch and expiry. Only a validated client interpreter may act. No raw model commands, URLs, paths or scripts. Reject stale acknowledgments and duplicates. A playback event is never assessment evidence.

| Medium | Permitted future decision | Limit and recovery |
|---|---|---|
| Fixed MP4 | Select a rendition, play, pause, seek or replay authored time ranges, order approved segments and align narration cues. | Highlight via reviewed timed overlay only. No object or scene editing. Switch to an approved alternative or text on failure. |
| Interactive animation | Select authored sequence, element highlight and synchronized narration cue by stable IDs. | Renderer must advertise the action and validate bounds. Unknown IDs stop playback. |
| Mission | Offer voluntary launch through authorized activity start, pause for permitted help and resume a valid checkpoint. | Bind checkpoint to owned run and definition, reauthorize protection before return. Without checkpoint support recover the existing eligible run or withhold. Never reveal answers or award progress from playback. |

Quick revision, practice and last-minute preparation reuse this loop. Prioritize only reviewed exam evidence, compatible learner needs and supplied time. With no exam evidence offer ordinary revision without likelihood claims or marks guarantees. Mock exams remain deferred.
