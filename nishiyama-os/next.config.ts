import type { NextConfig } from "next";
import path from "path";

// NISHIYAMA OS は既存システム（スマートストック等）とは完全に独立したアプリ。
// 親ディレクトリの package-lock.json をワークスペースルートと誤認しないよう明示する。
const nextConfig: NextConfig = {
  turbopack: { root: path.resolve(__dirname) },
  poweredByHeader: false,
  // 会社のロゴ・代表印（private-assets はリポジトリに入れず、本番デプロイにだけ含める）
  outputFileTracingIncludes: { "/api/company-seed": ["./private-assets/company-seed.json"], "/api/promo-rates": ["./private-assets/promo-rates.json"] },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Permissions-Policy", value: "camera=(self), microphone=(self), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
