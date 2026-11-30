# Child-data minimization and retention proposal — not a production policy

Learn with MYRA is intended for Standard 5 learners. MYRA-SAHIL-009A uses **fictional development identities and records only**. Real-student collection and deployment are not authorized. A qualified guardian/school authorization process and a reviewed retention schedule must be approved before that changes.

| Category | Minimal purpose | Proposed handling pending approved duration |
| --- | --- | --- |
| Pseudonymous learner ID and language preference | Isolate local learning and choose language | Keep while the authorized learner account exists. No legal name, date of birth, address, phone, email or school ID. |
| Opaque access binding digest | Resolve a backend-authorized learner | Store keyed digest, not raw binding key. Revoke on authorization change; define secret rotation before production. |
| Session metadata and curriculum digest | Resume, expire and interpret a learning session | Keep only while needed for the approved learning purpose; expire active sessions after operational TTL. |
| Objective state and revision | Resume learning without model-controlled mastery | Retain according to an approved progress policy; do not silently migrate across curriculum versions. |
| Future assessment/activity outcomes | Explain validated progress and avoid unearned completion | Store only issued IDs, rule version and backend outcome where necessary. Raw free-text answers are not stored by default. |
| Future idempotency ledger | Return the same result for a short retry period | Store bounded response and keyed request digest; set a short approved expiry, not permanent chat history. |
| Diagnostic logs | Diagnose storage failures | Keep separate from learning records; exclude child prompts, raw answers, credentials, database paths and unrestricted transcripts. |

The implementation does not store raw voice, biometric data, precise location, advertising profiles, unrestricted conversation transcripts or textbook content. No legal compliance, consent mechanism or retention duration is claimed as complete.

Authorized export currently returns the learner's minimal profile, sessions and objective progress, scoped by an issued backend identity context. Assessment/activity exports require their future repositories. Authorized deletion physically removes the learner row and dependent database rows through foreign-key cascades, invalidating bindings. It does **not** guarantee that WAL pages, filesystem remnants or earlier backups are erased. A future approved deletion workflow must account for checkpointing, backup expiry/rotation and any OS-level copies. Export/deletion authority must be tied to a guardian, school or other approved identity mechanism; the current synthetic resolver is development-only.

The database, SQLite WAL and SHM sidecars, backups and backend HMAC secret belong under the dedicated student data area or another separately approved protected location. Windows ACLs and same-OS-account access require packaged testing. A process with the same user's filesystem rights may read local files; this design does not claim isolation from that process. Do not silently use the original companion data directory.

Temporary synthetic test databases are created outside the repository and cleaned up after closure. Test cleanup checks the exact generated temporary root before recursive removal. Do not commit runtime database files or secrets. The implementation branch must be reviewed before merge, and a separate production privacy/security review remains mandatory before any real child information is used.
