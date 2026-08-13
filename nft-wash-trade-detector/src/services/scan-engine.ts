import {
  WashScanRequest,
  WashScanResponse,
  WashScanMetrics,
  WashTradeRisk,
  ScanStatus,
  Summary,
  Finding,
  Recommendations,
  ConfidenceLevel,
  DataCompleteness,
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

  // Fallbacks for basic metrics
  const uniqueBuyers = metrics.uniqueBuyers ?? 0;
  const uniqueSellers = metrics.uniqueSellers ?? 0;
  const selfTradeCount = metrics.selfTradeCount ?? 0;
  const circularTradePatterns = metrics.circularTradePatterns ?? 0;
  const priceVolatility = metrics.priceVolatility ?? 0;

  // Enrich metrics with grouped sub-objects for backward-compatibility & representation
  if (!metrics.activityOverview) {
    metrics.activityOverview = {
      uniqueBuyers,
      uniqueSellers,
      totalTransfers: uniqueBuyers > 0 || uniqueSellers > 0 ? undefined : 0,
      totalSales: uniqueBuyers > 0 || uniqueSellers > 0 ? undefined : 0,
      priceVolatility,
    };
  }
  // Ensure timeRange is populated
  metrics.activityOverview.timeRange = timeWindow
    ? `Past ${timeWindow}`
    : 'All available history (up to 100 sales)';

  if (!metrics.patterns) {
    metrics.patterns = {
      selfTradeCount,
      circularTradePatterns,
      suspectWalletCount: undefined,
    };
  }

  const totalTransfers = metrics.activityOverview.totalTransfers;

  // Determine dataCompleteness and inconclusive state
  let dataCompleteness: DataCompleteness = 'complete';
  if (status === 'partial') {
    if (totalTransfers !== undefined && totalTransfers >= 3) {
      dataCompleteness = 'partial';
    } else {
      dataCompleteness = 'insufficient';
    }
  } else if (totalTransfers !== undefined && totalTransfers < 3) {
    dataCompleteness = 'insufficient';
  }

  const isInconclusive = dataCompleteness === 'insufficient';

  let score = 0;
  let flags: string[] = [];
  let washTradeRisk: WashTradeRisk = 'low';

  if (isInconclusive) {
    score = 0;
    flags = [];
    washTradeRisk = 'inconclusive';
  } else {
    const scoredResult = computeScore(metrics);
    score = scoredResult.score;
    flags = scoredResult.flags;
    washTradeRisk = scoreToRisk(score);
  }

  // Compute confidence level
  const transfersCountForConfidence = totalTransfers ?? (uniqueBuyers + uniqueSellers);
  let confidence: ConfidenceLevel = 'medium';
  if (isInconclusive) {
    confidence = 'low';
  } else if (transfersCountForConfidence >= 20 && (score >= 61 || score === 0)) {
    confidence = 'high';
  } else if (transfersCountForConfidence < 5 || status === 'partial') {
    confidence = 'low';
  }

  // Build summary object
  const summary: Summary = {
    headline: buildHeadline(washTradeRisk, target),
    washTradeRisk,
    score,
    confidence,
    dataCompleteness,
  };

  // Build findings
  const findings: Finding[] = [];
  if (isInconclusive) {
    if (status === 'partial') {
      findings.push({
        category: 'data',
        severity: 'high',
        title: 'Provider integration failure',
        evidence: `Failed to fetch wash-trade data due to a connected NFT API or network provider issue for ${target}.`,
        recommendation: 'Treat this collection as unvalidated. Re-run the scan once the data provider has recovered.',
      });
    } else {
      findings.push({
        category: 'data',
        severity: 'high',
        title: 'Insufficient history to assess wash-trade risk',
        evidence: `Only ${totalTransfers ?? 0} sales transaction(s) detected in the scan window for ${target}, which is fewer than the minimum of 3 required for a reliable wash-trade analysis.`,
        recommendation: 'Treat this collection as unvalidated. Wait for additional organic sales from distinct wallets, then re-scan.',
      });
    }
  } else {
    if (selfTradeCount >= 3) {
      findings.push({
        category: 'self-transfers',
        severity: 'high',
        title: 'High self-trade activity detected',
        evidence: `Self-trade count is ${selfTradeCount} across the scan window, indicating wallets buying from themselves.`,
        recommendation: 'Treat these trades as artificial volume and avoid using them for price discovery.',
      });
    } else if (selfTradeCount >= 1) {
      findings.push({
        category: 'self-transfers',
        severity: 'medium',
        title: 'Self-trade activity detected',
        evidence: `Self-trade count is ${selfTradeCount} in the scan window, indicating wallets trading with themselves.`,
        recommendation: 'Exercise caution; self-trades inflate volume. Review wallet addresses on-chain.',
      });
    }

    if (circularTradePatterns >= 3) {
      findings.push({
        category: 'circular-trading',
        severity: 'high',
        title: 'Dense circular trading patterns detected',
        evidence: `${circularTradePatterns} circular/looping trade patterns detected where the same pairs of wallets trade the same asset back-and-forth.`,
        recommendation: 'Highly indicative of organized wash-trading. Disregard reported volume and floor price.',
      });
    } else if (circularTradePatterns >= 1) {
      findings.push({
        category: 'circular-trading',
        severity: 'medium',
        title: 'Circular trade patterns detected',
        evidence: `${circularTradePatterns} pair(s) of wallets are trading back-and-forth repeatedly.`,
        recommendation: 'Monitor transaction paths; repeated back-and-forth trades often indicate artificial volume generation.',
      });
    }

    const totalParticipants = uniqueBuyers + uniqueSellers;
    if (totalParticipants <= 3 && totalParticipants > 0) {
      findings.push({
        category: 'participation',
        severity: 'medium',
        title: 'Low participant diversity',
        evidence: `Only ${uniqueBuyers} buyer(s) and ${uniqueSellers} seller(s) participated in the scan window, showing extremely concentrated activity.`,
        recommendation: 'A narrow base of participants makes price manipulation easier. Look for broader distribution before trading.',
      });
    }

    if (priceVolatility > 1.0 && totalParticipants <= 10 && totalParticipants > 0) {
      findings.push({
        category: 'price-anomalies',
        severity: 'medium',
        title: 'Abnormal price volatility with concentrated trading',
        evidence: `Price volatility (coefficient of variation) is ${priceVolatility} among only ${totalParticipants} participants.`,
        recommendation: 'Extreme price fluctuations among a small group of wallets suggests artificial price painting. Do not trust these prices.',
      });
    }

    if (findings.length === 0) {
      findings.push({
        category: 'wash-trade-patterns',
        severity: 'low',
        title: 'No strong wash-trade patterns detected',
        evidence: 'No significant self-trades, loops, or price anomalies in the scanned window.',
        recommendation: 'Continue monitoring but normal trading behavior is observed.',
      });
    }
  }

  // Build recommendations
  const recommendations: Recommendations = {
    trading: [],
    monitoring: [],
  };

  if (washTradeRisk === 'critical' || washTradeRisk === 'high') {
    recommendations.trading.push(
      "Avoid making valuation decisions based solely on this collection's reported volume or floor.",
      'Treat new entries as speculative; size positions conservatively.'
    );
    recommendations.monitoring.push(
      'Monitor the suspect wallet cluster for continued looping trade patterns.',
      'Re-scan after several days of new organic buyers.'
    );
  } else if (washTradeRisk === 'medium') {
    recommendations.trading.push(
      'Use caution when interpreting volume; consider external sources of price discovery.'
    );
    recommendations.monitoring.push(
      'Track new distinct buyers and changes in loop intensity over time.'
    );
  } else if (washTradeRisk === 'low') {
    recommendations.trading.push(
      'Standard trading behavior; no strong wash-trade patterns in the scanned window.'
    );
    recommendations.monitoring.push(
      'Continue routine monitoring; re-scan on major volume spikes.'
    );
  } else if (washTradeRisk === 'inconclusive') {
    recommendations.trading.push(
      'Treat this collection as unvalidated; avoid large capital deployment until more history is available.'
    );
    recommendations.monitoring.push(
      'Wait for additional organic sales from distinct wallets, then re-scan.'
    );
  }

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
    findings,
    recommendations,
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
  if (score >= 85) return 'critical';
  if (score >= 61) return 'high';
  if (score >= 31) return 'medium';
  return 'low';
}

function buildHeadline(risk: WashTradeRisk, target: string): string {
  switch (risk) {
    case 'critical':
      return `Critical wash-trade risk for ${target}: highly concentrated, repetitive circular transfers and self-trades detected.`;
    case 'high':
      return `High wash-trade risk for ${target}: dense looping sales among a small wallet cluster.`;
    case 'medium':
      return `Moderate wash-trade risk for ${target}: some suspicious wallet interactions or low participant diversity.`;
    case 'low':
      return `Normal trading activity for ${target} with no strong wash-trade patterns detected.`;
    case 'inconclusive':
    default:
      return `Inconclusive: sparse sales history and/or provider failures; not enough data to assess wash-trade risk for ${target}.`;
  }
}
