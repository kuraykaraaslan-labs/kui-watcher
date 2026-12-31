import { QueryFailedError } from 'typeorm';

const code = (error: unknown): unknown =>
  error instanceof QueryFailedError ? (error.driverError as { code?: string }).code : undefined;

export const isUniqueViolation = (error: unknown): boolean => code(error) === '23505';
export const isForeignKeyViolation = (error: unknown): boolean => ['23503', '23001'].includes(String(code(error)));
