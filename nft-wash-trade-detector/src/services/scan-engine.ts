import {
  WashScanRequest,
  WashScanResponse,
  WashScanMetrics,
  WashTradeRisk,
  ScanStatus,
  WashScanSummary,
  Finding,
  Recommendations,
  Assessment,
  RiskConfidence,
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

const STANDARD_DISCLAIMER =
  'This agent provides analytical information only. It is not financial, investment, legal, or tax advice. A low wash-trade risk score does not mean an asset is risk-free. Do your own research.';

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

  const {
    uniqueBuyers = 0,
    uniqueSellers = 0,
  } = metrics;

  const totalParticipants = uniqueBuyers + uniqueSellers;
  const isSparseHistory = status === 'success' && totalParticipants < 3;
  const isInconclusive = status === 'partial' || isSparseHistory;

  let washTradeRisk: WashTradeRisk;
  let score = 0;
  let flags: string[] = [];

  if (isInconclusive) {
    washTradeRisk = 'inconclusive';
    if (status === 'success') {
      const computed = computeScore(metrics);
      score = computed.score;
      flags = computed.flags;
    }
  } else {
    const computed = computeScore(metrics);
    score = computed.score;
    flags = computed.flags;
    washTradeRisk = scoreToRisk(score);
  }

  const summary = buildSummary(score, washTradeRisk, flags, status, totalParticipants);
  const findings = buildFindings(metrics, flags, status, totalParticipants);
  const recommendations = buildRecommendations(washTradeRisk);
  const assessment = buildAssessment(washTradeRisk, score, flags, status, totalParticipants);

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
    disclaimer: STANDARD_DISCLAIMER,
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
  if (score >= 80) return 'critical';
  if (score >= 61) return 'high';
  if (score >= 31) return 'medium';
  return 'low';
}

function buildSummary(
  score: number,
  risk: WashTradeRisk,
  flags: string[],
  status: ScanStatus,
  totalParticipants: number
): WashScanSummary {
  const confidence: RiskConfidence = risk === 'inconclusive' ? 'low' : risk === 'high' || risk === 'critical' || score === 0 ? 'high' : 'medium';
  const dataCompleteness: DataCompleteness = (status === 'partial' || totalParticipants < 3) ? 'partial' : 'full';

  let headline: string;
  let text: string;
  if (risk === 'inconclusive') {
    headline = 'Inconclusive Wash Scan';
    if (status === 'partial') {
      text = 'Wash-trade scan is inconclusive due to data provider failure.';
    } else {
      text = 'Wash-trade scan is inconclusive due to insufficient trade history (less than 3 participants).';
    }
  } else if (flags.length === 0) {
    headline = `Low Risk Assessment (Score ${score}/100)`;
    text = `Wash-trade risk is ${risk} (score ${score}/100). No significant wash-trading indicators detected.`;
  } else {
    headline = `${risk.toUpperCase()} Risk Assessment (Score ${score}/100)`;
    const reasons = flags.join(', ').toLowerCase();
    text = `Wash-trade risk is ${risk} (score ${score}/100). Primary indicators: ${reasons}.`;
  }

  return {
    washTradeRisk: risk,
    confidence,
    dataCompleteness,
    headline,
    text,
  };
}

