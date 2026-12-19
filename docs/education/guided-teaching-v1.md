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

Read at most the last three committed instructional material locators for that target and digest in this session. Exclude the immediately preceding record and duplicate exact wording, then prefer unused records in that window. Count only disclosures, never retries. After two consecutive explanation requests without a new learner contribution, offer one guiding question or pause instead of a third automatic explanation. No automatic regeneration loop. If history is incomplete, avoid automatic repetition and invite a choice. Explicit repetition may redisplay a still-authorized current record without advancing or renewing speech. Never paraphrase a protected hint. If no alternate exists, say so and offer an eligible existing action. Generated turns use the same cap, with no transcript store.

For reproducibility, count consecutive explanation commands from committed explain or doubt steps since the last participation or reconciliation, capped at two. Never infer failure just because the learner asked twice. Apply repetition filtering only to optional choices, never to exact recovery, required return, level-specific help or assessment wording. A missing target record after a detour can block a material-based return. Before offering a future detour verify a usable return path, otherwise stay on target. If multiple paths qualify, choose ascending admitted relation ID. Never silently convert finish into a return.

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

Rank eligible items lexicographically by known family overlap, recent equivalent-group overlap, previous use, session use count, difficulty distance, difficulty and stable ID. Each overlap or use flag sorts false before true. Unknown scope or a missing history cannot be used to claim an advantage over verified fresh candidates. Treat a global unknown as applying to every item. This is a practice scheduling heuristic only.

1. Recover or reconcile any existing issue before selecting. Require the active owned target outside detour, no learner-wide conflict, explicit offered check and the capacity in §7.
2. Keep only admitted aligned definitions matching the exact session, objective, rule, pinned seal and deliverable language. Return from prerequisite support before checking the target. Do not issue a support check for a target-bound session.
3. Prefer items outside known disclosure families and recent equivalent groups, then unseen question IDs. Use the last five compatible outcomes and current session issue counts. Missing provenance cannot earn a freshness claim. Within the eligible pool rank by fewer session uses, smallest distance to desired difficulty, lower difficulty, then ascending ID. Proposed difficulty is 1 for unknown or difficulty, 2 for mixed or success, 3 only for requested challenge with success and approved material. Until a request is expressible, cap the target at 2.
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

- Keep exact launch-protected GET and POST instruction routes. Backend derives learner, session, topic and target authority. No companion access, new permissions or arbitrary tools. GET reads a single snapshot without advancing. Render only current controls. Require revision, opaque step and UUID. Same transport retry uses identical payload and ID within its lifetime. Changed intent gets a new ID. Never persist child text in browser storage.
- Resolve replay before new choices. Within a write transaction bind the policy, relevant evidence, exposures, selected definitions and learner-wide protection snapshot. Any new selector inputs must enter the same dependency validation. Run inference outside writes. Before atomic finalization recheck lease ownership, cancellation, session, revision, dependencies and protection epoch even if active IDs match again. Reject stale workers and preserve terminal results. No partial progress on failure.
- Unrestricted delivery requires a matching epoch and no protection. An eligible exact issue alone may be recovered under its own protection. Other protected issues or activities withhold it. Never reuse old content when protection ends. Clear cached displays, controls, pending media and audio on invalidation. An expired retry identity does not erase current durable state.
- After refresh, stale response, transport ambiguity, timeout or restart, GET before acting. Ignore late older revisions. On BUSY wait for pending work or protection to resolve. On conflict discard stale controls. Inactive sessions need new authorization. Never restore a prior draft from local history. Do not replay prior speech automatically.
- Questions use the existing answers route with both original IDs and a separate request UUID. After commit GET then continue when offered. Do not present a reply box as a scoring route. Keep mapping IDs, answer keys, exposure records, ledger tokens and internal decision reasons private.

On a recovered teaching locator, an expired teaching ledger returns `result_expired`. A missing or changed material seal withholds that content. Do not recreate either from a cached model response. Recheck current controls after a hold even when the active set is empty.

## 8. Decisions and implementation order

| Gate | Scope for separate approval | Verification before advancing |
|---|---|---|
| P2 compatible controller | Pure ranked selection, repetition safeguards, optional entry and ordinary practice using v1 controls and existing locators. Keep current conservative evidence. | Fixed snapshot tie cases, absent records, bounded help, revisions 126–128, expired issue, replay, concurrent protection and restart. |
| Evidence gate | Decide whether durable mapping selection justifies §4 association. No schema change for generic teaching. Positive independence requires a separately approved provenance design. | Atomic rollback, sequence ties, seal changes, cross-learner exclusion, deletion, replay and unknown history. No V6 authorized. |
| Content and contract gate | Review variants, scoped corrective links, translations and challenge policy. Optional versioned typed preferences for example, simplify, repeat, language or challenge require approval. A durable cross-session pause would require separate storage review. | Compatibility with old clients, fallback metadata, exact wording and clear refusal of unsupported commands. No proposed change to answer scoring. |
| Frontend coordination | Mahesh renders one current view, accessible keyboard controls, cancel/stop and explicit resume via GET. Local pause is presentation only. | Refresh during check, lost response, multilingual labels, stale audio and denied microphone. |
| 015E and 015F | Separately authorize media control and subsequent journey evaluation. | Rights, protection, recovery and scenario checks before any learner trial. |

**015E decision boundary.** Current instructional resources are empty. Future backend decisions must bind an admitted asset or activity ID to learner authority, authorized step and revision, digest, language, rights, exposure family, protection epoch and expiry. Only a validated client interpreter may act. No raw model commands, URLs, paths or scripts. Reject stale acknowledgments and duplicates. A playback event is never assessment evidence.

| Medium | Permitted future decision | Limit and recovery |
|---|---|---|
| Fixed MP4 | Select a rendition, play, pause, seek or replay authored time ranges, order approved segments and align narration cues. | Highlight via reviewed timed overlay only. No object or scene editing. Switch to an approved alternative or text on failure. |
| Interactive animation | Select authored sequence, element highlight and synchronized narration cue by stable IDs. | Renderer must advertise the action and validate bounds. Unknown IDs stop playback. |
| Mission | Offer voluntary launch through authorized activity start, pause for permitted help and resume a valid checkpoint. | Bind checkpoint to owned run and definition, reauthorize protection before return. Without checkpoint support recover the existing eligible run or withhold. Never reveal answers or award progress from playback. |

Quick revision, practice and last-minute preparation reuse this loop. Prioritize only reviewed exam evidence, compatible learner needs and supplied time. With no exam evidence offer ordinary revision without likelihood claims or marks guarantees. Mock exams remain deferred.
