import { OAuth2Client } from 'google-auth-library';

import { getFrontendUrl } from './frontendUrl';
import { UserError } from './user';

/** コールバックのURLは、リクエストのホスト名ではなく設定値から作る。プロキシの後ろでは、ホスト名が公開しているものと違うことがあるため */
function createClient(): OAuth2Client {
  const { GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET } = process.env;
  const frontendUrl = getFrontendUrl();
  if (!frontendUrl || !GOOGLE_CLIENT_ID || !GOOGLE_CLIENT_SECRET) throw new UserError('Google login is not configured');
  return new OAuth2Client({
    clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET,
    redirectUri: new URL('/api/auth/google/callback', frontendUrl).toString(),
  });
}

export const getGoogleUrl = (state: string): string =>
  createClient().generateAuthUrl({ scope: ['openid', 'email', 'profile'], state });

export async function fetchGoogleProfile(code: string): Promise<{ sub: string; email: string; name?: string }> {
  const client = createClient();
  const { tokens } = await client.getToken(code);
  if (!tokens.id_token) throw new UserError('Google login failed');
  const profile = (await client.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_CLIENT_ID })).getPayload();
  // 未確認のメールを受け付けると、他人のメールの既存ユーザーに紐付いてしまう（今の実装と同じ確認）
  if (!profile?.sub || !profile.email || profile.email_verified !== true) throw new UserError('Google login failed');
  return { sub: profile.sub, email: profile.email, name: profile.name };
}