function buildFindings(
  metrics: WashScanMetrics,
  _flags: string[],
  status: ScanStatus,
  totalParticipants: number
): Finding[] {
  const findings: Finding[] = [];

  if (status === 'partial') {
    findings.push({
      category: 'data_quality',
      severity: 'medium',
      title: 'Inconclusive Data Source',
      evidence: 'Failed to fetch complete trade metrics from underlying NFT API.',
      recommendation: 'Retry the scan later or verify provider API health before drawing conclusions.',
    });
  } else if (totalParticipants < 3) {
    findings.push({
      category: 'data_quality',
      severity: 'low',
      title: 'Insufficient Trade History',
      evidence: `Total unique participants (${totalParticipants}) is less than required minimum (3).`,
      recommendation: 'Monitor for further marketplace transactions to establish a representative trade profile.',
    });
  }

  const {
    selfTradeCount = 0,
    circularTradePatterns = 0,
    priceVolatility = 0,
  } = metrics;

  if (selfTradeCount >= 3) {
    findings.push({
      category: 'self_trading',
      severity: 'high',
      title: 'High Self-Trade Activity',
      evidence: `${selfTradeCount} self-trades detected where buyer and seller wallets match.`,
      recommendation: 'Exercise caution as self-trading artificially inflates volume.',
    });
  } else if (selfTradeCount >= 1) {
    findings.push({
      category: 'self_trading',
      severity: 'medium',
      title: 'Self-Trade Detected',
      evidence: `${selfTradeCount} self-trade detected.`,
      recommendation: 'Verify trade legitimacy across independent analytics sources.',
    });
  }

  if (circularTradePatterns >= 3) {
    findings.push({
      category: 'circular_trading',
      severity: 'high',
      title: 'Circular Trading Pattern',
      evidence: `${circularTradePatterns} repeated transactions between a restricted set of wallet pairs.`,
      recommendation: 'Investigate potential wallet clusters involved in volume recycled trading.',
    });
  } else if (circularTradePatterns >= 1) {
    findings.push({
      category: 'circular_trading',
      severity: 'medium',
      title: 'Repeated Pair Trading',
      evidence: `${circularTradePatterns} trade back-and-forth pattern observed between wallet pairs.`,
      recommendation: 'Examine seller history to ensure organic market demand.',
    });
  }

  if (totalParticipants > 0 && totalParticipants <= 3 && status === 'success') {
    findings.push({
      category: 'participant_diversity',
      severity: 'medium',
      title: 'Low Participant Diversity',
      evidence: `Only ${totalParticipants} unique buyer/seller wallets engaged in trading.`,
      recommendation: 'Ensure trading volume is not concentrated among insider accounts.',
    });
  }

  if (priceVolatility > 1.0 && totalParticipants <= 10) {
    findings.push({
      category: 'price_volatility',
      severity: 'medium',
      title: 'Abnormal Price Volatility',
      evidence: `Price volatility score is ${priceVolatility} with low participant count (${totalParticipants}).`,
      recommendation: 'Cross-reference sale prices with broader market floor prices.',
    });
  }

  return findings;
}

function buildRecommendations(risk: WashTradeRisk): Recommendations {
  if (risk === 'inconclusive') {
    return {
      trading: [
        'Do not rely on this scan for low-risk confirmation.',
        'Avoid placing high-value bids until sufficient trading history exists.',
      ],
      monitoring: [
        'Re-evaluate scan after additional on-chain transfers occur.',
        'Check secondary indexers for supplementary trading history.',
      ],
    };
  }
  if (risk === 'high' || risk === 'critical') {
    return {
      trading: [
        'Avoid placing high-value trades solely based on current reported volume.',
        'Verify counterparty wallet history before proceeding with private deals.',
      ],
      monitoring: [
        'Perform detailed wallet graph analysis to verify insider transactions.',
        'Monitor token transfer events for new cluster patterns.',
      ],
    };
  }
  if (risk === 'medium') {
    return {
      trading: [
        'Exercise heightened caution when bidding near floor prices.',
      ],
      monitoring: [
        'Monitor future transfers for recurring address pairs.',
        'Cross-check floor prices and historical volume on major market indexers.',
      ],
    };
  }
  return {
    trading: [
      'Standard trading precautions apply.',
    ],
    monitoring: [
      'No immediate wash-trading concerns identified.',
      'Continue standard due diligence before transacting.',
    ],
  };
}

function buildAssessment(
  risk: WashTradeRisk,
  score: number,
  flags: string[],
  status: ScanStatus,
  totalParticipants: number
): Assessment {
  let narrative: string;
  if (risk === 'inconclusive') {
    if (status === 'partial') {
      narrative = 'Assessment is inconclusive because underlying data provider calls failed.';
    } else {
      narrative = `Assessment is inconclusive because trade activity (${totalParticipants} participants) is too sparse to evaluate wash-trading reliably.`;
    }
  } else if (risk === 'critical' || risk === 'high') {
    narrative = `Assessment indicates an elevated likelihood of wash trading (score ${score}/100) driven by key indicators.`;
  } else if (risk === 'medium') {
    narrative = `Assessment indicates moderate wash-trading signals (score ${score}/100). Exercise heightened vigilance.`;
  } else {
    narrative = `Assessment indicates clean/organic trading activity (score ${score}/100) with no suspicious wash-trade indicators found.`;
  }

  return {
    narrative,
    keyDrivers: flags,
  };
}
