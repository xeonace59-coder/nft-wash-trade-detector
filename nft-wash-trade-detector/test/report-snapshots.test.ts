jest.mock('../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));

jest.mock('../src/services/data-provider');

import { WashDataProvider } from '../src/services/data-provider';
import { assessWashRisk } from '../src/services/scan-engine';

const MockedWashDataProvider = WashDataProvider as jest.MockedClass<typeof WashDataProvider>;

describe('WashScanResponse Jest Snapshot Tests', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('matches snapshot for low risk scenario', async () => {
    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockResolvedValue({
      uniqueBuyers: 30,
      uniqueSellers: 25,
      selfTradeCount: 0,
      circularTradePatterns: 0,
      priceVolatility: 0.1,
    });

    const response = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0x0000000000000000000000000000000000000001',
      timeWindow: '7d',
    });

    expect(response).toMatchSnapshot();
  });

  it('matches snapshot for high risk scenario', async () => {
    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockResolvedValue({
      uniqueBuyers: 3,
      uniqueSellers: 2,
      selfTradeCount: 5,
      circularTradePatterns: 4,
      priceVolatility: 2.1,
    });

    const response = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0x0000000000000000000000000000000000000002',
      timeWindow: '7d',
    });

    expect(response).toMatchSnapshot();
  });

  it('matches snapshot for critical risk scenario', async () => {
    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockResolvedValue({
      uniqueBuyers: 2,
      uniqueSellers: 2,
      selfTradeCount: 10,
      circularTradePatterns: 10,
      priceVolatility: 5.0,
    });

    const response = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0x0000000000000000000000000000000000000003',
      timeWindow: '30d',
    });

    expect(response).toMatchSnapshot();
  });

  it('matches snapshot for inconclusive scenario due to sparse history', async () => {
    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockResolvedValue({
      uniqueBuyers: 1,
      uniqueSellers: 1,
      selfTradeCount: 0,
      circularTradePatterns: 0,
      priceVolatility: 0.0,
    });

    const response = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0x0000000000000000000000000000000000000004',
      timeWindow: '24h',
    });

    expect(response).toMatchSnapshot();
  });

  it('matches snapshot for inconclusive scenario due to provider failure', async () => {
    (MockedWashDataProvider.prototype.getWashTradeMetrics as jest.Mock).mockRejectedValue(
      new Error('NFT API connection error')
    );

    const response = await assessWashRisk({
      chain: 'ethereum',
      contractAddress: '0x0000000000000000000000000000000000000005',
    });

    expect(response).toMatchSnapshot();
  });
});
