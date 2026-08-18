import { Request, Response, NextFunction } from 'express';
import logger from '../utils/logger';

interface ErrorWithDetails extends Error {
  errors?: unknown[];
}

export function errorHandler(
  err: ErrorWithDetails,
  req: Request,
  res: Response,
  _next: NextFunction
): void {
  const requestId = req.requestId || `${req.method} ${req.path}`;

  logger.error({
    msg: err.message,
    stack: err.stack,
    requestId,
    path: req.path,
    method: req.method,
    errorName: err.name,
    hasErrorsArray: Array.isArray(err.errors),
  });

  if (err && (err.name === 'ZodError' || Array.isArray(err.errors))) {
    res.status(400).json({
      error: 'Invalid request',
      details: err.errors,
    });
    return;
  }

  res.status(500).json({
    error: 'Internal Server Error',
  });
}
