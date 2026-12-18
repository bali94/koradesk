import { Component, Input, OnChanges, OnDestroy } from '@angular/core';
import { reviewPeriod, validReviewDate } from '../../../../api/review-period';
import { ChatPanel } from '../chat/chat.component';
import { Notice } from '../notifications/notifications.component';

type Person = {
  id: string;
  name: string;
  role: string;
};

type Project = {
  id: string;
  title: string;
};

type Review = {
  id: string;
  user_id: string;
  project_id?: string | null;
  review_date: string;
  content: string;
  author: string;
  project: string;
  started_at?: string | null;
  ended_at?: string | null;
  duration_minutes?: number;
  updated_at?: string;
};

type Message = {
  id: string;
  sender_id: string;
  recipient_id: string;
  kind: string;
  body: string;
  created_at: string;
};

type DemoData = {
  reviews: Review[];
  messages: Message[];
};

const demoData = new Map<string, DemoData>();

function localDate(date = new Date()) {
  return (
    date.getFullYear() +
    '-' +
    String(date.getMonth() + 1).padStart(2, '0') +
    '-' +
    String(date.getDate()).padStart(2, '0')
  );
}

@Component({
  selector: 'kora-team-panel',
  standalone: true,
  imports: [ChatPanel],
  templateUrl: './reviews.component.html',
})
export class TeamPanel implements OnChanges, OnDestroy {
  @Input()
  openChat: Notice | null = null;
  @Input()
  demo = false;
  @Input()
  org = '';
  @Input()
  userId = '';
  @Input()
  canManage = false;
  @Input()
  members: Person[] = [];
  @Input()
  projects: Project[] = [];
  @Input()
  view = '';
  @Input()
  request: (path: string, method?: string, body?: unknown) => Promise<any> = async () => {
    throw new Error('API indisponible');
  };

  reviews: Review[] = [];
  dayItems: Review[] = [];
  dayPage = 1;
  dayTotal = 0;
  dayTotalDurationMinutes = 0;
  historyLoaded = false;
  historyOpen = false;
  messages: Message[] = [];
  summary = {
    total: 0,
    contributors: 0,
    projects: 0,
    days: 0,
    total_duration_minutes: 0,
  };
  page = 1;
  pageSize = 15;
  period = 'month';
  periodDate = localDate().slice(0, 7);
  projectFilter = '';
  personFilter = '';

  draftDate = localDate();
  draftProject = '';
  draftContent = '';
  draftCategory = 'Strategy';
  draftDurationInput = '0:00';
  draftStartTime = '08:30';
  draftEndTime = '17:30';
  draftDurationMinutes = 540;
  editingReviewId: string | null = null;

  categories = [
    'Strategy',
    'Design',
    'Développement',
    'Audit & Analyse',
    'Coordination',
    'Support',
    'Autre',
  ];

  clockRunning = false;
  clockSeconds = 0;
  private clockInterval: any = null;
  clockStartedAt: string | null = null;

  messageDraft = '';
  callDraft = '';
  peer = '';
  busy = false;
  error = '';
  notice = '';
  private epoch = 0;
  private previousOrg = '';
  private previousView = '';

  get colleagues() {
    return this.members.filter((m) => m.role !== 'requester');
  }

  get peers() {
    return this.colleagues.filter((m) => m.id !== this.userId);
  }

  get peerName() {
    return this.members.find((m) => m.id === this.peer)?.name ?? 'Collègue';
  }

  get pageCount() {
    return Math.max(1, Math.ceil(this.summary.total / this.pageSize));
  }

  get dayPageCount() {
    return Math.max(1, Math.ceil(this.dayTotal / this.pageSize));
  }

  get clockTimerFormatted(): string {
    const h = Math.floor(this.clockSeconds / 3600);
    const m = Math.floor((this.clockSeconds % 3600) / 60);
    const s = this.clockSeconds % 60;
    return `${h.toString().padStart(2, '0')}:${m.toString().padStart(2, '0')}:${s.toString().padStart(2, '0')}`;
  }

  private getWeekNumber(d: Date): number {
    const target = new Date(d.valueOf());
    const dayNr = (d.getDay() + 6) % 7;
    target.setDate(target.getDate() - dayNr + 3);
    const firstThursday = target.valueOf();
    target.setMonth(0, 1);
    if (target.getDay() !== 4) {
      target.setMonth(0, 1 + ((4 - target.getDay() + 7) % 7));
    }
    return 1 + Math.ceil((firstThursday - target.valueOf()) / 604800000);
  }

