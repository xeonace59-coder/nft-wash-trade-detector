import { WashScanMetrics, TimeWindow } from '../types/index';
import { getEnv } from '../config/env';
import logger from '../utils/logger';

export interface NftTransfer {
  fromAddress: string;
  toAddress: string;
  txHash: string;
  timestamp: number;
  price?: number;
}

const CHAIN_NETWORKS: Record<string, string> = {
  ethereum: 'eth-mainnet',
  eth: 'eth-mainnet',
  mainnet: 'eth-mainnet',
  sepolia: 'eth-sepolia',
  polygon: 'polygon-mainnet',
  matic: 'polygon-mainnet',
  arbitrum: 'arb-mainnet',
  optimism: 'opt-mainnet',
  base: 'base-mainnet',
};

const WINDOW_BLOCKS: Record<TimeWindow, number> = {
  '24h': 7200,
  '7d': 50400,
  '30d': 216000,
};

interface AlchemySale {
  sellerAddress: string;
  buyerAddress: string;
  transactionHash: string;
  blockNumber: string;
  blockTimestamp?: string;
  sellerFee?: {
    amount: string;
    decimals?: number;
  };
}

interface AlchemySalesResponse {
  nftSales: AlchemySale[];
  pageKey?: string;
}

function parseBlockNumber(value: string): number {
  if (!value) return 0;
  const parsed = value.startsWith('0x') ? parseInt(value, 16) : parseInt(value, 10);
  return Number.isNaN(parsed) ? 0 : parsed;
}

export class WashDataProvider {
  private apiKey: string;
  private baseUrl: string | undefined;

  constructor() {
    const env = getEnv();
    this.apiKey = env.NFT_API_KEY ?? env.ALCHEMY_API_KEY ?? '';
    this.baseUrl = env.NFT_API_BASE_URL;
    logger.info(
      `WashDataProvider initialized (apiKey: ${this.apiKey ? 'set' : 'not set'}, ` +
        `baseUrl: ${this.baseUrl ? 'custom' : 'default'})`
    );
  }

  private getNetworkSlug(chain: string): string {
    return CHAIN_NETWORKS[chain.toLowerCase()] || 'eth-mainnet';
  }

  private getNftBaseUrl(chain: string): string {
    if (this.baseUrl) {
      return this.baseUrl.replace('{network}', this.getNetworkSlug(chain)).replace('{apiKey}', this.apiKey);
    }
    return `https://${this.getNetworkSlug(chain)}.g.alchemy.com/nft/v3/${this.apiKey}`;
  }

  private getRpcUrl(chain: string): string {
    return `https://${this.getNetworkSlug(chain)}.g.alchemy.com/v2/${this.apiKey}`;
  }

  private async getCurrentBlockNumber(chain: string): Promise<number> {
    const url = this.getRpcUrl(chain);
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: 0,
        jsonrpc: '2.0',
        method: 'eth_blockNumber',
        params: [],
      }),
    });
    if (!response.ok) {
      throw new Error(`Alchemy RPC error: ${response.status}`);
    }
    const data = await response.json();
    const result = data?.result;
    if (!result) {
      throw new Error('Alchemy RPC returned no result');
    }
    return parseBlockNumber(result);
  }

  async fetchNftTransfers(params: {
    chain: string;
    contractAddress: string;
    tokenId?: string;
    timeWindow?: TimeWindow;
  }): Promise<NftTransfer[]> {
    const { chain, contractAddress, tokenId, timeWindow } = params;

    if (!this.apiKey) {
      logger.warn('NFT_API_KEY not configured; returning empty transfer list');
      return [];
    }

    const baseUrl = this.getNftBaseUrl(chain);
    const searchParams = new URLSearchParams({
      contractAddress,
      limit: '100',
      order: 'desc',
    });

    if (tokenId) {
      searchParams.set('tokenId', tokenId);
    }

    if (timeWindow) {
      try {
        const currentBlock = await this.getCurrentBlockNumber(chain);
        const fromBlock = Math.max(0, currentBlock - WINDOW_BLOCKS[timeWindow]);
        searchParams.set('fromBlock', fromBlock.toString());
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        logger.warn(`Could not fetch current block for time window filter: ${message}`);
      }
    }

    const allTransfers: NftTransfer[] = [];
    let pageKey: string | undefined;
    const MAX_PAGES = 3;

    for (let page = 0; page < MAX_PAGES; page++) {
      if (pageKey) {
        searchParams.set('pageKey', pageKey);
      }

      const url = `${baseUrl}/getNFTSales?${searchParams.toString()}`;
      logger.info(`Fetching NFT sales from Alchemy (page ${page + 1}): ${url.replace(this.apiKey, '***')}`);

      try {
        const response = await fetch(url);
        if (!response.ok) {
          logger.warn(`Alchemy getNFTSales error: ${response.status} ${response.statusText}; returning empty transfer list`);
          return [];
        }

        const data: AlchemySalesResponse = await response.json();
        if (!Array.isArray(data.nftSales)) {
          logger.warn('Alchemy getNFTSales returned unexpected response shape; returning empty transfer list');
          return [];
        }

        allTransfers.push(...data.nftSales.map((sale) => mapSaleToTransfer(sale)));

        pageKey = data.pageKey;
        if (!pageKey) break;
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Unknown error';
        logger.warn(`NFT transfer fetch failed: ${message}; returning empty transfer list`);
        return [];
      }
    }

    return allTransfers;
  }

  async getWashTradeMetrics(
    chain: string,
    contractAddress: string,
    tokenId?: string,
    timeWindow?: TimeWindow
  ): Promise<WashScanMetrics> {
    const transfers = await this.fetchNftTransfers({
      chain,
      contractAddress,
      tokenId,
      timeWindow,
    });

    return computeMetrics(transfers);
  }
}

