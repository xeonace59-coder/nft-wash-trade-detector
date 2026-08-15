export type TimeWindow = "24h" | "7d" | "30d";

export type WashTradeRisk = "low" | "medium" | "high" | "critical" | "inconclusive";

export type ScanStatus = "success" | "partial" | "error";

export type DataCompleteness = "complete" | "partial" | "insufficient";
export type ConfidenceLevel = "high" | "medium" | "low";

export interface Summary {
  headline: string;
  washTradeRisk: WashTradeRisk;
  score: number;
  confidence: ConfidenceLevel;
  dataCompleteness: DataCompleteness;
}

export interface Finding {
  category: string;
  severity: "low" | "medium" | "high" | "critical";
  title: string;
  evidence: string;
  recommendation: string;
}

export interface Recommendations {
  trading: string[];
  monitoring: string[];
}

export interface Assessment {
  overallConclusion: string;
  confidenceRationale: string;
  primaryRiskDrivers: string[];
  recommendedNextStep: string;
}

export interface ActivityOverview {
  analysisWindow: string;
  observedSaleCount: number;
  totalTransfers: number;
  uniqueBuyers: number;
  uniqueSellers: number;
  dataSourceStatus: string;
  priceVolatility: number;
  availableData?: string[];
  missingData?: string[];
}

export interface Patterns {
  selfTradeCount: number;
  selfTradePercentage: number;
  circularTradePatterns: number;
  suspectWalletCount: number;
}

export interface WashScanRequest {
  chain: string;
  contractAddress: string;
  tokenId?: string;
  timeWindow?: TimeWindow;
}

export interface WashScanMetrics {
  uniqueBuyers?: number;
  uniqueSellers?: number;
  selfTradeCount?: number;
  circularTradePatterns?: number;
  priceVolatility?: number;
  activityOverview?: ActivityOverview;
  patterns?: Patterns;
}

export interface WashScanResponse {
  status: ScanStatus;
  target: string;
  chain: string;
  washTradeRisk: WashTradeRisk;
  score: number;
  flags: string[];
  summary: Summary;
  findings: Finding[];
  recommendations: Recommendations;
  assessment: Assessment;
  disclaimer: string;
  limitations: string[];
  metrics: WashScanMetrics;
  x402Payment?: {
    verified: true;
    asset: string;
    amount: string;
  };
}

export interface HealthResponse {
  status: "ok";
  timestamp: number;
}

export interface ErrorResponse {
  error: string;
  code?: string;
  details?: unknown;
}

export interface PaymentContext {
  verified: boolean;
  asset?: string;
  amount?: string;
}
