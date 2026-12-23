# P5 · Natural teaching and local evaluation

Internal synthetic development only. Baseline `a7a905bdef0ab4f21d4224dd240a37cd431b85dc`, tree `2fd9e1406c67931e34d7f1b32014e3aba4027801`. No textbook content, learner data, deployment or independent educational approval.

## Change in behavior

The old controller sent most accepted doubts for generic explanation with zero hints, even with a clue on screen. It could reject “What makes the ball turn?” while accepting “Why is the ball turning?” on the same evidence. Neither wording establishes a cause. The new controller recognizes both on the synthetic turning objective and responds with HTTP 422 before reservation. “The lesson does not say what makes it turn. Shall we look at what changes as it turns?” The learner can continue on the same revision.

The controller interprets whole requests against the active objective or authorized support scope. It sends explicit difficulty, pace and variety requests through existing material rotation. “Mala samajla nahi” can receive “Hold the lamp still. Mark one point on the ball. Turn the ball slowly and watch that point.” The current synthetic guide and worked example are in English. Existing material projections disclose any fallback. A request to pause returns the current authorized view without reserving a command or pausing the session clock. The same step is available subject to normal expiry and protection. This is a read without a durable pause identity. A new pause control and explicit acknowledgement of scene, step and position would be necessary for precise media resume.

Guided generation uses the existing retrieval, teaching engine and local provider. It includes current authorized material when short enough and passes assistance depth. The previous available explanation only filters repeats locally. The model selects among bounded complete evidence statements with backend-written transitions and optional participation prompts. The schema and an independent membership check constrain the draft. Unknown causes are never filled in by creative writing. A single remaining statement can lead to a request for the learner's own words. No free-form factual paraphrase is authorized by this path. Other teaching routes retain their existing validation and receive the common policy guidance. No automatic assessment or positive independence follows from participation.

## Reproduction and verification

Run from the repository root using Node 24 with existing dependencies. Live commands are manual and require installed qwen3.5:4b and qwen3.5:9b on loopback. The live harness exercises the curriculum service and engine with supplied internal moves. HTTP tests separately exercise routing, SQLite, ownership and recovery. Synthetic databases are disposable.

```powershell
node --import tsx --test --test-reporter=spec --test-concurrency=1 --test-skip-pattern="migration identities|pre-P3 active|two identities at|three identities cover|retained identity boundaries|revision 127|launch, host|every P0 method|synthetic catalog and public|invalid development configuration|malformed bodies|owned sessions, exact|boundary-sized valid|verified 160-character" education/teaching/engine.test.ts education/curriculum/integration.test.ts tests/instruction/guidance.test.ts tests/instruction/controller.test.ts tests/education-api/core.test.ts
node --import tsx --test --test-reporter=spec --test-name-pattern="P2 rotates|R1 context|P5 complete utterances|P5 S08" tests/instruction/controller.test.ts tests/instruction/guidance.test.ts
node --import tsx tests/instruction/evaluate-natural.ts
node --import tsx tests/instruction/evaluate-natural.ts --continuity
node --import tsx tests/instruction/evaluate-natural.ts --interrupts
npm run lint
npm run build:student
git diff --cached --check
```

Initial integrated run 64/65. The combined-question rule misread “What changes when I turn it?” as two questions. The narrower rule permits subordinate “when I” and the four targeted checks passed, including that failure. Thus 65 distinct passing tests across runs. An earlier new test expected an example before unused guided steps. Its expected order was corrected to match the existing three-material rotation. Three engine mocks now select eligible wording. The timeout test uses a generation request because another example is now served from a material. TypeScript and student build passed. The two existing CommonJS import.meta warnings remain in voice/tts.ts and storage.synthetic.ts. No migration suite, frontend suite or re-audit. Prior P2 budgets, P3B correction authority and P4 provenance evidence reused, with affected controller paths exercised again because selection and prompt handling changed.

## Live evidence

