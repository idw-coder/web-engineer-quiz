import { isDeepStrictEqual } from 'node:util';
import { ScanCommand } from '@aws-sdk/lib-dynamodb';

import { batchWrite, db, onAws, transact } from '@/lib/server/db';

export type Item = { pk: string; sk: string } & Record<string, unknown>;
/** メッセージには、メールなどの個人情報を入れない */
export class ImportError extends Error {}

const keyOf = ({ pk, sk }: Item) => `${pk}\n${sk}`;
const writeUnits = (item: Item) => Math.ceil(Buffer.byteLength(JSON.stringify(item)) / 1024);

async function scanAll(TableName: string): Promise<Map<string, Item>> {
  const items: Item[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const page = await db.send(new ScanCommand({ TableName, ConsistentRead: true, ExclusiveStartKey }));
    items.push(...((page.Items ?? []) as Item[]));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return new Map(items.map((item) => [keyOf(item), item]));
}

const difference = (expected: Map<string, Item>, actual: Map<string, Item>) => ({
  changed: [...expected].filter(([key, item]) => !isDeepStrictEqual(item, actual.get(key))).map(([, item]) => item),
  extra: [...actual].filter(([key]) => !expected.has(key)).map(([, item]) => item),
});

/** AWS では --rehearse（予行）か --final（本番）を必ず選ぶ。手元では常に本番と同じ動き */
export function parseMode(args = process.argv.slice(2), aws = onAws): { final: boolean } {
  if (!aws) return { final: true };
  if (args.length !== 1 || !['--rehearse', '--final'].includes(args[0]!)) throw new ImportError('AWS では --rehearse か --final のどちらかを付ける');
  return { final: args[0] === '--final' };
}

/**
 * テーブルの中身を items と同じにし、全部の行を照合する。違う行だけを書き、余分な行は消すので、何度でもやり直せる。
 * 番号の行（counters）は final のときだけ、照合のあとに書く。アプリが使い始めたテーブルには必ずあるので、あれば何もせずに止める
 */
export async function syncTable(table: string, items: Item[], counters: Item[], { final, unitsPerSecond }: { final: boolean; unitsPerSecond: number }): Promise<void> {
  const expected = new Map(items.map((item) => [keyOf(item), item]));
  const before = await scanAll(table);
  if ([...before.values()].some((item) => item.pk === 'COUNTER')) throw new ImportError(`${table} は移行済み。上書きしない`);

  const { changed, extra } = difference(expected, before);
  const requests = [
    ...changed.map((Item) => ({ units: writeUnits(Item), request: { PutRequest: { Item } } })),
    ...extra.map((item) => ({ units: writeUnits(item), request: { DeleteRequest: { Key: { pk: item.pk, sk: item.sk } } } })),
  ];
  console.log(`${table}: 書く ${changed.length} 行、消す ${extra.length} 行、そのまま ${items.length - changed.length} 行`);
  // AWS では書き込みの量を固定している（infra）ので、超えて断られない速さで書く
  for (let i = 0; i < requests.length; i += 10) {
    const chunk = requests.slice(i, i + 10);
    const started = Date.now();
    await batchWrite(table, chunk.map(({ request }) => request));
    const wait = chunk.reduce((sum, { units }) => sum + units, 0) / unitsPerSecond * 1000 - (Date.now() - started);
    if (onAws && wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
  }

  const rest = difference(expected, await scanAll(table));
  if (rest.changed.length > 0 || rest.extra.length > 0) throw new ImportError(`照合に失敗。違う行 ${rest.changed.length}、余分な行 ${rest.extra.length}。もう一度実行する`);
  // 一部だけ書かれて、やり直せなくなることがないよう、まとめて確定する
  if (final) await transact(counters.map((Item) => ({ label: Item.sk, op: { Put: { TableName: table, Item } } })));
  console.log(`${table}: 全 ${items.length} 行が一致${final ? '' : '（予行。切り替えるときに --final でもう一度実行する）'}`);
}

/** 想定外のエラーの文には行の中身が入ることがあるので、種類だけを出す */
export function run(main: () => Promise<void>): void {
  main().catch((error: unknown) => {
    console.error(error instanceof ImportError ? error.message : `失敗: ${error instanceof Error ? error.name : 'unknown'}`);
    process.exitCode = 1;
  });
}
