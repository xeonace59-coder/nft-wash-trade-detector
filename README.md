# NFT Wash-Trade Detector

![NFT Wash-Trade Detector Logo](assets/logo.svg)

An x402-protected Node/TypeScript API that detects potential NFT wash-trading activity for a given collection or token. Built for OKX.AI A2MCP agent integration.

## What it does

Given an NFT contract address (and optionally a token ID and time window), the agent analyzes trading metrics — unique buyers/sellers, self-trade count, circular trade patterns, and price volatility — to produce a wash-trade risk score (0–100) and a risk level (`low` / `medium` / `high` / `critical` / `inconclusive`). It outputs a report-style response with findings, structured recommendations, assessment, disclaimer, and flat metrics.

> **Note:** Data is sourced from the **Alchemy NFT Sales API** (`getNFTSales`). Metrics are derived from real marketplace sale transfers. Set `ALCHEMY_API_KEY` in your environment to enable live data. Non-sale transfers (mints, gifts) are not included, and circular detection uses simple address-pair repetition.

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | None | Health and liveness check |
| `POST` | `/v1/wash-scan` | x402 | Wash-trade risk scan |

## Environment Variables

| Variable | Required? | Default | Description | Example |
|----------|-----------|---------|-------------|---------|
| `NODE_ENV` | Yes | `development` | Application runtime environment | `production` |
| `PORT` | Yes | `3000` | Port for Express server | `3000` |
| `LOG_LEVEL` | No | `info` | Logging verbosity (`info`, `debug`, `error`) | `info` |
| `X402_PAYMENT_URL` | Yes | - | Settlement URL for x402 payments | `https://example.com/payment` |
| `X402_AMOUNT` | Yes | - | Payment amount required per scan call | `1000` |
| `X402_ASSET` | Yes | - | Payment token asset symbol | `usdc` |
| `X402_NETWORK` | No | `sepolia` | Blockchain network identifier | `sepolia` |
| `ALCHEMY_API_KEY` | No | - | Alchemy API key for live NFT sales data | `your_alchemy_key` |

## Example Request

```bash
curl -X POST http://localhost:3000/v1/wash-scan \
  -H "Content-Type: application/json" \
  -d '{
    "chain": "ethereum",
    "contractAddress": "0x1234567890abcdef1234567890abcdef12345678",
    "tokenId": "42",
    "timeWindow": "7d"
  }'
```

## Normal Report Example Response

```json
{
  "status": "success",
  "target": "0x1234567890abcdef1234567890abcdef12345678:42",
  "chain": "ethereum",
  "washTradeRisk": "high",
  "score": 70,
  "flags": [
    "High self-trade activity (same wallet buying and selling)",
    "Circular trading between a small group of wallets"
  ],
  "summary": {
    "washTradeRisk": "high",
    "confidence": "high",
    "dataCompleteness": "full",
    "headline": "HIGH Risk Assessment (Score 70/100)",
    "text": "Wash-trade risk is high (score 70/100). Primary indicators: high self-trade activity (same wallet buying and selling), circular trading between a small group of wallets."
  },
  "findings": [
    {
      "category": "self_trading",
      "severity": "high",
      "title": "High Self-Trade Activity",
      "evidence": "8 self-trades detected where buyer and seller wallets match.",
      "recommendation": "Exercise caution as self-trading artificially inflates volume."
    },
    {
      "category": "circular_trading",
      "severity": "high",
      "title": "Circular Trading Pattern",
      "evidence": "3 repeated transactions between a restricted set of wallet pairs.",
      "recommendation": "Investigate potential wallet clusters involved in volume recycled trading."
    }
  ],
  "recommendations": {
    "trading": [
      "Avoid placing high-value trades solely based on current reported volume.",
      "Verify counterparty wallet history before proceeding with private deals."
    ],
    "monitoring": [
      "Perform detailed wallet graph analysis to verify insider transactions.",
      "Monitor token transfer events for new cluster patterns."
    ]
  },
  "assessment": {
    "narrative": "Assessment indicates an elevated likelihood of wash trading (score 70/100) driven by key indicators.",
    "keyDrivers": [
      "High self-trade activity (same wallet buying and selling)",
      "Circular trading between a small group of wallets"
    ]
  },
  "disclaimer": "This agent provides analytical information only. It is not financial, investment, legal, or tax advice. A low wash-trade risk score does not mean an asset is risk-free. Do your own research.",
  "limitations": [
    "Detection is heuristic and based on on-chain transfer data from the connected NFT API.",
    "Only transfers returned by the connected NFT API (Alchemy getNFTSales) are considered; mints, gifts, and off-chain activity are excluded.",
    "Sophisticated manipulation (e.g., distributed wallets or advanced wash strategies) may evade this scoring."
  ],
  "metrics": {
    "uniqueBuyers": 25,
    "uniqueSellers": 22,
    "selfTradeCount": 8,
    "circularTradePatterns": 3,
    "priceVolatility": 6.5
  }
}
```

