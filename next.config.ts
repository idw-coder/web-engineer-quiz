import type { NextConfig } from 'next';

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
      { source: '/books/sql-basics/sql-and-relational-database', destination: '/books/sql-basics/relational-model', permanent: true },
      { source: '/books/sql-basics/select-basics', destination: '/books/sql-basics/queries', permanent: true },
      { source: '/books/sql-basics/filtering-sorting-and-null', destination: '/books/sql-basics/queries', permanent: true },
      { source: '/books/sql-basics/join-basics', destination: '/books/sql-basics/queries', permanent: true },
      { source: '/books/sql-basics/aggregation-and-group-by', destination: '/books/sql-basics/queries', permanent: true },
      { source: '/books/sql-basics/subqueries-and-exists', destination: '/books/sql-basics/queries', permanent: true },
      { source: '/books/sql-basics/table-design-normalization-and-constraints', destination: '/books/sql-basics/normalization', permanent: true },
      { source: '/books/sql-basics/indexes-transactions-and-security', destination: '/books/sql-basics/indexes', permanent: true },
    ];
  },
  webpack: (config) => {
    config.plugins.push(new VeliteWebpackPlugin());
    return config;
  },
};

export default nextConfig;
