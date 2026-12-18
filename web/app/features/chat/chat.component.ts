import { Component, ElementRef, Input, OnChanges, OnDestroy, ViewChild } from '@angular/core';
import {
  demoIncoming,
  demoInbox,
  lastNotificationSnapshot,
  Notice,
  notificationUpdates,
} from '../notifications/notifications.component';
type Person = {
  id: string;
  name: string;
  role: string;
};
type Group = {
  id: string;
  name: string;
  members: string[];
};
type Message = {
  id: string;
  sender_id: string;
  kind: string;
  body: string;
  created_at: string;
  file_id?: string;
  target?: string;
};
type Local = {
  groups: Group[];
  messages: Message[];
  files: Map<string, File>;
  status: string;
};
const demos = new Map<string, Local>();
@Component({
  selector: 'kora-chat',
  standalone: true,
  templateUrl: './chat.component.html',
})
export class ChatPanel implements OnChanges, OnDestroy {
  @Input()
  openChat: Notice | null = null;
  private opened: Notice | null = null;
  counts: Record<string, number> = {};
  loadingMessages = false;
  private updateCounts(
    conversations: { target_type: string; target_id: string; count: number }[],
  ) {
    const activeKey = this.group ? 'group:' + this.group : this.peer ? 'peer:' + this.peer : null;
    const countsMap: Record<string, number> = {};
    for (const c of conversations) {
      const k = c.target_type + ':' + c.target_id;
      if (k !== activeKey && c.count > 0) {
        countsMap[k] = c.count;
      }
    }
    this.counts = countsMap;
  }
  private incoming = demoIncoming.subscribe((m) => {
    if (this.demo && m.org === this.org)
      this.local.messages.push({
        id: crypto.randomUUID(),
        sender_id: m.peer,
        kind: 'text',
        body: m.body,
        target: 'p:' + m.peer,
        created_at: new Date().toISOString(),
      });
  });
  private notifications = notificationUpdates.subscribe(({ org, data }) => {
    if (org !== this.org) return;
    this.updateCounts(data.conversations);
    if (this.visible && !this.busy && (this.peer || this.group)) {
      void this.refresh();
      void this.markConversation();
    }
  });
  @Input()
  demo = false;
  @Input()
  org = '';
  @Input()
  userId = '';
  @Input()
  members: Person[] = [];
  @Input()
  visible = false;
  @Input()
  request: (path: string, method?: string, body?: unknown) => Promise<any> = async () => {
    throw Error('API indisponible');
  };
  groups: Group[] = [];
  messages: Message[] = [];
  presence: Record<string, string> = {};
  myStatus = 'online';
  peer = '';
  group = '';
  groupName = '';
  selected = new Set<string>();
  draft = '';
  call = '';
  showCallModal = false;
  showNewGroup = false;
  busy = false;
  error = '';
  @ViewChild('scrollContainer') private scrollContainer?: ElementRef<HTMLDivElement>;
  @ViewChild('messageInput') private messageInput?: ElementRef<HTMLTextAreaElement>;
  private epoch = 0;
  private previousOrg = '';
  private beat = 0;
  private polling = false;
  private timer = setInterval(() => {
    void this.poll();
  }, 5000);
  get peers() {
    return this.members.filter((m) => m.id !== this.userId && m.role !== 'requester');
  }
  get local() {
    if (!demos.has(this.org))
      demos.set(this.org, {
        groups: [],
        messages: [],
        files: new Map(),
        status: 'online',
      });
    return demos.get(this.org)!;
  }
  get target(): Record<string, string> {
    return this.group
      ? {
          group: this.group,
        }
      : {
          peer: this.peer,
        };
  }
  get key() {
    return this.group ? 'g:' + this.group : 'p:' + this.peer;
  }
  get conversationName() {
    return this.group ? this.groups.find((g) => g.id === this.group)?.name : this.name(this.peer);
  }
  get participantNames() {
    return this.groups
      .find((g) => g.id === this.group)
      ?.members.map((id) => this.name(id))
      .join(', ');
  }
  name(id: string) {
    return this.members.find((m) => m.id === id)?.name ?? 'Collaborateur';
  }
  status(id: string) {
    return this.presence[id] ?? 'offline';
  }
  label(s: string) {
    return s === 'online' ? 'En ligne' : s === 'busy' ? 'Occupé' : 'Déconnecté';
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
    if (this.previousOrg !== this.org) {
      this.epoch++;
      this.previousOrg = this.org;
      this.counts = {};
      this.peer = '';
      this.group = '';
      this.groups = [];
      this.messages = [];
      this.presence = {};
      this.selected = new Set();
      this.draft = '';
      this.call = '';
      this.groupName = '';
      this.error = '';
      this.busy = false;
      this.beat = 0;
      this.myStatus = 'online';
    }
    if (lastNotificationSnapshot && lastNotificationSnapshot.org === this.org) {
      this.updateCounts(lastNotificationSnapshot.data.conversations);
    }
    if (this.openChat && this.openChat !== this.opened) {
      this.opened = this.openChat;
      void this.choose(this.openChat.target_id, this.openChat.target_type === 'group');
    }
    void this.poll();
  }
  ngOnDestroy() {
    this.notifications.unsubscribe();
    this.incoming.unsubscribe();
    this.epoch++;
    clearInterval(this.timer);
  }
  async work(fn: (e: number) => Promise<void>) {
    if (this.busy) return;
    const e = this.epoch;
    this.busy = true;
    this.error = '';
    try {
      await fn(e);
    } catch (err) {
      if (e === this.epoch)
        this.error = err instanceof Error ? err.message : 'Opération impossible';
    } finally {
      if (e === this.epoch) this.busy = false;
    }
  }
  async poll() {
    if (!this.org || this.polling || this.busy) return;
    this.polling = true;
    const e = this.epoch;
    try {
      if (this.demo) {
        this.groups = this.local.groups;
        this.myStatus = this.local.status;
        this.presence = Object.fromEntries(
          this.members.map((m, i) => [
            m.id,
            m.id === this.userId ? this.myStatus : i % 2 ? 'busy' : 'offline',
          ]),
        );
        const inbox = demoInbox.get(this.org) ?? [];
        const convs: { target_type: string; target_id: string; count: number }[] = [];
        for (const n of inbox.filter((n) => !n.read_at && n.kind === 'message')) {
          const c = convs.find(
            (c) => c.target_id === n.target_id && c.target_type === n.target_type,
          );
          if (c) c.count++;
          else convs.push({ target_id: n.target_id, target_type: n.target_type, count: 1 });
        }
        this.updateCounts(convs);
      } else {
        if (Date.now() - this.beat > 30000) {
          await this.request('chat/presence', 'POST', {});
          if (e !== this.epoch) return;
          this.beat = Date.now();
        }
        if (this.visible) {
          const [groups, presence, notifs] = await Promise.all([
            this.request('chat/groups'),
            this.request('chat/presence'),
            this.request('notifications').catch(() => null),
          ]);
          if (e !== this.epoch) return;
          this.groups = groups;
          this.presence = Object.fromEntries(presence.map((p: any) => [p.id, p.status]));
          this.myStatus = this.presence[this.userId] ?? 'online';
          if (notifs?.conversations) {
            this.updateCounts(notifs.conversations);
          }
        }
      }
      if (this.visible && (this.peer || this.group)) await this.load(e);
    } catch (err) {
      if (e === this.epoch && this.visible)
        this.error = err instanceof Error ? err.message : 'Actualisation impossible';
    } finally {
      this.polling = false;
    }
  }
  scrollToBottom() {
    setTimeout(() => {
      if (this.scrollContainer?.nativeElement) {
        this.scrollContainer.nativeElement.scrollTop =
          this.scrollContainer.nativeElement.scrollHeight;
      }
    }, 50);
  }
  async load(e: number) {
    const key = this.key;
    const data = this.demo
      ? this.local.messages.filter((m) => m.target === key).slice(-100)
      : await this.request('chat/messages?' + new URLSearchParams(this.target));
    if (e === this.epoch && key === this.key) {
      this.messages = data;
      this.scrollToBottom();
    }
  }
  async refresh() {
    if (!this.peer && !this.group) return;
    await this.work((e) => this.load(e));
  }
  async markConversation() {
    const tType = this.group ? 'group' : 'peer';
    const tId = this.group || this.peer;
    if (!tId) return;
    const activeKey = tType + ':' + tId;
    if (this.counts[activeKey]) {
      const nextCounts = { ...this.counts };
      delete nextCounts[activeKey];
      this.counts = nextCounts;
    }
    try {
      if (this.demo) {
        const inbox = demoInbox.get(this.org) ?? [];
        for (const n of inbox) {
          if (n.target_type === tType && n.target_id === tId) {
            n.read_at = new Date().toISOString();
          }
        }
      } else {
        await this.request('notifications/read', 'POST', {
          targetType: tType,
          targetId: tId,
        });
      }
    } catch {
      // ignore
    }
  }
  async choose(id: string, group: boolean) {
    this.epoch++;
    this.busy = false;
    this.peer = group ? '' : id;
    this.group = group ? id : '';

    // Effacement immédiat du badge de messages non lus pour la conversation sélectionnée
    const activeKey = (group ? 'group:' : 'peer:') + id;
    if (this.counts[activeKey]) {
      const nextCounts = { ...this.counts };
      delete nextCounts[activeKey];
      this.counts = nextCounts;
    }

    this.messages = [];
    this.draft = '';
    this.call = '';
    this.showCallModal = false;
    this.loadingMessages = true;
    try {
      await this.refresh();
    } finally {
      this.loadingMessages = false;
    }
    void this.markConversation();
  }
  toggle(id: string, on: boolean) {
    on ? this.selected.add(id) : this.selected.delete(id);
  }
  async createGroup(event: Event) {
    event.preventDefault();
    await this.work(async (e) => {
      if (!this.groupName.trim() || !this.selected.size)
        throw Error('Nommez le groupe et choisissez au moins un collègue.');
      const g = this.demo
        ? {
            id: crypto.randomUUID(),
            name: this.groupName.trim(),
            members: [this.userId, ...this.selected],
          }
        : await this.request('chat/groups', 'POST', {
            name: this.groupName,
            members: [...this.selected],
          });
      if (e !== this.epoch) return;
      if (this.demo) this.local.groups.push(g);
      else this.groups = [...this.groups, g];
      this.group = g.id;
      this.peer = '';
      this.messages = [];
      this.draft = '';
      this.call = '';
      this.groupName = '';
      this.selected = new Set();
      this.showNewGroup = false;
    });
  }
  async setStatus(status: string) {
    await this.work(async (e) => {
      if (this.demo) this.local.status = status;
      else
        await this.request('chat/presence', 'POST', {
          status,
        });
      if (e === this.epoch) {
        this.myStatus = status;
        this.presence[this.userId] = status;
      }
    });
  }
  async send(event: Event, kind: string) {
    event.preventDefault();
    await this.work(async (e) => {
      const body = (kind === 'text' ? this.draft : this.call).trim();
      if (!body) throw Error('Saisissez votre message.');
      if (kind === 'call_link') {
        const u = new URL(body);
        if (u.protocol !== 'https:' || u.username || u.password) throw Error('Lien HTTPS requis');
      }
      if (this.demo)
        this.local.messages.push({
          id: crypto.randomUUID(),
          sender_id: this.userId,
          kind,
          body,
          created_at: new Date().toISOString(),
          target: this.key,
        });
      else
        await this.request('chat/messages', 'POST', {
          ...this.target,
          kind,
          body,
        });
      if (e !== this.epoch) return;
      if (kind === 'text') {
        this.draft = '';
        if (this.messageInput?.nativeElement) {
          this.messageInput.nativeElement.style.height = '36px';
        }
      } else {
        this.call = '';
        this.showCallModal = false;
      }
      await this.load(e);
      this.scrollToBottom();
    });
  }
  adjustInputHeight(target: any) {
    if (!target) return;
    target.style.height = '36px';
    target.style.height = Math.min(target.scrollHeight, 120) + 'px';
  }
  onKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      void this.send(event, 'text');
    }
  }
  async sendCallLink(event: Event) {
    await this.send(event, 'call_link');
    this.showCallModal = false;
  }
  async upload(event: Event) {
    const input = event.target as HTMLInputElement,
      file = input.files?.[0];
    if (!file) return;
    await this.work(async (e) => {
      if (!file.size || file.size > 10485760)
        throw Error('Choisissez un fichier non vide de 10 Mo maximum.');
      if (this.demo) {
        const id = crypto.randomUUID();
        this.local.files.set(id, file);
        this.local.messages.push({
          id: crypto.randomUUID(),
          sender_id: this.userId,
          kind: 'file',
          body: file.name,
          file_id: id,
          created_at: new Date().toISOString(),
          target: this.key,
        });
      } else {
        const form = new FormData();
        form.append('file', file);
        for (const [k, v] of Object.entries(this.target)) if (v) form.append(k, v);
        await this.request('chat/files', 'POST', form);
      }
      if (e === this.epoch) await this.load(e);
    });
    input.value = '';
  }
  async download(m: Message) {
    await this.work(async (e) => {
      const blob = this.demo
        ? this.local.files.get(m.file_id!)
        : await this.request('chat/files/' + m.file_id);
      if (e !== this.epoch) return;
      if (!(blob instanceof Blob)) throw Error('Fichier indisponible');
      const url = URL.createObjectURL(blob),
        a = document.createElement('a');
      a.href = url;
      a.download = m.body;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
  }
}