## Inconclusive Provider Data Example Response

```json
{
  "status": "partial",
  "target": "0x1234567890abcdef1234567890abcdef12345678",
  "chain": "ethereum",
  "washTradeRisk": "inconclusive",
  "score": 0,
  "flags": [],
  "summary": {
    "washTradeRisk": "inconclusive",
    "confidence": "low",
    "dataCompleteness": "partial",
    "headline": "Inconclusive Wash Scan",
    "text": "Wash-trade scan is inconclusive due to data provider failure."
  },
  "findings": [
    {
      "category": "data_quality",
      "severity": "medium",
      "title": "Inconclusive Data Source",
      "evidence": "Failed to fetch complete trade metrics from underlying NFT API.",
      "recommendation": "Retry the scan later or verify provider API health before drawing conclusions."
    }
  ],
  "recommendations": {
    "trading": [
      "Do not rely on this scan for low-risk confirmation.",
      "Avoid placing high-value bids until sufficient trading history exists."
    ],
    "monitoring": [
      "Re-evaluate scan after additional on-chain transfers occur.",
      "Check secondary indexers for supplementary trading history."
    ]
  },
  "assessment": {
    "narrative": "Assessment is inconclusive because underlying data provider calls failed.",
    "keyDrivers": []
  },
  "disclaimer": "This agent provides analytical information only. It is not financial, investment, legal, or tax advice. A low wash-trade risk score does not mean an asset is risk-free. Do your own research.",
  "limitations": [
    "Detection is heuristic and based on on-chain transfer data from the connected NFT API.",
    "Only transfers returned by the connected NFT API (Alchemy getNFTSales) are considered; mints, gifts, and off-chain activity are excluded.",
    "Sophisticated manipulation (e.g., distributed wallets or advanced wash strategies) may evade this scoring."
  ],
  "metrics": {}
}
```

## Inconclusive Sparse History Example Response

```json
{
  "status": "success",
  "target": "0x1234567890abcdef1234567890abcdef12345678:1",
  "chain": "ethereum",
  "washTradeRisk": "inconclusive",
  "score": 20,
  "flags": [
    "Low number of unique participants"
  ],
  "summary": {
    "washTradeRisk": "inconclusive",
    "confidence": "low",
    "dataCompleteness": "partial",
    "headline": "Inconclusive Wash Scan",
    "text": "Wash-trade scan is inconclusive due to insufficient trade history (less than 3 participants)."
  },
  "findings": [
    {
      "category": "data_quality",
      "severity": "low",
      "title": "Insufficient Trade History",
      "evidence": "Total unique participants (2) is less than required minimum (3).",
      "recommendation": "Monitor for further marketplace transactions to establish a representative trade profile."
    }
  ],
  "recommendations": {
    "trading": [
      "Do not rely on this scan for low-risk confirmation.",
      "Avoid placing high-value bids until sufficient trading history exists."
    ],
    "monitoring": [
      "Re-evaluate scan after additional on-chain transfers occur.",
      "Check secondary indexers for supplementary trading history."
    ]
  },
  "assessment": {
    "narrative": "Assessment is inconclusive because trade activity (2 participants) is too sparse to evaluate wash-trading reliably.",
    "keyDrivers": [
      "Low number of unique participants"
    ]
  },
  "disclaimer": "This agent provides analytical information only. It is not financial, investment, legal, or tax advice. A low wash-trade risk score does not mean an asset is risk-free. Do your own research.",
  "limitations": [
    "Detection is heuristic and based on on-chain transfer data from the connected NFT API.",
    "Only transfers returned by the connected NFT API (Alchemy getNFTSales) are considered; mints, gifts, and off-chain activity are excluded.",
    "Sophisticated manipulation (e.g., distributed wallets or advanced wash strategies) may evade this scoring."
  ],
  "metrics": {
    "uniqueBuyers": 1,
    "uniqueSellers": 1,
    "selfTradeCount": 0,
    "circularTradePatterns": 0,
    "priceVolatility": 0
  }
}
```

