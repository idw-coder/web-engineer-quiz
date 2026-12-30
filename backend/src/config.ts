import { GetParametersByPathCommand, SSMClient } from '@aws-sdk/client-ssm';

const NAMES = ['FRONTEND_URL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'STRIPE_SECRET_KEY', 'STRIPE_WEBHOOK_SECRET', 'QUIZ_AGENT_TOKEN_SHA256'] as const;
export type Config = Partial<Record<(typeof NAMES)[number], string>>;

const CACHE_MS = 5 * 60 * 1000;
let cached: { at: number; value: Promise<Config> } | undefined;

async function load(path: string): Promise<Config> {
  const ssm = new SSMClient({});
  const config: Config = {};
  let NextToken: string | undefined;
  do {
    const page = await ssm.send(new GetParametersByPathCommand({ Path: path, WithDecryption: true, NextToken }));
    for (const { Name, Value } of page.Parameters ?? []) {
      const name = NAMES.find((candidate) => Name === `${path}/${candidate}`);
      if (name) config[name] = Value;
    }
    NextToken = page.NextToken;
  } while (NextToken);
  return config;
}

/** Lambda では SSM パラメータストアから読む。手元では環境変数を使う */
export async function getConfig(): Promise<Config> {
  const path = process.env.PARAMETER_PATH;
  if (!path) return Object.fromEntries(NAMES.map((name) => [name, process.env[name]]));
  if (!cached || Date.now() - cached.at > CACHE_MS) {
    const value = load(path);
    cached = { at: Date.now(), value };
    value.catch(() => { cached = undefined; });
  }
  return cached.value;
}
