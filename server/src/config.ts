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

const isDev = (process.env.NODE_ENV ?? "development") !== "production";

export const config = {
  isDev,
  port: Number(process.env.PORT ?? 3001),
  databaseUrl: required("DATABASE_URL"),
  hostPassword: required("HOST_PASSWORD"),
  sessionSecret: required("SESSION_SECRET"),
  /** Directory where uploaded question media is stored (served at /uploads). */
  uploadDir: process.env.UPLOAD_DIR ?? "uploads",
  /** Max upload size in bytes (25 MB). */
  maxUploadBytes: Number(process.env.MAX_UPLOAD_BYTES ?? 25 * 1024 * 1024),
  clientOrigins: (process.env.CLIENT_ORIGIN ?? "http://localhost:5173")
    .split(",")
    .map((o) => o.trim()),
} as const;

/**
 * CORS origin policy.
 *
 * In DEVELOPMENT we allow any localhost / 127.0.0.1 / private-LAN origin, so testing
 * from phones on the same wifi "just works" without editing CLIENT_ORIGIN each time.
 *
 * In PRODUCTION we allow ONLY the explicit CLIENT_ORIGIN list — a wide-open policy must
 * never ship to the internet.
 */
export function corsOrigin(
  origin: string | undefined,
  callback: (err: Error | null, allow?: boolean) => void
): void {
  // Non-browser or same-origin requests have no Origin header; allow them.
  if (!origin) {
    callback(null, true);
    return;
  }
  if (config.clientOrigins.includes(origin)) {
    callback(null, true);
    return;
  }
  if (config.isDev && isLocalOrLanOrigin(origin)) {
    callback(null, true);
    return;
  }
  callback(null, false);
}

/** True for http(s)://localhost, 127.0.0.1, or private-range LAN IPs (any port). */
function isLocalOrLanOrigin(origin: string): boolean {
  try {
    const { hostname } = new URL(origin);
    if (hostname === "localhost" || hostname === "127.0.0.1") return true;
    // Private IPv4 ranges: 10.x, 192.168.x, 172.16–31.x
    if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    if (/^172\.(1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
    return false;
  } catch {
    return false;
  }
}
