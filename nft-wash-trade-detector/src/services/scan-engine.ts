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
  Assessment,
  ActivityOverview,
  Patterns,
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

const DISCLAIMER =
  'This assessment is produced automatically for analytical and informational purposes only and does not constitute financial, investment, legal, or tax advice. A low risk score does not guarantee safety. Users should conduct their own independent research (DYOR) and consult qualified professionals before making trading or capital deployment decisions. Scoring relies on heuristic inference from available on-chain sales data provided by third-party APIs and may exclude mints, private transfers, or off-chain trades.';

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

  // Basic fallback metrics
  const uniqueBuyers = metrics.uniqueBuyers ?? 0;
  const uniqueSellers = metrics.uniqueSellers ?? 0;
  const selfTradeCount = metrics.selfTradeCount ?? 0;
  const circularTradePatterns = metrics.circularTradePatterns ?? 0;
  const priceVolatility = metrics.priceVolatility ?? 0;

  // Enrich patterns
  const patterns: Patterns = metrics.patterns ?? {
    selfTradeCount,
    selfTradePercentage: (uniqueBuyers + uniqueSellers) > 0 && selfTradeCount > 0
      ? Math.round((selfTradeCount / (selfTradeCount + uniqueBuyers + uniqueSellers)) * 1000) / 10
      : 0,
    circularTradePatterns,
    suspectWalletCount: 0,
  };

  // Enrich activityOverview
  const analysisWindowStr = timeWindow
    ? `Past ${timeWindow}`
    : 'All available history (up to 100 sales)';

  const existingOverview = metrics.activityOverview;
  const totalTransfers = existingOverview?.totalTransfers ?? (uniqueBuyers > 0 || uniqueSellers > 0 ? (uniqueBuyers + uniqueSellers) : 0);
  const observedSaleCount = existingOverview?.observedSaleCount ?? totalTransfers;

  // Determine dataCompleteness and inconclusive state
  let dataCompleteness: DataCompleteness = 'complete';
  let dataSourceStatus = 'ok';
  let availableData: string[] = ['Alchemy getNFTSales on-chain transfer events'];
  let missingData: string[] | undefined = undefined;

  if (status === 'partial') {
    dataSourceStatus = 'provider_error';
    availableData = [];
    missingData = ['Full on-chain sales history from connected API'];
    if (totalTransfers >= 3) {
      dataCompleteness = 'partial';
    } else {
      dataCompleteness = 'insufficient';
    }
  } else if (totalTransfers < 3) {
    dataSourceStatus = 'insufficient_history';
    availableData = [`Partial sale events (${totalTransfers} found)`];
    missingData = ['Sufficient transaction volume for heuristic evaluation (>= 3 required)'];
    dataCompleteness = 'insufficient';
  }

  const activityOverview: ActivityOverview = {
    analysisWindow: analysisWindowStr,
    observedSaleCount,
    totalTransfers,
    uniqueBuyers,
    uniqueSellers,
    dataSourceStatus,
    priceVolatility,
    availableData,
    ...(missingData ? { missingData } : {}),
  };

  metrics.activityOverview = activityOverview;
  metrics.patterns = patterns;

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
  let confidence: ConfidenceLevel = 'medium';
  if (isInconclusive) {
    confidence = 'low';
  } else if (totalTransfers >= 20 && (score >= 61 || score === 0)) {
    confidence = 'high';
  } else if (totalTransfers < 5 || status === 'partial') {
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

  // Build findings with professional evidence-led language
  const findings: Finding[] = [];
  if (isInconclusive) {
    if (status === 'partial') {
      findings.push({
        category: 'data',
        severity: 'high',
        title: 'Provider Integration Failure',
        evidence: `Failed to fetch wash-trade data due to an external API error for ${target}. No low-risk conclusion can be drawn.`,
        recommendation: 'Treat this collection as unvalidated. Re-scan once the data provider recovers.',
      });
    } else {
      findings.push({
        category: 'data',
        severity: 'high',
        title: 'Insufficient Sales History',
        evidence: `Only ${totalTransfers} sale transaction(s) were observed in the scan window for ${target}, which is below the minimum required (3) for heuristic evaluation. No low-risk conclusion can be drawn.`,
        recommendation: 'Treat this collection as unvalidated. Wait for additional organic sales from distinct wallets before assessing risk.',
      });
    }
  } else {
    if (selfTradeCount >= 3) {
      findings.push({
        category: 'self-transfers',
        severity: 'high',
        title: 'High Self-Trade Activity Detected',
        evidence: `Observed ${selfTradeCount} self-trades where buyer and seller are identical across the scan window, indicating potential volume inflation.`,
        recommendation: 'Treat these trades as artificial volume and avoid relying on them for floor price or valuation analysis.',
      });
    } else if (selfTradeCount >= 1) {
      findings.push({
        category: 'self-transfers',
        severity: 'medium',
        title: 'Self-Trade Activity Detected',
        evidence: `Observed ${selfTradeCount} self-trade transaction(s) in the scan window, suggesting potential self-dealing.`,
        recommendation: 'Exercise caution as self-trades inflate volume. Review participating wallet activity on-chain.',
      });
    }

    if (circularTradePatterns >= 3) {
      findings.push({
        category: 'circular-trading',
        severity: 'high',
        title: 'Dense Circular Trading Patterns Detected',
        evidence: `Identified ${circularTradePatterns} circular trading loops where small wallet clusters repeatedly pass tokens back and forth.`,
        recommendation: 'Strong indication of coordinated wash-trading. Disregard reported volume figures.',
      });
    } else if (circularTradePatterns >= 1) {
      findings.push({
        category: 'circular-trading',
        severity: 'medium',
        title: 'Circular Trading Patterns Detected',
        evidence: `Identified ${circularTradePatterns} pair(s) of wallets engaging in repeated back-and-forth transfers.`,
        recommendation: 'Monitor transaction paths; repeated reciprocal trades suggest artificial activity.',
      });
    }

    const totalParticipants = uniqueBuyers + uniqueSellers;
    if (totalParticipants <= 3 && totalParticipants > 0) {
      findings.push({
        category: 'participation',
        severity: 'medium',
        title: 'Low Participant Diversity',
        evidence: `Activity is restricted to only ${uniqueBuyers} unique buyer(s) and ${uniqueSellers} unique seller(s), indicating highly concentrated participation.`,
        recommendation: 'Concentrated wallet participation increases manipulation risk. Seek broader distribution before entering positions.',
      });
    }

    if (priceVolatility > 1.0 && totalParticipants <= 10 && totalParticipants > 0) {
      findings.push({
        category: 'price-anomalies',
        severity: 'medium',
        title: 'Abnormal Price Volatility among Concentrated Wallets',
        evidence: `Price volatility (coefficient of variation: ${priceVolatility}) is elevated among a small pool of ${totalParticipants} participants.`,
        recommendation: 'Elevated price variance among few participants suggests possible price painting. Verify trade execution prices on-chain.',
      });
    }

    if (findings.length === 0) {
      findings.push({
        category: 'wash-trade-patterns',
        severity: 'low',
        title: 'No Strong Wash-Trade Patterns Detected',
        evidence: 'No significant self-trades, circular transfers, or abnormal price volatility were observed in the scanned window.',
        recommendation: 'Continue routine monitoring; current activity appears consistent with standard trading.',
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

  // Build assessment object
  let overallConclusion = `Scoring indicates ${washTradeRisk} wash-trade risk for ${target} with a score of ${score}/100.`;
  let confidenceRationale = `Confidence is ${confidence} based on ${totalTransfers} sales observed across ${uniqueBuyers} buyers and ${uniqueSellers} sellers in the scan window.`;
  let primaryRiskDrivers = flags.length > 0 ? flags : ['No primary risk drivers detected'];
  let recommendedNextStep = recommendations.trading[0] ?? recommendations.monitoring[0];

  if (isInconclusive) {
    overallConclusion = `Analysis is inconclusive for ${target}. No low-risk conclusion can be drawn due to ${
      status === 'partial'
        ? 'provider data retrieval failure'
        : 'insufficient transaction history (< 3 sales)'
    }.`;
    confidenceRationale =
      'Confidence is low because insufficient on-chain data was retrieved to evaluate wash-trade heuristics accurately.';
    primaryRiskDrivers = [status === 'partial' ? 'Data Provider Failure' : 'Sparse Sales History'];
    recommendedNextStep =
      'Do not assume this collection is low risk or safe. Monitor for organic sales volume and re-scan once more trade history becomes available.';
  }

  const assessment: Assessment = {
    overallConclusion,
    confidenceRationale,
    primaryRiskDrivers,
    recommendedNextStep,
  };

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
    assessment,
    disclaimer: DISCLAIMER,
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
