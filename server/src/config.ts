function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing environment variable ${name}`);
  return v;
}

export const config = {
  port: Number(process.env.PORT ?? 4000),
  mongoUrl: required('MONGO_URL', 'mongodb://127.0.0.1:27019/acevector?directConnection=true'),
  jwtSecret: required('JWT_SECRET'),
  clientOrigins: (process.env.CLIENT_ORIGIN ?? 'http://localhost:5174').split(',').map((s) => s.trim()),
  demoMode: process.env.DEMO_MODE === '1',
  anthropicKey: process.env.ANTHROPIC_API_KEY || '',
  isProd: process.env.NODE_ENV === 'production',
};

/** Connection options: when the URL names no database (".../?..." or ending in "/"), use "acevector" instead of MongoDB's default "test". */
export function mongoOptions(url = config.mongoUrl): { dbName?: string } {
  const path = url.replace(/^mongodb(\+srv)?:\/\/[^/]*/, '').split('?')[0].replace(/^\//, '');
  return path ? {} : { dbName: 'acevector' };
}