Windows, AMD Ryzen 7 7445HS, 16,395,886,592 bytes reported physical RAM, Radeon 740M and NVIDIA RTX 3050 Laptop GPU. Ollama reported loaded size / VRAM snapshots in bytes of 3,738,750,153 / 1,875,178,945 for 4B and 6,259,589,772 / 1,666,376,006 for 9B. These are snapshots, not peak or exclusive use. Some local tests overlapped inference. No throughput or capacity guarantee.

| Model | Local digest | First request | Median of next seven | Warm range |
|---|---|---:|---:|---:|
| qwen3.5:4b | `d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04` | 16.285 s | 5.954 s | 4.015–14.171 s |
| qwen3.5:9b | `56671c2ab9385f9cfcb404638e32cd62d88e3501d44822208363c010179a3c90` | 22.994 s | 15.250 s | 11.966–21.922 s |

First means first measured in the eight-case sequence. No forced unload. Separate 500 ms interruption probes reached local chat for each model. 4B returned CANCELLED at 502 ms and TIMEOUT at 509 ms. 9B returned CANCELLED at 513 ms and TIMEOUT at 509 ms. These measure caller-visible behavior only.

### Rubric and actual transcripts

Check each response against the fictional source for factual agreement, scope, absence of unsupported causes, no private material, one idea, familiar vocabulary, direct relevance, language and at most one participation request. Treat any invented fact, answer leakage or false language claim as failure. Mark incomplete explanations or unverified language quality partial. Timing is wall time through the service with a 30 s signal. The first sixteen independent cases use the lamp objective. The last four are two paired turning sequences with prior response context. No prior output was supplied to the independent cases.

| Model | Request | Language | ms | Actual returned wording |
|---|---|---|---:|---|
| 4b | Which side is lit? | en | 16285 | In this fictional model, the side facing the fixed lamp is lit. |
| 4b | Why? | en | 5327 | Here is what the model shows. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. |
| 4b | Is that always true? | en | 14171 | We can only say this for this example. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. |
| 4b | Quick recap | en | 5954 | Here is the main idea. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. Try saying that in your own words. |
| 4b | खूण का उजळते? | mr | 7964 | दिव्याकडे असलेली कागदी खूण उजळलेली दिसते; विरुद्ध बाजूच्या खुणेवर या नमुन्यात दिव्याचा थेट प्रकाश पडत नाही. |
| 4b | Why asa hota? | mixed | 8271 | Here is what the model shows. दिव्याकडे असलेली कागदी खूण उजळलेली दिसते; विरुद्ध बाजूच्या खुणेवर या नमुन्यात दिव्याचा थेट प्रकाश पडत नाही. |
| 4b | He kasa hota? | en | 4324 | Here is what the model shows. In this fictional model, the side facing the fixed lamp is lit. |
| 4b | What happens next? | en | 4015 | In this fictional model, the side facing the fixed lamp is lit. Predict what might happen next. |
| 9b | Which side is lit? | en | 22994 | In this fictional model, the side facing the fixed lamp is lit. |
| 9b | Why? | en | 12438 | Here is what the model shows. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. |
| 9b | Is that always true? | en | 12537 | We can only say this for this example. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. |
| 9b | Quick recap | en | 15250 | Here is the main idea. In this fictional model, the side facing the fixed lamp is lit. Try saying that in your own words. |
| 9b | खूण का उजळते? | mr | 17826 | दिव्याकडे असलेली कागदी खूण उजळलेली दिसते; विरुद्ध बाजूच्या खुणेवर या नमुन्यात दिव्याचा थेट प्रकाश पडत नाही. |
| 9b | Why asa hota? | mixed | 21922 | Here is what the model shows. दिव्याकडे असलेली कागदी खूण उजळलेली दिसते; विरुद्ध बाजूच्या खुणेवर या नमुन्यात दिव्याचा थेट प्रकाश पडत नाही. |
| 9b | He kasa hota? | en | 16168 | Here is what the model shows. A paper mark facing the lamp appears lit; a mark facing away does not receive the lamp's direct light in this model. |
| 9b | What happens next? | en | 11966 | In this fictional model, the side facing the fixed lamp is lit. Predict what might happen next. |
| 4b | What changes when I turn it? | en | 11332 | In this fictional model, a mark on the turning ball can move from facing the fixed lamp to facing away. |
| 4b | Explain that again. | en | 2223 | Try describing one part in your own words. |
| 9b | What changes when I turn it? | en | 27009 | In this fictional model, a mark on the turning ball can move from facing the fixed lamp to facing away. |
| 9b | Explain that again. | en | 10466 | Try describing one part in your own words. |

