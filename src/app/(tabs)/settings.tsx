import Ionicons from '@expo/vector-icons/Ionicons';
import Constants from 'expo-constants';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import {
  Alert,
  KeyboardAvoidingView,
  Linking,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';

import { Banner, Button, Card, Chip, SectionTitle, ToggleRow } from '@/components/ui';
import { PlacesSettings } from '@/components/PlacesSettings';
import { DAY_BEFORE_HOUR, DAY_OF_HOUR } from '@/lib/alertPlan';
import { KIND_GROUPS, kindMeta } from '@/lib/categories';
import { CONTACT_URL, PRIVACY_URL } from '@/lib/config';
import { dateTimeLabel, timeAgo } from '@/lib/dates';
import { formatManwon } from '@/lib/format';
import {
  getPermissionState,
  isNative,
  notifyNow,
  scheduleTestAlert,
  type PermissionState,
} from '@/lib/notifications';
import type { PushState } from '@/lib/push';
import { REGION_NAMES } from '@/lib/regions';
import { errorMessage } from '@/lib/site';
import { appendAlertLog, clearAlertLog, loadAlertLog } from '@/lib/storage';
import { useApp } from '@/lib/store';
import type { AlertLogEntry, Kind, SpecialKind } from '@/lib/types';
import { useColors } from '@/theme';

const SPECIAL_KINDS: SpecialKind[] = ['신혼부부', '생애최초', '신생아', '청년', '다자녀', '노부모'];

function notify(title: string, message: string) {
  if (Platform.OS === 'web') window.alert(`${title}\n\n${message}`);
  else Alert.alert(title, message);
}

function toggleIn<T>(list: T[], item: T): T[] {
  return list.includes(item) ? list.filter((x) => x !== item) : [...list, item];
}

/** 숫자 입력칸: 입력 중엔 글자 그대로, 벗어날 때 숫자로 저장 (값이 바뀌면 key 로 다시 그린다) */
function NumberField({
  value,
  onCommit,
  placeholder,
  suffix,
}: {
  value: number | null;
  onCommit: (v: number | null) => void;
  placeholder: string;
  suffix: string;
}) {
  const c = useColors();
  const [text, setText] = useState(value === null ? '' : String(value));
  const commit = () => {
    const n = Number(text.replace(/[^0-9.]/g, ''));
    onCommit(text.trim() === '' || !Number.isFinite(n) || n <= 0 ? null : n);
  };
  return (
    <View style={[styles.numField, { borderColor: c.border, backgroundColor: c.cardAlt }]}>
      <TextInput
        value={text}
        onChangeText={setText}
        onBlur={commit}
        onSubmitEditing={commit}
        placeholder={placeholder}
        placeholderTextColor={c.faint}
        keyboardType="numeric"
        returnKeyType="done"
        style={[styles.numInput, { color: c.text }]}
      />
      <Text style={{ color: c.sub, fontSize: 13 }}>{suffix}</Text>
    </View>
  );
}

function LinkRow({ label, url }: { label: string; url: string }) {
  const c = useColors();
  return (
    <Text style={[styles.link, { color: c.primary }]} accessibilityRole="link" onPress={() => Linking.openURL(url).catch(() => {})}>
      {label}
    </Text>
  );
}

/** 서버가 알림을 보낼 수 있는 상태인지 */
function PushStatus({ push, onRetry }: { push: PushState | null; onRetry: () => void }) {
  const c = useColors();
  if (!push) return null;
  const color = push.active ? c.success : push.error ? c.accent : c.faint;
  return (
    <View>
      <View style={styles.keyStatus}>
        <Ionicons name={push.active ? 'checkmark-circle' : 'alert-circle'} size={18} color={color} />
        <Text style={[styles.keyStatusText, { color: c.text, flex: 1 }]}>
          {push.active ? `서버 알림 연결됨${push.at ? ` · ${timeAgo(push.at)} 확인` : ''}` : push.error ? '서버 알림에 연결하지 못했어요' : '알림을 모두 꺼 두었어요'}
        </Text>
        {push.error ? (
          <Text style={{ color: c.primary, fontWeight: '700' }} onPress={onRetry}>
            다시 연결
          </Text>
        ) : null}
      </View>
      {push.error ? (
        <Text style={[styles.hint, { color: c.faint, marginTop: 4 }]}>
          {push.error}
          {'\n'}그동안은 휴대폰이 직접 알려 드려요. 새 공고 알림은 조금 늦을 수 있어요.
        </Text>
      ) : null}
    </View>
  );
}

export default function SettingsScreen() {
  const c = useColors();
  const app = useApp();
  const s = app.settings;

  const [busy, setBusy] = useState<string | null>(null);
  const [permission, setPermission] = useState<PermissionState>('unsupported');
  const [log, setLog] = useState<AlertLogEntry[]>([]);

  const refreshStatus = useCallback(async () => {
    setPermission(await getPermissionState().catch(() => 'unsupported' as const));
    setLog(await loadAlertLog());
  }, []);

  useFocusEffect(
    useCallback(() => {
      refreshStatus();
    }, [refreshStatus])
  );

  const run = async (name: string, fn: () => Promise<void>) => {
    setBusy(name);
    try {
      await fn();
    } catch (e) {
      notify('오류', errorMessage(e));
    } finally {
      setBusy(null);
      refreshStatus();
    }
  };

  const clearLog = () => {
    const go = async () => {
      await clearAlertLog();
      setLog([]);
    };
    if (Platform.OS === 'web') go();
    else
      Alert.alert('알림내역 지우기', '지금까지 받은 알림내역을 모두 지울까요?', [
        { text: '취소', style: 'cancel' },
        { text: '지우기', style: 'destructive', onPress: go },
      ]);
  };

  const needPermission = async () => {
    const ok = await app.connectAlerts();
    if (!ok) {
      Alert.alert('알림이 꺼져 있어요', '휴대폰 설정에서 청약알림의 알림을 허용해 주세요.', [
        { text: '닫기', style: 'cancel' },
        { text: '설정 열기', onPress: () => Linking.openSettings() },
      ]);
    }
    return ok;
  };

  const testNow = () =>
    run('test', async () => {
      if (!isNative) return notify('알림 테스트', '알림은 휴대폰 앱에서만 울려요.');
      if (!(await needPermission())) return;
      const title = '🔔 알림 테스트';
      const body = '청약 알림이 정상적으로 동작해요.';
      await notifyNow(title, body, {}, 'new');
      await appendAlertLog([{ at: Date.now(), title, body }]);
    });

  const testScheduled = () =>
    run('sched', async () => {
      if (!isNative) return notify('예약 알림 테스트', '알림은 휴대폰 앱에서만 울려요.');
      if (!(await needPermission())) return;
      await scheduleTestAlert(10, '⏰ 내일 1순위 접수 (테스트)', '찜한 공고 접수일 알림은 이런 모양으로 와요.');
      notify('10초 뒤에 알림이 와요', '앱을 닫거나 홈 화면으로 나가서 확인해 보세요.');
    });

  const checkNow = () =>
    run('refresh', async () => {
      const r = await app.refresh();
      if (r) notify(r.ok ? '확인 완료' : '확인 실패', `${r.message}${r.total !== undefined ? `\n받아온 공고 ${r.total}건` : ''}`);
    });

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        style={{ backgroundColor: c.bg }}
        contentContainerStyle={styles.container}
        keyboardShouldPersistTaps="handled">
        {!isNative ? (
          <Banner icon="phone-portrait-outline" color={c.accent} text="미리보기 화면이에요. 알림은 휴대폰 앱에서 동작해요." />
        ) : null}

        <SectionTitle title="받아볼 공고 종류" />
        <Card style={{ gap: 14 }}>
          {KIND_GROUPS.map((g) => {
            const allOn = g.kinds.every((k) => s.kinds.includes(k));
            return (
              <View key={g.title}>
                <View style={styles.groupHead}>
                  <Text style={[styles.label, { color: c.text, marginBottom: 0 }]}>{g.title}</Text>
                  <Text
                    style={{ color: c.primary, fontSize: 13, fontWeight: '700' }}
                    onPress={() =>
                      app.updateSettings({
                        kinds: allOn
                          ? s.kinds.filter((k) => !g.kinds.includes(k))
                          : [...new Set<Kind>([...s.kinds, ...g.kinds])],
                      })
                    }>
                    {allOn ? '모두 끄기' : '모두 켜기'}
                  </Text>
                </View>
                <View style={styles.wrap}>
                  {g.kinds.map((k) => (
                    <Chip
                      key={k}
                      label={kindMeta(k).label}
                      selected={s.kinds.includes(k)}
                      onPress={() => app.updateSettings({ kinds: toggleIn<Kind>(s.kinds, k) })}
                    />
                  ))}
                </View>
              </View>
            );
          })}
          <Text style={[styles.hint, { color: c.faint, marginTop: 0 }]}>
            고른 종류만 목록에 보이고 새 공고 알림도 와요.
          </Text>
        </Card>

        <SectionTitle
          title="관심 지역"
          right={
            <Text style={{ color: c.primary, fontSize: 13, fontWeight: '700' }} onPress={() => app.updateSettings({ regions: [] })}>
              전국으로
            </Text>
          }
        />
        <Card>
          <View style={styles.wrap}>
            {REGION_NAMES.map((r) => (
              <Chip
                key={r}
                label={r}
                selected={s.regions.includes(r)}
                onPress={() => app.updateSettings({ regions: toggleIn(s.regions, r) })}
              />
            ))}
          </View>
          <Text style={[styles.hint, { color: c.faint }]}>
            {s.regions.length === 0
              ? '전국 공고를 알려 드려요.'
              : `공고 목록 위에 ${s.regions.join(' · ')} 탭이 생기고, 이 지역 새 공고만 알려 드려요.`}
          </Text>
        </Card>

        <SectionTitle title="새 공고 알림 조건 (선택)" />
        <Card>
          <Text style={[styles.label, { color: c.text }]}>최고 분양가</Text>
          <NumberField key={`p${s.maxPrice}`} value={s.maxPrice} onCommit={(v) => app.updateSettings({ maxPrice: v })} placeholder="제한 없음" suffix="만원 이하" />
          {s.maxPrice ? <Text style={[styles.hint, { color: c.primary }]}>{formatManwon(s.maxPrice)} 이하 주택형이 있는 공고</Text> : null}

          <Text style={[styles.label, { color: c.text, marginTop: 14 }]}>전용면적</Text>
          <View style={styles.row}>
            <View style={{ flex: 1 }}>
              <NumberField key={`a${s.minArea}`} value={s.minArea} onCommit={(v) => app.updateSettings({ minArea: v })} placeholder="최소" suffix="㎡" />
            </View>
            <Text style={{ color: c.sub, alignSelf: 'center' }}>~</Text>
            <View style={{ flex: 1 }}>
              <NumberField key={`b${s.maxArea}`} value={s.maxArea} onCommit={(v) => app.updateSettings({ maxArea: v })} placeholder="최대" suffix="㎡" />
            </View>
          </View>

          <Text style={[styles.label, { color: c.text, marginTop: 14 }]}>특별공급 (APT)</Text>
          <View style={styles.wrap}>
            {SPECIAL_KINDS.map((k) => (
              <Chip
                key={k}
                label={k}
                selected={s.specialKinds.includes(k)}
                onPress={() => app.updateSettings({ specialKinds: toggleIn(s.specialKinds, k) })}
              />
            ))}
          </View>
          <Text style={[styles.hint, { color: c.faint }]}>
            비워 두면 공급유형·지역만 봐요. 조건을 넣으면 주택형 가운데 하나라도 맞는 공고만 알려요.
          </Text>
        </Card>

        <SectionTitle title="새 공고 알림" />
        <Card>
          <ToggleRow
            label="새 모집공고 알림"
            hint="새로 올라온 공고가 위 조건에 맞으면 알려요"
            value={s.newNoticeAlert}
            onChange={(v) => app.updateSettings({ newNoticeAlert: v })}
          />
          <Text style={[styles.hint, { color: c.faint, marginTop: 4 }]}>
            매일 오전 {DAY_OF_HOUR}시와 밤 {DAY_BEFORE_HOUR - 12}시에 모아서 알려 드려요.
          </Text>
        </Card>

        <SectionTitle title="찜한 공고 청약 접수일 알림" />
        <Card>
          <ToggleRow
            label="전날 알림"
            hint={`밤 ${DAY_BEFORE_HOUR - 12}시 · 예: 내일 1순위 접수`}
            value={s.dayBeforeAlert}
            onChange={(v) => app.updateSettings({ dayBeforeAlert: v })}
          />
          <ToggleRow
            label="당일 알림"
            hint={`오전 ${DAY_OF_HOUR}시 · 예: 오늘 1순위 접수, 오늘 특별공급 접수 마감`}
            value={s.dayOfAlert}
            onChange={(v) => app.updateSettings({ dayOfAlert: v })}
          />
        </Card>

        <SectionTitle title="내 장소" />
        <PlacesSettings />

        <SectionTitle title="알림 상태" />
        <Card style={{ gap: 8 }}>
          {isNative ? (
            <View style={styles.keyStatus}>
              <Ionicons
                name={permission === 'granted' ? 'checkmark-circle' : 'alert-circle'}
                size={18}
                color={permission === 'granted' ? c.success : c.danger}
              />
              <Text style={[styles.keyStatusText, { color: c.text, flex: 1 }]}>
                알림 권한: {permission === 'granted' ? '허용됨' : permission === 'denied' ? '꺼짐' : '아직 묻지 않음'}
              </Text>
              {permission !== 'granted' ? (
                <Text style={{ color: c.primary, fontWeight: '700' }} onPress={needPermission}>
                  허용하기
                </Text>
              ) : null}
            </View>
          ) : null}
          {Platform.OS === 'android' && permission === 'granted' ? <PushStatus push={app.push} onRetry={app.connectAlerts} /> : null}
          <Button label="🔔 알림 테스트" onPress={testNow} loading={busy === 'test'} />
          <Button label="⏰ 예약 알림 테스트 (10초 후)" variant="secondary" onPress={testScheduled} loading={busy === 'sched'} />
          <Button label="지금 새 공고 확인" variant="ghost" icon="refresh" onPress={checkNow} loading={busy === 'refresh'} />
          {Platform.OS === 'android' ? (
            <Text style={[styles.hint, { color: c.faint }]}>
              알림이 늦거나 안 오면 휴대폰 설정 → 애플리케이션 → 청약알림 → 배터리를 ‘제한 없음’으로 바꿔 보세요.
            </Text>
          ) : null}
        </Card>

        <SectionTitle
          title="알림내역"
          right={
            log.length > 0 ? (
              <Text style={{ color: c.primary, fontSize: 13, fontWeight: '700' }} onPress={clearLog}>
                지우기
              </Text>
            ) : null
          }
        />
        <Card style={{ paddingVertical: 4 }}>
          {log.length === 0 ? (
            <Text style={[styles.hint, { color: c.faint, marginVertical: 10 }]}>
              새 공고 알림과 테스트 알림이 여기에 쌓여요.
            </Text>
          ) : (
            log.slice(0, 30).map((e, i) => (
              <Pressable
                key={e.id}
                disabled={!e.noticeKey}
                onPress={() => e.noticeKey && router.push(`/notice/${e.noticeKey}`)}
                style={({ pressed }) => [
                  styles.logRow,
                  i > 0 && { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: c.border },
                  { opacity: pressed ? 0.6 : 1 },
                ]}>
                <Text style={[styles.logTime, { color: c.faint }]}>{dateTimeLabel(e.at)}</Text>
                <Text style={[styles.logTitle, { color: c.text }]}>{e.title}</Text>
                <Text style={[styles.logBody, { color: c.sub }]}>{e.body}</Text>
              </Pressable>
            ))
          )}
        </Card>

        <SectionTitle title="앱 정보" />
        <Card style={{ gap: 10 }}>
          <Text style={[styles.about, { color: c.text }]}>
            청약알림은 개인이 만든 앱이에요. 정부·공공기관의 공식 앱이 아니고, 한국부동산원·청약홈·국토교통부와 제휴하거나 이들을 대표하지 않아요.
          </Text>
          <Text style={[styles.about, { color: c.sub }]}>
            공고·일정·경쟁률·실거래가는 아래 공개 자료를 옮겨 보여 드리는 참고용이에요. 청약 신청과 최종 확인은 꼭 청약홈의 모집공고문으로 하세요.
          </Text>
          <LinkRow label="청약홈 (한국부동산원)" url="https://www.applyhome.co.kr" />
          <LinkRow label="공공데이터포털" url="https://www.data.go.kr" />
          <LinkRow label="국토교통부 실거래가 공개시스템" url="https://rt.molit.go.kr" />
          <LinkRow label="개인정보처리방침" url={PRIVACY_URL} />
          <LinkRow label="문의하기" url={CONTACT_URL} />
        </Card>

        <Text style={[styles.footer, { color: c.faint }]}>청약알림 {Constants.expoConfig?.version ?? ''}</Text>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { padding: 16, paddingTop: 0, paddingBottom: 40 },
  keyStatus: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  keyStatusText: { fontSize: 14, fontWeight: '700' },
  row: { flexDirection: 'row', gap: 8 },
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  hint: { fontSize: 12, lineHeight: 18, marginTop: 10 },
  label: { fontSize: 14, fontWeight: '700', marginBottom: 8 },
  groupHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 8,
  },
  numField: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 12,
    height: 44,
    gap: 6,
  },
  numInput: { flex: 1, fontSize: 15, paddingVertical: 0 },
  about: { fontSize: 13, lineHeight: 20 },
  link: { fontSize: 14, fontWeight: '700', paddingVertical: 2 },
  footer: { fontSize: 11, textAlign: 'center', marginTop: 28, lineHeight: 17 },
  logRow: { paddingVertical: 11 },
  logTime: { fontSize: 11, fontWeight: '700' },
  logTitle: { fontSize: 14, fontWeight: '700', marginTop: 2 },
  logBody: { fontSize: 13, marginTop: 2, lineHeight: 18 },
});
