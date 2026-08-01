import { WashScanMetrics, TimeWindow } from '../types/index';
import logger from '../utils/logger';

/**
 * Provider for NFT wash-trade metrics.
 *
 * STUB IMPLEMENTATION — returns deterministic mock metrics derived from a
 * simple hash of the input parameters. This will later be replaced with real
 * NFT transfer / marketplace data (e.g. from a marketplace API or an indexed
 * transfer graph).
 */
export class WashDataProvider {
  constructor() {
    logger.info('WashDataProvider initialized (stub mode)');
  }

  async getWashTradeMetrics(
    chain: string,
    contractAddress: string,
    tokenId?: string,
    timeWindow?: TimeWindow
  ): Promise<WashScanMetrics> {
    const seed = hashString(`${chain}:${contractAddress}:${tokenId ?? ''}:${timeWindow ?? '7d'}`);

    const uniqueBuyers = 3 + (seed % 48);
    const uniqueSellers = 3 + (Math.floor(seed / 7) % 48);
    const selfTradeCount = seed % 24;
    const circularTradePatterns = Math.floor(seed / 13) % 12;
    const priceVolatility = Math.round(((Math.floor(seed / 29) % 100) / 10) * 10) / 10;

    logger.info(
      `WashDataProvider (stub) metrics for ${chain}:${contractAddress} — ` +
      `buyers=${uniqueBuyers}, sellers=${uniqueSellers}, ` +
      `selfTrades=${selfTradeCount}, circular=${circularTradePatterns}, ` +
      `volatility=${priceVolatility}`
    );

    return {
      uniqueBuyers,
      uniqueSellers,
      selfTradeCount,
      circularTradePatterns,
      priceVolatility,
    };
  }
}

function hashString(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash;
  }
  return Math.abs(hash);
}