  get weeksStrip() {
    const selected = new Date(this.draftDate || new Date());
    const dayOfWeek = (selected.getDay() + 6) % 7; // 0=Mon, 6=Sun
    const currentMonday = new Date(selected);
    currentMonday.setDate(selected.getDate() - dayOfWeek);

    const weekOffsets = [-1, 0, 1]; // Previous week, current week, next week
    return weekOffsets.map((offset) => {
      const mon = new Date(currentMonday);
      mon.setDate(currentMonday.getDate() + offset * 7);
      const weekNum = this.getWeekNumber(mon);
      const monthName = mon.toLocaleDateString('fr-FR', { month: 'short' });
      const label = offset === -1 ? monthName : String(weekNum);

      const days = [];
      for (let i = 0; i < 7; i++) {
        const dayDate = new Date(mon);
        dayDate.setDate(mon.getDate() + i);
        const iso = localDate(dayDate);
        const dayReviews = this.dayItems.filter((r) => r.review_date === iso);
        const totalMinutes =
          iso === this.draftDate
            ? this.dayTotalDurationMinutes
            : dayReviews.reduce((sum, r) => sum + (r.duration_minutes || 0), 0);
        days.push({
          date: iso,
          dayNumber: dayDate.getDate(),
          totalMinutes,
          hasHours: totalMinutes > 0,
          durationFormatted: totalMinutes > 0 ? this.formatShortDuration(totalMinutes) : null,
          isSelected: iso === this.draftDate,
        });
      }
      return {
        label,
        days,
      };
    });
  }

  get dayReviews(): Review[] {
    return this.dayItems;
  }

  get dayTotalMinutes(): number {
    return this.dayTotalDurationMinutes;
  }

  get dayTotalFormatted(): string {
    return this.formatDuration(this.dayTotalMinutes);
  }

  get earliestTime(): string {
    const times = this.dayReviews
      .map((r) => r.started_at)
      .filter(Boolean)
      .sort();
    return times[0] ? this.formatTime(times[0]) : '08:00';
  }

  get latestTime(): string {
    const times = this.dayReviews
      .map((r) => r.ended_at)
      .filter(Boolean)
      .sort();
    return times[times.length - 1] ? this.formatTime(times[times.length - 1]) : '18:30';
  }

  selectDay(isoDate: string) {
    this.draftDate = isoDate;
    this.dayPage = 1;
    void this.loadDayReviews();
  }

  onHistoryToggle(event: Event) {
    const open = !!(event.target as HTMLDetailsElement)?.open;
    this.historyOpen = open;
    if (open && !this.historyLoaded) {
      void this.loadReviews();
    }
  }

  goDayPage(next: number) {
    if (next < 1 || next > this.dayPageCount) return;
    this.dayPage = next;
    void this.loadDayReviews();
  }

  goHistoryPage(next: number) {
    if (next < 1 || next > this.pageCount) return;
    this.page = next;
    void this.loadReviews();
  }

  extractCategory(content: string): string {
    if (content && content.startsWith('[') && content.includes(']')) {
      return content.slice(1, content.indexOf(']'));
    }
    return 'Général';
  }

  extractDescription(content: string): string {
    if (content && content.startsWith('[') && content.includes(']')) {
      return content.slice(content.indexOf(']') + 1).trim();
    }
    return content || '—';
  }

  formatTimeInput(isoString?: string | null): string {
    if (!isoString) return '';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '';
    const h = String(d.getHours()).padStart(2, '0');
    const m = String(d.getMinutes()).padStart(2, '0');
    return `${h}:${m}`;
  }

  onTimeRangeChange() {
    if (this.draftStartTime && this.draftEndTime) {
      const [sh, sm] = this.draftStartTime.split(':').map(Number);
      const [eh, em] = this.draftEndTime.split(':').map(Number);
      if (!isNaN(sh) && !isNaN(eh)) {
        let diff = (eh * 60 + (em || 0)) - (sh * 60 + (sm || 0));
        if (diff < 0) diff += 1440;
        this.draftDurationMinutes = Math.max(1, diff);
        this.draftDurationInput = this.formatShortDuration(this.draftDurationMinutes);
      }
    }
  }

