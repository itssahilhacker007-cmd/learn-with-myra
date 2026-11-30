import type { StudentDatabase } from './sqlite';

export class TransactionError extends Error {
  constructor(readonly code: 'NESTED_TRANSACTION' | 'ASYNC_TRANSACTION') { super(code); }
}

/** Synchronous, short write transaction. Never call Ollama or other async work inside it. */
export function writeTransaction<T>(db: StudentDatabase, work: () => T): T {
  if (db.isTransaction) throw new TransactionError('NESTED_TRANSACTION');
  db.execTrusted('BEGIN IMMEDIATE');
  try {
    const result = work();
    if (result && typeof (result as { then?: unknown }).then === 'function') {
      // The callback already created a promise; observe rejection while refusing to commit it.
      void Promise.resolve(result).catch(() => {});
      throw new TransactionError('ASYNC_TRANSACTION');
    }
    db.execTrusted('COMMIT');
    return result;
  } catch (error) {
    if (db.isTransaction) db.execTrusted('ROLLBACK');
    throw error;
  }
}
