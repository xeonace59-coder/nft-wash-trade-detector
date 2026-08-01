# NFT Wash-Trade Detector

An x402-protected Node/TypeScript API that detects potential NFT wash-trading activity for a given collection or token.

## What it does

Given an NFT contract address (and optionally a token ID and time window), the agent analyzes trading metrics — unique buyers/sellers, self-trade count, circular trade patterns, and price volatility — to produce a wash-trade risk score (0–100) and a risk level (`low` / `medium` / `high`). It surfaces specific flags and a human-readable summary.

> **Note:** Data is currently **stubbed**. The `WashDataProvider` returns deterministic mock metrics. It will be connected to real NFT transfer / marketplace data in a later iteration.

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
  "score": 72,
  "flags": [
    "High self-trading activity",
    "Circular trade patterns detected",
    "High price volatility"
  ],
  "summary": "Wash-trade risk is high (score 72/100). Primary indicators: High self-trading activity, Circular trade patterns detected, High price volatility.",
  "limitations": [
    "Data is currently stubbed and will be connected to real NFT transfer/marketplace data later."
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

## Setup

```bash
cp .env.example .env   # edit with your x402 payment config
npm install
npm run build
npm start
```

## Tests

```bash
npm test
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
    data-provider.ts    # Wash-trade metrics (STUB)
    scan-engine.ts      # Risk scoring logic
  types/index.ts        # Shared types
  utils/
    logger.ts           # Pino logger
    async.ts            # asyncHandler wrapper
test/
  setup-env.js
  api.test.ts
```
