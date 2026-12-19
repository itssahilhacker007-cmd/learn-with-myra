# Guided teaching v1 — acceptance and classroom examples

MYRA-SAHIL-015D-P1 · Specification review only · 19 December 2026

Read with the [decision specification](guided-teaching-v1.md). These are proposed educational examples for Standard 5, not published curriculum, reviewed translations, live model output or completed tests. Use only fictional learners. Teacher wording assumes unrestricted delivery unless the example explicitly describes a hold.

## Synthetic decision traces

- **Base fixture.** [fictionalInstructionPackage](../../fixtures/education/instruction.synthetic.ts) includes light materials and the observe-before-turning relation. Start `demo:objective:describe-light` with unknown evidence and use offered continue to skip introductory conversation without credit. The base package alone has no turning guide.
- **Integrated positive case.** [syntheticApiCatalog(false)](../../fixtures/education/api.synthetic.ts) expands that fixture with `demo:instruction:turn` referencing `demo:knowledge:turning-guide`. In a topic-wide session starting `demo:objective:describe-turning`, missing target help may use the admitted prerequisite with sufficient capacity. Start support at depth zero, return to the existing turning guide before any eligible check. A session locked to turning cannot take the cross-objective edge.
- **Separate negative design case.** Assume an otherwise authorized target with no resolvable return guidance. Even with three spare transitions and identities suppress detour entry. This is not the integrated positive fixture.
- **Repetition and exposure.** A worked lamp example discloses the facing family. The ordered lamp task uses the procedure family but shares the observe equivalent group. Prefer an eligible unrelated fresh group when available. Otherwise describe the task as practice. Even a correct arrangement leaves independence unknown under current policy.
- **Capacity and replay.** With revision 126, two spare identities and an eligible check, issue into revision 127. A 422 leaves it live. A conclusive answer changes the assessment ledger independently. One offered continue consumes its exact sequence into revision 128 complete. Retry that same command within its lifetime and unchanged authorization without adding a transition. At revision 125 with only two identities do not offer a check.
- **Interruption.** Reserve unrestricted explanation, then start and complete a protected activity on another connection before finalization. The active set may match but the epoch differs. Withhold the stale draft. GET current controls, never replay old audio.

## R1 decision traces

These proposed decisions assume eligible owned sessions, no competing protection and valid materials unless stated. Counts are measured before the requested action.

### D1-F01 — Keep the way back open

| Revision | Free identities | C | Request and expected choice |
|---|---|---|---|
| 125 | 3 | 3 | Enter support on eligible help. Success leaves revision 126 and two identities. If already in support instead, one eligible hint or explanation fits, with the same remaining capacity. |
| 126 | 2 | 2 | Another hint or explanation inside support is withheld even at depth zero. Offer return or voluntary finish. Return leaves revision 127 and one identity. |
| 127 | 1 | 1 | Inside support another hint and return are unavailable. Only voluntary finish remains. After the preceding return, finish is likewise the only ordinary action. Waiting never advances. |
| 125 | 2 | 2 | A retained failed reservation reduced three identities to two without a revision change. After restart GET offers valid return and finish inside support, no extra help. A rolled-back reservation would have left three. |
| 124 | 0 | 0 | Identity exhaustion prevents all fresh commands. GET may recover the current authorized display. |
| 128 | 8 | 0 | No further transition despite unused identities. A completed view remains terminal. |

The outstanding answered check at revision 127 in the earlier capacity trace is a separate continue-to-complete case. It cannot coexist with a detour.

### D1-F02 — Count committed commands

| Synthetic sequence | Expected count and decision |
|---|---|
| Explain from material, explain by generation, third generic explain request | 0 → 1 → 2. Withhold the third, offer participation or pause. No automatic generation. |
| At count two ask “Which side is lit?”, “What changes when I turn it?”, “What if the lamp stays still?” | Treat each as a separate related doubt. Subject to ordinary controls each success resets to zero. Do not infer three distinct intentions from UUIDs alone. |
| One explanation followed by identical transport retry and GET | Count stays one. Recover only authorized content. An explicit reread likewise adds no step or speech lifetime. |
| At count one generation fails, then a fresh eligible explain succeeds | Failure leaves one. A retained identity still counts against budget. New success reaches two. A successful reply then resets to zero. |
| Restart after material explain and generated explain with expired prose | Two committed explain rows still yield two. Withhold expired text and automatic replacement. If a necessary command row is missing, suppress generic explain until a provable reset. Eligible doubt remains available. |

### D1-F03 — Practice candidate comparisons

Use target difficulty 2 and fictional IDs `demo:question:a` and `demo:question:b`, abbreviated below. Each row is an independent snapshot. Lower tuple wins. Keys are family risk, group overlap, previous use, session uses, distance, difficulty and ID. A previous use necessarily overlaps the item's own known group.

