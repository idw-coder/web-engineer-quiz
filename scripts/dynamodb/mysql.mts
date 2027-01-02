import { execFileSync } from 'node:child_process';

import { onAws } from '@/lib/server/db';
import { ImportError } from './sync.mts';
import type { UserSource } from './user-items.mts';

/**
 * mysql コンテナから JSON で読む（SELECT だけ）。パスワードはコンテナ内の環境変数を使い、ここには出さない。
 * docker は DOCKER_HOST=ssh://… があれば、そのサーバーのコンテナにつながる
 */
export function select<T>(sql: string): T[] {
  if (onAws && !process.env.DOCKER_HOST?.startsWith('ssh://')) throw new ImportError('開発用の MySQL を本番のテーブルに書かないよう、DOCKER_HOST=ssh://<本番のサーバー> を付ける');
  const out = execFileSync('docker', ['exec', '-i', 'mysql', 'sh', '-c',
    'MYSQL_PWD="$MYSQL_PASSWORD" mysql -u"$MYSQL_USER" --default-character-set=utf8mb4 -N --raw myapp',
  ], { input: `SET time_zone='+00:00'; SET TRANSACTION READ ONLY; ${sql}`, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  return out.trim().split('\n').filter(Boolean).map((line) => JSON.parse(line) as T);
}

const iso = (column: string) => `DATE_FORMAT(${column}, '%Y-%m-%dT%H:%i:%s.%fZ')`;
export const toIso = (value: string) => new Date(value.replace(/(\.\d{3})\d*Z$/, '$1Z')).toISOString();

export interface QuizRow { id: number; slug: string; category_id: number; author_id: number; question: string; explanation: string | null; created_at: string; updated_at: string; deleted_at: string | null }
export interface ChoiceRow { id: number; quiz_id: number; choice_text: string; is_correct: number; display_order: number | null }

export const readAll = () => ({
  quizzes: select<QuizRow>(`SELECT JSON_OBJECT('id',id,'slug',slug,'category_id',category_id,'author_id',author_id,'question',question,'explanation',explanation,'created_at',${iso('created_at')},'updated_at',${iso('updated_at')},'deleted_at',${iso('deleted_at')}) FROM quiz ORDER BY id;`),
  choices: select<ChoiceRow>(`SELECT JSON_OBJECT('id',id,'quiz_id',quiz_id,'choice_text',choice_text,'is_correct',is_correct,'display_order',display_order) FROM quiz_choice ORDER BY quiz_id, COALESCE(display_order,0), id;`),
  tags: select<{ id: number; slug: string; name: string }>(`SELECT JSON_OBJECT('id',id,'slug',slug,'name',name) FROM quiz_tag ORDER BY id;`),
  taggings: select<{ quiz_id: number; quiz_tag_id: number }>(`SELECT JSON_OBJECT('quiz_id',quiz_id,'quiz_tag_id',quiz_tag_id) FROM quiz_tagging ORDER BY id;`),
  categories: select<{ id: number; slug: string; category_name: string; description: string | null; display_order: number | null; thumbnail_path: string | null; author_id: number | null; deleted_at: string | null }>(`SELECT JSON_OBJECT('id',id,'slug',slug,'category_name',category_name,'description',description,'display_order',display_order,'thumbnail_path',thumbnail_path,'author_id',author_id,'deleted_at',${iso('deleted_at')}) FROM quiz_category ORDER BY id;`),
});

/** 個人情報を含む。画面やログに出さないこと */
export const readUsers = (): UserSource => ({
  users: select(`SELECT JSON_OBJECT('id',id,'name',name,'email',email,'googleId',googleId,'microsoftId',microsoftId,'stripeCustomerId',stripeCustomerId,'createdAt',${iso('createdAt')},'updatedAt',${iso('updatedAt')},'deletedAt',${iso('deletedAt')}) FROM user ORDER BY id;`),
  meta: select(`SELECT JSON_OBJECT('userId',userId,'metaKey',metaKey,'metaValue',metaValue) FROM user_meta;`),
  sessions: select(`SELECT JSON_OBJECT('id',id,'userId',userId,'expiresAt',${iso('expiresAt')}) FROM session;`),
  answers: select(`SELECT JSON_OBJECT('userId',user_id,'quizId',quiz_id,'categoryId',category_id,'isCorrect',is_correct,'answeredAt',${iso('answered_at')}) FROM quiz_answers;`),
  payments: select(`SELECT JSON_OBJECT('userId',userId,'stripeSessionId',stripeSessionId,'stripePaymentIntentId',stripePaymentIntentId,'status',status,'amount',amount,'currency',currency,'description',description,'createdAt',${iso('createdAt')},'updatedAt',${iso('updatedAt')}) FROM payment;`),
  // 次の番号は最大24時間前の値が返ることがあるので、保存された値を使わせない
  nextUserId: select<{ next: number }>(`SET information_schema_stats_expiry = 0; SELECT JSON_OBJECT('next',COALESCE(AUTO_INCREMENT,1)) FROM information_schema.tables WHERE table_schema = DATABASE() AND table_name = 'user';`)[0]!.next,
});
