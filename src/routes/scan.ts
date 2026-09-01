import { Router, Request, Response, NextFunction } from 'express';
import { z } from 'zod';
import { WashScanRequest, WashScanResponse } from '../types/index';
import { assessWashRisk } from '../services/scan-engine';
import { x402Middleware } from '../middleware/x402';
import { recordFailedScan, getScanCounters } from '../utils/metrics';
import logger from '../utils/logger';

const router = Router();

const washScanSchema = z.object({
  chain: z.string().min(1, 'chain is required'),
  contractAddress: z.string().min(1, 'contractAddress is required'),
  tokenId: z.string().optional(),
  timeWindow: z.enum(['24h', '7d', '30d']).optional(),
});

router.post(
  '/wash-scan',
  (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = washScanSchema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof z.ZodError) {
        recordFailedScan('validation');
        logger.warn({
          msg: 'wash-scan validation failed',
          path: req.path,
          requestId: req.requestId,
          scanCounters: getScanCounters(),
        });
      }
      next(err);
    }
  },
  x402Middleware,
  (req: Request, res: Response, next: NextFunction) => {
    if (!req.payment?.verified) {
      recordFailedScan('payment');
      logger.warn({
        msg: 'wash-scan rejected: valid x402 payment required',
        path: req.path,
        requestId: req.requestId,
        scanCounters: getScanCounters(),
      });
      res.status(402).json({
        error: 'Payment Required',
        code: 'X402_PAYMENT_REQUIRED',
      });
      return;
    }
    next();
  },
  async (req: Request<Record<string, never>, WashScanResponse, WashScanRequest>, res: Response<WashScanResponse>, next: NextFunction) => {
    try {
      const result = await assessWashRisk(req.body);
      res.status(200).json(result);
    } catch (err) {
      next(err);
    }
  }
);

export default router;
