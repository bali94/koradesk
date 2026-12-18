import { Component, EventEmitter, Input, OnChanges, OnDestroy, Output } from '@angular/core';
import { Subject } from 'rxjs';
declare const __KORA_API_BASE__: string;
export type Notice = {
  id: string;
  kind: string;
  target_type: string;
  target_id: string;
  title: string;
  created_at: string;
  read_at: string | null;
};
export type Snapshot = {
  items: Notice[];
  unread: number;
  conversations: {
    target_type: string;
    target_id: string;
    count: number;
  }[];
};
export const notificationUpdates = new Subject<{
  org: string;
  data: Snapshot;
}>();
export let lastNotificationSnapshot: { org: string; data: Snapshot } | null = null;
export const demoIncoming = new Subject<{
  org: string;
  peer: string;
  body: string;
}>();
export const demoInbox = new Map<string, Notice[]>();
@Component({
  selector: 'kora-notifications',
  standalone: true,
  templateUrl: './notifications.component.html',
})
export class NotificationPanel implements OnChanges, OnDestroy {
  @Input()
  org = '';
  @Input()
  demo = false;
  @Input()
  request: (path: string, method?: string, body?: unknown) => Promise<any> = async () => {};
  @Output()
  navigate = new EventEmitter<Notice>();
  @Output()
  unreadMessages = new EventEmitter<number>();
  data: Snapshot = {
    items: [],
    unread: 0,
    conversations: [],
  };
  open = false;
  busy = false;
  error = '';
  filter = 'all';
  connection = 'Connexion aux notifications…';
  private previous = '';
  private controller?: AbortController;
  private generation = 0;
  private retry?: ReturnType<typeof setTimeout>;
  private hasInitialSnapshot = false;
  private readonly defaultTitle =
    typeof document !== 'undefined' && document.title
      ? document.title
      : 'KoraDesk — Vos équipes avancent';
  desktopPermission: NotificationPermission | 'unsupported' =
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported';
  get filtered() {
    return this.data.items.filter(
      (n) =>
        this.filter === 'all' || (this.filter === 'unread' && !n.read_at) || n.kind === this.filter,
    );
  }
  time(s: string) {
    return new Date(s).toLocaleString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
  ngOnChanges() {
    if (this.previous === this.org) return;
    this.previous = this.org;
    this.generation++;
    this.controller?.abort();
    clearTimeout(this.retry);
    this.open = false;
    this.error = '';
    this.busy = false;
    this.hasInitialSnapshot = false;
    this.apply({
      items: [],
      unread: 0,
      conversations: [],
    });
    if (!this.org) return;
    if (this.demo) {
      if (!demoInbox.has(this.org)) demoInbox.set(this.org, []);
      this.local();
    } else void this.connect(this.generation);
  }
  ngOnDestroy() {
    this.generation++;
    this.controller?.abort();
    clearTimeout(this.retry);
    this.syncDesktopIndicators(0);
  }
  soundEnabled = typeof window !== 'undefined' ? localStorage.getItem('kora_notification_sound') !== 'false' : true;
  private audioCtx?: AudioContext;

  async enableDesktopNotifications() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      this.desktopPermission = 'unsupported';
      return;
    }
    try {
      const result = await Notification.requestPermission();
      this.desktopPermission = result;
      this.syncDesktopIndicators(this.data.unread);
      if (result === 'granted') {
        new Notification('KoraDesk — Notifications activées', {
          body: 'Vous recevrez désormais les alertes et le badge directement sur votre bureau.',
          icon: '/icon-192.png',
        });
      }
    } catch {
      // Permission prompt blocked
    }
  }

  private syncDesktopIndicators(unread: number) {
    if (typeof window === 'undefined') return;
    const count = Math.max(0, Math.floor(unread || 0));

    // 1. Native Dock / Taskbar App Badge (macOS Dock, Windows Taskbar, iOS/Android PWA)
    try {
      const nav = navigator as Navigator & {
        setAppBadge?: (contents?: number) => Promise<void>;
        clearAppBadge?: () => Promise<void>;
      };
      if (count > 0 && typeof nav.setAppBadge === 'function') {
        void nav.setAppBadge(count).catch(() => {});
      } else if (count === 0 && typeof nav.clearAppBadge === 'function') {
        void nav.clearAppBadge().catch(() => {});
      }
    } catch {
      // Ignore unsupported environments
    }

    // Also mirror badge to Service Worker when active
    try {
      navigator.serviceWorker?.controller?.postMessage({
        type: 'SET_BADGE',
        count,
      });
    } catch {
      // Ignore
    }

    // 2. Window / Tab Title counter
    try {
      if (typeof document !== 'undefined') {
        document.title = count > 0 ? `(${count}) ${this.defaultTitle}` : this.defaultTitle;
        this.updateFaviconBadge(count);
      }
    } catch {
      // Ignore
    }
  }

  private updateFaviconBadge(count: number) {
    if (typeof document === 'undefined') return;
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    if (!link) return;
    if (count <= 0) {
      link.href = '/favicon.svg';
      return;
    }
    const label = count > 99 ? '99+' : String(count);
    const fontSize = label.length > 2 ? 15 : label.length > 1 ? 18 : 21;
    const svg =
      `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">` +
      `<rect width="64" height="64" rx="14" fill="#0ea5e9"/>` +
      `<text x="14" y="45" font-family="system-ui,sans-serif" font-size="36" font-weight="800" fill="#ffffff">K</text>` +
      `<circle cx="47" cy="17" r="16" fill="#ef4444" stroke="#ffffff" stroke-width="3"/>` +
      `<text x="47" y="${17 + Math.round(fontSize * 0.35)}" text-anchor="middle" font-family="system-ui,sans-serif" font-size="${fontSize}" font-weight="800" fill="#ffffff">${label}</text>` +
      `</svg>`;
    link.href = 'data:image/svg+xml,' + encodeURIComponent(svg);
  }

  private showSystemNotification(latest?: Notice) {
    if (typeof window === 'undefined' || !('Notification' in window)) return;
    if (Notification.permission !== 'granted' || !latest) return;
    try {
      const kindLabel = latest.kind === 'message' ? 'Messagerie KoraDesk' : 'Ticket KoraDesk';
      const notif = new Notification(kindLabel, {
        body: latest.title,
        icon: '/icon-192.png',
        badge: '/icon-192.png',
        tag: `kora-${latest.id}`,
      });
      notif.onclick = () => {
        try {
          window.focus();
        } catch {}
        void this.activate(latest);
        notif.close();
      };
    } catch {
      // Fallback ignored
    }
  }

  toggleSound() {
    this.soundEnabled = !this.soundEnabled;
    if (typeof window !== 'undefined') {
      localStorage.setItem('kora_notification_sound', String(this.soundEnabled));
    }
    if (this.soundEnabled) {
      this.playNotificationSound();
    }
  }

  playNotificationSound() {
    try {
      const AudioContextClass = window.AudioContext || (window as any).webkitAudioContext;
      if (!AudioContextClass) return;
      if (!this.audioCtx) {
        this.audioCtx = new AudioContextClass();
      }
      if (this.audioCtx.state === 'suspended') {
        void this.audioCtx.resume();
      }

      const now = this.audioCtx.currentTime;

      // Note 1: D5 (587.33 Hz)
      const osc1 = this.audioCtx.createOscillator();
      const gain1 = this.audioCtx.createGain();
      osc1.type = 'sine';
      osc1.frequency.setValueAtTime(587.33, now);
      gain1.gain.setValueAtTime(0.12, now);
      gain1.gain.exponentialRampToValueAtTime(0.0001, now + 0.3);
      osc1.connect(gain1);
      gain1.connect(this.audioCtx.destination);
      osc1.start(now);
      osc1.stop(now + 0.3);

      // Note 2: A5 (880 Hz) slightly delayed for a bright, modern chime
      const osc2 = this.audioCtx.createOscillator();
      const gain2 = this.audioCtx.createGain();
      osc2.type = 'sine';
      osc2.frequency.setValueAtTime(880, now + 0.12);
      gain2.gain.setValueAtTime(0.15, now + 0.12);
      gain2.gain.exponentialRampToValueAtTime(0.0001, now + 0.45);
      osc2.connect(gain2);
      gain2.connect(this.audioCtx.destination);
      osc2.start(now + 0.12);
      osc2.stop(now + 0.45);
    } catch {
      // AudioContext may require user interaction
    }
  }

  apply(data: Snapshot) {
    const previousUnread = this.data.unread;
    const isNewArrival = this.hasInitialSnapshot && data.unread > previousUnread;
    if (this.org) this.hasInitialSnapshot = true;
    this.data = data;
    this.unreadMessages.emit(data.conversations.reduce((sum, c) => sum + c.count, 0));
    lastNotificationSnapshot = {
      org: this.org,
      data,
    };
    notificationUpdates.next(lastNotificationSnapshot);
    this.syncDesktopIndicators(data.unread);
    if (isNewArrival) {
      if (this.soundEnabled) this.playNotificationSound();
      const latestUnread = data.items.find((n) => !n.read_at);
      this.showSystemNotification(latestUnread);
    }
  }
  local() {
    const items = demoInbox.get(this.org) ?? [],
      conversations: Snapshot['conversations'] = [];
    for (const n of items.filter((n) => !n.read_at && n.kind === 'message')) {
      const c = conversations.find(
        (c) => c.target_id === n.target_id && c.target_type === n.target_type,
      );
      if (c) c.count++;
      else
        conversations.push({
          target_id: n.target_id,
          target_type: n.target_type,
          count: 1,
        });
    }
    this.apply({
      items: items.slice(0, 100),
      unread: items.filter((n) => !n.read_at).length,
      conversations,
    });
  }
  simulate() {
    demoIncoming.next({
      org: this.org,
      peer: 'amadou',
      body: 'Message de démonstration : le dossier est prêt pour votre revue.',
    });
    demoInbox.get(this.org)!.unshift({
      id: crypto.randomUUID(),
      kind: 'message',
      target_type: 'peer',
      target_id: 'amadou',
      title: 'Message de démonstration — Amadou',
      created_at: new Date().toISOString(),
      read_at: null,
    });
    this.local();
  }
  async connect(g: number) {
    const org = this.org;
    this.controller = new AbortController();
    try {
      const response = await fetch(__KORA_API_BASE__ + '/notifications/stream', {
        credentials: 'include',
        headers: {
          'X-Organisation-Id': org,
        },
        signal: this.controller.signal,
      });
      if (g !== this.generation) {
        await response.body?.cancel();
        return;
      }
      if (!response.ok) {
        if (response.status === 401 || response.status === 403) {
          this.connection = 'Accès interrompu. Reconnectez-vous ou actualisez votre abonnement.';
          this.apply({
            items: [],
            unread: 0,
            conversations: [],
          });
          return;
        }
        throw Error('Connexion indisponible');
      }
      if (!response.body) throw Error('Flux indisponible');
      this.connection = 'Notifications en direct';
      const reader = response.body.getReader(),
        decoder = new TextDecoder();
      let buffer = '';
      while (g === this.generation) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, {
          stream: true,
        });
        let index;
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const event = buffer.slice(0, index);
          buffer = buffer.slice(index + 2);
          if (event.startsWith('data: ') && g === this.generation)
            this.apply(JSON.parse(event.slice(6)));
        }
      }
    } catch (e) {
      if (g !== this.generation) return;
      this.connection = 'Reconnexion aux notifications…';
    }
    if (g === this.generation) this.retry = setTimeout(() => void this.connect(g), 3000);
  }
  async mark(n: Notice) {
    await this.update(
      {
        id: n.id,
      },
      () => {
        n.read_at = new Date().toISOString();
      },
    );
  }
  async markAll() {
    await this.update(
      {
        all: true,
      },
      () => {
        for (const n of demoInbox.get(this.org) ?? []) n.read_at = new Date().toISOString();
      },
    );
  }
  async update(body: unknown, local: () => void) {
    if (this.busy) return;
    const g = this.generation;
    this.busy = true;
    this.error = '';
    try {
      if (this.demo) {
        local();
        this.local();
      } else {
        await this.request('notifications/read', 'POST', body);
        const data = await this.request('notifications');
        if (g === this.generation) this.apply(data);
      }
    } catch {
      if (g === this.generation) this.error = 'Impossible de modifier les notifications.';
    } finally {
      if (g === this.generation) this.busy = false;
    }
  }
  async activate(n: Notice) {
    const g = this.generation;
    await this.mark(n);
    if (g === this.generation && !this.error) {
      this.navigate.emit(n);
      this.open = false;
    }
  }
}
