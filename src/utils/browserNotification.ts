/**
 * Browser & Chrome Mobile Notification utility.
 * Uses ServiceWorkerRegistration.showNotification() when available (required on Android Chrome),
 * with seamless fallback to window.Notification on desktop browsers.
 */

export type BrowserNotifPermission = 'granted' | 'denied' | 'default' | 'unsupported';

let swRegistrationPromise: Promise<ServiceWorkerRegistration | null> | null = null;

export function getNotificationPermissionStatus(): BrowserNotifPermission {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission as BrowserNotifPermission;
}

export function registerNotificationServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) {
    return Promise.resolve(null);
  }
  if (!swRegistrationPromise) {
    swRegistrationPromise = navigator.serviceWorker
      .register('/sw.js')
      .then((reg) => reg)
      .catch(() => null);
  }
  return swRegistrationPromise;
}

export async function requestBrowserNotificationPermission(): Promise<BrowserNotifPermission> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    await registerNotificationServiceWorker();
    const result = await Notification.requestPermission();
    return result as BrowserNotifPermission;
  } catch {
    return getNotificationPermissionStatus();
  }
}

export interface ChromeNotificationPayload {
  title: string;
  body: string;
  tag?: string;
  icon?: string;
  actionLink?: string;
  requireInteraction?: boolean;
}

export async function showChromeNotification(
  payload: ChromeNotificationPayload
): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }

  const options: NotificationOptions & { vibrate?: number[] } = {
    body: payload.body,
    tag: payload.tag || `simantap_${Date.now()}`,
    icon: payload.icon || undefined,
    requireInteraction: Boolean(payload.requireInteraction),
    vibrate: [220, 100, 220],
    data: {
      actionLink: payload.actionLink || '',
    },
  };

  // Prefer ServiceWorkerRegistration.showNotification (works on Google Chrome Android mobile + desktop)
  try {
    if ('serviceWorker' in navigator) {
      const reg = (await registerNotificationServiceWorker()) || (await navigator.serviceWorker.ready);
      if (reg && typeof reg.showNotification === 'function') {
        await reg.showNotification(payload.title, options);
        return true;
      }
    }
  } catch {
    // Fallback below
  }

  // Fallback for desktop browsers when SW is not yet active
  try {
    const n = new Notification(payload.title, options);
    n.onclick = () => {
      window.focus();
      n.close();
      if (payload.actionLink) {
        window.dispatchEvent(
          new CustomEvent('SIMANTAP_NAVIGATE_MENU', { detail: payload.actionLink })
        );
      }
    };
    return true;
  } catch {
    return false;
  }
}

export function playNotificationChime(): void {
  if (typeof window === 'undefined') return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, start: number, duration: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.001, start);
      gain.gain.exponentialRampToValueAtTime(0.12, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };

    playTone(880, now, 0.18);
    playTone(1174.66, now + 0.16, 0.24);
  } catch {
    // AudioContext may be blocked before user interaction; fail silently
  }
}
