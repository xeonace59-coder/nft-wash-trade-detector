import { RequestHandler } from 'express';
import { getEnv } from '../config/env';
import { OKXFacilitatorClient } from '@okxweb3/x402-core';
import { x402ResourceServer } from '@okxweb3/x402-core/server';
import { ExactEvmScheme } from '@okxweb3/x402-evm/exact/server';
import { paymentMiddleware } from '@okxweb3/x402-express';

let initializedMiddleware: RequestHandler | null = null;

function initializeMiddleware(): RequestHandler {
  const env = getEnv();

  // Create facilitator client - for now using empty config
  // In production, this would need OKX API credentials
  const facilitator = new OKXFacilitatorClient({
    apiKey: env.OKX_API_KEY,
    secretKey: env.OKX_SECRET_KEY,
    passphrase: env.OKX_PASSPHRASE,
    baseUrl: env.OKX_FACILITATOR_BASE_URL || 'https://facilitator.x402.org',
  });

  // Create resource server and register EVM scheme
  const resourceServer = new x402ResourceServer(facilitator);
  resourceServer.register(env.X402_NETWORK as `${string}:${string}`, new ExactEvmScheme());

  // Configure routes with payment requirements
  // Note: scanRouter is mounted at /v1 in src/server.ts, so the x402-express
  // middleware receives Express req.path, which is the router-local path
  // (/wash-scan), not the full external path (/v1/wash-scan). Route keys
  // must include the HTTP method and match req.path exactly.
  const routes = {
    'POST /wash-scan': {
      accepts: {
        scheme: 'exact' as const,
        payTo: env.X402_PAYTO,
        price: env.X402_AMOUNT,
        network: env.X402_NETWORK as `${string}:${string}`,
        extra: {
          asset: env.X402_ASSET,
        },
      },
      description: 'NFT Wash Trade Detection Scan',
    },
  };

  // Create and return payment middleware
  return paymentMiddleware(routes, resourceServer);
}

export const x402Middleware: RequestHandler = (req, res, next) => {
  if (!initializedMiddleware) {
    try {
      initializedMiddleware = initializeMiddleware();
    } catch (error) {
      console.error('Critical failure initializing x402 payment middleware:', error);
      // Fail closed: if middleware cannot be initialized, return 503 Service Unavailable
      res.status(503).json({
        error: 'Payment Service Unavailable',
        code: 'X402_INIT_FAILURE',
      });
      return;
    }
  }

  // The OKX middleware handles payment verification and 402 responses internally.
  // If next() is called, the request has either been verified or doesn't require payment.
  return initializedMiddleware(req, res, next);
};
