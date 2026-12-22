import { writeTransaction } from '../storage/transaction';
import { recordUnclassifiedResource } from '../instruction/exposureRepo';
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
      const owner=learnerFor(req);
      requireAuthorizedLearner(services.db,owner);
      const result=selectAsset(services.assets,input);
      if (result.assetId) recordUnclassifiedResource(services.db,owner,services.index,services.clock());
      return result;
    }));
  } catch (error) { next(error); } });
  return router;
}
