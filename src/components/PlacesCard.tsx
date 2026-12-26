import { router, useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useState } from 'react';
import { Linking, Pressable, StyleSheet, Text, View } from 'react-native';

import {
  commuteLabel,
  distanceKm,
  estimateMinutes,
  fetchRoute,
  kakaoRouteUrl,
  loadPlaces,
  minutesLabel,
  wonLabel,
  type Place,
  type PlacesData,
  type RouteResult,
} from '@/lib/places';
import type { AppNotice } from '@/lib/types';
import { useColors } from '@/theme';

const clock = (t: number) => new Date(t).toTimeString().slice(0, 5);

/**
 * 공고 → 내 장소까지. 장소마다 한 줄 요약이고, 누르면 경로가 펼쳐진다.
 * commute: 직장이면 한 달 출퇴근 시간까지 (분석 화면)
 */
export function PlacesCard({ notice, commute = false }: { notice: AppNotice; commute?: boolean }) {
  const c = useColors();
  const [data, setData] = useState<PlacesData | null>(null);
  // 장소 순서대로. 없음: 불러오는 중, null: 실패
  const [routes, setRoutes] = useState<Record<number, RouteResult | null>>({});
  const [open, setOpen] = useState<number | null>(null);

  // 설정에서 장소를 등록하고 돌아왔을 때도 다시 읽는다
  useFocusEffect(
    useCallback(() => {
      let alive = true;
      loadPlaces().then((d) => {
        if (!alive) return;
        setRoutes({});
        setData(d);
      });
      return () => {
        alive = false;
      };
    }, [])
  );

  const geo = notice.geo;
  const lat = geo?.lat;
  const lng = geo?.lng;
  useEffect(() => {
    if (!data || lat === undefined || lng === undefined) return;
    let alive = true;
    data.places.forEach((p, i) => {
      fetchRoute(p, { lat, lng }).then(
        (r) => alive && setRoutes((prev) => ({ ...prev, [i]: r })),
        () => alive && setRoutes((prev) => ({ ...prev, [i]: null }))
      );
    });
    return () => {
      alive = false;
    };
  }, [data, lat, lng]);

  if (!geo || !data) return null;
  if (data.places.length === 0) {
    return (
      <Text style={[styles.empty, { color: c.sub }]}>
        직장·본가를 등록하면 이 공고까지 걸리는 시간을 보여 드려요.{' '}
        <Text style={{ color: c.primary, fontWeight: '700' }} onPress={() => router.navigate('/settings')}>
          내 장소 등록하기
        </Text>
      </Text>
    );
  }

  const done = data.places.every((_, i) => i in routes);
  const at = Object.values(routes).reduce((m, r) => Math.max(m, r && (r.car || r.transit) ? r.at : 0), 0);
  const note = !done
    ? '길찾기 결과를 불러오는 중이에요…'
    : at
      ? `${clock(at)} 기준 · 자동차는 실시간 교통, 대중교통은 서울시 환승경로예요.`
      : '길찾기를 불러오지 못해 직선거리로 어림한 시간이에요.';

  return (
    <View>
      {data.places.map((p, i) => (
        <PlaceRow
          key={`${p.label}-${i}`}
          place={p}
          notice={notice}
          route={routes[i]}
          hourly={data.hourly}
          commute={commute && p.label === '직장'}
          open={open === i}
          onToggle={() => setOpen(open === i ? null : i)}
          divider={i > 0}
        />
      ))}
      <Text style={[styles.note, { color: c.faint }]}>
        {note}
        {geo.approx ? ' 공고 위치는 동네 기준이에요.' : ''} 내 장소는 이 휴대폰에만 저장돼요.
      </Text>
    </View>
  );
}

function PlaceRow({
  place,
  notice,
  route,
  hourly,
  commute,
  open,
  onToggle,
  divider,
}: {
  place: Place;
  notice: AppNotice;
  route: RouteResult | null | undefined;
  hourly: number;
  commute: boolean;
  open: boolean;
  onToggle: () => void;
  divider: boolean;
}) {
  const c = useColors();
  const geo = notice.geo!;
  const km = distanceKm(place, geo);
  const est = estimateMinutes(km);
  const { car = null, transit = null } = route ?? {};
  const transitText = transit ? minutesLabel(transit.minutes) : `약 ${minutesLabel(est.transit)}`;
  const carText = car ? minutesLabel(car.minutes) : `약 ${minutesLabel(est.car)}`;

  return (
    <View style={divider && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border }}>
      <Pressable onPress={onToggle} style={styles.head} accessibilityRole="button" accessibilityLabel={`${place.label} ${open ? '접기' : '자세히'}`}>
        <Text style={[styles.label, { color: c.text }]}>{place.label}</Text>
        <Text style={[styles.quick, { color: c.sub }]}>
          대중교통 {transitText} · 차 {carText}
        </Text>
        <Text style={{ color: c.sub }}>{open ? '▴' : '▾'}</Text>
      </Pressable>
      {open ? (
        <View style={styles.detail}>
          <Text style={[styles.line, { color: c.text }]}>
            <Text style={styles.strong}>대중교통 {transitText}</Text>
            {transit ? ` · ${transit.transfers ? `환승 ${transit.transfers}회` : '환승 없음'}` : ''}
          </Text>
          {transit?.lines.length ? <Text style={[styles.sub, { color: c.sub }]}>{transit.lines.join(' → ')}</Text> : null}
          {route && !transit ? <Text style={[styles.sub, { color: c.sub }]}>서울시 경로 검색 범위 밖이라 어림이에요</Text> : null}
          <Text style={[styles.line, { color: c.text }]}>
            <Text style={styles.strong}>자동차 {carText}</Text>
            {car ? ` · ${car.km}km${car.toll ? ` · 통행료 ${wonLabel(car.toll)}` : ''}${car.taxi ? ` · 택시 약 ${wonLabel(car.taxi)}` : ''}` : ''}
          </Text>
          <Text style={[styles.sub, { color: c.sub }]}>직선거리 {km < 10 ? km.toFixed(1) : Math.round(km)}km</Text>
          {commute ? (
            <Text style={[styles.sub, { color: c.sub }]}>{commuteLabel(transit?.minutes ?? est.transit, hourly, !transit)}</Text>
          ) : null}
          <Text
            style={[styles.go, { color: c.primary }]}
            onPress={() => Linking.openURL(kakaoRouteUrl(place, geo, notice.name)).catch(() => {})}>
            카카오맵 길찾기
          </Text>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  empty: { fontSize: 13, lineHeight: 20, paddingVertical: 10 },
  head: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
  label: { fontSize: 15, fontWeight: '800' },
  quick: { flex: 1, fontSize: 13, textAlign: 'right' },
  detail: { paddingBottom: 12, gap: 3 },
  line: { fontSize: 14, marginTop: 2 },
  strong: { fontWeight: '700' },
  sub: { fontSize: 13, lineHeight: 18 },
  go: { fontSize: 14, fontWeight: '700', paddingTop: 8 },
  note: { fontSize: 11, lineHeight: 16, paddingBottom: 10, paddingTop: 2 },
});
