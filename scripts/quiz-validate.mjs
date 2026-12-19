// クイズ追加用のJSONファイルを、本番に送らずに検証する。
//
// 使い方: pnpm quiz:validate <file>
//
// 確かめる内容はサーバー（POST /api/agent/quizzes）の入力検証のうち、DBを見なくてできるものすべてと、
// 各問題の sources（出典）。カテゴリーやタグがDBに存在するか、既存の問題と重複していないかは確かめない。
// ネットワークに接続せず、トークンも読まない。
import { isDirectRun, parseFileArgs, runCli } from './lib/quiz-agent.mjs';
import { loadAndValidateQuizFile } from './lib/quiz-file.mjs';

const USAGE = 'Usage: pnpm quiz:validate <file>';

async function main() {
  const options = parseFileArgs(process.argv.slice(2));
  if (options.help) {
    console.log(USAGE);
    return;
  }

  const body = await loadAndValidateQuizFile(options.file);
  console.log(`OK: ${options.file}（category=${body.category}、${body.quizzes.length}問）`);
  for (const quiz of body.quizzes) {
    console.log(`  ${quiz.slug}`);
  }
}

if (isDirectRun(import.meta.url)) {
  runCli(main, USAGE);
}
