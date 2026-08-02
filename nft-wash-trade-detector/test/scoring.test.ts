jest.mock('../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));

// Mock the data provider so assessWashRisk receives predefined metrics and
// never touches the real NFT API.
jest.mock('../src/services/data-provider');

import { WashDataProvider } from '../src/services/data-provider';
import { assessWashRisk } from '../src/services/scan-engine';
import { getScanCounters } from '../src/utils/metrics';
import { WashScanMetrics } from '../src/types/index';

const MockedWashDataProvider = WashDataProvider as jest.MockedClass<typeof WashDataProvider>;

function mockMetrics(metrics: WashScanMetrics) {
  (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockResolvedValue(metrics);
}

describe('assessWashRisk scoring', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('classifies a healthy collection as low risk with a low score', async () => {
    mockMetrics({
      uniqueBuyers: 40,
      uniqueSellers: 38,
      selfTradeCount: 0,
      circularTradePatterns: 0,
      priceVolatility: 0.3,
    });

    const result = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0xHealthy',
    });

    expect(result.status).toBe('success');
    expect(result.washTradeRisk).toBe('low');
    expect(result.score).toBe(0);
    expect(result.flags).toEqual([]);
    expect(result.summary).toContain('low');
  });

  it('classifies a moderately active collection as medium risk', async () => {
    mockMetrics({
      uniqueBuyers: 5,
      uniqueSellers: 4,
      selfTradeCount: 1,
      circularTradePatterns: 1,
      priceVolatility: 0.8,
    });

    const result = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0xMedium',
    });

    expect(result.status).toBe('success');
    expect(result.washTradeRisk).toBe('medium');
    expect(result.score).toBeGreaterThanOrEqual(31);
    expect(result.score).toBeLessThanOrEqual(60);
    expect(result.flags.length).toBeGreaterThan(0);
    expect(result.flags).toContain('Self-trade activity detected (same wallet buying and selling)');
  });

  it('classifies a wash-heavy collection as high risk with all flags', async () => {
    mockMetrics({
      uniqueBuyers: 1,
      uniqueSellers: 1,
      selfTradeCount: 8,
      circularTradePatterns: 5,
      priceVolatility: 2.5,
    });

    const result = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0xWashy',
    });

    expect(result.status).toBe('success');
    expect(result.washTradeRisk).toBe('high');
    expect(result.score).toBeGreaterThanOrEqual(61);
    expect(result.score).toBeLessThanOrEqual(100);
    expect(result.flags).toEqual(
      expect.arrayContaining([
        'High self-trade activity (same wallet buying and selling)',
        'Circular trading between a small group of wallets',
        'Low number of unique participants',
        'Abnormal price volatility with few participants',
      ])
    );
  });

  it('keeps the score capped at 100 even with extreme metrics', async () => {
    mockMetrics({
      uniqueBuyers: 1,
      uniqueSellers: 1,
      selfTradeCount: 100,
      circularTradePatterns: 100,
      priceVolatility: 10,
    });

    const result = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0xExtreme',
    });

    expect(result.score).toBe(100);
    expect(result.washTradeRisk).toBe('high');
  });

  it('includes heuristic limitations in the response', async () => {
    mockMetrics({
      uniqueBuyers: 20,
      uniqueSellers: 20,
      selfTradeCount: 0,
      circularTradePatterns: 0,
      priceVolatility: 0.2,
    });

    const result = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0xLimits',
    });

    expect(result.limitations).toEqual(
      expect.arrayContaining([
        expect.stringContaining('heuristic'),
        expect.stringContaining('evade'),
      ])
    );
  });
});

describe('scan counters', () => {
  // getScanCounters() returns a live mutable object, so snapshot values.
  function snapshotCounters() {
    const c = getScanCounters();
    return {
      totalScans: c.totalScans,
      scansByRiskLevel: { ...c.scansByRiskLevel },
      failedScans: { ...c.failedScans },
    };
  }

  it('increments totalScans and risk-level counters for completed scans', async () => {
    const before = snapshotCounters();

    mockMetrics({
      uniqueBuyers: 40,
      uniqueSellers: 38,
      selfTradeCount: 0,
      circularTradePatterns: 0,
      priceVolatility: 0.3,
    });
    await assessWashRisk({ chain: 'ethereum', contractAddress: '0xCountA' });

    mockMetrics({
      uniqueBuyers: 5,
      uniqueSellers: 4,
      selfTradeCount: 1,
      circularTradePatterns: 1,
      priceVolatility: 0.8,
    });
    await assessWashRisk({ chain: 'ethereum', contractAddress: '0xCountB' });

    const after = snapshotCounters();
    expect(after.totalScans - before.totalScans).toBe(2);
    expect(after.scansByRiskLevel.low - before.scansByRiskLevel.low).toBe(1);
    expect(after.scansByRiskLevel.medium - before.scansByRiskLevel.medium).toBe(1);
    expect(after.failedScans.validation - before.failedScans.validation).toBe(0);
    expect(after.failedScans.payment - before.failedScans.payment).toBe(0);
  });

  it('records a provider failure when the data provider errors', async () => {
    const before = snapshotCounters();

    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockRejectedValue(
      new Error('provider down')
    );
    await assessWashRisk({ chain: 'ethereum', contractAddress: '0xCountC' });

    const after = snapshotCounters();
    expect(after.failedScans.provider - before.failedScans.provider).toBe(1);
    expect(after.totalScans - before.totalScans).toBe(1);
  });
});
