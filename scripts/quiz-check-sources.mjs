// クイズ追加用のJSONファイルの出典（sources）のページを取得し、quote がページ本文にあるかを確かめる。
//
// 使い方: pnpm quiz:check-sources <file>
//
// 先に quiz:validate と同じ検証を行い、エラーがあればページは取得しない。
// 判定の内容は scripts/lib/quiz-sources.mjs。結果を問題ごとに表示し、1件でもエラーがあれば終了コード1。
// 出典のページだけに接続する。本番APIには接続せず、トークンも読まない。
import { isDirectRun, parseFileArgs, runCli } from './lib/quiz-agent.mjs';
import { checkSourcesOfFile, formatSourceCheck } from './lib/quiz-sources.mjs';

const USAGE = 'Usage: pnpm quiz:check-sources <file>';

async function main() {
  const options = parseFileArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const { result } = await checkSourcesOfFile(options.file);
  for (const line of formatSourceCheck(result)) console.log(line);
  if (result.errorCount > 0) process.exitCode = 1;
}

if (isDirectRun(import.meta.url)) {
  runCli(main, USAGE);
}
