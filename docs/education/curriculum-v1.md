# Curriculum knowledge package v1 — internal development

This is a local, bounded curriculum knowledge format for `CurriculumTeachingService`. It registers no HTTP route and does not authorize real-student use. `fixtures/education/curriculum.v1.synthetic.json` contains entirely fictional development records. None of its titles, sources, Marathi text or rights markers represents an official textbook, approved translation or production permission.

## Four-chapter MVP boundary

| Subject | Supplied book | Supplied chapter title | Printed-page scope |
| --- | --- | --- | --- |
| Science | EVS Part One | Our Earth and Our Solar System | 1–5 |
| Science | EVS Part One | Motions of the Earth | 6–10 |
| History | EVS Part Two | What is History? | 1–5 |
| History | EVS Part Two | History and the Concept of Time | 6–11 |

These are Central-supplied **scope slots**, not package references or verified source locations. No production package for these slots is published here, and no whole textbook is ingested. Their catalog IDs, exact editions, locations, translations, content and rights evidence await the separate curriculum handover and review. The package/index/retrieval format works for future chapters without changing ranking code.

## Package shape

`schemaVersion:1`, `namespace`, `packageId`, `contentVersion` and `publicationStatus` are required. `packageId` is `namespace:package:stable-slug`; the shared catalog entity IDs retain `namespace:subject|chapter|topic|concept|objective|question|reference:stable-slug`. Package-only `namespace:source:*` and `namespace:knowledge:*` IDs are not added to the shared API contracts. Versions use `major.minor.patch`; a record has its own `recordVersion`. A content update creates a new package digest and publication decision.

| Required array | Required entry fields | Optional entry fields |
| --- | --- | --- |
| `subjects` | `subjectId`, `label` | — |
| `chapters` | `chapterId`, `subjectId`, `title`, `bookPart` | `printedPages:{start,end}` after exact edition mapping |
| `topics` | `topicId`, `chapterId`, `title` | — |
| `concepts` | `conceptId`, `topicId`, `label`, `objectiveIds` | — |
| `objectives` | `objectiveId`, `topicId`, `description` | — |
| `sourceCatalog` | `sourceId`, `chapterId`, `title`, `edition`, `sourceKind`, `languages`, `location`, `rightsEvidenceId`, `fictional` | `publisher` |
| `records` | `recordKey`, `recordVersion`, `kind`, `language`, `topicId`, `conceptIds`, `objectiveIds`, `text`, `sourceId`, `publicationStatus`, `verificationStatus` | `referenceId`, `review`, `misconceptionCode`, `hintLevel`, `questionId`, `factRule` only where their kind permits |

`kind` is `fact`, `evidence`, `explanation`, `misconception`, `hint` or `question`. `language` is `en` or `mr`; mixed output draws from compatible records in both languages. Each source declares supported languages, and each record must use one of them. A reviewed translation should have its own source entry and rights evidence when its provenance differs from the original edition. A `hint` requires level 1–3; a `question` requires an exact `questionId`; a `misconception` requires a code. The narrow optional `factRule` belongs only to a fact. A source has a locating page or section, but the imported location is **not** a verified citation until the trusted publication boundary accepts it. Every verified record requires a reference ID and language-matched review metadata (`reviewerId`, `curriculum_reviewer`, UTC `reviewedAt`, `language`). Synthetic records must have no such review metadata.

The JSON example is deliberately fictional:

```json
{
  "recordKey": "demo:knowledge:lamp-hint-en",
  "recordVersion": "1.0.0",
  "kind": "hint",
  "language": "en",
  "topicId": "demo:topic:lamp-globe-model",
  "conceptIds": ["demo:concept:lit-side"],
  "objectiveIds": ["demo:objective:describe-light"],
  "text": "Look at which marked side faces the fixed lamp.",
  "sourceId": "demo:source:lamp-note",
  "publicationStatus": "development",
  "verificationStatus": "synthetic",
  "hintLevel": 1
}
```

Assessment answer keys, scores, executable instructions, provider settings and desktop permissions have no fields in this package. The exact allowed-field validator rejects unknown fields such as `answerKey`.

## Staging, trusted approval and versioning

`stagePackage(rawBytes)` enforces a 512 KiB UTF-8 JSON limit, parses and validates shape, and records the SHA-256 digest of the **exact imported bytes**. It grants no publication authority. The validator rejects unknown or missing fields, duplicate IDs, bad parent relationships, unrelated source/objective/concept links, invalid edition/location/rights identifiers, inconsistent language/review metadata, unsupported versions and oversized records. Errors name the package/record path, not imported text or private data. Natural-language record content remains untrusted data.

Source locations preserve their exact page and section text. Their final JSON serialization must be at most 160 characters, matching the existing TeachingEngine verified-reference limit; a longer location is rejected during staging rather than truncated later.

`loadSyntheticPackage` permits only a `demo` development package with fictional sources and synthetic records. Its TeachingResponse references are always empty and model explanations remain unreviewed. Editing a `demo` record to claim verification fails validation; a synthetic snapshot cannot enter production publication.

