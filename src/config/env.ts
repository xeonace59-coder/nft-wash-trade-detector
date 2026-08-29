import { z } from 'zod';
import * as dotenv from 'dotenv';

dotenv.config();

const envSchema = z.object({
  PORT: z.string().transform(Number).pipe(z.number().positive()).default('3000'),
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  LOG_LEVEL: z.string().optional(),

  // OKX Facilitator API credentials (required for payment verification)
  OKX_API_KEY: z.string().min(1, 'OKX_API_KEY is required'),
  OKX_SECRET_KEY: z.string().min(1, 'OKX_SECRET_KEY is required'),
  OKX_PASSPHRASE: z.string().min(1, 'OKX_PASSPHRASE is required'),
  // Optional facilitator base URL override
  OKX_FACILITATOR_BASE_URL: z.string().url().optional(),

  X402_AMOUNT: z.string().transform(Number).pipe(z.number().positive()).refine(val => Number.isInteger(val), {
    message: 'Must be an integer',
  }),
  X402_ASSET: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid asset address format'),
  X402_NETWORK: z.string().default('eip155:196'),
  X402_PAYTO: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid payTo address format'),

  // NFT data source API (Alchemy NFT API)
  NFT_API_KEY: z.string().optional(),
  // Optional base URL override. Supports {network} and {apiKey} placeholders,
  // e.g. https://eth-mainnet.g.alchemy.com/nft/v3/{apiKey}
  NFT_API_BASE_URL: z.string().optional(),
  // Backwards-compatible alias for NFT_API_KEY
  ALCHEMY_API_KEY: z.string().optional(),
  // OKX Wallet Configuration
  WALLET_EVM_ADDRESS: z.string().regex(/^0x[a-fA-F0-9]{40}$/, 'Invalid EVM address format').optional(),
  WALLET_SOL_ADDRESS: z.string().min(32, 'Invalid Solana address format').optional(),
  OKX_WALLET_ID: z.string().uuid('Invalid OKX Wallet ID format').optional(),
});

type Env = z.infer<typeof envSchema>;

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (cachedEnv) {
    return cachedEnv;
  }

  const result = envSchema.safeParse(process.env);

  if (!result.success) {
    console.error('Invalid environment configuration:');
    result.error.issues.forEach(issue => {
      const path = issue.path.join('.');
      console.error(`  - ${path}: ${issue.message}`);
    });
    throw new Error('Invalid environment configuration. Application startup aborted.');
  }

  cachedEnv = result.data;
  return cachedEnv;
}

export { envSchema };
