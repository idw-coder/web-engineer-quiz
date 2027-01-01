/** 新しいAPI（backend/）の場所。next.config.ts の転送と、サーバー側の読み取りの両方で使う */
export const BACKEND_URL = process.env.BACKEND_URL || 'http://127.0.0.1:8011';