function parseTimestamp(sale: AlchemySale): number {
  if (sale.blockTimestamp) {
    const parsed = Date.parse(sale.blockTimestamp);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return parseBlockNumber(sale.blockNumber);
}

function mapSaleToTransfer(sale: AlchemySale): NftTransfer {
  let price: number | undefined;

  if (sale.sellerFee?.amount) {
    const raw = parseFloat(sale.sellerFee.amount);
    const decimals = sale.sellerFee.decimals ?? 18;
    const converted = raw / Math.pow(10, decimals);
    if (converted > 0) {
      price = Math.round(converted * 1e6) / 1e6;
    }
  }

  return {
    fromAddress: sale.sellerAddress,
    toAddress: sale.buyerAddress,
    txHash: sale.transactionHash,
    timestamp: parseTimestamp(sale),
    price,
  };
}

export function computeMetrics(transfers: NftTransfer[]): WashScanMetrics {
  const buyers = new Set<string>();
  const sellers = new Set<string>();
  let selfTradeCount = 0;
  const prices: number[] = [];

  const pairCounts = new Map<string, number>();

  for (const t of transfers) {
    const from = t.fromAddress.toLowerCase();
    const to = t.toAddress.toLowerCase();
    buyers.add(to);
    sellers.add(from);
    if (from === to) {
      selfTradeCount++;
    }
    if (t.price !== undefined && t.price > 0) {
      prices.push(t.price);
    }
    const pair = from < to ? `${from}->${to}` : `${to}->${from}`;
    pairCounts.set(pair, (pairCounts.get(pair) || 0) + 1);
  }
  let circularTradePatterns = 0;
  for (const count of pairCounts.values()) {
    if (count >= 2) {
      circularTradePatterns++;
    }
  }

  let priceVolatility = 0;
  if (prices.length > 1) {
    const mean = prices.reduce((a, b) => a + b, 0) / prices.length;
    if (mean > 0) {
      const variance =
        prices.reduce((sum, p) => sum + (p - mean) ** 2, 0) / prices.length;
      priceVolatility = Math.round((Math.sqrt(variance) / mean) * 100) / 100;
    }
  }

  const suspectWallets = new Set<string>();
  for (const t of transfers) {
    const from = t.fromAddress.toLowerCase();
    const to = t.toAddress.toLowerCase();
    if (from === to) {
      suspectWallets.add(from);
    }
  }
  for (const t of transfers) {
    const from = t.fromAddress.toLowerCase();
    const to = t.toAddress.toLowerCase();
    const pair = from < to ? `${from}->${to}` : `${to}->${from}`;
    if ((pairCounts.get(pair) || 0) >= 2) {
      suspectWallets.add(from);
      suspectWallets.add(to);
    }
  }

  const observedSaleCount = transfers.length;
  const selfTradePercentage = observedSaleCount > 0
    ? Math.round((selfTradeCount / observedSaleCount) * 1000) / 10
    : 0;

  return {
    uniqueBuyers: buyers.size,
    uniqueSellers: sellers.size,
    selfTradeCount,
    circularTradePatterns,
    priceVolatility,
    activityOverview: {
      analysisWindow: 'All available history (up to 100 sales)',
      observedSaleCount,
      totalTransfers: observedSaleCount,
      uniqueBuyers: buyers.size,
      uniqueSellers: sellers.size,
      dataSourceStatus: 'ok',
      priceVolatility,
      availableData: ['Alchemy getNFTSales on-chain transfer events'],
    },
    patterns: {
      selfTradeCount,
      selfTradePercentage,
      circularTradePatterns,
      suspectWalletCount: suspectWallets.size,
    },
  };
}
