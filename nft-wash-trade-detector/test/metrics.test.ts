jest.mock('../src/utils/logger', () => ({
  info: jest.fn(),
  error: jest.fn(),
  warn: jest.fn(),
}));

jest.mock('../src/config/env', () => ({
  getEnv: jest.fn(),
}));

import { getEnv } from '../src/config/env';
import {
  computeMetrics,
  WashDataProvider,
  NftTransfer,
} from '../src/services/data-provider';

const mockedGetEnv = getEnv as jest.Mock;

function mockEnv(overrides: Record<string, unknown> = {}) {
  mockedGetEnv.mockReturnValue({
    NODE_ENV: 'test',
    PORT: 3001,
    LOG_LEVEL: 'info',
    X402_PAYMENT_URL: 'https://test-pay.example.com',
    X402_AMOUNT: 100,
    X402_ASSET: 'testcoin',
    X402_NETWORK: 'sepolia',
    NFT_API_KEY: 'test-key',
    NFT_API_BASE_URL: '',
    ALCHEMY_API_KEY: '',
    ...overrides,
  });
}

describe('computeMetrics', () => {
  it('computes unique buyers/sellers from distinct addresses', () => {
    const transfers: NftTransfer[] = [
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x1', timestamp: 1, price: 1.0 },
      { fromAddress: '0xbbb', toAddress: '0xccc', txHash: '0x2', timestamp: 2, price: 1.1 },
      { fromAddress: '0xccc', toAddress: '0xddd', txHash: '0x3', timestamp: 3, price: 0.9 },
    ];

    const metrics = computeMetrics(transfers);

    expect(metrics.uniqueBuyers).toBe(3);
    expect(metrics.uniqueSellers).toBe(3);
    expect(metrics.selfTradeCount).toBe(0);
    expect(metrics.circularTradePatterns).toBe(0);
    expect(metrics.priceVolatility).toBeCloseTo(0.08, 2);
  });

  it('counts self-trades where buyer and seller are the same address', () => {
    const transfers: NftTransfer[] = [
      { fromAddress: '0xaaa', toAddress: '0xaaa', txHash: '0x1', timestamp: 1, price: 1.0 },
      { fromAddress: '0xbbb', toAddress: '0xbbb', txHash: '0x2', timestamp: 2, price: 2.0 },
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x3', timestamp: 3, price: 1.5 },
    ];

    const metrics = computeMetrics(transfers);

    expect(metrics.selfTradeCount).toBe(2);
    expect(metrics.uniqueBuyers).toBe(2);
    expect(metrics.uniqueSellers).toBe(2);
  });

  it('detects circular trade patterns when same pair trades repeatedly', () => {
    const transfers: NftTransfer[] = [
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x1', timestamp: 1, price: 1.0 },
      { fromAddress: '0xbbb', toAddress: '0xaaa', txHash: '0x2', timestamp: 2, price: 1.0 },
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x3', timestamp: 3, price: 1.0 },
      { fromAddress: '0xccc', toAddress: '0xddd', txHash: '0x4', timestamp: 4, price: 1.0 },
    ];

    const metrics = computeMetrics(transfers);

    expect(metrics.circularTradePatterns).toBe(1);
    expect(metrics.priceVolatility).toBe(0);
  });

  it('reports low wash signals with many unique participants', () => {
    const transfers: NftTransfer[] = Array.from({ length: 12 }, (_, i) => ({
      fromAddress: `0x${i.toString(16).padStart(3, '0')}`,
      toAddress: `0x${(i + 50).toString(16).padStart(3, '0')}`,
      txHash: `0x${i}`,
      timestamp: i,
      price: 1.0,
    }));

    const metrics = computeMetrics(transfers);

    expect(metrics.uniqueBuyers).toBe(12);
    expect(metrics.uniqueSellers).toBe(12);
    expect(metrics.selfTradeCount).toBe(0);
    expect(metrics.circularTradePatterns).toBe(0);
  });

  it('computes price volatility as coefficient of variation', () => {
    const transfers: NftTransfer[] = [
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x1', timestamp: 1, price: 1.0 },
      { fromAddress: '0xbbb', toAddress: '0xaaa', txHash: '0x2', timestamp: 2, price: 5.0 },
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x3', timestamp: 3, price: 1.0 },
    ];

    const metrics = computeMetrics(transfers);

    expect(metrics.priceVolatility).toBeCloseTo(0.81, 2);
    expect(metrics.circularTradePatterns).toBe(1);
  });

  it('returns zeros for empty transfer list', () => {
    const metrics = computeMetrics([]);

    expect(metrics.uniqueBuyers).toBe(0);
    expect(metrics.uniqueSellers).toBe(0);
    expect(metrics.selfTradeCount).toBe(0);
    expect(metrics.circularTradePatterns).toBe(0);
    expect(metrics.priceVolatility).toBe(0);
  });

  it('handles transfers without prices', () => {
    const transfers: NftTransfer[] = [
      { fromAddress: '0xaaa', toAddress: '0xbbb', txHash: '0x1', timestamp: 1 },
      { fromAddress: '0xbbb', toAddress: '0xaaa', txHash: '0x2', timestamp: 2 },
    ];

    const metrics = computeMetrics(transfers);

    expect(metrics.uniqueBuyers).toBe(2);
    expect(metrics.uniqueSellers).toBe(2);
    expect(metrics.circularTradePatterns).toBe(1);
    expect(metrics.priceVolatility).toBe(0);
  });
});

