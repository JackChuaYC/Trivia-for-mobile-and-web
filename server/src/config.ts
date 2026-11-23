/**
 * Centralized, validated configuration read from environment variables.
 * Reading env here (not scattered across the code) keeps the app deployment-agnostic:
 * running locally vs. on the internet is only a difference in these values.
 */
import "dotenv/config";

function required(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing required environment variable: ${name}`);
  }
  return value;
}

export const config = {
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: required("DATABASE_URL"),
  hostPassword: required("HOST_PASSWORD"),
  sessionSecret: required("SESSION_SECRET"),
  clientOrigins: (process.env.CLIENT_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((o) => o.trim()),
} as const;
