import { serve } from '@hono/node-server';
import { app } from './app.ts';

const server = serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 8011 }, (info) => console.log(`http://127.0.0.1:${info.port}/api`));

// Next.js の rewrites は接続を使い回す。既定の5秒で切ると、切った直後の接続で送られた回答の保存が ECONNRESET で失敗する
if ('keepAliveTimeout' in server) server.keepAliveTimeout = 65_000;
