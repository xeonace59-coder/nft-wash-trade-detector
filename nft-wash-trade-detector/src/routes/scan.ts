import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { WashScanRequest, WashScanResponse } from '../types/index';
import { assessWashRisk } from '../services/scan-engine';
import { x402Middleware } from '../middleware/x402';

const router = Router();

const washScanSchema = z.object({
  chain: z.string().min(1, 'chain is required'),
  contractAddress: z.string().min(1, 'contractAddress is required'),
  tokenId: z.string().optional(),
  timeWindow: z.enum(['24h', '7d', '30d']).optional(),
});

router.post(
  '/wash-scan',
  x402Middleware,
  async (req: Request<{}, WashScanResponse, WashScanRequest>, res: Response<WashScanResponse>, next: NextFunction) => {
    try {
      const parsed = washScanSchema.parse(req.body) as WashScanRequest;
      const result = await assessWashRisk(parsed);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