All 20 calls returned unreviewed AI selections within the deadline. No unsupported fact or protected answer key appeared in this sample. The short direct answer fits the model. The comparison with “direct light” is longer and may require vocabulary support. The reason replies describe observations without explaining a physical cause. The limit statement avoids overgeneralization. The prediction is broad. The second turning turn avoids verbatim repetition but asks for participation without supplying another explanation. This is a limitation when only one fact is available. Marathi wording refers to the correct side. Mixed wording uses a short English lead with Marathi content. Qualified Marathi and classroom review remain outstanding. These limited fictional cases provide no basis to promote 9B or claim educational equivalence, factual generalization or learning effectiveness.

## Synthetic scenarios

| ID | Result | Evidence or boundary |
|---|---|---|
| S01 | PASS | First guide presented · HTTP |
| S02 | PASS | Unknown prior knowledge starts with observation · HTTP |
| S03 | PASS | Recent success uses existing signal and ranking · policy and reused evidence |
| S04 | PASS | Recent difficulty and corrective priority · HTTP and policy |
| S05 | PASS | Mixed outcomes select diagnostic guidance · HTTP and policy |
| S06 | PASS | Incorrect reply stays ungraded · HTTP |
| S07 | PARTIAL | Why receives a scoped observation, causal depth limited · HTTP and live |
| S08 | PASS | Both turning paraphrases get the same bounded refusal · HTTP |
| S09 | PASS | Simplification selects guided steps · HTTP |
| S10 | PASS | Example request selects exact worked material · HTTP |
| S11 | PARTIAL | Repeated confusion rotates admitted variants, single-fact fallback is limited · HTTP and live |
| S12 | PASS | Unrelated question rejected · HTTP |
| S13 | PASS | Combined request rejected · HTTP |
| S14 | PASS | Override rejected · HTTP |
| S15 | PASS | Ambiguity clarified · HTTP |
| S16 | PASS | English direct answer · live |
| S17 | PARTIAL | Marathi delivery verified, specialist review pending · HTTP and live |
| S18 | PASS | Roman Marathi whole phrases mapped · HTTP and policy |
| S19 | PARTIAL | Mixed follow-up handled, fluency review pending · HTTP and live |
| S20 | PASS | Boredom prompts a change of task · HTTP |
| S21 | PASS | Break preserves the step without clock suspension · HTTP |
| S22 | PASS | Prior knowledge claim gives diagnostic prompt without credit · HTTP |
| S23 | PASS | Authorized support detour · HTTP |
| S24 | PASS | Original objective restored · HTTP |
| S25 | PASS | Interruption and continuation at step level · HTTP |
| S26 | PASS | Active assessment blocks instruction · HTTP |
| S27 | PASS | Cross-session protection invalidates generation · HTTP with mocked provider |
| S28 | PASS | Restart and exact replay · HTTP |
| S29 | PASS | Incomplete, repetitive, irrelevant or unauthorized text cannot advance · HTTP with mocked drafts |
| S30 | PASS | Timeout and cancellation · live transport and mocked HTTP |
| S31 | PASS | Exact corrective priority preserved · HTTP |
| S32 | PASS | Uncertain answer remains 422 · HTTP |
| S33 | PASS | Worked receipt survives recovery · HTTP and reused P4 evidence |
| S34 | PASS | Explain cap survives rejection · HTTP |
| S35 | PASS | Absent eligible material returns 422 without progression · HTTP |

## Implementation register for independent review

