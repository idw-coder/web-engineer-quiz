import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { test } from 'node:test';
import { BOOK_INDEX } from '../../src/app/books/_constants/bookIndex.ts';

const booksDir = new URL('../../content/books/', import.meta.url);

function readHeadings(book, chapter) {
  const raw = readFileSync(new URL(`${book}/${chapter}.mdx`, booksDir), 'utf8');
  const body = raw.replace(/^```[\s\S]*?^```/gm, '');
  return [...body.matchAll(/^#{2,3} +(.+?) *$/gm)].map((m) => m[1].replace(/[`*]/g, ''));
}

for (const [book, groups] of Object.entries(BOOK_INDEX)) {
  const items = groups.flatMap((group) => group.items);

  test(`${book}: 目次の飛び先の見出しが章にある`, () => {
    const missing = items.filter((i) => i.heading && !readHeadings(book, i.chapter).includes(i.heading));
    assert.deepEqual(missing, []);
  });

  test(`${book}: すべての章が目次から開ける`, () => {
    const chapters = readdirSync(new URL(`${book}/`, booksDir))
      .filter((f) => f.endsWith('.mdx'))
      .map((f) => f.slice(0, -4));
    const listed = new Set(items.map((i) => i.chapter));
    assert.deepEqual(chapters.filter((c) => !listed.has(c)), []);
  });

  test(`${book}: 目次の名前が重複していない`, () => {
    const labels = items.map((i) => i.label);
    assert.equal(new Set(labels).size, labels.length);
  });
}
