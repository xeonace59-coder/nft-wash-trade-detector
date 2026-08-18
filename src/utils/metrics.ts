import { WashTradeRisk } from '../types/index';

export type FailedScanKind = 'validation' | 'provider' | 'payment';

export interface ScanCounters {
  totalScans: number;
  scansByRiskLevel: Record<WashTradeRisk, number>;
  failedScans: Record<FailedScanKind, number>;
}

// In-memory counters. Intentionally simple; exposed only through logs for now.
const counters: ScanCounters = {
  totalScans: 0,
  scansByRiskLevel: { low: 0, medium: 0, high: 0, critical: 0, inconclusive: 0 },
  failedScans: { validation: 0, provider: 0, payment: 0 },
};

export function recordCompletedScan(risk: WashTradeRisk): void {
  counters.totalScans += 1;
  counters.scansByRiskLevel[risk] = (counters.scansByRiskLevel[risk] || 0) + 1;
}

export function recordFailedScan(kind: FailedScanKind): void {
  counters.failedScans[kind] += 1;
}

export function getScanCounters(): Readonly<ScanCounters> {
  return counters;
}
