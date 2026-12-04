import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  API_PORT: z.coerce.number().int().positive().default(3001),
  DATABASE_URL: z.string().url(),
  STORAGE_DIR: z.string().min(1).default('./storage'),
  DEV_USER_NAME: z.string().min(1).default('Henry'),
  FAKE_AGENT_DELAY_MS: z.coerce.number().int().min(0).default(1000),
  FAKE_TUBEIQ_DOWN: z
    .enum(['true', 'false'])
    .default('false')
    .transform((v) => v === 'true'),
  AB_TEST_DAY_MS: z.coerce.number().int().min(10).default(1000),
  MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(25 * 1024 * 1024),
  MAX_IMAGES_PER_ZONE: z.coerce.number().int().positive().default(12),
});

export type Env = z.infer<typeof envSchema>;

function load(): Env {
  const parsed = envSchema.safeParse(process.env);
  if (!parsed.success) {
    const issues = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${issues}`);
  }
  return parsed.data;
}

export const env = load();
