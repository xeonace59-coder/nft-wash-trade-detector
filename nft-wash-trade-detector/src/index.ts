import { startServer } from './server';
import logger from './utils/logger';
import { getEnv } from './config/env';

try {
  getEnv();
} catch (err) {
  console.error('Failed to start: invalid environment configuration');
  process.exit(1);
}

logger.info('Starting NFT Wash-Trade Detector...');

startServer();
