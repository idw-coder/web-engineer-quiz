import assert from 'node:assert/strict';
import { test } from 'node:test';
import { serializeJsonLd } from '../../src/lib/jsonLd.ts';

test('</script> を含む文字列でも script 要素を閉じない', () => {
  const output = serializeJsonLd({ name: '</script><script>alert(1)</script>' });
  assert.equal(output.includes('<'), false);
  assert.equal(output.toLowerCase().includes('</script'), false);
});

test('エスケープしても JSON として元の値に戻る', () => {
  const data = {
    '@context': 'https://schema.org',
    name: '</script><!-- a < b && c > d -->',
    nested: [{ text: '<b>太字</b>' }],
  };
  assert.deepEqual(JSON.parse(serializeJsonLd(data)), data);
});

test('< を含まない入力は JSON.stringify と同じ', () => {
  const data = { '@type': 'WebSite', name: 'Web Engineer Quiz', count: 3 };
  assert.equal(serializeJsonLd(data), JSON.stringify(data));
});