## Inconclusive Semantics

An `inconclusive` result occurs when the underlying data provider experiences an error (`status: "partial"`) or when the token/collection trading history is too sparse (fewer than 3 unique total participants).

> **Important:** An `inconclusive` risk determination is **NOT** a clean bill of health, nor is it a definitive wash-trade finding. It indicates that available data is insufficient to make a defensible wash-trading determination, and users/clients should not treat it as low risk or safe.

## How wash scoring works

**Wash trading** is the practice of buying and selling the same asset (here, an NFT) to create fake volume and activity, typically by one wallet trading with itself or with a small group of cooperating wallets.

The agent inspects the transfers returned by the NFT API and computes four metrics:

| Metric | Meaning |
|--------|---------|
| `selfTradeCount` | Transfers where the buyer and seller are the same wallet. |
| `circularTradePatterns` | The same pair of wallets trading the item repeatedly back and forth. |
| `uniqueBuyers` / `uniqueSellers` | How many distinct wallets are participating. Low counts combined with heavy volume suggest wash behavior. |
| `priceVolatility` | Coefficient of variation of sale prices over the chosen window. Extreme swings among few participants are suspicious. |

It then assigns points:

- **Self-trades:** `>= 1` → +20, `>= 3` → +35
- **Circular patterns:** `>= 1` → +20, `>= 3` → +35
- **Participant diversity:** total participants `<= 3` → +20, `4–10` → +10
- **Volatility:** coefficient of variation `> 1.0` **and** `<= 10` participants → +15

The total is capped at **0–100** and mapped to a risk level:

| Score | Risk |
|-------|------|
| 0–30 | `low` |
| 31–60 | `medium` |
| 61–79 | `high` |
| 80–100 | `critical` |

Detection is **heuristic**: it is based only on NFT sales data from the connected API plus on-chain transfers. Sophisticated manipulation — such as spreading activity across many fresh wallets — may evade these simple heuristics.

## Render Deployment

To deploy this service on Render:

- **Root Directory:** blank / repository root
- **Build Command:** `npm ci --include=dev && npm run build` (or `npm install --include=dev && npm run build`)
- **Start Command:** `npm start`
- **Health Check Path:** `/health`

### Render Build & Environment Configuration
1. Ensure the Render Build Command explicitly includes devDependencies via `npm ci --include=dev && npm run build` so TypeScript compiler type definitions (`@types/node`, `@types/jest`) are installed during the build phase even if `NODE_ENV=production` is set in the environment settings.
2. Alternatively, set `NPM_CONFIG_PRODUCTION=false` in Render environment variables.

## Setup

```bash
cp .env.example .env   # edit with your x402 payment config
npm install
npm run build
```

## Tests and Linting

```bash
npm run build
npm test
npm run lint
```

## Project Structure

```
assets/
  logo.svg              # Agent logo / branding asset
src/
  index.ts              # Entry point
  server.ts             # Express app factory + graceful shutdown
  config/env.ts         # Zod-validated env config
  middleware/
    x402.ts             # x402 payment gating (with test pass-through)
    error.ts            # Centralized error handler
  routes/
    health.ts           # GET /health
    scan.ts             # POST /v1/wash-scan
  services/
    data-provider.ts    # Alchemy NFT API data + metrics
    scan-engine.ts      # Risk scoring logic
  types/index.ts        # Shared types
  utils/
    logger.ts           # Pino logger
    metrics.ts          # In-memory scan counters
    async.ts            # asyncHandler wrapper
test/
  setup-env.js
  api.test.ts
  metrics.test.ts
  scoring.test.ts
  report-snapshots.test.ts
```

## Disclaimer

This agent provides **analytical information only**. It is not financial, investment, legal, or tax advice.

- A `low` wash-trade risk score does **not** mean an asset is "safe" or "risk-free".
- Nothing produced by this agent is a recommendation to buy, sell, or hold any NFT or token.
- You are responsible for your own decisions and should do your own research and, where appropriate, consult a qualified professional.
- The authors and operators of this agent are not liable for any losses or decisions made based on its outputs.
