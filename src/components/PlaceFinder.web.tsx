import { useEffect } from 'react';

import type { FoundPlace } from './PlaceFinder';

/** 웹 미리보기에서는 주소 검색을 하지 않는다 */
export function PlaceFinder({ onDone }: { query: string; onDone: (hit: FoundPlace | null, error?: string) => void }) {
  useEffect(() => {
    onDone(null, '주소 검색은 휴대폰 앱에서 할 수 있어요.');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return null;
}
