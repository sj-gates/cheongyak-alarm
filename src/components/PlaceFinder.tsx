import { useEffect, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import { WebView, type WebViewMessageEvent } from 'react-native-webview';

import { WEB_BASE } from '@/lib/config';

export interface FoundPlace {
  lat: number;
  lng: number;
  address: string;
}

const TIMEOUT_MS = 20000;

/**
 * 주소·건물 이름 → 좌표. 카카오 주소 검색은 등록된 사이트에서만 되므로, 보이지 않는 WebView 로 사이트의 place.html 을 열어 묻는다.
 * 주소가 접속 기록에 남지 않게 주소창(?q=)이 아니라 페이지가 열린 뒤에 넘긴다.
 * 찾는 동안에만 그린다. onDone 은 한 번만 불린다 (null: 못 찾음).
 */
export function PlaceFinder({ query, onDone }: { query: string; onDone: (hit: FoundPlace | null, error?: string) => void }) {
  const web = useRef<WebView>(null);
  const finished = useRef(false);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  const finish = (hit: FoundPlace | null, error?: string) => {
    if (finished.current) return;
    finished.current = true;
    done.current(hit, error);
  };

  useEffect(() => {
    const timer = setTimeout(() => finish(null, '응답 시간이 초과됐어요. 인터넷 연결을 확인해 주세요.'), TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, []);

  const onMessage = (e: WebViewMessageEvent) => {
    let m: { ready?: boolean; hit?: FoundPlace | null; error?: string };
    try {
      m = JSON.parse(e.nativeEvent.data);
    } catch {
      return;
    }
    if (m.ready) web.current?.injectJavaScript(`window.findPlace(${JSON.stringify(query)}); true;`);
    else if (m.error) finish(null, m.error);
    else if ('hit' in m) finish(m.hit && Number.isFinite(m.hit.lat) && Number.isFinite(m.hit.lng) ? m.hit : null);
  };

  return (
    <View style={styles.hidden} pointerEvents="none">
      <WebView
        ref={web}
        source={{ uri: `${WEB_BASE}/place.html` }}
        onMessage={onMessage}
        onError={() => finish(null, '인터넷 연결을 확인해 주세요.')}
        onHttpError={() => finish(null, '주소 검색을 열지 못했어요.')}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  hidden: { position: 'absolute', width: 1, height: 1, opacity: 0 },
});