| Available evidence | Candidate A | Candidate B | Winner and reason |
|---|---|---|---|
| A family disclosed by material, B unmatched but shares a recent group | (2,0,0,0,0,2,a) | (0,1,0,0,0,2,b) | B despite group overlap |
| Objective unknown plus known A disclosure | (2,0,0,0,0,2,a) | (1,0,0,0,1,1,b) | B despite lower difficulty |
| Global unknown, A shares recent group only | (1,1,0,0,0,2,a) | (1,0,0,0,1,3,b) | B by group |
| Missing family history, both share recent group, only A previously used in earlier session | (1,1,1,0,0,2,a) | (1,1,0,0,0,2,b) | B by previous use |
| Global unknown, both families recorded and both used in session | (2,1,1,1,1,1,a) | (2,1,1,2,0,2,b) | A by fewer issues |
| No recorded overlap, unequal distance | (0,0,0,0,1,1,a) | (0,0,0,0,0,2,b) | B by distance |
| No recorded overlap, equal distance | (0,0,0,0,1,1,a) | (0,0,0,0,1,3,b) | A by lower difficulty |
| Global unknown and equal difficulty | (1,0,0,0,0,2,a) | (1,0,0,0,0,2,b) | A by stable ID |

All winners are practice selections. C16 remains partial. No row establishes independence, changes a grade or awards mastery.

## Proposed classroom sequences A–J

### A — “The Sun isn't a star.”

- **Evidence and action.** A conversational belief only. Ask for an observable distinction, then explain after the learner tries.
- **Teacher.** “What gives us light during the day?” After the reply, “The Sun makes its own light. It is a star. Why might it look so much bigger than the stars we see at night?”
- **State and authority.** Guide to explanation. No mapped error or learner label from speech. No grade.
- **Assessment and recovery.** Offer a separate approved check when eligible. After interruption GET the current goal, without reconstructing the child's reply.

### B — Rotation and revolution

- **Evidence and action.** Suppose two compatible questions were answered incorrectly. Use a comparison. Only a sealed evaluator mapping could later authorize specific corrective material.
- **Teacher.** “Turn a ball in your hands. Now carry it around a chair. Which movement kept the ball in one place?” After a try, “Spinning on its axis is rotation. Going around the Sun is revolution.”
- **State and authority.** Alternative explanation, then guided participation. No invented prerequisite or diagnosis.
- **Assessment and recovery.** Choose a separate aligned practice item. If the comparison is unavailable use a reviewed example, or pause and retain the target.

### C — Earth in the second orbit

- **Evidence and action.** An ungraded reply suggests an ordering question. Invite counting from a fixed starting point.
- **Teacher.** “Let's count outwards from the Sun. Mercury is first. Venus comes next. Where would you place Earth?” After guidance, “Earth is third from the Sun.”
- **State and authority.** Guide then reinforcement. Never give the sequence while an overlapping assessment is protected.
- **Assessment and recovery.** Treat shown ordering as exposure. Recover a live issue unchanged if protected, otherwise offer a different eligible task.

### D — Marathi requested

- **Evidence and action.** Explicit preference, no evidence of difficulty. Use a permitted Marathi session and reviewed wording when available.
- **Teacher.** “पृथ्वी स्वतःच्या अक्षाभोवती फिरते. याला परिवलन म्हणतात. भोवरा फिरताना तू काय पाहतोस?”
- **State and authority.** Keep the objective. No silent language mutation or invented translation. In an English-only fallback label the actual English text.
- **Assessment and recovery.** No score. Recover an outstanding issue in its original form before any language change. If Marathi is unavailable offer disclosed fallback or pause.

### E — Repeated help

- **Evidence and action.** Three explicit requests outside a check. Offer one admitted level per request.
- **Teacher.** “Look at the mark.” Then “Notice which way it faces.” Then “Turn the ball slowly. Stop when the mark faces the lamp. What changed?”
- **State and authority.** Help depth 0 → 1 → 2 → 3. No fourth hint, diagnosis or silent solution. These illustrative lines cannot replace approved hint text.
- **Assessment and recovery.** No attempt. At the cap offer another eligible explanation or pause. GET restores committed depth. A missing earlier level may allow one approved detour.

### F — Correct after seeing a solution

- **Evidence and action.** A learner saw a worked solution and later answered correctly. Acknowledge the scored result and seek transfer.
- **Teacher.** “You got that one right. Would you like to try the idea with a different example?”
- **State and authority.** Reconcile once. Preserve the score and v2 policy. No independent claim. Under current storage use unknown, even when the example describes assistance.
- **Assessment and recovery.** Prefer a different eligible group and family for practice. After a lost response replay the same authorized submission or GET the recorded state. Never grade twice.

### G — Assisted educational game

- **Evidence and action.** A fictional learner completed a supported matching mission. Use only the confirmed activity result when authorized.
- **Teacher.** “You finished the matching activity. Which clue helped you choose a pair?”
- **State and authority.** After protection clears request fresh guidance. No activity score becomes a question attempt, mastery award or proof of independence.
- **Assessment and recovery.** A later check needs its own issue. Recover the authoritative run or committed completion. Never restart a finished mission automatically.

### H — Break requested