`publishPackage(staged, registry)` requires a **separate backend-controlled registry** approval for the exact package digest, package/content version, every record key/version, curriculum-reviewer identity/time and every source rights-evidence ID. It rejects synthetic namespaces or fictional sources. An imported `publicationStatus:'published'` or `verificationStatus:'verified'` is only a claim; it cannot publish itself. The registry interface is a trust seam for later authenticated, human-controlled approval. This code does **not** implement reviewer identity verification or prove legal rights. The approval service must independently confirm source edition, content quality, translation review and permission to reproduce each text or illustration before recording approval.

Records may reuse a reference ID only when their source identity, title, edition, publisher, source kind, chapter, location, verification status and review metadata agree. Conflicting reuse fails package validation; retrieval therefore never chooses a first conflicting citation. Each index accepts exactly one issued package snapshot. Package aggregation is unsupported; any future multi-package index must enforce this same reference-ID rule across every admitted package.

Issued snapshots are deeply frozen and versioned; the index accepts only snapshots issued by ingestion and returns copies of records. The curriculum index is separate from any student progress store. Keep prior published versions for rollback and audit at the eventual deployment layer. A package update requires a new digest and approval.

## Retrieval and teaching integration

`CurriculumIndex` has bounded in-memory maps by subject, chapter, topic, concept, objective, language and kind. `retrieveCurriculum` first validates the exact backend-authorized subject → chapter → topic chain and optional concept/objective membership. It never widens an unauthorized query. Only then does it use the student question for a lexical tie-break. Ranking order is exact objective, exact concept, matching misconception/strategy, lexical overlap, stable record key. English tokenizer groups Latin letters/digits; Marathi tokenizer groups Devanagari code points. It uses Unicode NFKC and lowercase, up to 32 query tokens; there is no stemming, translation or semantic proof. Duplicate record keys or normalized passage text are suppressed.

Maximum retrieval: four evidence passages, each at most 700 characters and at most 2,400 characters in total; four verified references; six question candidates; six internal hint records. Package caps are 200 records, 48 sources, 8 subjects, 32 chapters, 128 topics, and 256 concepts/objectives each. The teaching engine retains its own limits. If evidence for the exact objective/language is absent, retrieval returns `unavailable` and the engine gives a correctly labelled safe fallback. Mixed requests require both English and Marathi evidence; mixed question candidates are omitted until exact bilingual wording is reviewed. No official passage is silently translated.

Within those package-wide caps, each topic can contain at most 20 concepts and 20 objectives, matching the existing TeachingEngine context limit. Approved question wording must be at most 300 characters and have an objective association; it is never truncated. Questions containing the engine's recognized unsafe or prompt-injection patterns fail package validation. Other retrieved evidence and reference limits already match the engine context bounds.

`toTeachingContext` creates the existing backend-owned `TeachingContext` from the index and retrieval result. It keeps the retrieval audit (package digest, content version, selected record keys and reason) internal. Verified references are emitted only from a trusted verified snapshot with exact source/review data; synthetic evidence has `contentAvailability:'synthetic'`, `state:'uncertain'` and no `verifiedRefs`. The model still receives evidence as untrusted quoted data. Exact approved question wording can be returned through existing question candidates. **Approved hint records are retrievable but are not yet delivered as exact TeachingResponse hints**: the current engine generates hint wording. Integrating reviewed hints exactly requires a separately reviewed engine/contract change.

`CurriculumTeachingService` checks assessment protection before unrestricted retrieval or inference and does not load answer keys. It invokes `TeachingEngine` for eligible requests, then applies a narrow deterministic fact guard. The guard recognizes only an explicitly encoded English quarter relation and its known inversion (“four parts are in a quarter”). It reports `supported`, `contradicted` or `unknown`; `supported` applies only to that relation, never to the whole AI explanation. A recognized contradiction becomes the existing safe uncertainty fallback. No model output is marked human-reviewed by this guard. Marathi grammar and educational quality require qualified human review.

## Sanchita handover

Sanchita can later supply a versioned import bundle for the four chapter slots: reviewed subject/chapter/topic/concept/objective IDs, exact source title and edition/reprint, printed page/section locations, bounded evidence, canonical facts, misconceptions, approved hints/questions, English and Marathi content with separate translation reviews, record versions, publication proposal, reviewer information and documented rights references. Assessment content and answer keys use separate protected interfaces. The backend stages the bundle, reports validation errors, and passes it to an independent trusted review/publication process. Replacing a package or adding a chapter does not change retrieval ranking or teaching strategy logic.

Possession of textbook files or chapter indexes does not establish reproduction permission. Confirm the rights for the exact editions and intended text/illustration use before copying them into a package. No supplied textbook text or illustration is present in the synthetic fixture.

## Amendment coverage and limits

R01–R03: imported status never grants trust, approvals bind digest/version/reviewer/rights, and synthetic content cannot be promoted. R04: scope is checked before lexical ranking. R05: answer keys are absent from the package and protected assessment bypasses retrieval/model inference. R06: fact verdicts are supported/contradicted/unknown and unknown is never certified. R07: missing language gives labelled unavailable fallback. R08: verified publication requires trusted review and rights evidence. R09: package/index/query/evidence limits are enforced. R10: issued snapshots are immutable and versioned.

This is internal infrastructure only. It has no student endpoint, database, production approval, actual textbook mapping, verified curriculum content, human Marathi quality approval or real-student deployment authorization.
