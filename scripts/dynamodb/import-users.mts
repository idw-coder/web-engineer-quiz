import { isDeepStrictEqual } from 'node:util';
import { PutCommand, ScanCommand } from '@aws-sdk/lib-dynamodb';

import { USER_TABLE, batchWrite, createTables, db, onAws } from '@/lib/server/db';
import { getPayments } from '@/lib/server/payment';
import { getAnswers, getItem, getUsers } from '@/lib/server/user';
import { readUsers } from './mysql.mts';
import { ImportError, type Item, toUserItems } from './user-items.mts';

async function scanAll(): Promise<Item[]> {
  const items: Item[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const page = await db.send(new ScanCommand({ TableName: USER_TABLE, ConsistentRead: true, ExclusiveStartKey }));
    items.push(...((page.Items ?? []) as Item[]));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

async function main(): Promise<void> {
  if (onAws) throw new ImportError('個人情報を含むので、AWS にはまだ書き込まない');
  await createTables();
  // 番号の行は照合が済んでから書くので、あれば移行は終わっている
  if (await getItem({ pk: 'COUNTER', sk: 'USER' })) throw new ImportError('このテーブルには移行済み');

  const source = readUsers();
  const { items, counter, skipped } = toUserItems(source);
  await batchWrite(USER_TABLE, items.map((Item) => ({ PutRequest: { Item } })));

  // 書いた行と、テーブルにある全部の行を比べる。前に失敗したときの余分な行も見つかる
  const expected = new Map(items.map((item) => [`${item.pk}\n${item.sk}`, item]));
  const actual = await scanAll();
  const extra = actual.filter((item) => !expected.has(`${item.pk}\n${item.sk}`)).length;
  const same = actual.filter((item) => isDeepStrictEqual(item, expected.get(`${item.pk}\n${item.sk}`))).length;
  if (extra > 0 || same !== items.length) throw new ImportError(`照合に失敗。一致 ${same} / ${items.length} 行、余分 ${extra} 行。空のテーブルからやり直す`);

  // アプリの読み取り関数でも、MySQL と同じ件数が見えることを確かめる
  const users = await getUsers();
  if (users.length !== source.users.filter((user) => !user.deletedAt).length) throw new ImportError('ユーザーの件数が違う');
  for (const { id } of source.users) {
    const answers = source.answers.filter((answer) => answer.userId === id).length;
    const payments = source.payments.filter((payment) => payment.userId === id).length;
    if ((await getAnswers(id)).length !== answers) throw new ImportError(`回答の件数が違う: ユーザー ${id}`);
    if ((await getPayments(id, 1, 100)).pagination.total !== payments) throw new ImportError(`決済の件数が違う: ユーザー ${id}`);
  }

  await db.send(new PutCommand({ TableName: USER_TABLE, Item: counter }));
  console.log(`一致: ユーザー ${source.users.length} 人、回答 ${source.answers.length - skipped.answers} 件、決済 ${source.payments.length} 件、ログイン中 ${source.sessions.length - skipped.sessions} 件（全 ${items.length} 行）`);
  console.log(`移さなかった: 期限切れのログイン ${skipped.sessions} 件、ユーザーのいない回答 ${skipped.answers} 件`);
}

// 想定外のエラーの文には行の中身が入ることがあるので、種類だけを出す
main().catch((error: unknown) => {
  console.error(error instanceof ImportError ? error.message : `失敗: ${error instanceof Error ? error.name : 'unknown'}`);
  process.exitCode = 1;
});