describe('WashDataProvider.fetchNftTransfers', () => {
  let fetchMock: jest.Mock;

  function mockAlchemyResponse(nftSales: unknown[], pageKey?: string) {
    return {
      ok: true,
      status: 200,
      statusText: 'OK',
      json: jest.fn().mockResolvedValue({ nftSales, pageKey }),
    };
  }

  beforeEach(() => {
    mockEnv();
    fetchMock = jest.fn();
    (global as any).fetch = fetchMock;
  });

  afterEach(() => {
    delete (global as any).fetch;
  });

  it('maps Alchemy sales to transfers with fromAddress/toAddress/price/timestamp', async () => {
    fetchMock.mockResolvedValue(
      mockAlchemyResponse([
        {
          sellerAddress: '0xAAA',
          buyerAddress: '0xBBB',
          transactionHash: '0x1234',
          blockNumber: '0x10',
          blockTimestamp: '2024-06-01T12:00:00Z',
          sellerFee: { amount: '1500000000000000000', decimals: 18 },
        },
      ])
    );

    const provider = new WashDataProvider();
    const transfers = await provider.fetchNftTransfers({
      chain: 'ethereum',
      contractAddress: '0xContract',
    });

    expect(transfers).toHaveLength(1);
    expect(transfers[0].fromAddress).toBe('0xAAA');
    expect(transfers[0].toAddress).toBe('0xBBB');
    expect(transfers[0].txHash).toBe('0x1234');
    expect(transfers[0].timestamp).toBe(Date.parse('2024-06-01T12:00:00Z'));
    expect(transfers[0].price).toBe(1.5);
  });

  it('returns an empty list when the NFT API returns an HTTP error', async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 500,
      statusText: 'Internal Server Error',
    });

    const provider = new WashDataProvider();
    const transfers = await provider.fetchNftTransfers({
      chain: 'ethereum',
      contractAddress: '0xContract',
    });

    expect(transfers).toEqual([]);
  });

  it('returns an empty list when the network request rejects', async () => {
    fetchMock.mockRejectedValue(new Error('network down'));

    const provider = new WashDataProvider();
    const transfers = await provider.fetchNftTransfers({
      chain: 'ethereum',
      contractAddress: '0xContract',
    });

    expect(transfers).toEqual([]);
  });

  it('returns an empty list when the response has an unexpected shape', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      statusText: 'OK',
      json: jest.fn().mockResolvedValue({ foo: 'bar' }),
    });

    const provider = new WashDataProvider();
    const transfers = await provider.fetchNftTransfers({
      chain: 'ethereum',
      contractAddress: '0xContract',
    });

    expect(transfers).toEqual([]);
  });

  it('returns an empty list when no API key is configured, without calling the network', async () => {
    mockEnv({ NFT_API_KEY: '', ALCHEMY_API_KEY: '' });

    const provider = new WashDataProvider();
    const transfers = await provider.fetchNftTransfers({
      chain: 'ethereum',
      contractAddress: '0xContract',
    });

    expect(transfers).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('computes wash metrics from fetched transfers (integration)', async () => {
    fetchMock.mockResolvedValue(
      mockAlchemyResponse([
        {
          sellerAddress: '0xAAA',
          buyerAddress: '0xBBB',
          transactionHash: '0x1',
          blockNumber: '0x1',
          sellerFee: { amount: '1000000000000000000', decimals: 18 },
        },
        {
          sellerAddress: '0xBBB',
          buyerAddress: '0xAAA',
          transactionHash: '0x2',
          blockNumber: '0x2',
          sellerFee: { amount: '1000000000000000000', decimals: 18 },
        },
      ])
    );

    const provider = new WashDataProvider();
    const metrics = await provider.getWashTradeMetrics('ethereum', '0xContract');

    expect(metrics.uniqueBuyers).toBe(2);
    expect(metrics.uniqueSellers).toBe(2);
    expect(metrics.selfTradeCount).toBe(0);
    expect(metrics.circularTradePatterns).toBe(1);
    expect(metrics.priceVolatility).toBe(0);
  });
});
