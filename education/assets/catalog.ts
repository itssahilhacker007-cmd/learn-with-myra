import type { AssetId, AssetManifest, ConceptId, TopicId } from '../../shared/education/contracts.v1';
import type { CurriculumIndex } from '../curriculum/index';

export class AssetCatalogError extends Error {
  constructor(readonly code: 'INVALID_ASSET' | 'UNKNOWN_ASSET') { super(code); }
}
const id = (kind: string, value: unknown) => typeof value === 'string'
  && new RegExp(`^[A-Za-z0-9_-]+:${kind}:[A-Za-z0-9_-]{1,120}$`).test(value) && value.length <= 160;
const keys = (value: object, allowed: string[]) => Object.keys(value).every((key) => allowed.includes(key));
const text = (value: unknown, limit = 160) => typeof value === 'string' && value.length > 0
  && value.length <= limit && value.trim() === value && !/[\x00-\x1f]/.test(value);
function unique<T>(values: readonly T[]): boolean { return new Set(values).size === values.length; }
function valid(manifest: AssetManifest, index: CurriculumIndex): boolean {
  if (!manifest || typeof manifest !== 'object' || !keys(manifest, ['schemaVersion', 'assetId', 'videoId',
    'type', 'chapterId', 'topicIds', 'conceptIds', 'supportedLanguages', 'renditions', 'sceneIds',
    'animationIds', 'playbackActions', 'highlightableElementIds', 'staticFallbackAssetId', 'license', 'status'])
    || manifest.schemaVersion !== 1 || !id('asset', manifest.assetId)
    || !['image', 'video', 'animation2d', 'animation3d'].includes(manifest.type)
    || !id('chapter', manifest.chapterId) || !['approved', 'draft'].includes(manifest.status)
    || (manifest.videoId !== undefined && (!id('video', manifest.videoId) || manifest.type !== 'video'))
    || !Array.isArray(manifest.topicIds) || manifest.topicIds.length < 1 || manifest.topicIds.length > 20
    || !unique(manifest.topicIds) || !Array.isArray(manifest.conceptIds) || manifest.conceptIds.length > 20
    || !unique(manifest.conceptIds) || !Array.isArray(manifest.supportedLanguages)
    || manifest.supportedLanguages.length < 1 || manifest.supportedLanguages.length > 2
    || !unique(manifest.supportedLanguages) || manifest.supportedLanguages.some((x) => x !== 'en' && x !== 'mr')
    || !Array.isArray(manifest.renditions) || manifest.renditions.length < 1 || manifest.renditions.length > 12
    || !Array.isArray(manifest.sceneIds) || manifest.sceneIds.length > 20 || !unique(manifest.sceneIds)
    || manifest.sceneIds.some((x) => !id('scene', x)) || !Array.isArray(manifest.animationIds)
    || manifest.animationIds.length > 20 || !unique(manifest.animationIds)
    || manifest.animationIds.some((x) => !id('animation', x))
    || !Array.isArray(manifest.playbackActions) || !unique(manifest.playbackActions)
    || manifest.playbackActions.some((x) => !['play', 'pause', 'seek', 'highlight'].includes(x))
    || !Array.isArray(manifest.highlightableElementIds) || manifest.highlightableElementIds.length > 40
    || !unique(manifest.highlightableElementIds)
    || manifest.highlightableElementIds.some((x) => !/^[A-Za-z0-9_-]{1,80}$/.test(x))
    || (manifest.staticFallbackAssetId !== undefined && !id('asset', manifest.staticFallbackAssetId))
    || !manifest.license || !keys(manifest.license, ['source', 'owner', 'licenseId', 'usageEvidence', 'evidenceKind'])
    || !text(manifest.license.source) || !text(manifest.license.owner)
    || !text(manifest.license.licenseId) || !text(manifest.license.usageEvidence, 300)
    || manifest.license.evidenceKind !== 'fictional_fixture'
    || !manifest.license.usageEvidence.startsWith('fictional_fixture:')) return false;
  if ((manifest.type === 'image' && (manifest.playbackActions.length || manifest.sceneIds.length || manifest.animationIds.length))
    || (manifest.type === 'video' && !manifest.videoId)
    || (manifest.type.startsWith('animation') && (!manifest.animationIds.length || !manifest.playbackActions.length))
    || (manifest.type === 'animation3d' && !manifest.sceneIds.length)
    || (manifest.type === 'video' && !manifest.playbackActions.length)
    || (manifest.playbackActions.includes('highlight') && !manifest.highlightableElementIds.length)) return false;
  const renditionIds = manifest.renditions.map((item) => item?.renditionId);
  if (!unique(renditionIds)
    || !unique(manifest.renditions.map((item) => `${item?.role}:${item?.language}`))
    || !manifest.supportedLanguages.every((language) => manifest.renditions.some((item) =>
    item.language === language && item.role === 'primary'))) return false;
  for (const rendition of manifest.renditions) {
    if (!rendition || !keys(rendition, ['renditionId', 'role', 'language', 'registryKey', 'mediaType', 'durationMs'])
      || !id('rendition', rendition.renditionId)
      || !['primary', 'narration', 'captions', 'transcript', 'static_fallback'].includes(rendition.role)
      || !manifest.supportedLanguages.includes(rendition.language)
      || !/^synthetic\.[A-Za-z0-9._-]{1,100}$/.test(rendition.registryKey)
      || !text(rendition.mediaType, 80)
      || (rendition.durationMs !== undefined && (!Number.isSafeInteger(rendition.durationMs)
        || rendition.durationMs < 1 || rendition.durationMs > 3_600_000))
      || (rendition.role === 'primary' && manifest.type === 'image'
        && !['image/png', 'image/svg+xml'].includes(rendition.mediaType))
      || (rendition.role === 'primary' && manifest.type === 'video'
        && (rendition.mediaType !== 'video/mp4' || rendition.durationMs === undefined))
      || (rendition.role === 'primary' && manifest.type.startsWith('animation')
        && rendition.mediaType !== 'application/json')
      || (rendition.role === 'narration' && (rendition.mediaType !== 'audio/mpeg'
        || rendition.durationMs === undefined))
      || (rendition.role === 'captions' && rendition.mediaType !== 'text/vtt')
      || (rendition.role === 'transcript' && rendition.mediaType !== 'text/plain')
      || (rendition.role === 'static_fallback' && rendition.mediaType !== 'image/png')
      || (manifest.type === 'image' && rendition.role !== 'primary')
      || (manifest.type === 'image' && rendition.durationMs !== undefined)
      || (['captions', 'transcript', 'static_fallback'].includes(rendition.role)
        && rendition.durationMs !== undefined)) return false;
  }
  try {
    const topicSet = new Set(manifest.topicIds);
    for (const topicId of manifest.topicIds) {
      const topic = index.scope({ chapterId: manifest.chapterId, topicId,
        subjectId: subjectFor(index, manifest.chapterId, topicId) }).topic;
      if (!topic) return false;
    }
    for (const conceptId of manifest.conceptIds) {
      if (!manifest.topicIds.some((topicId) => {
        try { index.scope({ chapterId: manifest.chapterId, topicId, conceptId,
          subjectId: subjectFor(index, manifest.chapterId, topicId) }); return true; }
        catch { return false; }
      }) || !topicSet.size) return false;
    }
  } catch { return false; }
  return true;
}
function subjectFor(index: CurriculumIndex, chapterId: string, topicId: string) {
  for (const subjectId of ['demo:subject:science', 'demo:subject:history'] as const) {
    try { index.scope({ subjectId, chapterId: chapterId as AssetManifest['chapterId'],
      topicId: topicId as TopicId }); return subjectId; } catch { /* Try next synthetic subject. */ }
  }
  throw new AssetCatalogError('INVALID_ASSET');
}

