import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

const ID = 'rest-timer';
Notifications.setNotificationHandler({ handleNotification: async () => ({ shouldShowBanner: false, shouldShowList: false, shouldPlaySound: false, shouldSetBadge: false }) });

/** Local notification so the timer still works with the phone locked. Silent no-op without permission. */
export async function scheduleRestAlert(seconds: number, next: string) {
  if (Platform.OS === 'web') return;
  await cancelRestAlert();
  let { granted, canAskAgain } = await Notifications.getPermissionsAsync();
  if (!granted && canAskAgain) granted = (await Notifications.requestPermissionsAsync()).granted;
  if (!granted || seconds < 5) return;
  await Notifications.scheduleNotificationAsync({
    identifier: ID, content: { title: 'Rest done', body: next, sound: true },
    trigger: { type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL, seconds: Math.round(seconds) },
  });
}
export async function cancelRestAlert() { if (Platform.OS !== 'web') await Notifications.cancelScheduledNotificationAsync(ID).catch(() => {}); }