  onDurationInputChange(val: string) {
    this.draftDurationInput = val;
    let minutes = 0;
    const str = (val || '').trim();
    if (str.includes(':')) {
      const parts = str.split(':').map(Number);
      minutes = (parts[0] || 0) * 60 + (parts[1] || 0);
    } else if (str.toLowerCase().includes('h')) {
      const parts = str.toLowerCase().split('h');
      minutes = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
    } else {
      minutes = parseInt(str, 10) || 0;
    }
    if (minutes > 0) {
      this.draftDurationMinutes = minutes;
      if (this.draftStartTime) {
        const [sh, sm] = this.draftStartTime.split(':').map(Number);
        if (!isNaN(sh) && !isNaN(sm)) {
          const totalMin = (sh * 60 + sm + minutes) % 1440;
          const eh = Math.floor(totalMin / 60);
          const em = totalMin % 60;
          this.draftEndTime = `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
        }
      }
    }
  }

  formatShortDuration(minutes: number): string {
    if (!minutes || minutes <= 0) return '0';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0 && m > 0) return `${h}:${String(m).padStart(2, '0')}`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }

  async submitQuickEntry(event?: Event) {
    if (event) event.preventDefault();
    // Parse duration input (e.g. "2:30", "02:30", "90", "1h30")
    let minutes = 0;
    const str = (this.draftDurationInput || '').trim();
    if (str.includes(':')) {
      const parts = str.split(':').map(Number);
      minutes = (parts[0] || 0) * 60 + (parts[1] || 0);
    } else if (str.toLowerCase().includes('h')) {
      const parts = str.toLowerCase().split('h');
      minutes = (parseInt(parts[0], 10) || 0) * 60 + (parseInt(parts[1], 10) || 0);
    } else {
      minutes = parseInt(str, 10) || 0;
    }

    if (minutes <= 0) minutes = this.draftDurationMinutes || 60;

    const finalContent =
      (this.draftCategory ? `[${this.draftCategory}] ` : '') +
      (this.draftContent.trim() || 'Activité sur la journée');

    let startedIso: string | null = null;
    let endedIso: string | null = null;
    if (this.draftStartTime) {
      startedIso = new Date(`${this.draftDate}T${this.draftStartTime}:00`).toISOString();
    }
    if (this.draftEndTime) {
      endedIso = new Date(`${this.draftDate}T${this.draftEndTime}:00`).toISOString();
    }

    const projectId = this.draftProject || null;
    const projectTitle = this.projects.find((p) => p.id === this.draftProject)?.title || 'Général / Sans projet';

    await this.work(async () => {
      if (this.demo) {
        this.ensureDemo();
        const store = demoData.get(this.org)!;
        if (this.editingReviewId) {
          const existing = store.reviews.find((r) => r.id === this.editingReviewId);
          if (existing) {
            existing.project_id = projectId;
            existing.project = projectTitle;
            existing.content = finalContent;
            existing.started_at = startedIso;
            existing.ended_at = endedIso;
            existing.duration_minutes = minutes;
            existing.review_date = this.draftDate;
          }
        } else {
          store.reviews.push({
            id: crypto.randomUUID(),
            user_id: this.userId,
            project_id: projectId,
            review_date: this.draftDate,
            content: finalContent,
            started_at: startedIso,
            ended_at: endedIso,
            duration_minutes: minutes,
            author: this.members.find((m) => m.id === this.userId)?.name ?? 'Vous',
            project: projectTitle,
          });
        }
      } else {
        await this.request('reviews', 'POST', {
          projectId,
          date: this.draftDate,
          content: finalContent,
          startedAt: startedIso,
          endedAt: endedIso,
          durationMinutes: minutes,
        });
      }
      this.editingReviewId = null;
      this.draftContent = '';
      this.notice = 'Temps et horaires enregistrés avec succès.';
    });
    await this.refreshCurrentViews();
  }

  formatDuration(minutes?: number): string {
    if (!minutes || minutes <= 0) return '0 min';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }

  formatTime(isoString?: string | null): string {
    if (!isoString) return '--:--';
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return '--:--';
    return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }

  ngOnChanges() {
    if (this.org !== this.previousOrg) {
      this.epoch++;
      this.previousOrg = this.org;
      this.previousView = '';
      this.reviews = [];
      this.dayItems = [];
      this.dayPage = 1;
      this.dayTotal = 0;
      this.dayTotalDurationMinutes = 0;
      this.historyLoaded = false;
      this.historyOpen = false;
      this.messages = [];
      this.peer = '';
      this.draftProject = '';
      this.draftContent = '';
      this.draftStartTime = '';
      this.draftEndTime = '';
      this.draftDurationMinutes = 0;
      this.projectFilter = '';
      this.personFilter = '';
      this.page = 1;
      this.error = '';
      this.notice = '';
      this.busy = false;
      this.summary = {
        total: 0,
        contributors: 0,
        projects: 0,
        days: 0,
        total_duration_minutes: 0,
      };
      if (this.clockInterval) clearInterval(this.clockInterval);
      this.clockRunning = false;
      this.clockSeconds = 0;
    }
    if (this.demo) this.ensureDemo();
    if (this.previousView !== this.view) {
      this.epoch++;
      this.previousView = this.view;
      this.busy = false;
      if (this.view === 'Journal') void this.loadDayReviews();
    }
  }

  ngOnDestroy() {
    this.epoch++;
    if (this.clockInterval) clearInterval(this.clockInterval);
  }

  ensureDemo() {
    if (!this.org || demoData.has(this.org) || !this.projects.length || !this.members.length)
      return;
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const reviews: Review[] = this.members.slice(0, 3).map((m, i) => {
      const start = new Date();
      start.setHours(8, 30 + i * 15, 0);
      const end = new Date();
      end.setHours(17, 15 + i * 10, 0);
      return {
        id: crypto.randomUUID(),
        user_id: m.id,
        project_id: this.projects[i % this.projects.length].id,
        review_date: i === 2 ? localDate(yesterday) : localDate(),
        author: m.name,
        project: this.projects[i % this.projects.length].title,
        started_at: start.toISOString(),
        ended_at: end.toISOString(),
        duration_minutes: 480 + i * 30,
        content: [
          'J’ai recensé les besoins et préparé le planning. Prochaine étape : validation du budget.',
          'Diagnostic de l’équipement terminé. Le remplacement de la pièce est à planifier.',
          'J’ai confirmé les quantités et coordonné la livraison avec le prestataire.',
        ][i],
      };
    });
    demoData.set(this.org, {
      reviews,
      messages: [],
    });
  }

  async work(task: (epoch: number) => Promise<void>) {
    if (this.busy) return;
    const e = this.epoch;
    this.busy = true;
    this.error = '';
    this.notice = '';
    try {
      await task(e);
    } catch (err) {
      if (e === this.epoch)
        this.error = err instanceof Error ? err.message : 'Opération impossible';
    } finally {
      if (e === this.epoch) this.busy = false;
    }
  }

  async refreshCurrentViews() {
    await this.loadDayReviews();
    if (this.historyOpen || this.historyLoaded) {
      await this.loadReviews();
    }
  }

  async loadDayReviews() {
    await this.work(async (e) => {
      if (this.demo) {
        this.ensureDemo();
        const records = (demoData.get(this.org)?.reviews ?? [])
          .filter(
            (r) =>
              r.review_date === this.draftDate &&
              (this.canManage || r.user_id === this.userId),
          )
          .sort((a, b) => b.review_date.localeCompare(a.review_date));
        this.dayTotal = records.length;
        this.dayTotalDurationMinutes = records.reduce(
          (sum, r) => sum + (r.duration_minutes || 0),
          0,
        );
        this.dayItems = records.slice(
          (this.dayPage - 1) * this.pageSize,
          this.dayPage * this.pageSize,
        );
      } else {
        const q = new URLSearchParams({
          period: 'day',
          date: this.draftDate,
          page: String(this.dayPage),
          pageSize: String(this.pageSize),
        });
        const data = await this.request('reviews?' + q);
        if (e !== this.epoch) return;
        this.dayItems = data.items || [];
        this.dayTotal = data.summary?.total ?? this.dayItems.length;
        this.dayTotalDurationMinutes = data.summary?.total_duration_minutes ?? 0;
      }
      if (this.dayItems.length > 0) {
        const starts = this.dayItems.map((r) => r.started_at).filter(Boolean).sort();
        const ends = this.dayItems.map((r) => r.ended_at).filter(Boolean).sort();
        if (starts.length) this.draftStartTime = this.formatTimeInput(starts[0]);
        if (ends.length) this.draftEndTime = this.formatTimeInput(ends[ends.length - 1]);
        this.onTimeRangeChange();
      }
    });
  }

  async loadReviews() {
    await this.work(async (e) => {
      const bounds = reviewPeriod(this.period, this.periodDate);
      if (this.demo) {
        this.ensureDemo();
        const records = (demoData.get(this.org)?.reviews ?? [])
          .filter(
            (r) =>
              r.review_date >= bounds.start &&
              r.review_date < bounds.end &&
              (this.canManage || r.user_id === this.userId) &&
              (!this.projectFilter || r.project_id === this.projectFilter) &&
              (!this.personFilter || r.user_id === this.personFilter),
          )
          .sort((a, b) => b.review_date.localeCompare(a.review_date));
        const totalDuration = records.reduce((sum, r) => sum + (r.duration_minutes || 0), 0);
        this.summary = {
          total: records.length,
          contributors: new Set(records.map((r) => r.user_id)).size,
          projects: new Set(records.map((r) => r.project_id)).size,
          days: new Set(records.map((r) => r.review_date)).size,
          total_duration_minutes: totalDuration,
        };
        this.reviews = records.slice(
          (this.page - 1) * this.pageSize,
          this.page * this.pageSize,
        );
        this.historyLoaded = true;
      } else {
        const q = new URLSearchParams({
          period: this.period,
          date: this.periodDate,
          page: String(this.page),
          pageSize: String(this.pageSize),
          ...(this.projectFilter
            ? {
                projectId: this.projectFilter,
              }
            : {}),
          ...(this.personFilter
            ? {
                userId: this.personFilter,
              }
            : {}),
        });
        const data = await this.request('reviews?' + q);
        if (e !== this.epoch) return;
        this.reviews = data.items || [];
        this.summary = data.summary;
        this.historyLoaded = true;
      }
    });
  }

  changePeriod(period: string) {
    this.period = period;
    this.periodDate =
      period === 'year'
        ? localDate().slice(0, 4)
        : period === 'month'
          ? localDate().slice(0, 7)
          : localDate();
    this.page = 1;
    void this.loadReviews();
  }

  editReview(r: Review) {
    if (r.user_id !== this.userId && !this.canManage) return;
    this.editingReviewId = r.id;
    this.draftDate = r.review_date;
    this.draftProject = r.project_id || '';
    if (r.content.startsWith('[')) {
      const closingBracket = r.content.indexOf(']');
      if (closingBracket !== -1) {
        this.draftCategory = r.content.slice(1, closingBracket);
        this.draftContent = r.content.slice(closingBracket + 1).trim();
      } else {
        this.draftContent = r.content;
      }
    } else {
      this.draftContent = r.content;
    }
    this.draftStartTime = r.started_at ? this.formatTimeInput(r.started_at) : '';
    this.draftEndTime = r.ended_at ? this.formatTimeInput(r.ended_at) : '';
    this.draftDurationMinutes = r.duration_minutes || 0;
    this.draftDurationInput = this.formatShortDuration(this.draftDurationMinutes);
  }

  cancelEdit() {
    this.editingReviewId = null;
    this.draftContent = '';
    this.draftDurationInput = '0:00';
  }

  async deleteReview(r: Review) {
    if (r.user_id !== this.userId && !this.canManage) return;
    if (!confirm('Supprimer cette ligne de pointage ?')) return;
    await this.work(async () => {
      if (this.demo) {
        const store = demoData.get(this.org);
        if (store) {
          store.reviews = store.reviews.filter((item) => item.id !== r.id);
        }
      } else {
        await this.request('reviews/' + r.id, 'DELETE');
      }
      if (this.editingReviewId === r.id) this.cancelEdit();
      this.notice = 'Pointage supprimé.';
    });
    await this.refreshCurrentViews();
  }

  async startClock() {
    await this.work(async () => {
      const now = new Date();
      this.draftStartTime = now.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      this.clockStartedAt = now.toISOString();
      this.clockSeconds = 0;
      this.clockRunning = true;
      if (this.clockInterval) clearInterval(this.clockInterval);
      this.clockInterval = setInterval(() => {
        this.clockSeconds++;
      }, 1000);

      if (!this.demo) {
        await this.request('reviews/clock-in', 'POST', {
          projectId: this.draftProject || null,
          date: this.draftDate,
          content: this.draftContent || 'Pointage démarré',
        });
      }
      this.notice = 'Pointage démarré. Chronomètre actif.';
    });
  }

  async stopClock() {
    if (!this.clockRunning) return;
    await this.work(async () => {
      if (this.clockInterval) clearInterval(this.clockInterval);
      this.clockRunning = false;
      const now = new Date();
      this.draftEndTime = now.toLocaleTimeString('fr-FR', {
        hour: '2-digit',
        minute: '2-digit',
      });
      const elapsedMinutes = Math.max(1, Math.round(this.clockSeconds / 60));
      this.draftDurationMinutes = elapsedMinutes;

      if (!this.demo) {
        await this.request('reviews/clock-out', 'POST', {
          projectId: this.draftProject || null,
          date: this.draftDate,
          content: this.draftContent || 'Travail terminé',
        });
      }
      this.clockSeconds = 0;
      this.notice = 'Pointage arrêté. Temps enregistré avec succès.';
    });
    await this.refreshCurrentViews();
  }

  async saveReview(event: Event) {
    event.preventDefault();
    let saved = false;
    await this.work(async (e) => {
      if (
        !validReviewDate(this.draftDate) ||
        !this.draftContent.trim()
      )
        throw new Error('Choisissez une date et décrivez le travail réalisé.');

      // Build started_at and ended_at ISO strings from draftDate + draftStartTime/EndTime
      let startedIso: string | null = null;
      let endedIso: string | null = null;
      if (this.draftStartTime) {
        startedIso = new Date(`${this.draftDate}T${this.draftStartTime}:00`).toISOString();
      }
      if (this.draftEndTime) {
        endedIso = new Date(`${this.draftDate}T${this.draftEndTime}:00`).toISOString();
      }

      const projectId = this.draftProject || null;
      const projectTitle = this.projects.find((p) => p.id === this.draftProject)?.title || 'Général / Sans projet';

      if (this.demo) {
        this.ensureDemo();
        const store = demoData.get(this.org)!;
        const existing = store.reviews.find(
          (r) =>
            r.user_id === this.userId &&
            (r.project_id || null) === projectId &&
            r.review_date === this.draftDate,
        );
        if (existing) {
          existing.content = this.draftContent.trim();
          existing.started_at = startedIso;
          existing.ended_at = endedIso;
          existing.duration_minutes = this.draftDurationMinutes;
        } else {
          store.reviews.push({
            id: crypto.randomUUID(),
            user_id: this.userId,
            project_id: projectId,
            review_date: this.draftDate,
            content: this.draftContent.trim(),
            started_at: startedIso,
            ended_at: endedIso,
            duration_minutes: this.draftDurationMinutes,
            author: this.members.find((m) => m.id === this.userId)?.name ?? 'Vous',
            project: projectTitle,
          });
        }
      } else {
        await this.request('reviews', 'POST', {
          projectId,
          date: this.draftDate,
          content: this.draftContent,
          startedAt: startedIso,
          endedAt: endedIso,
          durationMinutes: this.draftDurationMinutes,
        });
      }
      if (e !== this.epoch) return;
      this.period = 'day';
      this.periodDate = this.draftDate;
      this.projectFilter = '';
      this.personFilter = '';
      this.page = 1;
      saved = true;
    });
    if (saved) {
      await this.loadReviews();
      this.notice = 'Pointage et compte rendu enregistrés.';
    }
  }

  exportTimesheetCsv() {
    const source = this.historyLoaded && this.reviews.length ? this.reviews : this.dayItems;
    if (!source.length) {
      this.error = 'Aucune ligne de pointage à exporter.';
      return;
    }
    const headers = [
      'Date',
      'Collaborateur',
      'Projet',
      'Heure Arrivee',
      'Heure Depart',
      'Duree (min)',
      'Duree Formatee',
      'Description',
    ];
    const rows = source.map((r) => [
      r.review_date,
      `"${(r.author || '').replace(/"/g, '""')}"`,
      `"${(r.project || '').replace(/"/g, '""')}"`,
      `"${this.formatTime(r.started_at)}"`,
      `"${this.formatTime(r.ended_at)}"`,
      r.duration_minutes || 0,
      `"${this.formatDuration(r.duration_minutes)}"`,
      `"${(r.content || '').replace(/"/g, '""').replace(/\n/g, ' ')}"`,
    ]);
    const csvContent =
      '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `koradesk_pointage_${this.period}_${this.periodDate}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.notice = 'Feuille d’heures exportée avec succès.';
  }
}