/** Backend construction only; the HTTP request never supplies manifests or registry keys. */
export class AssetCatalog {
  readonly #entries = new Map<AssetId, AssetManifest>();
  constructor(readonly index: CurriculumIndex, entries: readonly AssetManifest[]) {
    if (index.trust !== 'synthetic' || !Array.isArray(entries) || entries.length > 100) {
      throw new AssetCatalogError('INVALID_ASSET');
    }
    const renditions = new Set<string>();
    const registryKeys = new Set<string>();
    for (const raw of entries) {
      let entry: AssetManifest;
      try { entry = structuredClone(raw); } catch { throw new AssetCatalogError('INVALID_ASSET'); }
      if (!valid(entry, index) || this.#entries.has(entry.assetId)) throw new AssetCatalogError('INVALID_ASSET');
      for (const rendition of entry.renditions) {
        if (renditions.has(rendition.renditionId) || registryKeys.has(rendition.registryKey)) {
          throw new AssetCatalogError('INVALID_ASSET');
        }
        renditions.add(rendition.renditionId); registryKeys.add(rendition.registryKey);
      }
      this.#entries.set(entry.assetId, entry);
    }
    for (const entry of this.#entries.values()) if (entry.staticFallbackAssetId) {
      const fallback = this.#entries.get(entry.staticFallbackAssetId);
      if (!fallback || fallback.status !== 'approved' || fallback.type !== 'image'
        || fallback.chapterId !== entry.chapterId || fallback.assetId === entry.assetId
        || !entry.topicIds.every((id) => fallback.topicIds.includes(id))) throw new AssetCatalogError('INVALID_ASSET');
    }
  }
  get(assetId: AssetId): AssetManifest {
    const entry = this.#entries.get(assetId);
    if (!entry) throw new AssetCatalogError('UNKNOWN_ASSET');
    return structuredClone(entry);
  }
  list(): AssetManifest[] { return Array.from(this.#entries.values(), (entry) => structuredClone(entry)); }
  hasConcept(topicId: TopicId, conceptId: ConceptId): boolean {
    return this.index.conceptsFor(topicId).some((item) => item.conceptId === conceptId);
  }
}
