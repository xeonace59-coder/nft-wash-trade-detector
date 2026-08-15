jest.mock('../src/utils/logger', () => {
  return {
    info: jest.fn(),
    error: jest.fn(),
    warn: jest.fn(),
  };
});

jest.mock('../src/services/data-provider');
jest.mock('../src/config/env', () => {
  return {
    getEnv: jest.fn().mockReturnValue({
      NODE_ENV: 'test',
      PORT: 3000,
      LOG_LEVEL: 'info',
      X402_PAYMENT_URL: 'https://example.com/payment',
      X402_AMOUNT: '1000',
      X402_ASSET: 'usdc',
      ALCHEMY_API_KEY: 'test-alchemy-key',
    }),
  };
});
jest.mock('../src/middleware/x402');

const { WashDataProvider } = require('../src/services/data-provider');
const { getEnv } = require('../src/config/env');
const { x402Middleware } = require('../src/middleware/x402');

const mockWashDataProviderInstance = {
  getWashTradeMetrics: jest.fn(),
};
WashDataProvider.mockReturnValue(mockWashDataProviderInstance);

x402Middleware.mockImplementation((req: any, _res: any, next: any) => {
  req.payment = { verified: true, asset: 'USDC', amount: '0.001' };
  next();
});

import request from 'supertest';
import express, { Application, Request, Response, NextFunction } from 'express';
import { WashScanResponse } from '../src/types/index';

let app: Application;
let server: any;

beforeAll(() => {
  app = express();
  app.use(express.json());

  const healthRouter = require('../src/routes/health').default;
  const scanRouter = require('../src/routes/scan').default;

  app.use('/', healthRouter);
  app.use('/v1', scanRouter);

  const { errorHandler } = require('../src/middleware/error');
  app.use(errorHandler);

  server = app.listen(0);
});

afterAll((done) => {
  server.close(done);
});

beforeEach(() => {
  jest.clearAllMocks();

  mockWashDataProviderInstance.getWashTradeMetrics.mockResolvedValue({
    uniqueBuyers: 25,
    uniqueSellers: 22,
    selfTradeCount: 8,
    circularTradePatterns: 3,
    priceVolatility: 6.5,
  });

  getEnv.mockReturnValue({
    NODE_ENV: 'test',
    PORT: 3000,
    LOG_LEVEL: 'info',
    X402_PAYMENT_URL: 'https://example.com/payment',
    X402_AMOUNT: '1000',
    X402_ASSET: 'usdc',
    ALCHEMY_API_KEY: 'test-alchemy-key',
  });

  x402Middleware.mockImplementation((req: Request, _res: Response, next: NextFunction) => {
    // @ts-ignore
    req.payment = { verified: true, asset: 'USDC', amount: '0.001' };
    next();
  });
});

describe('Health Endpoint', () => {
  it('GET /health returns 200 with status ok', async () => {
    const response = await request(server).get('/health');
    expect(response.status).toBe(200);
    expect(response.body).toMatchObject({ status: 'ok' });
  });
});

describe('Wash-Scan Endpoint (with mock x402)', () => {
  it('POST /v1/wash-scan with valid body returns 200 and valid schema', async () => {
    const payload = {
      chain: 'ethereum',
      contractAddress: '0x1234567890abcdef1234567890abcdef12345678',
    };

    const response = await request(server)
      .post('/v1/wash-scan')
      .send(payload);

    expect(response.status).toBe(200);
    const body = response.body as WashScanResponse;

    expect(body).toHaveProperty('status');
    expect(['success', 'partial', 'error']).toContain(body.status);
    expect(body).toHaveProperty('target', payload.contractAddress);
    expect(body).toHaveProperty('chain', payload.chain);
    expect(body).toHaveProperty('washTradeRisk');
    expect(['low', 'medium', 'high', 'critical', 'inconclusive']).toContain(body.washTradeRisk);
    expect(body).toHaveProperty('score');
    expect(typeof body.score).toBe('number');
    expect(body.score).toBeGreaterThanOrEqual(0);
    expect(body.score).toBeLessThanOrEqual(100);
    expect(Array.isArray(body.flags)).toBe(true);
    expect(typeof body.summary).toBe('object');
    expect(body.summary).toHaveProperty('headline');
    expect(body.summary).toHaveProperty('washTradeRisk');
    expect(body.summary).toHaveProperty('score');
    expect(body.summary).toHaveProperty('confidence');
    expect(body.summary).toHaveProperty('dataCompleteness');
    expect(Array.isArray(body.findings)).toBe(true);
    expect(body.findings.length).toBeGreaterThan(0);
    expect(body.recommendations).toHaveProperty('trading');
    expect(body.recommendations).toHaveProperty('monitoring');
    expect(body).toHaveProperty('assessment');
    expect(body.assessment).toHaveProperty('overallConclusion');
    expect(body.assessment).toHaveProperty('confidenceRationale');
    expect(body.assessment).toHaveProperty('primaryRiskDrivers');
    expect(body.assessment).toHaveProperty('recommendedNextStep');
    expect(body).toHaveProperty('disclaimer');
    expect(typeof body.disclaimer).toBe('string');
    expect(Array.isArray(body.limitations)).toBe(true);
    expect(body.limitations.length).toBeGreaterThan(0);
    expect(body.metrics).toHaveProperty('uniqueBuyers');
    expect(body.metrics).toHaveProperty('uniqueSellers');
    expect(body.metrics).toHaveProperty('selfTradeCount');
    expect(body.metrics).toHaveProperty('circularTradePatterns');
    expect(body.metrics).toHaveProperty('priceVolatility');
    expect(body.metrics).toHaveProperty('activityOverview');
    expect(body.metrics).toHaveProperty('patterns');
  });

  it('POST /v1/wash-scan with tokenId targets it in response', async () => {
    const payload = {
      chain: 'ethereum',
      contractAddress: '0xabc123',
      tokenId: '42',
      timeWindow: '7d' as const,
    };

    const response = await request(server)
      .post('/v1/wash-scan')
      .send(payload);

    expect(response.status).toBe(200);
    const body = response.body as WashScanResponse;
    expect(body.target).toBe('0xabc123:42');
    expect(body.chain).toBe('ethereum');
  });

  it('POST /v1/wash-scan without body returns 400', async () => {
    const response = await request(server).post('/v1/wash-scan').send({});
    expect(response.status).toBe(400);
  });

  it('POST /v1/wash-scan with invalid timeWindow returns 400', async () => {
    const response = await request(server)
      .post('/v1/wash-scan')
      .send({ chain: 'ethereum', contractAddress: '0x123', timeWindow: 'invalid' });
    expect(response.status).toBe(400);
  });

  it('POST /v1/wash-scan returns 402 and does not run the scan when x402 payment is missing', async () => {
    (x402Middleware as jest.Mock).mockImplementation((req: Request, _res: Response, next: NextFunction) => {
      next(); // no payment info attached
    });

    const response = await request(server)
      .post('/v1/wash-scan')
      .send({ chain: 'ethereum', contractAddress: '0x1234567890abcdef1234567890abcdef12345678' });

    expect(response.status).toBe(402);
    expect(mockWashDataProviderInstance.getWashTradeMetrics).not.toHaveBeenCalled();
  });
});
