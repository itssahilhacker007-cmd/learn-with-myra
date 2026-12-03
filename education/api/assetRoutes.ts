import { Router } from 'express';
import { selectAsset } from '../assets/select';
import { requireAuthorizedLearner } from '../storage/identity';
import type { EducationApiServices } from './types';
import { learnerFor } from './context';
import { query, selectAssetRequest } from './validation';

export function assetRoutes(services: EducationApiServices): Router {
  const router = Router();
  router.post('/assets/select', (req, res, next) => { try {
    query(req, []);
    requireAuthorizedLearner(services.db, learnerFor(req));
    res.json(selectAsset(services.assets, selectAssetRequest(req.body)));
  } catch (error) { next(error); } });
  return router;
}
