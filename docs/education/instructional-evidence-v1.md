# Instructional evidence v1

015B provides backend inputs to the future instructional controller. All examples here belong to the synthetic lamp-and-globe fixture. No textbook content or real learner data is required.

## Curriculum admission

The optional `instruction` property has its own literal version 1 within the existing curriculum package. Omission means there are no instructional associations. Serialize the complete package before staging. Changing a material, edge, alignment or source record changes the digest covered by the trusted publication decision. Staging validates structure. Admission validates catalog associations against the same curriculum digest. The caller supplies backend catalog construction, never an approval from the payload. Publication still requires the existing trusted registry. Synthetic packages stay synthetic. Admitted snapshots are frozen and index consumers receive defensive copies.

The internal metadata types are `InstructionScope`, `Relation`, `MaterialPurpose`, `ExposureFamily`, `Material`, `Alignment` and `InstructionV1`. The backend catalog interfaces are `InstructionAuthorities` and `CatalogFactory`. Evidence uses `EvidenceOrigin`, `PlanningSignal` and `ObjectiveEvidence`. Public contracts are unchanged.

## Curriculum author handoff for Sanchita

The executable examples are in [the synthetic fixture](../../fixtures/education/instruction.synthetic.ts). IDs below are literal fixture values.

| Record | How to author it |
|---|---|
| Support | `demo:relation:observe-mark` links `demo:objective:describe-light` to its `demo:concept:lit-side` concept. Both ends use `demo:topic:lamp-globe-model`. Set the return objective to the source objective. Cite the exact English and Marathi lamp evidence record keys. |
| Prerequisite | `demo:relation:observe-before-turning` starts at `demo:objective:describe-turning`, points to the marked concept of the light objective and returns to the turning objective. A session bound to turning cannot take this cross-objective edge. |
| Guiding question | `demo:instruction:guide` uses purpose `guide`, language `en` and record `demo:knowledge:lamp-question-en`. The referenced record supplies the exact text. |
| Assistance | `demo:instruction:small-clue` and `demo:instruction:detail` point to level-one and level-two instructional hints. Keep protected assessment hints in their existing authoritative catalog. |
| Language | `demo:instruction:small-clue-mr` points to `demo:knowledge:lamp-hint-mr`. Use a distinct admitted record for each wording. Missing requested wording makes the action unavailable unless the caller explicitly permits the alternate language. |
| Misconception | The alternative explanation points to question `demo:question:lamp-a` and mapping `synthetic-facing-side-confusion`. That association describes the material. It establishes no historical learner diagnosis. |
| Alignment | `demo:question:lamp-a` and `demo:question:lamp-order` share equivalent group `demo:equivalent:observe`. They use separate exposure families `demo:exposure:facing` and `demo:exposure:procedure`, difficulty 1 and 2, rule `synthetic-assessment-2` and languages en/mr. Equivalent tasks can reveal different solution material. |
| Resource | `demo:instruction:worked` links to `demo:asset:lamp-image` and declares `demo:exposure:facing`. A missing asset catalog yields unavailable resource status while the admitted worked example remains usable. |

Relations support `supports`, `prerequisite`, `reinforces` and `next`. Resolution checks an owned active session, curriculum binding and authorized objective before returning a single hop. Support and prerequisite edges stay within the topic, have an authorized return target and may not form dependency cycles. The outgoing bound is eight. Each material binds purpose, scope, actual language and exact source record. Source provenance and trust come from the admitted package.

## Resource handoff for Sanika

Supply an approved stable asset ID with matching topic, concept and language, or a reinforcement activity ID with matching topic, objective and question language. Use a reviewed exposure family for material that reveals a solution, or explicitly declare unknown exposure. An available catalog with an incompatible entry fails admission. Catalog validation describes a metadata association only. Installation checks, actual media, eligibility and rendering belong to later work. Pass neither file paths nor URLs as material identifiers. Mahesh's student client continues to use the existing public contracts.

## Learner evidence

`readObjectiveEvidence` reads authorization, progress and attempts within one SQLite snapshot. It binds the learner, active session, chapter, topic, objective, package identity, version, digest and compatible assessment rule. The query ranks conclusive attempts within each question by descending database-assigned sequence, takes the latest for each question, and returns up to five distinct questions in descending sequence order. A committed replay adds no attempt. The authoritative stored progress is returned separately.

| Selected outcomes | Planning signal | Possible later use |
|---|---|---|
| None, or one incorrect | unknown | Offer assistance without assigning a persistent weakness |
| One or more, all correct | recent_success | Reinforce or check again |
| At least two, all incorrect | recent_difficulty | Change representation |
| Both correct and incorrect | mixed_evidence | Targeted review |

In the isolated fixture, learner A answers one question correctly and learner B answers two distinct questions incorrectly on the same objective, digest and rule. Their summaries differ without cross-learner evidence or model inference. The reader performs no learning writes. Every historical outcome has origin `legacy_independence_unknown`. `known_independent`, `known_assisted` and `ungraded` distinguish future evidence origins. Ordinary teaching is ungraded. Historical misconception is null. The summary excludes raw answers, feedback text, identifiers of learners and issues, scoring keys and conversation histories.

## Decisions reserved for 015C

Decide how to persist an evaluator-issued mapping bound to exact attempt, issue, question, objective, curriculum digest and rule version. Decide how an authoritative source will record assistance and exposure before using freshness for independent verification. Specify durable detour state, return handling and the single-active-detour guard. The controller, instructional API, durable exposure tracking, migration v5 and the complete adaptive teaching cycle require separate decisions. Reviewed production curriculum and Marathi wording are still required before production use.