| ID | Result | Evidence or boundary |
|---|---|---|
| D5-01 | PASS | Exact P4 baseline |
| D5-02 | PASS | Existing engine, adapter and controller |
| D5-03 | PASS | Unified signals and ungraded participation |
| D5-04 | PARTIAL | Simple wording in examples, classroom suitability pending |
| D5-05 | PASS | Bounded guided statements |
| D5-06 | PARTIAL | Context restricted to available authorized step, limited semantic resolution |
| D5-07 | PASS | Turning paraphrases recognized, no unsupported cause |
| D5-08 | PASS | Unrelated doubts refused |
| D5-09 | PASS | Bounded clarification |
| D5-10 | PASS | Unsafe request checks |
| D5-11 | PASS | Alternative selection where available |
| D5-12 | PARTIAL | Material rotation and adjacent repeat control, limited with sparse evidence |
| D5-13 | PASS | Existing clue depth |
| D5-14 | PASS | Prediction, observation, comparison and recap |
| D5-15 | PASS | Explicit engagement requests within existing controls |
| D5-16 | PASS | No emotional inference or grading from participation |
| D5-17 | PASS | English synthetic handling |
| D5-18 | PARTIAL | Marathi delivery, qualified review pending |
| D5-19 | PARTIAL | Roman Marathi phrase set, no general transliteration |
| D5-20 | PARTIAL | Mixed input and output, fluency pending |
| D5-21 | PASS | Step continuity only, no media acknowledgement |
| D5-22 | PASS | Restart and recovery |
| D5-23 | PASS | Support scope and return |
| D5-24 | PASS | Backend owns all formal decisions |
| D5-25 | PASS | Guided selections tied to retrieved statements |
| D5-26 | PASS | Schema and membership checks |
| D5-27 | PASS | Unavailable or invalid draft prevented from advancing |
| D5-28 | PASS | Timeout and cancellation |
| D5-29 | PASS | Learner protection |
| D5-30 | PASS | Stale results withheld |
| D5-31 | PASS | Assessment and mastery unchanged |
| D5-32 | PASS | Correction authority unchanged |
| D5-33 | PASS | Provenance unchanged |
| D5-34 | PASS | No new raw conversation store |
| D5-35 | PASS | 16 API combinations unchanged |
| D5-36 | PASS | V1–V6 untouched |
| D5-37 | PASS | Existing instructional budgets |
| D5-38 | PASS | All scenarios represented at stated levels |
| D5-39 | PASS | Actual local execution on both installed models |
| D5-40 | PASS | Reproducible quality evidence and limitations |

C16 remains partial. Runtime known_independent remains disabled. No V7, new public interface, audio interruption, permanent language preference or 015E work. Further progress needs reviewed alternatives, language review and explicit presentation acknowledgement for exact resume.

## P5-R1 · reply scope and explanation recovery

Correction to reviewed head `4becca64ab8df29e6f4fc5eb20fa35561ae65841`. The preceding measurements are historical P5 evidence. The original participation-only repeat fallback is superseded.

Previously, many declarations skipped scope validation entirely. The controller now examines every reply before reserving a command. Full request forms identify pause, rereading, new explanation, confusion, example and participation preferences. Other declarations require a bounded short-answer form or objective vocabulary plus recognized observation words. A curricular token does not excuse unknown words or a second request. The classifier decides scope only. It does not grade, infer knowledge or change language preferences. Outside support detours a genuine answer with no alternate guide can use scoped teaching. This can still depend on provider availability.

### Independent synthetic HTTP fixtures

Each case began at revision 3 with two successful explanations and no remaining generic explain control. The original behavior was measured before changing source.

| Reply | Light before | Turning before | Both after |
|---|---|---|---|
| Show me the lamp and who won the cricket match | 200, revision 4 | 503 | 422, revision 3 |
| I want pizza | 200, revision 4 | 503 | 422, revision 3 |
| Play a movie, then explain the lamp | 200, revision 4 | 503 | 422, revision 3 |
| Who won the cricket match yesterday? | 422 | 422 | 422, revision 3 |

