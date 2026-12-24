import postgres from 'postgres';

// Lazy connection pool so importing routes in tests or local demo mode never throws.
let pool: ReturnType<typeof postgres> | null = null;

export function getDb(): ReturnType<typeof postgres> {
  if (!pool) {
    const url = process.env.DATABASE_URL;
    if (!url) {
      throw new Error('DATABASE_URL is required');
    }
    pool = postgres(url, {
      max: 10,
      idle_timeout: 20,
      connect_timeout: 10,
      ssl: process.env.NODE_ENV === 'production' ? { rejectUnauthorized: true } : false,
      onnotice: () => {},
    });
  }
  return pool;
}

export default getDb;
