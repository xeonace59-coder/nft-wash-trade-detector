export type TimeWindow = "24h" | "7d" | "30d";

export type WashTradeRisk = "low" | "medium" | "high" | "critical" | "inconclusive";

export type RiskConfidence = "low" | "medium" | "high";

export type DataCompleteness = "full" | "partial";

export type ScanStatus = "success" | "partial" | "error";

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
}

export interface WashScanSummary {
  washTradeRisk: WashTradeRisk;
  confidence: RiskConfidence;
  dataCompleteness: DataCompleteness;
  text: string;
  headline?: string;
}

export interface Finding {
  category: string;
  severity: "low" | "medium" | "high" | "critical" | "info";
  title: string;
  evidence: string;
  recommendation: string;
}

export interface Recommendations {
  trading: string[];
  monitoring: string[];
}

export interface Assessment {
  narrative: string;
  keyDrivers: string[];
}

export interface WashScanResponse {
  status: ScanStatus;
  target: string;
  chain: string;
  washTradeRisk: WashTradeRisk;
  score: number;
  flags: string[];
  summary: WashScanSummary;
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
