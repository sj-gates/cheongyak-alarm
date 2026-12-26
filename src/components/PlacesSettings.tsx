import { useEffect, useState } from 'react';
import { Alert, Platform, StyleSheet, Text, TextInput, View } from 'react-native';

import { PlaceFinder, type FoundPlace } from './PlaceFinder';
import { Button, Card, Chip } from './ui';
import { MAX_PLACES, PLACE_LABELS, loadPlaces, savePlaces, type PlacesData } from '@/lib/places';
import { useColors } from '@/theme';

function say(message: string) {
  if (Platform.OS === 'web') window.alert(message);
  else Alert.alert('내 장소', message);
}

/** 설정의 "내 장소": 직장·본가 등 3곳까지 + 내 시간 가치 */
export function PlacesSettings() {
  const c = useColors();
  const [data, setData] = useState<PlacesData>({ places: [], hourly: 0 });
  const [label, setLabel] = useState(PLACE_LABELS[0]);
  const [query, setQuery] = useState('');
  const [hourly, setHourly] = useState('');
  const [finding, setFinding] = useState<string | null>(null);

  useEffect(() => {
    loadPlaces().then((d) => {
      setData(d);
      setHourly(d.hourly ? String(d.hourly) : '');
    });
  }, []);

  const save = (next: PlacesData) => {
    setData(next);
    savePlaces(next).catch(() => say('저장하지 못했어요. 다시 해 주세요.'));
  };

  // '기타'만 여러 곳 넣을 수 있다
  const labels = PLACE_LABELS.filter((l) => l === '기타' || !data.places.some((p) => p.label === l));
  const picked = labels.includes(label) ? label : labels[0];

  const onDone = (hit: FoundPlace | null, error?: string) => {
    setFinding(null);
    if (!hit) return say(error ?? '그 주소를 찾지 못했어요. 도로명 주소나 건물 이름으로 다시 넣어 보세요.');
    save({ ...data, places: [...data.places, { label: picked, address: hit.address, lat: hit.lat, lng: hit.lng }] });
    setQuery('');
  };

  const commitHourly = () => {
    const n = Math.max(0, Math.round(Number(hourly.replace(/[^0-9]/g, '')) || 0));
    setHourly(n ? String(n) : '');
    if (n !== data.hourly) save({ ...data, hourly: n });
  };

  const start = () => {
    const q = query.trim();
    if (q) setFinding(q);
  };

  return (
    <Card style={{ gap: 10 }}>
      {data.places.map((p, i) => (
        <View key={`${p.label}-${i}`} style={styles.place}>
          <View style={{ flex: 1 }}>
            <Text style={[styles.label, { color: c.text }]}>{p.label}</Text>
            <Text style={[styles.address, { color: c.sub }]}>{p.address}</Text>
          </View>
          <Text
            style={{ color: c.primary, fontSize: 13, fontWeight: '700', padding: 6 }}
            accessibilityRole="button"
            onPress={() => save({ ...data, places: data.places.filter((_, j) => j !== i) })}>
            삭제
          </Text>
        </View>
      ))}

      {data.places.length < MAX_PLACES ? (
        <>
          <View style={styles.wrap}>
            {labels.map((l) => (
              <Chip key={l} label={l} selected={picked === l} onPress={() => setLabel(l)} />
            ))}
          </View>
          <View style={styles.row}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={start}
              editable={!finding}
              placeholder="주소나 건물 이름 (예: 여의도 IFC)"
              placeholderTextColor={c.faint}
              returnKeyType="search"
              style={[styles.input, { flex: 1, color: c.text, borderColor: c.border, backgroundColor: c.cardAlt }]}
            />
            <Button label="추가" variant="secondary" onPress={start} loading={!!finding} disabled={!query.trim()} />
          </View>
        </>
      ) : null}

      <View style={styles.row}>
        <Text style={[styles.address, { color: c.text, alignSelf: 'center', flex: 1 }]}>내 시간 가치 (선택)</Text>
        <TextInput
          value={hourly}
          onChangeText={setHourly}
          onBlur={commitHourly}
          onSubmitEditing={commitHourly}
          keyboardType="numeric"
          placeholder="예: 15000"
          placeholderTextColor={c.faint}
          style={[styles.input, { width: 110, textAlign: 'right', color: c.text, borderColor: c.border, backgroundColor: c.cardAlt }]}
        />
        <Text style={[styles.address, { color: c.sub, alignSelf: 'center' }]}>원/시간</Text>
      </View>
      <Text style={[styles.hint, { color: c.faint }]}>
        공고마다 내 장소까지 걸리는 시간을 보여 드려요. 주소는 이 휴대폰에만 저장돼요. 주소를 찾을 때 검색어가 카카오로, 길찾기 때 좌표만 길찾기 서버로 가요.
      </Text>
      {finding ? <PlaceFinder query={finding} onDone={onDone} /> : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  place: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  label: { fontSize: 14, fontWeight: '800' },
  address: { fontSize: 13, lineHeight: 18 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  row: { flexDirection: 'row', gap: 8 },
  input: { borderWidth: 1, borderRadius: 12, paddingHorizontal: 12, height: 46, fontSize: 14, paddingVertical: 0 },
  hint: { fontSize: 12, lineHeight: 18 },
});
