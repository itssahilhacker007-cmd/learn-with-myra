import { createHash } from 'node:crypto';
import { CURRICULUM_LIMITS, type CurriculumPackage, type CurriculumSnapshot,
  type PublicationRegistry, type StagedPackage } from './types';
import { CurriculumValidationError, validateCurriculumPackage } from './validate';

import { CurriculumIndex } from './index';
import { validateCatalogBinding, type AdmittedCatalogs, type CatalogFactory } from '../instruction/catalogs';

const issuedSnapshots = new WeakSet<object>();
const bindings = new WeakMap<CurriculumSnapshot, AdmittedCatalogs>();
export function admittedCatalogs(snapshot: CurriculumSnapshot) { return bindings.get(snapshot); }

const issuedStages = new WeakSet<object>();

function freezeDeep<T>(value: T): Readonly<T> {
  if (value && typeof value === 'object') {
    for (const child of Object.values(value)) freezeDeep(child);
    Object.freeze(value);
  }
  return value;
}

/** Import bytes are untrusted. Staging checks structure but grants no publication status. */
export function stagePackage(raw: string | Uint8Array): StagedPackage {
  const bytes = typeof raw === 'string' ? Buffer.from(raw, 'utf8') : Buffer.from(raw);
  if (bytes.byteLength > CURRICULUM_LIMITS.packageBytes) throw new CurriculumValidationError('package', 'byte limit exceeded');
  let input: unknown;
  try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)); }
  catch { throw new CurriculumValidationError('package', 'invalid UTF-8 JSON'); }
  const pkg = validateCurriculumPackage(input);
  const staged = freezeDeep({ package: structuredClone(pkg), digest: createHash('sha256').update(bytes).digest('hex') });
  issuedStages.add(staged);
  return staged;
}

function snapshot(staged: StagedPackage, trust: 'synthetic' | 'verified', publicationId: string, catalogs?: CatalogFactory): CurriculumSnapshot {
  const result = freezeDeep({ package: structuredClone(staged.package) as CurriculumPackage, digest: staged.digest,
    contentVersion: staged.package.contentVersion, trust, publicationId });
  if (result.package.instruction) {
    // Catalog constructors need a curriculum index. Never pass the final snapshot to the factory.
    const provisional = Object.freeze({ ...result });
    issuedSnapshots.add(provisional);
    try {
      const index = new CurriculumIndex(provisional);
      const binding = validateCatalogBinding(index, result.package.instruction, catalogs?.(index) ?? {});
      bindings.set(result, binding);
    } finally {
      issuedSnapshots.delete(provisional);
    }
  }
  issuedSnapshots.add(result);
  return result;
}

export function isIngestedSnapshot(value: CurriculumSnapshot): boolean { return issuedSnapshots.has(value); }

/** Only fictional demo records are available without a trusted production approval. */
export function loadSyntheticPackage(raw: string | Uint8Array, catalogs?: CatalogFactory): CurriculumSnapshot {
  const staged = stagePackage(raw);
  const pkg = staged.package;
  if (pkg.namespace !== 'demo' || pkg.publicationStatus !== 'development'
    || pkg.sourceCatalog.some((source) => !source.fictional)
    || pkg.records.some((record) => record.verificationStatus !== 'synthetic' || record.publicationStatus !== 'development')) {
    throw new CurriculumValidationError(pkg.packageId, 'not a synthetic development package');
  }
  return snapshot(staged, 'synthetic', `demo:${staged.digest}`, catalogs);
}

/** The registry is backend-controlled and separate from imported package bytes. */
export function publishPackage(staged: StagedPackage, registry: PublicationRegistry, catalogs?: CatalogFactory): CurriculumSnapshot {
  if (!issuedStages.has(staged)) throw new CurriculumValidationError('package', 'staging provenance missing');
  const pkg = staged.package;
  if (pkg.namespace === 'demo' || pkg.sourceCatalog.some((source) => source.fictional)
    || pkg.records.length === 0 || pkg.records.some((record) => record.verificationStatus !== 'verified')) {
    throw new CurriculumValidationError(pkg.packageId, 'synthetic or unreviewed content cannot be published');
  }
  const approval = registry.lookup(pkg.packageId, staged.digest);
  if (!approval || approval.packageId !== pkg.packageId || approval.packageDigest !== staged.digest
    || approval.contentVersion !== pkg.contentVersion || !approval.publicationId
    || approval.reviewer.role !== 'curriculum_reviewer' || !approval.reviewer.id
    || Number.isNaN(Date.parse(approval.reviewer.reviewedAt))) {
    throw new CurriculumValidationError(pkg.packageId, 'trusted package approval missing or mismatched');
  }
  const versions = Object.entries(approval.recordVersions);
  if (versions.length !== pkg.records.length || pkg.records.some((record) => approval.recordVersions[record.recordKey] !== record.recordVersion
    || record.review?.reviewerId !== approval.reviewer.id
    || Number.isNaN(Date.parse(record.review.reviewedAt)))) {
    throw new CurriculumValidationError(pkg.packageId, 'record version or reviewer approval mismatch');
  }
  const approvedRights = new Set(approval.rightsEvidenceIds);
  if (pkg.sourceCatalog.some((source) => !approvedRights.has(source.rightsEvidenceId))) {
    throw new CurriculumValidationError(pkg.packageId, 'rights approval missing');
  }
  return snapshot(staged, 'verified', approval.publicationId, catalogs);
}
