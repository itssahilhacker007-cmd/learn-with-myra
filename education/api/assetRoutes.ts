import { writeTransaction } from '../storage/transaction';
import { recordExposure } from '../instruction/exposureRepo';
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
    const input=selectAssetRequest(req.body);
    res.json(writeTransaction(services.db,()=>{
      const learner=requireAuthorizedLearner(services.db,learnerFor(req));
      const result=selectAsset(services.assets,input);
      if (result.assetId) recordExposure(services.db,learner,null,services.index.digest,'unknown',services.clock());
      return result;
    }));
  } catch (error) { next(error); } });
  return router;
}
