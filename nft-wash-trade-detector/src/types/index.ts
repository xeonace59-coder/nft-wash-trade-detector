export type TimeWindow = "24h" | "7d" | "30d";

export type WashTradeRisk = "low" | "medium" | "high";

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

export interface WashScanResponse {
  status: ScanStatus;
  target: string;
  chain: string;
  washTradeRisk: WashTradeRisk;
  score: number;
  flags: string[];
  summary: string;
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
