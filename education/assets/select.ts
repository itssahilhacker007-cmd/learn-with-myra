import type { AssetLanguage, SelectAssetRequest, SelectAssetResponse } from '../../shared/education/contracts.v1';
import { AssetCatalog, AssetCatalogError } from './catalog';

/** Metadata selection only. No media location or playable resource is returned. */
export function selectAsset(catalog: AssetCatalog, request: SelectAssetRequest): SelectAssetResponse {
  if (!['en', 'mr', 'mixed'].includes(request.requestedLanguage)
    || !['explain', 'hint', 'review'].includes(request.purpose)
    || !catalog.index.objectivesFor(request.topicId).length
    || (request.conceptId && !catalog.hasConcept(request.topicId, request.conceptId))) {
    throw new AssetCatalogError('INVALID_ASSET');
  }
  const candidates = catalog.list().filter((asset) => asset.status === 'approved'
    && asset.topicIds.includes(request.topicId)
    && (!request.conceptId || asset.conceptIds.includes(request.conceptId))
    && (request.purpose !== 'hint' || asset.type !== 'video'));
  const preferred: AssetLanguage = request.requestedLanguage === 'mr' ? 'mr' : 'en';
  const ranked = candidates.flatMap((asset) => {
    const selected: AssetLanguage | undefined = asset.supportedLanguages.includes(preferred) ? preferred
      : asset.supportedLanguages.includes('en') ? 'en'
        : asset.supportedLanguages.includes('mr') ? 'mr' : undefined;
    return selected ? [{ asset, selected,
      rank: selected === preferred ? 0 : 1 }] : [];
  }).sort((a, b) => a.rank - b.rank || a.asset.assetId.localeCompare(b.asset.assetId));
  const best = ranked[0];
  if (!best) return { assetId: null, selectedLanguage: null, languageFallback: false, reason: 'none' };
  const fallback = request.requestedLanguage !== best.selected;
  return { assetId: best.asset.assetId, selectedLanguage: best.selected,
    languageFallback: fallback, reason: fallback ? 'fallback' : 'matched' };
}
