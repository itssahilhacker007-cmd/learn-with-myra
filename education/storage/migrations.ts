import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';
import { SCHEMA_V1_SQL } from './schema';
import type { StudentDatabase } from './sqlite';

export interface Migration { readonly version: number; readonly sql: string }
export const STORAGE_MIGRATIONS: readonly Migration[] = [
  { version: 1, sql: SCHEMA_V1_SQL },
  { version: 2, sql: `CREATE TABLE assessment_attempt_order (
    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
    attempt_id TEXT NOT NULL UNIQUE REFERENCES assessment_attempts(attempt_id) ON DELETE CASCADE
  ) STRICT;` },
];

export class MigrationError extends Error {
  constructor(readonly code: 'SCHEMA_MISMATCH' | 'FUTURE_SCHEMA' | 'MIGRATION_FAILED') {
    super(code);
  }
}

function checksum(migration: Migration): string {
  return createHash('sha256').update(`${migration.version}\n${migration.sql}`).digest('hex');
}

interface SchemaObject { type: string; name: string; tbl_name: string; sql: string | null }
const APPLICATION_SCHEMA = `SELECT type, name, tbl_name, sql FROM sqlite_schema
  WHERE name NOT GLOB 'sqlite_*' ORDER BY type, name, tbl_name, sql`;

/** Exact trusted DDL comparison includes columns, constraints, STRICT, indexes and triggers. */
function verifySchema(db: StudentDatabase, version: number, migrations: readonly Migration[]): void {
  const expected = new DatabaseSync(':memory:', { allowExtension: false, enableForeignKeyConstraints: true });
  try {
    for (const migration of migrations.slice(0, version)) expected.exec(migration.sql);
    const actualRows = db.prepare(APPLICATION_SCHEMA).all() as unknown as SchemaObject[];
    const expectedRows = expected.prepare(APPLICATION_SCHEMA).all() as unknown as SchemaObject[];
    if (actualRows.length !== expectedRows.length || actualRows.some((actual, i) => {
      const wanted = expectedRows[i];
      return actual.type !== wanted.type || actual.name !== wanted.name
        || actual.tbl_name !== wanted.tbl_name || actual.sql !== wanted.sql;
    })) throw new MigrationError('SCHEMA_MISMATCH');
  } finally {
    expected.close();
  }
}

/** SQL is trusted, versioned source code; imported files and requests never become migrations. */
export function applyMigrations(db: StudentDatabase, migrations: readonly Migration[] = STORAGE_MIGRATIONS): void {
  if (migrations.some((item, i) => !Number.isSafeInteger(item.version) || item.version !== i + 1)) {
    throw new MigrationError('SCHEMA_MISMATCH');
  }
  const version = Number(db.prepare('PRAGMA user_version').get()?.user_version);
  if (!Number.isSafeInteger(version) || version < 0) throw new MigrationError('SCHEMA_MISMATCH');
  if (version > migrations.length) throw new MigrationError('FUTURE_SCHEMA');
  const hasHistory = Boolean(db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name='schema_migrations'").get());
  if ((version === 0 && hasHistory) || (version > 0 && !hasHistory)) throw new MigrationError('SCHEMA_MISMATCH');
  if (hasHistory) {
    const history = db.prepare('SELECT version, checksum FROM schema_migrations ORDER BY version').all();
    if (history.length !== version || history.some((row, i) => row.version !== i + 1
      || row.checksum !== checksum(migrations[i]))) throw new MigrationError('SCHEMA_MISMATCH');
  } else if (version === 0 && db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get()) {
    throw new MigrationError('SCHEMA_MISMATCH');
  }
  verifySchema(db, version, migrations);
  for (const migration of migrations.slice(version)) {
    try {
      db.execTrusted('BEGIN IMMEDIATE');
      db.execTrusted(migration.sql);
      db.prepare('INSERT INTO schema_migrations(version, checksum, applied_at_ms) VALUES (?, ?, ?)')
        .run(migration.version, checksum(migration), Date.now());
      db.execTrusted(`PRAGMA user_version = ${migration.version}`);
      verifySchema(db, migration.version, migrations);
      db.execTrusted('COMMIT');
    } catch (error) {
      if (db.isTransaction) db.execTrusted('ROLLBACK');
      if (error instanceof MigrationError) throw error;
      throw new MigrationError('MIGRATION_FAILED');
    }
  }
}
