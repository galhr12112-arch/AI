import * as Sentry from '@sentry/react-native';
import { ENV } from '@/config';
/** Crash reports only: no user identity, screenshots, breadcrumb text or performance tracing. */
export function initMonitoring() {
  if (!ENV.sentryDsn) return;
  Sentry.init({ dsn: ENV.sentryDsn, sendDefaultPii: false, tracesSampleRate: 0, enabled: !__DEV__, beforeBreadcrumb: (b) => (b.category === 'console' ? null : { ...b, data: undefined }) });
}
export function report(error: unknown, where: string) {
  if (__DEV__) console.warn(`[${where}]`, error);
  if (ENV.sentryDsn) Sentry.captureException(error, { tags: { where } });
}
