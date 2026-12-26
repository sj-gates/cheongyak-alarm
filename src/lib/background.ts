import * as BackgroundTask from 'expo-background-task';
import * as TaskManager from 'expo-task-manager';

import { runCheck } from './check';
import { isNative } from './notifications';

const CHECK_TASK = 'cheongyak-check';
const INTERVAL_MINUTES = 12 * 60;

// 전역에서 정의해야 앱이 꺼져 있을 때 시스템이 깨워도 찾을 수 있다 (index.ts 에서 import)
if (isNative) {
  TaskManager.defineTask(CHECK_TASK, async () => {
    try {
      const result = await runCheck();
      return result.ok
        ? BackgroundTask.BackgroundTaskResult.Success
        : BackgroundTask.BackgroundTaskResult.Failed;
    } catch {
      return BackgroundTask.BackgroundTaskResult.Failed;
    }
  });
}

/**
 * 하루 두 번쯤 백그라운드에서 공고를 받고 서버 구독을 확인한다.
 * 알림은 서버가 보내지만, 구독이 끊겼을 때 스스로 다시 잇고 그동안은 이 확인이 대신 알린다.
 */
export async function registerBackgroundCheck() {
  if (!isNative) return;
  await BackgroundTask.registerTaskAsync(CHECK_TASK, { minimumInterval: INTERVAL_MINUTES });
}
