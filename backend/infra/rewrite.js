// Next.js の静的出力は /about を about.html に書き出すので、拡張子のないURLを読み替える
function handler(event) {
  var request = event.request;
  var uri = request.uri;
  if (uri === '/') return request;
  if (uri.endsWith('/')) uri = uri.slice(0, -1);
  if (uri.lastIndexOf('.') <= uri.lastIndexOf('/')) uri += '.html';
  request.uri = uri;
  return request;
}
