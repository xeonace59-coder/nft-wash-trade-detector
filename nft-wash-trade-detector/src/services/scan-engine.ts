import {
  WashScanRequest,
  WashScanResponse,
  WashScanMetrics,
  WashTradeRisk,
  ScanStatus,
} from '../types/index';
import logger from '../utils/logger';
import { WashDataProvider } from './data-provider';

const dataProvider = new WashDataProvider();

const LIMITATIONS = [
  'Data is currently stubbed and will be connected to real NFT transfer/marketplace data later.',
];

export async function assessWashRisk(params: WashScanRequest): Promise<WashScanResponse> {
  const { chain, contractAddress, tokenId, timeWindow } = params;
  const target = tokenId
    ? `${contractAddress}:${tokenId}`
    : contractAddress;

  logger.info(`Performing wash-trade scan for ${chain}:${target}`);

  let metrics: WashScanMetrics = {};
  let status: ScanStatus = 'success';

  try {
    metrics = await dataProvider.getWashTradeMetrics(
      chain,
      contractAddress,
      tokenId,
      timeWindow
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : 'Unknown error';
    logger.warn(`Failed to fetch wash-trade data for ${target}: ${message}`);
    status = 'partial';
  }

  const { score, flags } = computeScore(metrics);
  const washTradeRisk = scoreToRisk(score);

  const summary = buildSummary(score, washTradeRisk, metrics, flags);

  return {
    status,
    target,
    chain,
    washTradeRisk,
    score,
    flags,
    summary,
    limitations: LIMITATIONS,
    metrics,
  };
}

function computeScore(metrics: WashScanMetrics): { score: number; flags: string[] } {
  let score = 0;
  const flags: string[] = [];

  const {
    uniqueBuyers = 0,
    uniqueSellers = 0,
    selfTradeCount = 0,
    circularTradePatterns = 0,
    priceVolatility = 0,
  } = metrics;

  if (selfTradeCount > 0) {
    const contribution = Math.min(40, selfTradeCount * 4);
    score += contribution;
    if (selfTradeCount >= 5) {
      flags.push('High self-trading activity');
    }
  }

  const totalParticipants = uniqueBuyers + uniqueSellers;
  if (totalParticipants > 0) {
    const ratio = Math.min(uniqueBuyers, uniqueSellers) / Math.max(uniqueBuyers, uniqueSellers);
    if (totalParticipants < 10) {
      score += 15;
      flags.push('Few unique participants');
    } else if (ratio > 0.85 && totalParticipants < 20) {
      score += 10;
      flags.push('Near-identical buyer/seller sets');
    }
  } else {
    score += 15;
    flags.push('Few unique participants');
  }

  if (circularTradePatterns > 0) {
    const contribution = Math.min(35, circularTradePatterns * 8);
    score += contribution;
    flags.push('Circular trade patterns detected');
  }

  if (priceVolatility > 5) {
    score += 10;
    flags.push('High price volatility');
  }

  score = Math.min(100, Math.round(score));
  return { score, flags };
}

function scoreToRisk(score: number): WashTradeRisk {
  if (score >= 60) return 'high';
  if (score >= 30) return 'medium';
  return 'low';
}

function buildSummary(
  score: number,
  risk: WashTradeRisk,
  metrics: WashScanMetrics,
  flags: string[]
): string {
  if (flags.length === 0) {
    return `No significant wash-trading indicators detected. Risk score: ${score}/100 (${risk}).`;
  }
  return `Wash-trade risk is ${risk} (score ${score}/100). Primary indicators: ${flags.join(', ')}.`;
}
