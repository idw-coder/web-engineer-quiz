// 目的の位置へ飛んだあと、レイアウトの変化に合わせて位置を直し続ける時間
const PIN_DURATION_MS = 8000;

// 読者が自分でスクロールし始めたら、位置の補正をやめる
const USER_SCROLL_EVENTS = ['wheel', 'touchstart', 'keydown', 'pointerdown'] as const;

/**
 * ページの高さが変わるたびに、目的の位置へ合わせ直す。戻り値を呼ぶと補正をやめる。
 *
 * MermaidDiagram はクライアントで非同期に描画され、枠が50pxほどから数百pxへ伸びる。
 * スクロール位置はその前に決まるため、目的の位置より上で図が描画されると画面の外へ押し出される。
 */
export function pinScroll(scrollToTarget: () => void): () => void {
  let frameId = 0;
  let pageHeight = document.documentElement.scrollHeight;

  // 図の描画中にスムーズスクロールを重ねると、古い目標位置で止まるので、scrollToTarget は即時に合わせること。
  // observe直後の通知では高さが変わっていないので、始めのスムーズスクロールは邪魔しない
  const resizeObserver = new ResizeObserver(() => {
    const height = document.documentElement.scrollHeight;
    if (height === pageHeight) return;
    pageHeight = height;
    cancelAnimationFrame(frameId);
    frameId = requestAnimationFrame(scrollToTarget);
  });

  const stop = () => {
    cancelAnimationFrame(frameId);
    clearTimeout(timer);
    resizeObserver.disconnect();
    USER_SCROLL_EVENTS.forEach((type) => window.removeEventListener(type, stop));
  };

  const timer = window.setTimeout(stop, PIN_DURATION_MS);
  resizeObserver.observe(document.documentElement);
  resizeObserver.observe(document.body);
  USER_SCROLL_EVENTS.forEach((type) => window.addEventListener(type, stop, { passive: true }));

  return stop;
}
