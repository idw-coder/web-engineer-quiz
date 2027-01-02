import { app } from '@/lib/server/api';

// 個別の route.ts がない /api/* は、すべて Hono で処理する
const handler = (request: Request) => app.fetch(request);

export { handler as DELETE, handler as GET, handler as PATCH, handler as POST, handler as PUT };
