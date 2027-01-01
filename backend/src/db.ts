import { CreateTableCommand, DynamoDBClient, ResourceInUseException, TransactionCanceledException } from '@aws-sdk/client-dynamodb';
import { BatchGetCommand, BatchWriteCommand, DynamoDBDocumentClient, QueryCommand, TransactWriteCommand, UpdateCommand } from '@aws-sdk/lib-dynamodb';
import type { BatchWriteCommandInput, QueryCommandInput, TransactWriteCommandInput } from '@aws-sdk/lib-dynamodb';

// 手元では DynamoDB Local に接続し、AWS の認証情報は読まない。DYNAMODB=aws を付けたときだけ、手元からも AWS に接続する
export const onAws = Boolean(process.env.AWS_LAMBDA_FUNCTION_NAME) || process.env.DYNAMODB === 'aws';
const client = onAws
  ? new DynamoDBClient({ region: 'ap-northeast-1' })
  : new DynamoDBClient({
      endpoint: 'http://127.0.0.1:8010',
      region: 'ap-northeast-1',
      credentials: { accessKeyId: 'local', secretAccessKey: 'local' },
    });

export const db = DynamoDBDocumentClient.from(client, { marshallOptions: { removeUndefinedValues: true } });

const prefix = process.env.TABLE_PREFIX ?? 'dev';
export const QUIZ_TABLE = `${prefix}-quiz`;
export const USER_TABLE = `${prefix}-user`;

/** DynamoDB Local にテーブルを作る。AWS のテーブルは Terraform（infra/db）で作るので、何もしない */
export async function createTables(): Promise<void> {
  if (onAws) return;
  for (const TableName of [QUIZ_TABLE, USER_TABLE]) {
    try {
      await client.send(new CreateTableCommand({
        TableName,
        BillingMode: 'PAY_PER_REQUEST',
        AttributeDefinitions: [
          { AttributeName: 'pk', AttributeType: 'S' },
          { AttributeName: 'sk', AttributeType: 'S' },
        ],
        KeySchema: [
          { AttributeName: 'pk', KeyType: 'HASH' },
          { AttributeName: 'sk', KeyType: 'RANGE' },
        ],
      }));
    } catch (error) {
      if (!(error instanceof ResourceInUseException)) throw error;
    }
  }
}

/** 番号を count 個まとめて採番し、先頭の番号を返す。登録に失敗した番号は欠番になる（AUTO_INCREMENT と同じ） */
export async function allocateIds(table: string, name: string, count = 1): Promise<number> {
  const { Attributes } = await db.send(new UpdateCommand({
    TableName: table,
    Key: { pk: 'COUNTER', sk: name },
    UpdateExpression: 'ADD #value :count',
    ExpressionAttributeNames: { '#value': 'value' },
    ExpressionAttributeValues: { ':count': count },
    ReturnValues: 'UPDATED_NEW',
  }));
  return Number(Attributes?.value) - count + 1;
}

/** 1つのキーに属する行を、1MBごとのページをたどって全部読む */
export async function queryAll<T>(input: QueryCommandInput): Promise<T[]> {
  const items: T[] = [];
  let ExclusiveStartKey: Record<string, unknown> | undefined;
  do {
    const page = await db.send(new QueryCommand({ ...input, ExclusiveStartKey }));
    items.push(...((page.Items ?? []) as T[]));
    ExclusiveStartKey = page.LastEvaluatedKey;
  } while (ExclusiveStartKey);
  return items;
}

/** 100件ずつキーで読む。ない行は返さない。混雑で読めなかった分は、残りがなくなるまで読み直す */
export async function batchGet<T>(table: string, keys: Record<string, unknown>[]): Promise<T[]> {
  const items: T[] = [];
  for (let i = 0; i < keys.length; i += 100) {
    let rest = keys.slice(i, i + 100);
    for (let attempt = 0; rest.length > 0; attempt++) {
      if (attempt >= 8) throw new Error(`BatchGet left ${rest.length} items`);
      if (attempt > 0) await backoff(attempt);
      const result = await db.send(new BatchGetCommand({ RequestItems: { [table]: { Keys: rest } } }));
      items.push(...((result.Responses?.[table] ?? []) as T[]));
      rest = result.UnprocessedKeys?.[table]?.Keys ?? [];
    }
  }
  return items;
}

const THROTTLED = new Set(['ProvisionedThroughputExceededException', 'ThrottlingException', 'RequestLimitExceeded']);
/** 固定した読み書きの量を超えて断られたか */
export const isThrottled = (error: unknown): boolean => error instanceof Error && THROTTLED.has(error.name);

type TransactOperation = NonNullable<TransactWriteCommandInput['TransactItems']>[number];
export interface TransactStep { label: string; op: TransactOperation }

/** どの操作が原因で取り消されたかを label で返す。retryable は他の書き込みとの競合 */
export class TransactFailed extends Error {
  constructor(readonly failed: string[], readonly retryable: boolean) {
    super(`Transaction canceled: ${failed.join(', ') || 'conflict'}`);
    this.name = 'TransactFailed';
  }
}

const RETRYABLE_CODES = new Set(['TransactionConflict', 'ThrottlingError', 'ProvisionedThroughputExceeded']);

export async function transact(steps: TransactStep[]): Promise<void> {
  try {
    await db.send(new TransactWriteCommand({ TransactItems: steps.map((step) => step.op) }));
  } catch (error) {
    if (!(error instanceof TransactionCanceledException)) throw error;
    const codes = (error.CancellationReasons ?? []).map((reason) => reason.Code);
    const failed = steps.filter((_, i) => codes[i] === 'ConditionalCheckFailed').map((step) => step.label);
    const retryable = codes.some((code) => RETRYABLE_CODES.has(code ?? ''));
    if (failed.length === 0 && !retryable) throw error;
    throw new TransactFailed(failed, retryable);
  }
}

type WriteRequest = NonNullable<BatchWriteCommandInput['RequestItems']>[string][number];
/** 25件ずつ書き込む。混雑で処理されなかった分は、残りがなくなるまで再送する */
export async function batchWrite(table: string, requests: WriteRequest[]): Promise<void> {
  for (let i = 0; i < requests.length; i += 25) {
    let rest = requests.slice(i, i + 25);
    for (let attempt = 0; rest.length > 0; attempt++) {
      if (attempt >= 8) throw new Error(`BatchWrite left ${rest.length} items`);
      if (attempt > 0) await backoff(attempt);
      const result = await db.send(new BatchWriteCommand({ RequestItems: { [table]: rest } }));
      rest = result.UnprocessedItems?.[table] ?? [];
    }
  }
}

/** 1分ごとの回数制限。Lambda は複数同時に動くので、メモリではなくDBで数える */
export async function consumeRate(name: string, limit: number, now = Date.now()): Promise<boolean> {
  const minute = Math.floor(now / 60_000);
  const { Attributes } = await db.send(new UpdateCommand({
    TableName: USER_TABLE,
    Key: { pk: `RATE#${name}`, sk: String(minute) },
    UpdateExpression: 'ADD #count :one SET #ttl = :ttl',
    ExpressionAttributeNames: { '#count': 'count', '#ttl': 'ttl' },
    ExpressionAttributeValues: { ':one': 1, ':ttl': minute * 60 + 3600 },
    ReturnValues: 'UPDATED_NEW',
  }));
  return Number(Attributes?.count) <= limit;
}

export async function backoff(attempt: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, Math.random() * Math.min(20 * 2 ** attempt, 500)));
}
