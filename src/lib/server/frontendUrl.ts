/** 画面のURL。Google ログインの戻り先と、送信元の確認に使う。本番で設定を忘れたときは、どちらも受け付けない */
export const getFrontendUrl = (): string | undefined =>
  process.env.FRONTEND_URL || (process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:3000');
