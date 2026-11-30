# Student learning database v1 — internal development

**Implemented in MYRA-SAHIL-009A:** local SQLite connection, v1 schema/migration, synthetic backend identity, learner records, owned sessions and objective progress. **Deferred to 009B:** assessment, activity and idempotency repositories and policies. No student HTTP route, Electron entry point, teaching engine, curriculum publication gate or shared contract changed. This is not approval for real student records.

## Runtime and placement

The driver is built-in `node:sqlite` `DatabaseSync`, with no third-party SQLite package. The verified development runtimes are host Node 24.19.0 and Electron 43.1.0 with embedded Node 24.18.0; both expose the module. Node 24 treats this API as a release candidate. The packaged application remains untested for database integration and must prove the same runtime capability before use. The installed TypeScript Node declarations include `node:sqlite`.

`openStudentDatabase` requires an explicit backend-owned `studentDataDir` named `Learn with MYRA Student`. It creates only `learning/student-learning.sqlite` beneath that directory; it never reads a student-supplied path or falls back to the companion app's userData. The student Electron entry currently passes its separate userData path as `MYRA_STUDENT_DATA_DIR`, but the student server does not yet open this database. Test databases live in temporary directories outside the repository.

Opening checks absolute path and traversal components, directory/file types, symbolic links and canonical paths. This reduces ordinary traversal and link mistakes; it is **not** a complete defense against racing path replacement, Windows junction/reparse-point edge cases or another process with the same user's rights. Packaging must separately verify Windows ACLs for the database, WAL/SHM files, backups and backend secret. No local storage claim substitutes for OS account isolation.

The connection sets foreign keys on and verifies them, uses WAL on a local filesystem, requests `synchronous=FULL`, sets a 0–5 second busy timeout (default 1 second), and disables loadable extensions. Startup checks SQLite quick integrity, applies migrations and checks foreign keys. Errors returned by the open layer do not include configured filesystem paths. Close is idempotent. Repositories use prepared bound parameters. `DatabaseSync` is synchronous: keep queries and transactions short; never wait for Ollama while holding a write transaction.

## Schema and ownership

All eleven v1 tables use SQLite `STRICT` types and checked enum/range fields. `schema_migrations` tracks version, source-SQL checksum and application time. `learners` stores only a generated ID, language preference, active/disabled state and timestamps. `access_bindings` stores a synthetic issuer, learner-owned opaque keyed digest and active/revoked state. A learner has one revision counter in `learner_revisions`.

`learning_sessions` stores the owning learner, chapter/topic, optional objective/lesson, exact curriculum package/version/digest, language, four approved session states and start/expiry/end times. `objective_progress` is keyed by learner, objective and curriculum digest; it stores the approved progress state and last global learner revision. Progress for a new digest is a separate row, not an automatic carryover.

The reserved `question_issues`, `assessment_attempts`, `activity_runs`, `activity_completions` and `idempotency_ledger` tables are schema only in 009A. They do **not** imply that assessment scoring, activity completion, unlocks, external inference retries or teaching APIs are implemented. Composite foreign keys require an attempt to reference a question issued in the same learner/session and an activity completion to reference a run owned by the same learner. Unique keys prohibit duplicate attempts for one issued question and duplicate completions for one run. Incomplete activities have no earned score policy in this slice.

All learner-facing repository reads use the authorized learner ID. The identity context is issued only by `SyntheticIdentityResolver` from backend configuration, is bound to its database handle and is rechecked against active binding/learner rows on each operation. The raw binding key and backend HMAC secret are never persisted. A per-launch student capability is separate and cannot select a learner. Production identity, secret storage and rotation require a later approved design.

## Migrations and transactions

Migration 1 creates the schema and writes the SHA-256 checksum of its exact SQL plus version. `PRAGMA user_version` and the history table must agree. Reopening rejects missing, altered, extra or future migration history rather than repairing or recreating the database. Each ordered migration runs in `BEGIN IMMEDIATE`; the schema version and history row commit together, and failure rolls back. Future destructive migrations require a verified backup first. This slice does not implement backup orchestration.

`writeTransaction` rejects nesting and promise-returning callbacks, commits synchronously and rolls back on exceptions. The asynchronous model provider must be invoked outside this boundary. The internal database wrapper is for storage code and tests; it is never exposed to the student renderer.

## Session and progress behavior

Session creation requires a current authorized learner and an issued `CurriculumIndex`; subject/chapter/topic/objective associations are checked against the index before insertion. An optional lesson needs a separate backend-owned lesson authorizer because the current curriculum index has no lesson catalog. Session IDs use cryptographic UUIDs. Operational TTL is explicitly supplied, positive and capped at 24 hours; this is not a child-data retention period. Only active sessions may become completed or cancelled before expiry, or expired at/after expiry. Startup may mark overdue active sessions expired. Terminal states cannot transition again.

Progress changes require an issued synthetic policy event bound to the same database and learner, an owned active session, matching curriculum package/version/digest and a valid objective within its topic. A transaction compares expected learner revision, refuses stale/unsafe-integer updates, increments once and upserts the objective row. The event is for deterministic development tests; no model-generated score, state, mastery or unlock is accepted. Mastery thresholds and unlock rules are not defined.

## Contract and future integration

The stored session projects to the existing `LearningSession` DTO without exposing learner ownership or storage timestamps. Catalog IDs follow the shared namespace/kind form; instance IDs use the existing `session:<UUID>` convention. Languages, four session states and four progress states match `contracts.v1.ts`. Curriculum digest/content version are internal historical bindings; no textbook passage or answer key is copied into this database. Synthetic curriculum remains synthetic and cannot gain verified status through storage.

Future work must connect student startup/shutdown to this storage layer, establish a production identity boundary, add assessment/activity/idempotency repositories and policies, and then review exact student routes. `MYRA-SAHIL-009B` is not implemented here. Unknown schema versions, corruption and permission failures must fail closed; do not silently delete/recreate an existing database. Packaged Windows testing, OS permission review, backup/restore and real-student privacy approval remain gates.
