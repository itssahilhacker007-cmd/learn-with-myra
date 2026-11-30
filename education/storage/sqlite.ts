import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync, type StatementSync } from 'node:sqlite';
import { applyMigrations, MigrationError } from './migrations';

const STUDENT_DIRECTORY_NAME = 'Learn with MYRA Student';
const DATABASE_FILENAME = 'student-learning.sqlite';

export class StorageError extends Error {
  constructor(readonly code: 'INVALID_DATA_DIR' | 'STORAGE_UNAVAILABLE' | 'DATABASE_CLOSED') { super(code); }
}

export interface StudentDatabaseConfig {
  /** Backend configuration from Electron's dedicated student userData path, never a learner request. */
  studentDataDir: string;
  busyTimeoutMs?: number;
}

function samePath(left: string, right: string): boolean {
  const normalize = (value: string) => process.platform === 'win32' ? value.toLowerCase() : value;
  return normalize(path.normalize(left)) === normalize(path.normalize(right));
}

function ensureDirectory(dir: string): void {
  if (!fs.lstatSync(dir, { throwIfNoEntry: false })) fs.mkdirSync(dir);
  if (!fs.lstatSync(dir).isDirectory() || fs.lstatSync(dir).isSymbolicLink()
    || !samePath(fs.realpathSync.native(dir), path.resolve(dir))) throw new StorageError('INVALID_DATA_DIR');
}

function databasePath(config: StudentDatabaseConfig): string {
  try {
    const dir = config.studentDataDir;
    if (typeof dir !== 'string' || !path.isAbsolute(dir) || dir.split(/[\\/]+/).includes('..')
      || path.basename(path.normalize(dir)).toLowerCase() !== STUDENT_DIRECTORY_NAME.toLowerCase()) {
      throw new StorageError('INVALID_DATA_DIR');
    }
    const resolved = path.resolve(dir);
    ensureDirectory(path.dirname(resolved));
    ensureDirectory(resolved);
    const learningDir = path.join(resolved, 'learning');
    ensureDirectory(learningDir);
    const filename = path.join(learningDir, DATABASE_FILENAME);
    const entry = fs.lstatSync(filename, { throwIfNoEntry: false });
    if (entry && (entry.isSymbolicLink() || !entry.isFile()
      || !samePath(fs.realpathSync.native(filename), filename))) throw new StorageError('INVALID_DATA_DIR');
    return filename;
  } catch {
    // Filesystem errors must not disclose the configured student directory.
    throw new StorageError('INVALID_DATA_DIR');
  }
}

/** Backend storage handle. Repositories receive this wrapper, never a learner-facing request. */
export class StudentDatabase {
  readonly #raw: DatabaseSync;
  #closed = false;
  constructor(raw: DatabaseSync, readonly filename: string) { this.#raw = raw; }
  get isTransaction(): boolean { this.#assertOpen(); return this.#raw.isTransaction; }
  prepare(sql: string): StatementSync { this.#assertOpen(); return this.#raw.prepare(sql); }
  execTrusted(sql: string): void { this.#assertOpen(); this.#raw.exec(sql); }
  close(): void {
    if (this.#closed) return;
    this.#raw.close();
    this.#closed = true;
  }
  #assertOpen(): void { if (this.#closed) throw new StorageError('DATABASE_CLOSED'); }
}

export function openStudentDatabase(config: StudentDatabaseConfig): StudentDatabase {
  const timeout = config.busyTimeoutMs ?? 1_000;
  if (!Number.isInteger(timeout) || timeout < 0 || timeout > 5_000) throw new StorageError('INVALID_DATA_DIR');
  const filename = databasePath(config);
  let raw: DatabaseSync | undefined;
  try {
    raw = new DatabaseSync(filename, { allowExtension: false, enableForeignKeyConstraints: true, timeout });
    const db = new StudentDatabase(raw, filename);
    db.execTrusted('PRAGMA foreign_keys = ON');
    if (db.prepare('PRAGMA foreign_keys').get()?.foreign_keys !== 1) throw new StorageError('STORAGE_UNAVAILABLE');
    if (db.prepare('PRAGMA journal_mode = WAL').get()?.journal_mode !== 'wal') throw new StorageError('STORAGE_UNAVAILABLE');
    db.execTrusted('PRAGMA synchronous = FULL');
    if (db.prepare('PRAGMA synchronous').get()?.synchronous !== 2) throw new StorageError('STORAGE_UNAVAILABLE');
    if (db.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') throw new StorageError('STORAGE_UNAVAILABLE');
    applyMigrations(db);
    if (db.prepare('PRAGMA foreign_key_check').get()) throw new StorageError('STORAGE_UNAVAILABLE');
    return db;
  } catch (error) {
    raw?.close();
    if (error instanceof StorageError || error instanceof MigrationError) throw error;
    throw new StorageError('STORAGE_UNAVAILABLE');
  }
}
