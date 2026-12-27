'use client';

import { useEffect } from 'react';
import { usePathname } from 'next/navigation';
import { pinScroll } from './pinScroll';

function getHashTarget() {
  const hash = window.location.hash.slice(1);
  if (!hash) return null;

  try {
    return document.getElementById(decodeURIComponent(hash));
  } catch {
    return document.getElementById(hash);
  }
}

// 見出しより上で図が描画されると目的の見出しが画面の下へ押し出されるので、
// ページの高さが変わるたびに見出しへ合わせ直す
export function HashAnchorScroller() {
  const pathname = usePathname();

  useEffect(() => {
    let frameId = 0;
    let stopPinning = () => {};

    const scrollToHash = (behavior?: ScrollBehavior) => {
      getHashTarget()?.scrollIntoView({ block: 'start', behavior });
    };

    const scheduleScroll = () => {
      cancelAnimationFrame(frameId);
      frameId = requestAnimationFrame(() => {
        frameId = requestAnimationFrame(() => {
          scrollToHash();
          stopPinning();
          if (getHashTarget()) stopPinning = pinScroll(() => scrollToHash('instant'));
        });
      });
    };

    scheduleScroll();
    window.addEventListener('hashchange', scheduleScroll);

    return () => {
      cancelAnimationFrame(frameId);
      stopPinning();
      window.removeEventListener('hashchange', scheduleScroll);
    };
  }, [pathname]);

  return null;
}
