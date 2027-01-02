'use client';

import { useState } from 'react';

/** 読み込めなかった画像は取り除き、下に敷いたブログ名を見せる。 */
export function TechBlogThumbnail({ src }: { src: string }) {
  const [failed, setFailed] = useState(false);
  if (failed) return null;

  return (
    // 配信元のドメインが不定で next/image の許可リストに書けないため、img で直接読む
    // eslint-disable-next-line @next/next/no-img-element
    <img
      // ハイドレーション前に失敗した画像では onError が呼ばれないため、ここでも調べる
      ref={(img) => {
        if (img?.complete && img.naturalWidth === 0) setFailed(true);
      }}
      src={src}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
      className="absolute inset-0 size-full bg-white object-cover"
    />
  );
}