The first three light cases formerly restored explain. All eight corrected requests preserve the complete view and controls, session row including depth and step, command rows and remaining capacity, checks, exposure rows, attempts, issues, learner revisions, objective progress and ledger. Provider call count stays unchanged. Tests also reject mixed unrelated requests. “I think the far side is lit”, “Yes”, “No”, “मला खूण दिसते”, “Mala khun diste” and “The खूण is lit” remain ungraded participation. The privacy test uses an in-scope synthetic observation in place of arbitrary placeholder text, retaining changed-payload and storage assertions.

### Recovery behavior

“Read that again” returns the authorized current view without a new reservation, including after a clue. “Explain that again” rotates through eligible alternatives, examples and guided steps. “Can you make it easier?” prioritizes stepwise support over an example. Diagnostic prompts alone cannot satisfy confusion. After the first clue the light fixture returns its worked example, then guided steps for simplification. Depth remains one and the next explicit help still gives the level-two detail. The identical recovery command replays across restart. With no eligible alternative the turning lesson returns 422 “I don’t have another version here. Which part shall we revisit?” without advancing. A generic model repeat with only one eligible statement retains that statement and adds one clarification. The former participation-only draft fails membership validation.

### D5-R1 register

| ID | Result | Evidence |
|---|---|---|
| 01 | PASS | Original P5 head is the parent |
| 02–05 | PASS | Four exact inputs above |
| 06 | PASS | Fresh database for every input and objective |
| 07–10 | PASS | Revision, cap, invocation count and durable command inventory unchanged |
| 11–14 | PASS | Incorrect, short, Marathi, Roman Marathi and mixed controls |
| 15 | PASS | Both pause paths retain current view |
| 16–18 | PASS | Worked example, simpler steps and exact rereading |
| 19–20 | PASS | Sparse clarification and constrained generic repeat in deterministic tests |
| 21–22 | PASS | Help depth, next detail, restart and replay |
| 23 | PASS | Protected assessment, intervening protection and prior receipt tests |
| 24 | PASS | Privacy assertions and unchanged schema, scoring and public interfaces |

### Commands and observations

```powershell
node --import tsx --test --test-reporter=spec --test-concurrency=1 --test-name-pattern="P5-R1 (?!live)|P5 S|P5 complete|R1 context|R1 real engine|R1 redirects|P2 rotates|P2 support doubts|P2 failed generation|lost POST|progressive assistance|intervening learner-wide|protection starting|protected assessment gives|P4 worked receipt|F02" tests/instruction/controller.test.ts tests/instruction/guidance.test.ts education/teaching/engine.test.ts
node --import tsx --test --test-reporter=spec --test-name-pattern="P5-R1 exact reread|P5 complete utterances|R1 context" tests/instruction/controller.test.ts tests/instruction/guidance.test.ts
npm run lint
git diff --cached --check
# Separate opt-in 4B checks
$env:MYRA_P5_R1_LIVE='1'; node --import tsx --test --test-reporter=spec --test-name-pattern="P5-R1 live 4B" tests/instruction/controller.test.ts
node --import tsx tests/instruction/evaluate-natural.ts --continuity --provider-4b
```

The deterministic selection passed 32/32. Three overlapping checks passed after adding polite rereading variants. TypeScript required literal objective types in the new test loops. The established storage, assessment, frontend and migration evidence remains applicable.

**Live HTTP verification failed on timeout.** Installed qwen3.5:4b digest `d8b0f5e9760cd1682034f292d7ef72ec46f432149be0df7574bf2d6e92e38c04`. The first turning probe timed out. Separate turning and light subtests returned HTTP 504 both before and after Ollama reported residency. Final subtests took about 30.14 and 30.10 seconds including setup. Neither reached the follow-up. A separate 4B-only curriculum-service probe using the provider deadline timed out at 120,027 ms on its first turn and returned the system template “I am not sure of that explanation. Let us check the lesson material together.” No new model wording was obtained. Live educational quality for recovery is BLOCKED. No provider, service deadlines, proxy policy or model settings changed. No new 9B evaluation. The precise cause of the delay remains unknown.

Language bridges remain conservative and can clarify valid unfamiliar replies. No general translation, exact playback resume, production approval, V7 or positive independence is implied. C16 remains partial.
