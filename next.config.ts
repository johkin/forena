import type { NextConfig } from "next";
import { readFileSync } from "node:fs";
import { PHASE_DEVELOPMENT_SERVER } from "next/constants";

export default function nextConfig(phase: string): NextConfig {
  const version = phase === PHASE_DEVELOPMENT_SERVER ? "" :
    (JSON.parse(readFileSync("public/app-version.json", "utf8")) as { version: string }).version;
  return {
    ...(process.env.FORENA_CONTAINER_BUILD === "true" ? { output: "standalone" as const } : {}),
    outputFileTracingIncludes: { "/api/mcp": ["./tools/forena-skills/skills/*/SKILL.md"] },
    serverExternalPackages: ["oidc-provider"],
    async rewrites() {
      return [
        { source: "/.well-known/oauth-authorization-server", destination: "/api/chatgpt/metadata" },
        { source: "/.well-known/openid-configuration", destination: "/api/chatgpt/openid" },
      ];
    },
    poweredByHeader: false,
    env: { NEXT_PUBLIC_APP_VERSION: version },
    async headers() {
      return [{
        source: "/oauth/chatgpt/:uid",
        headers: [
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'none'" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "Cache-Control", value: "private, no-store" },
        ],
      }, {
        source: "/app-version.json",
        headers: [{ key: "Cache-Control", value: "no-store, max-age=0" }],
      }, {
        source: "/design/:path*",
        headers: [
          // Sketches may execute demo/CDN scripts, but never gain application-origin authority.
          { key: "Content-Security-Policy", value: "sandbox allow-scripts; default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' https://cdn.tailwindcss.com; style-src 'unsafe-inline' https://fonts.googleapis.com; font-src https://fonts.gstatic.com; img-src data: https:; connect-src 'none'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'" },
          { key: "Referrer-Policy", value: "no-referrer" },
        ],
      }];
    },
  };
}
