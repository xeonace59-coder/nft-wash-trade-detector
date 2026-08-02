import {
  WashScanRequest,
  WashScanResponse,
  WashScanMetrics,
  WashTradeRisk,
  ScanStatus,
} from '../types/index';
import logger from '../utils/logger';
import { recordCompletedScan, recordFailedScan, getScanCounters } from '../utils/metrics';
import { WashDataProvider } from './data-provider';

const dataProvider = new WashDataProvider();

const LIMITATIONS = [
  'Detection is heuristic and based on on-chain transfer data from the connected NFT API.',
  'Only transfers returned by the connected NFT API (Alchemy getNFTSales) are considered; mints, gifts, and off-chain activity are excluded.',
  'Sophisticated manipulation (e.g., distributed wallets or advanced wash strategies) may evade this scoring.',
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

  const summary = buildSummary(score, washTradeRisk, flags);

  recordCompletedScan(washTradeRisk);
  if (status === 'partial') {
    recordFailedScan('provider');
  }

  logger.info({
    msg: 'wash-scan completed',
    chain,
    contractAddress,
    tokenId,
    washTradeRisk,
    score,
    status,
    flags,
    scanCounters: getScanCounters(),
  });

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

  const totalParticipants = uniqueBuyers + uniqueSellers;

  // Self-trades: same wallet buying and selling its own NFT.
  if (selfTradeCount >= 3) {
    score += 35;
    flags.push('High self-trade activity (same wallet buying and selling)');
  } else if (selfTradeCount >= 1) {
    score += 20;
    flags.push('Self-trade activity detected (same wallet buying and selling)');
  }

  // Circular patterns: the same wallets trading the item back and forth.
  if (circularTradePatterns >= 3) {
    score += 35;
    flags.push('Circular trading between a small group of wallets');
  } else if (circularTradePatterns >= 1) {
    score += 20;
    flags.push('Repeated trading between the same wallets');
  }

  // Participant diversity: few unique buyers/sellers is a wash-trade signal.
  if (totalParticipants <= 3) {
    score += 20;
    flags.push('Low number of unique participants');
  } else if (totalParticipants <= 10) {
    score += 10;
  }

  // Volatility only counts when it happens among few participants.
  if (priceVolatility > 1.0 && totalParticipants <= 10) {
    score += 15;
    flags.push('Abnormal price volatility with few participants');
  }

  score = Math.min(100, Math.max(0, Math.round(score)));
  return { score, flags };
}

function scoreToRisk(score: number): WashTradeRisk {
  if (score >= 61) return 'high';
  if (score >= 31) return 'medium';
  return 'low';
}

function buildSummary(score: number, risk: WashTradeRisk, flags: string[]): string {
  if (flags.length === 0) {
    return `Wash-trade risk is ${risk} (score ${score}/100). No significant wash-trading indicators detected.`;
  }
  const reasons = flags.join(', ').toLowerCase();
  return `Wash-trade risk is ${risk} (score ${score}/100). Primary indicators: ${reasons}.`;
}
