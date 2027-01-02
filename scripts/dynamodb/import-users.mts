import { USER_TABLE, createTables } from '@/lib/server/db';
import { readUsers } from './mysql.mts';
import { parseMode, run, syncTable } from './sync.mts';
import { toUserItems } from './user-items.mts';

run(async () => {
  const { final } = parseMode();
  await createTables();
  const source = readUsers();
  const { items, counter, skipped } = toUserItems(source);
  // 固定した書き込みの量（infra）は毎秒10
  await syncTable(USER_TABLE, items, [counter], { final, unitsPerSecond: 8 });
  console.log(`ユーザー ${source.users.length} 人、回答 ${source.answers.length - skipped.answers} 件、決済 ${source.payments.length} 件、ログイン中 ${source.sessions.length - skipped.sessions} 件`);
  console.log(`移さなかった: 期限切れのログイン ${skipped.sessions} 件、ユーザーのいない回答 ${skipped.answers} 件`);
});
