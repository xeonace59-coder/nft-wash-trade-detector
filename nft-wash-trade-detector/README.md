# NFT Wash-Trade Detector

An x402-protected Node/TypeScript API that detects potential NFT wash-trading activity for a given collection or token.

## What it does

Given an NFT contract address (and optionally a token ID and time window), the agent analyzes trading metrics — unique buyers/sellers, self-trade count, circular trade patterns, and price volatility — to produce a wash-trade risk score (0–100) and a risk level (`low` / `medium` / `high` / `critical` / `inconclusive`). It outputs a report-style response with findings, structured recommendations, assessment, disclaimer, and flat metrics.

> **Note:** Data is sourced from the **Alchemy NFT Sales API** (`getNFTSales`). Metrics are derived from real marketplace sale transfers. Set `NFT_API_KEY` in your environment to enable live data. Non-sale transfers (mints, gifts) are not included, and circular detection uses simple address-pair repetition.

## Endpoints

| Method | Path | Auth | Description |
|--------|------|------|-------------|
| `GET` | `/health` | None | Health check |
| `POST` | `/v1/wash-scan` | x402 | Wash-trade risk scan |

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

## Example Response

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

If data provider queries fail or trade history is sparse (fewer than 3 total participants), `washTradeRisk` is set to `inconclusive` with `confidence: "low"` and `dataCompleteness: "partial"`.

Detection is **heuristic**: it is based only on NFT sales data from the connected API plus on-chain transfers. Sophisticated manipulation — such as spreading activity across many fresh wallets — may evade these simple heuristics.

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
