import { OAuth2Client } from 'google-auth-library';

import type { Config } from './config.ts';
import { UserError } from './user.ts';

/** コールバックのURLは、リクエストのホスト名ではなく設定値から作る。CloudFrontの後ろではホスト名がAPI Gatewayのものになるため */
function createClient(config: Config): OAuth2Client {
  const { FRONTEND_URL, GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = config;
  if (!FRONTEND_URL || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new UserError('Google login is not configured');
  return new OAuth2Client({
    clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET,
    redirectUri: new URL('/api/auth/google/callback', FRONTEND_URL).toString(),
  });
}

export const getGoogleUrl = (config: Config, state: string): string =>
  createClient(config).generateAuthUrl({ scope: ['openid', 'email', 'profile'], state });

export async function fetchGoogleProfile(config: Config, code: string): Promise<{ sub: string; email: string; name?: string }> {
  const client = createClient(config);
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new UserError('Google login failed');
  const profile = (await client.verifyIdToken({ idToken: tokens.id_token, audience: config.GOOGLE_CLIENT_ID })).getPayload();
  // 未確認のメールを受け付けると、他人のメールの既存ユーザーに紐付いてしまう（今の実装と同じ確認）
  if (!profile?.sub || !profile.email || profile.email_verified !== true) throw new UserError('Google login failed');
  return { sub: profile.sub, email: profile.email, name: profile.name };
}
