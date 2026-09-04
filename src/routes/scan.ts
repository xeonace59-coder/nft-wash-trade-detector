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
  x402Middleware,
  async (
    req: Request<Record<string, never>, WashScanResponse, WashScanRequest>,
    res: Response<WashScanResponse>,
    next: NextFunction
  ) => {
    let parsed: WashScanRequest;
    try {
      parsed = washScanSchema.parse(req.body) as WashScanRequest;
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
      return next(err);
    }

    try {
      const result = await assessWashRisk(parsed);
      res.status(200).json(result);
    } catch (error) {
      logger.error({
        msg: 'Wash risk assessment failed',
        error: error instanceof Error ? error.message : String(error),
        target: parsed.contractAddress,
        requestId: req.requestId,
      });

      // Return a 200 inconclusive response instead of 500
      res.status(200).json({
        status: 'error',
        target: parsed.contractAddress,
        chain: parsed.chain,
        washTradeRisk: 'inconclusive',
        score: 50,
        flags: ['upstream_data_unavailable'],
        summary: {
          washTradeRisk: 'inconclusive',
          confidence: 'low',
          dataCompleteness: 'partial',
          text: 'Unable to retrieve complete wash trade data from upstream providers.',
        },
        findings: [],
        recommendations: { trading: [], monitoring: [] },
        assessment: { narrative: 'Data unavailable', keyDrivers: [] },
        disclaimer: 'Data unavailable from upstream providers.',
        limitations: ['upstream_data_unavailable'],
        metrics: {},
      } as WashScanResponse);
    }
  }
);

export default router;
