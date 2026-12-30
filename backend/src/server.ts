import { serve } from '@hono/node-server';
import { app } from './app.ts';

serve({ fetch: app.fetch, hostname: '127.0.0.1', port: 8011 }, (info) => console.log(`http://127.0.0.1:${info.port}/api`));
