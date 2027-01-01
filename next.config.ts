import type { NextConfig } from 'next';

import { BACKEND_URL } from './src/lib/server/backendUrl';

class VeliteWebpackPlugin {
  static started = false;
  /**
   * Webpackがコンパイルを開始する前に実行される
   * Veliteのwebpackプラグインを組み込む
   */

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  apply(compiler: any) {
    compiler.hooks.beforeCompile.tapPromise('VeliteWebpackPlugin', async () => {
      if (VeliteWebpackPlugin.started) return;
      VeliteWebpackPlugin.started = true;
      const dev = compiler.options.mode === 'development';
      const { build } = await import('velite');
      await build({ watch: dev, clean: !dev });
    });
  }
}

const nextConfig: NextConfig = {
  // 本番の Docker イメージ用。ビルド時に、実行に要るファイルだけを .next/standalone に集める。
  // 起動は `node server.js` で、依存のインストールも typescript も要らない（Dockerfile 参照）
  output: 'standalone',
  serverExternalPackages: ['mysql2'],
  // ほかの章へ統合してなくした章の、古いURLの転送先
  redirects() {
    return [
      { source: '/books/aws-saa-c03/cost-optimized-compute', destination: '/books/aws-saa-c03/ec2', permanent: true },
      { source: '/books/aws-saa-c03/cost-optimized-storage', destination: '/books/aws-saa-c03/storage-selection', permanent: true },
      { source: '/books/aws-saa-c03/cost-optimized-database', destination: '/books/aws-saa-c03/database-selection', permanent: true },
      { source: '/books/aws-saa-c03/cost-optimized-network-and-checklist', destination: '/books/aws-saa-c03/vpc-network-security', permanent: true },
      { source: '/books/aws-saa-c03/ci-cd-and-codebuild', destination: '/books/github-actions/aws-codebuild', permanent: true },
    ];
  },
  // src/app/api に残っているルート（まだ移していないもの）以外は、新しいAPIに送る
  rewrites() {
    return {
      beforeFiles: [],
      afterFiles: [],
      fallback: [{ source: '/api/:path*', destination: `${BACKEND_URL}/api/:path*` }],
    };
  },
  webpack: (config) => {
    config.plugins.push(new VeliteWebpackPlugin());
    return config;
  },
};

export default nextConfig;
