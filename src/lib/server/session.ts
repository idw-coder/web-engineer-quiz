import { createHash } from 'crypto';
import type { RowDataPacket } from 'mysql2/promise';

import type { AuthUser } from '@/lib/server/auth';
import { getMysqlPool } from '@/lib/server/mysql';

// ログイン状態を session テーブルで管理する。
// テーブル定義は db/migrations/20261018_create_session.sql。
//
// cookie にはランダムなトークン本体を入れ、DB の session.id にはその SHA-256 ハッシュだけを保存する。
// DB が漏れても、ハッシュから cookie のトークンは復元できない。

const SESSION_COOKIE_NAME = 'session';

interface SessionUserRow extends RowDataPacket {
  userId: number | string;
  email: string;
  role: string | null;
}

/**
 * リクエストの Cookie ヘッダーから session cookie の値を取り出す。なければ null。
 */
export function getSessionToken(request: Request): string | null {
  const cookieHeader = request.headers.get('cookie');
  if (!cookieHeader) return null;

  for (const cookie of cookieHeader.split(';')) {
    const [key, ...valueParts] = cookie.trim().split('=');
    if (key === SESSION_COOKIE_NAME) {
      return decodeURIComponent(valueParts.join('=')) || null;
    }
  }

  return null;
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

/**
 * cookie のトークンから、ログイン中のユーザーを引く。
 * 行がない・期限切れ・ユーザーが削除済み（deletedAt あり）のときは null。
 * role は毎回 user_meta から読むので、管理画面での変更が次のリクエストから反映される。
 */
export async function findSessionUser(token: string): Promise<AuthUser | null> {
  if (!token) return null;

  const [rows] = await getMysqlPool().query<SessionUserRow[]>(
    `
      SELECT
        u.id AS userId,
        u.email,
        role_meta.metaValue AS role
      FROM session s
      INNER JOIN \`user\` u
        ON u.id = s.userId
      LEFT JOIN user_meta role_meta
        ON role_meta.userId = u.id
       AND role_meta.metaKey = 'role'
      WHERE s.id = ?
        AND s.expiresAt > NOW(6)
        AND u.deletedAt IS NULL
      LIMIT 1
    `,
    [hashToken(token)],
  );

  const row = rows[0];
  if (!row) return null;

  return {
    userId: Number(row.userId),
    email: row.email,
    // JWT を発行していたときと同じく、role の行がなければ 'user' 扱い
    role: row.role || 'user',
  };
}