- **Evidence and action.** Explicit request. Stop playback and presentation immediately.
- **Teacher.** “Let's pause here. When you're ready, we can come back to this idea.”
- **State and authority.** Local pause only. No inferred emotion, automatic finish, grade or deadline extension.
- **Assessment and recovery.** Respect live protection. On return GET the same eligible issue or handle expiry. Never show an old solution from cache.

### I — Resume an interrupted concept

- **Evidence and action.** An owned active session reports a support detour. Reorient using only the current allowed material.
- **Teacher.** “We were watching the mark on the ball. Shall we return to how the ball turns?”
- **State and authority.** GET is read-only. Only an offered return restores the original target and resets depth. Do not create a second detour.
- **Assessment and recovery.** No success from resuming. If protection changed, clear the display. If inactive, start a separately authorized session without transferring the issue.

### J — Unrelated question

- **Evidence and action.** A request for a sports result during a lesson has no admitted connection. Redirect briefly.
- **Teacher.** “Let's stay with our Earth model. Would you like to see the turning example again or take a break?”
- **State and authority.** Keep the target. No web lookup, guessed fact, new relation or penalty. Repetition requires explicit choice and current authorization.
- **Assessment and recovery.** No assessment write. If a check is active show only its eligible projection or hold. Otherwise resume via current controls.

## Acceptance register

Each row is covered at design level. Section numbers refer to the decision specification. Independent acceptance and runtime verification are separate.

| ID | Design criterion | Evidence or future observable result |
|---|---|---|
| D1-01 | Integrated baseline | Header. Exact main commit and tree, separate documentation branch. |
| D1-02 | Focused implementation delta | §1 distinguishes usable, partial, missing, gated and deferred work. |
| D1-03 | Unified teaching | §2 uses one controller across all 14 roles. |
| D1-04 | Deterministic transitions | §2 named guards, fallbacks and two diagrams. |
| D1-05 | Previous knowledge | §3 four signals and optional ungraded entry. |
| D1-06 | Evidence-based selection | §3 scoped latest five and explicit requests. |
| D1-07 | Progressive help | §§2,7 and E preserve depth and detour rules. |
| D1-08 | Alternative explanations | §3 uses admitted variants or honest unavailability. |
| D1-09 | Repetition | §3 bounded history and explicit repeat exception. |
| D1-10 | Mapped error evidence | §4 exact evaluator and sealed committed attempt. |
| D1-11 | Resolution | §4 supersession, correction and invalidation are distinct. |
| D1-12 | Independence | §5 separates equivalents, exposures and origins. |
| D1-13 | Conservative uncertainty | §5 and F preserve C16 partial, no absence proof. |
| D1-14 | Authoritative checks | §5 eligible ranking and dedicated issuer. |
| D1-15 | Uncertain answer | §5 and capacity trace preserve 422 and live issue. |
| D1-16 | Participation | §6 and H prohibit surveillance and repeated pressure. |
| D1-17 | Language | §6 and D disclose actual language and fallback. |
| D1-18 | Multimedia boundary | §8 distinguishes fixed, interactive and mission actions. |
| D1-19 | Protection and replay | §7 and interruption trace require epoch and lease validation. |
| D1-20 | Minimization | §§4,7 avoid transcripts and public scoring internals. |
| D1-21 | Recovery | §§2,7 and I use authenticated current state. |
| D1-22 | Budgets | §7 and capacity trace preserve both R1 fixes. |
| D1-23 | Scenarios | A–J specify evidence, action, dialogue, state, prohibited authority, assessment and recovery. |
| D1-24 | Change gates | §§4,8 separate durable storage from contract decisions. |
| D1-25 | Implementation sequence | §8 gives staged authorization and verification requirements. |

## Focused correction register

The 21 other design rows retain Central's accepted evidence. D1-04, D1-09, D1-14 and D1-22 are revised for independent re-review. These entries describe documentation coverage only.

| ID | Specification evidence |
|---|---|
| D1-R1-01 | §7 separates resolvable return material and capacity. |
| D1-R1-02 | §7 optional support leaves two transitions and identities. |
| D1-R1-03 | F01 traces cover revisions 125, 126 and 127. |
| D1-R1-04 | F01 distinguishes voluntary finish from return. |
| D1-R1-05 | §7 and F01 distinguish retained and rolled-back failures. |
| D1-R1-06 | §3 distinguishes generic explanation from a new doubt. |
| D1-R1-07 | §3 defines count order, increments, holds and resets. |
| D1-R1-08 | F02 traces cover retry, failure and recovery. |
| D1-R1-09 | §3 preserves locator counts without expired prose. |
| D1-R1-10 | §5 distinguishes unknown markers, missing history and overlap. |
| D1-R1-11 | §5 defines a total practice order. |
| D1-R1-12 | F03 shows eight candidate comparisons. |
| D1-R1-13 | §5 retains C16 partial and ordinary practice only. |
| D1-R1-14 | Entry traces separate base, expanded and negative cases. |
| D1-R1-15 | §8 records 015D-P2 through P5 and separate 015E and 015F gates. |
| D1-R1-16 | Original 25 rows and classroom sequences A–J retained. |
