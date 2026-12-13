/**
 * JSON-LD を `<script type="application/ld+json">` に埋め込むための文字列にする。
 *
 * JSON.stringify は `<` をエスケープしないため、値に `</script>` が含まれると
 * script 要素が途中で閉じて任意のHTMLが実行される（XSS対策）。
 * `<` を `\u003c` に置き換えても、JSON としての値は変わらない。
 */
export function serializeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, '\\u003c');
}
