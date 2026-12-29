/** @type {import('next').NextConfig} */
const isProd = process.env.NODE_ENV === "production";

// Security headers for the CMS. CSP allows Next.js inline bootstrap in
// production only as 'unsafe-inline' for scripts/styles (Next requires it
// without nonce plumbing); frame-ancestors/object-src/base-uri are locked
// down, and connect-src is limited to self + the API origin when configured.
// Tightening script-src with nonces is a documented follow-up
// (docs/release-checklist.md).
const apiOrigin = (() => {
  try {
    return new URL(process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:3000").origin;
  } catch {
    return "http://localhost:3000";
  }
})();

const securityHeaders = [
  { key: "X-Content-Type-Options", value: "nosniff" },
  { key: "X-Frame-Options", value: "DENY" },
  { key: "Referrer-Policy", value: "no-referrer" },
  {
    key: "Permissions-Policy",
    value: "camera=(), microphone=(), geolocation=(), payment=()",
  },
  {
    key: "Content-Security-Policy",
    value: [
      "default-src 'self'",
      "script-src 'self' 'unsafe-inline'" + (isProd ? "" : " 'unsafe-eval'"),
      "style-src 'self' 'unsafe-inline'",
      "img-src 'self' data: blob:",
      "font-src 'self' data:",
      `connect-src 'self' ${apiOrigin} https://*.ingest.sentry.io`,
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join("; "),
  },
  ...(isProd
    ? [{ key: "Strict-Transport-Security", value: "max-age=31536000; includeSubDomains" }]
    : []),
];

const nextConfig = {
  poweredByHeader: false,
  // Standalone output for the production Docker image (apps/cms/Dockerfile):
  // emits .next/standalone with a minimal server.js + traced node_modules.
  // outputFileTracingRoot points at the monorepo root so workspace files are
  // traced correctly; the standalone entry is then apps/cms/server.js.
  output: "standalone",
  outputFileTracingRoot: new URL("../../", import.meta.url).pathname,
  async headers() {
    return [{ source: "/:path*", headers: securityHeaders }];
  },
};
export default nextConfig;
