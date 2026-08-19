import pino from 'pino';
import { getEnv } from '../config/env';

const env = getEnv();

const logger = pino({
  level: env.LOG_LEVEL || 'info',
});

export default logger;
