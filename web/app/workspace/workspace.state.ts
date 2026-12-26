import { Injectable, NgZone, inject } from '@angular/core';
import { sectorTemplates } from '../../../api/sectors';
import { ApiClient } from '../core/api-client.service';
import { Notice } from '../features/notifications/notifications.component';
import {
  Comment,
  Member,
  OperatorOrganisation,
  OrganisationWebsite,
  Org,
  Project,
  Subscription,
  TenantBranding,
  Ticket,
  TimeEntry,
  User,
  WebsitePost,
} from './workspace.models';
@Injectable()
export class WorkspaceState {
  private readonly client = inject(ApiClient);
  private readonly zone = inject(NgZone);
  unreadMessages = 0;
  notificationTarget: Notice | null = null;
  async openNotice(n: Notice) {
    if (n.kind === 'message') {
      this.notificationTarget = {
        ...n,
      };
      this.view = 'Messagerie';
    } else {
      const org = this.orgId;
      try {
        const ticket = await this.api('tickets/' + n.target_id);
        if (org !== this.orgId) return;
        this.view = 'Tickets';
        await this.selectTicket(ticket);
      } catch {
        this.error = 'Ce ticket n’est plus accessible.';
      }
    }
  }
  teamRequest = (path: string, method = 'GET', body?: unknown) => this.api(path, method, body);
  sectors = sectorTemplates;
  categories: {
    name: string;
  }[] = [];
  user: User | null = null;
  orgs: Org[] = [];
  orgId = '';
  view = 'Tickets';
  tenantBranding: TenantBranding | null = null;
  showSecurityModal = false;
  selectTab(tab: string) {
    if (!this.tabs.includes(tab)) {
      this.view = this.defaultView;
      return;
    }
    this.view = tab;
    if (tab === 'Site Vitrine') {
      void this.loadWebsite(1);
    } else if (tab === 'Tickets') {
      void this.loadTicketsPage(this.ticketPage);
      if (this.role !== 'requester') void this.ensureProjects();
    } else if (tab === 'Projets') {
      void this.ensureProjects();
      void this.ensureAllTickets();
    } else if (tab === 'Tableau de bord' || tab === 'Board') {
      void this.ensureAllTickets();
      if (this.role !== 'requester') void this.ensureProjects();
    } else if (tab === 'Journal' && this.role !== 'requester') {
      void this.ensureProjects();
    }
  }
  busy = false;
  error = '';
  message = '';
  creating = false;
  query = '';
  priorityFilter = '';
  assigneeFilter = '';
  tickets: Ticket[] = [];
  pagedTickets: Ticket[] = [];
  ticketPage = 1;
  ticketPageSize = 15;
  ticketTotal = 0;
  ticketsLoading = false;
  private allTicketsLoaded = false;
  private projectsLoaded = false;
  selected: Ticket | null = null;
  comments: Comment[] = [];
  members: Member[] = [];
  projects: Project[] = [];
  subscription: Subscription | null = null;
  operatorOrgs: OperatorOrganisation[] = [];
  statuses = [
    {
      value: 'new',
      label: 'À traiter',
    },
    {
      value: 'in_progress',
      label: 'En cours',
    },
    {
      value: 'resolved',
      label: 'Résolu',
    },
    {
      value: 'closed',
      label: 'Fermé',
    },
  ];
  priorities = [
    {
      value: 'low',
      label: 'Basse',
    },
    {
      value: 'normal',
      label: 'Normale',
    },
    {
      value: 'high',
      label: 'Haute',
    },
    {
      value: 'critical',
      label: 'Critique',
    },
  ];
  timeEntries: TimeEntry[] = [];
  get isStandalone(): boolean {
    if (typeof window === 'undefined') return false;
    return (
      window.matchMedia?.('(display-mode: standalone)').matches ||
      (window.navigator as any)?.standalone === true
    );
  }
  get subdomainSlug(): string {
    if (typeof window === 'undefined') return '';
    const host = window.location.hostname.toLowerCase();
    if (host.endsWith('.koradesk.net')) {
      const sub = host.slice(0, -'.koradesk.net'.length);
      if (sub && !sub.includes('.') && sub !== 'www' && sub !== 'app') return sub;
    }
    const qsSlug = new URLSearchParams(window.location.search).get('tenant');
    if (qsSlug) return qsSlug.toLowerCase().replace(/[^a-z0-9-]/g, '');
    return '';
  }
  get isAppDomain(): boolean {
    if (typeof window === 'undefined') return false;
    const host = window.location.hostname.toLowerCase();
    return host === 'app.koradesk.net' || !!this.subdomainSlug;
  }
  get marketingUrl(): string {
    return this.isAppDomain ? 'https://www.koradesk.net' : '/';
  }
  get currentOrgSlug(): string {
    return this.orgs.find((o) => o.id === this.orgId)?.slug || this.website?.slug || '';
  }
  get currentClientUrl(): string {
    const slug = this.currentOrgSlug;
    return slug ? `https://${slug}.koradesk.net` : '';
  }
  copyClientUrl() {
    const url = this.currentClientUrl;
    if (!url) return;
    navigator.clipboard?.writeText(url).then(
      () => {
        this.zone.run(() => {
          this.message = `Lien client copié : ${url}`;
        });
      },
      () => {},
    );
  }
  tabIcon(tab: string): string {
    switch (tab) {
      case 'Tableau de bord':
        return '📊';
      case 'Tickets':
        return '🎫';
      case 'Board':
        return '▦';
      case 'Projets':
        return '📁';
      case 'Dossiers':
        return '🗂️';
      case 'Journal':
        return '📝';
      case 'Messagerie':
        return '💬';
      case 'Équipe':
        return '👥';
      case 'Catégories':
        return '🏷️';
      case 'Site Vitrine':
        return '🌐';
      case 'Cabinet':
        return '💼';
      case 'Historique':
        return '🕒';
      case 'Abonnement':
        return '💳';
      case 'Administration':
        return '⚙️';
      default:
        return '📄';
    }
  }
  get userInitials(): string {
    if (!this.user?.name) return 'KD';
    const parts = this.user.name.trim().split(/\s+/);
    if (parts.length >= 2) {
      return (parts[0][0] + parts[1][0]).toUpperCase();
    }
    return this.user.name.slice(0, 2).toUpperCase();
  }
  get role() {
    return this.orgs.find((o) => o.id === this.orgId)?.role ?? 'requester';
  }
  get roleLabel() {
    return !this.orgId && this.user?.is_operator
      ? 'Superowner plateforme'
      : (
          {
            admin: 'Administrateur',
            manager: 'Responsable',
            member: 'Collaborateur',
            requester: 'Client / Demandeur',
          } as any
        )[this.role];
  }
  get canManage() {
    return ['admin', 'manager'].includes(this.role);
  }
  get currentOrg(): Org | undefined {
    return this.orgs.find((o) => o.id === this.orgId);
  }
  get isAccountingOrg(): boolean {
    return this.currentOrg?.sector === 'accounting';
  }
  hasModule(key: string): boolean {
    const org = this.currentOrg;
    if (!org) return false;
    if (Array.isArray(org.enabled_modules)) {
      return org.enabled_modules.includes(key);
    }
    // Legacy default (when enabled_modules is NULL): Cabinet only for accounting sector, all others active
    return key === 'cabinet' ? org.sector === 'accounting' : true;
  }
  get assignableMembers() {
    return this.members.filter((m) => m.role !== 'requester');
  }
  get tabs() {
    if (!this.orgId) return [];
    if (this.role === 'requester') {
      const reqTabs: string[] = [];
      if (this.hasModule('tickets')) reqTabs.push('Tickets');
      if (this.hasModule('dossiers')) reqTabs.push('Dossiers');
      return reqTabs.length ? reqTabs : ['Dossiers'];
    }
    return [
      ...(this.canManage && this.hasModule('dashboard') ? ['Tableau de bord'] : []),
      ...(this.hasModule('cabinet') ? ['Cabinet'] : []),
      ...(this.hasModule('dossiers') ? ['Dossiers'] : []),
      ...(this.hasModule('tickets') ? ['Tickets', 'Board'] : []),
      ...(this.hasModule('projects') ? ['Projets'] : []),
      ...(this.hasModule('reviews') ? ['Journal'] : []),
      ...(this.hasModule('chat') ? ['Messagerie'] : []),
      'Équipe',
      ...(this.canManage && this.hasModule('audit') ? ['Historique'] : []),
    ];
  }
  get defaultView(): string {
    const available = this.tabs;
    if (!available.length) return '';
    if (this.canManage && available.includes('Tableau de bord')) return 'Tableau de bord';
    if (available.includes('Cabinet')) return 'Cabinet';
    if (available.includes('Dossiers')) return 'Dossiers';
    if (available.includes('Tickets')) return 'Tickets';
    return available[0];
  }
  pendingOpenFolderId: string | null = null;
  openDocumentFolder(folderId: string) {
    this.pendingOpenFolderId = folderId;
    this.selectTab('Dossiers');
  }
  get filtered() {
    return this.tickets.filter(
      (t) =>
        (!this.priorityFilter || t.priority === this.priorityFilter) &&
        (!this.assigneeFilter ||
          (this.assigneeFilter === 'unassigned'
            ? !t.assignee_id
            : t.assignee_id === this.assigneeFilter)) &&
        t.title.toLowerCase().includes(this.query.toLowerCase()),
    );
  }
  priorityLabel(value: string) {
    return this.priorities.find((p) => p.value === value)?.label ?? value;
  }
  statusLabel(value: string) {
    return this.statuses.find((s) => s.value === value)?.label ?? value;
  }
  ownerName(id: string | null) {
    return this.members.find((m) => m.id === id)?.name ?? 'Non attribué';
  }
  column(status: string) {
    return this.filtered.filter((t) => t.status === status);
  }
  async api(path: string, method = 'GET', body?: unknown) {
    try {
      return await this.client.request(path, this.orgId, method, body);
    } catch (error) {
      if (
        (
          error as {
            status?: number;
          }
        ).status === 401
      ) {
        this.user = null;
        this.orgId = '';
        this.orgs = [];
        this.clear();
      }
      throw error;
    }
  }
  async run(task: () => Promise<void>) {
    if (this.busy) return;
    this.busy = true;
    this.error = '';
    this.message = '';
    try {
      await task();
    } catch (e) {
      this.error = e instanceof Error ? e.message : 'Une erreur est survenue';
    } finally {
      // Native fetch/async continuations may complete outside Angular's zone.
      this.zone.run(() => {
        this.busy = false;
      });
    }
  }
  clear() {
    this.unreadMessages = 0;
    this.notificationTarget = null;
    this.tickets = [];
    this.pagedTickets = [];
    this.ticketPage = 1;
    this.ticketTotal = 0;
    this.allTicketsLoaded = false;
    this.projectsLoaded = false;
    this.selected = null;
    this.comments = [];
    this.timeEntries = [];
    this.projects = [];
    this.members = [];
    this.subscription = null;
    this.categories = [];
    this.operatorOrgs = [];
    this.website = null;
    this.websitePosts = [];
    this.websitePostsPage = 1;
    this.websitePostsTotal = 0;
    this.creating = false;
    this.assigneeFilter = '';
  }
  async initialize() {
    const slug = this.subdomainSlug;
    if (slug) {
      this.client
        .request(`auth/tenant-branding?slug=${encodeURIComponent(slug)}`, '', 'GET')
        .then((res) => {
          this.zone.run(() => {
            if (res?.found) this.tenantBranding = res;
          });
        })
        .catch(() => {});
    }
    await this.run(async () => {
      try {
        this.user = await this.api('auth/me');
      } catch (e) {
        if ((e as any)?.status === 401) return;
        throw e;
      }
      await this.loadOrganisations();
    });
  }
  async loadOrganisations() {
    this.orgs = await this.api('auth/organisations');
    const slug = this.subdomainSlug;
    const matched =
      (this.tenantBranding?.organisation_id &&
        this.orgs.find((o) => o.id === this.tenantBranding?.organisation_id)) ||
      (slug && this.orgs.find((o) => String(o.slug || '').toLowerCase() === slug));
    if (slug) {
      // Sur un sous-domaine dédié (<slug>.koradesk.net), ne JAMAIS basculer sur une autre organisation !
      this.orgId = matched?.id ?? '';
      if (!this.orgId && !this.user?.is_operator) {
        this.error = `Ce compte n’appartient pas à l’espace « ${this.tenantBranding?.name || slug} ». Veuillez vous déconnecter ou ouvrir votre propre lien dédié.`;
      }
    } else {
      this.orgId = matched?.id ?? this.orgs[0]?.id ?? '';
    }
    this.clear();
    if (this.orgId) {
      this.view = this.defaultView;
      await this.load();
    } else if (this.user?.is_operator && !slug) {
      this.view = 'Administration';
      this.operatorOrgs = await this.api('operator/organisations');
    } else {
      this.view = '';
    }
  }
  async ensureProjects(force = false) {
    if (!this.orgId || this.role === 'requester') return;
    if (this.projectsLoaded && !force) return;
    const rows = await this.api('projects');
    this.zone.run(() => {
      this.projects = (rows || []).map((p: any) => ({
        ...p,
        milestones: Array.isArray(p.milestones) ? p.milestones : [],
      }));
      this.projectsLoaded = true;
    });
  }
  async ensureAllTickets(force = false) {
    if (!this.orgId) return;
    if (this.allTicketsLoaded && !force) return;
    const rows = await this.api('tickets');
    this.zone.run(() => {
      this.tickets = Array.isArray(rows) ? rows : [];
      this.allTicketsLoaded = true;
    });
  }
  get ticketPageCount(): number {
    return Math.max(1, Math.ceil(this.ticketTotal / this.ticketPageSize));
  }
  async loadTicketsPage(page = 1) {
    if (!this.orgId) return;
    const targetPage = Math.max(1, page);
    this.ticketsLoading = true;
    try {
      const params = new URLSearchParams({
        page: String(targetPage),
        pageSize: String(this.ticketPageSize),
        ...(this.query.trim() ? { q: this.query.trim() } : {}),
        ...(this.priorityFilter ? { priority: this.priorityFilter } : {}),
        ...(this.assigneeFilter ? { assignee: this.assigneeFilter } : {}),
      });
      const data = await this.api('tickets?' + params.toString());
      this.zone.run(() => {
        if (Array.isArray(data)) {
          this.pagedTickets = data;
          this.ticketTotal = data.length;
          this.ticketPage = targetPage;
        } else {
          this.pagedTickets = Array.isArray(data?.items) ? data.items : [];
          this.ticketTotal = typeof data?.total === 'number' ? data.total : this.pagedTickets.length;
          this.ticketPage = typeof data?.page === 'number' ? data.page : targetPage;
        }
      });
    } finally {
      this.zone.run(() => {
        this.ticketsLoading = false;
      });
    }
  }
  async load() {
    this.clear();
    if (!this.orgId) return;
    this.subscription = await this.api('billing');
    if (!this.subscription?.accessAllowed) return;
    const tasks: Promise<any>[] = [
      this.api('categories').then((rows) => {
        this.categories = rows || [];
      }),
    ];
    if (this.role !== 'requester') {
      tasks.push(
        this.api('members').then((rows) => {
          this.members = rows || [];
        }),
      );
    }
    if (this.view === 'Tickets') {
      tasks.push(this.loadTicketsPage(1));
      if (this.role !== 'requester') tasks.push(this.ensureProjects(true));
    } else if (this.view === 'Tableau de bord' || this.view === 'Board') {
      tasks.push(this.ensureAllTickets(true));
      if (this.role !== 'requester') tasks.push(this.ensureProjects(true));
    } else if (this.view === 'Projets') {
      tasks.push(this.ensureAllTickets(true));
      if (this.role !== 'requester') tasks.push(this.ensureProjects(true));
    } else if (this.view === 'Site Vitrine') {
      tasks.push(this.loadWebsite(1));
    } else if (this.view === 'Journal') {
      if (this.role !== 'requester') tasks.push(this.ensureProjects(true));
    }
    await Promise.all(tasks);
  }
  async switchOrg(id: string) {
    await this.run(async () => {
      this.orgId = id;
      this.query = '';
      this.priorityFilter = '';
      this.assigneeFilter = '';
      this.view = this.defaultView;
      await this.load();
    });
  }
  async refresh() {
    await this.run(async () => {
      await this.load();
      if (this.view === 'Administration' && this.user?.is_operator)
        this.operatorOrgs = await this.api('operator/organisations');
    });
  }
  async logout() {
    await this.run(async () => {
      await this.api('auth/logout', 'POST', {});
      this.user = null;
      this.orgId = '';
      this.orgs = [];
      this.clear();
    });
  }
  async selectTicket(t: Ticket) {
    await this.run(async () => {
      const [comments, timeEntries] = await Promise.all([
        this.api('tickets/' + t.id + '/comments'),
        this.api('tickets/' + t.id + '/time-entries').catch(() => []),
      ]);
      this.selected = t;
      this.comments = comments;
      this.timeEntries = timeEntries;
    });
  }
  async addTimeEntry(durationMinutes: number, description: string, billable = true) {
    if (!this.selected) return;
    await this.run(async () => {
      const entry = await this.api('tickets/' + this.selected!.id + '/time-entries', 'POST', {
        durationMinutes,
        description,
        billable,
      });
      this.timeEntries = [entry, ...this.timeEntries];
      if (this.selected) {
        this.selected.total_time_minutes =
          (this.selected.total_time_minutes || 0) + durationMinutes;
        const inList = this.tickets.find((x) => x.id === this.selected!.id);
        if (inList) inList.total_time_minutes = (inList.total_time_minutes || 0) + durationMinutes;
        const inPaged = this.pagedTickets.find((x) => x.id === this.selected!.id);
        if (inPaged)
          inPaged.total_time_minutes = (inPaged.total_time_minutes || 0) + durationMinutes;
      }
      this.message = 'Temps enregistré avec succès';
    });
  }
  async deleteTimeEntry(entryId: string) {
    if (!this.selected) return;
    await this.run(async () => {
      await this.api('tickets/' + this.selected!.id + '/time-entries/' + entryId, 'DELETE');
      const removed = this.timeEntries.find((e) => e.id === entryId);
      this.timeEntries = this.timeEntries.filter((e) => e.id !== entryId);
      if (removed && this.selected) {
        this.selected.total_time_minutes = Math.max(
          0,
          (this.selected.total_time_minutes || 0) - removed.duration_minutes,
        );
        const inList = this.tickets.find((x) => x.id === this.selected!.id);
        if (inList)
          inList.total_time_minutes = Math.max(
            0,
            (inList.total_time_minutes || 0) - removed.duration_minutes,
          );
        const inPaged = this.pagedTickets.find((x) => x.id === this.selected!.id);
        if (inPaged)
          inPaged.total_time_minutes = Math.max(
            0,
            (inPaged.total_time_minutes || 0) - removed.duration_minutes,
          );
      }
    });
  }
  get totalTicketTimeMinutes(): number {
    return this.timeEntries.reduce((sum, e) => sum + (e.duration_minutes || 0), 0);
  }
  formatDuration(minutes: number): string {
    if (!minutes || minutes <= 0) return '0m';
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    if (h > 0 && m > 0) return `${h}h ${m}m`;
    if (h > 0) return `${h}h`;
    return `${m}m`;
  }
  get currentOrgName(): string {
    return this.orgs.find((o) => o.id === this.orgId)?.name || 'Organisation';
  }
  exportTicketsCsv() {
    if (!this.tickets.length) {
      this.error = 'Aucun ticket à exporter.';
      return;
    }
    const headers = [
      'ID',
      'Titre',
      'Statut',
      'Priorité',
      'Catégorie',
      'Responsable',
      'Temps Passé (min)',
      'Temps Formatté',
      'Créé le',
    ];
    const rows = this.tickets.map((t) => [
      t.id,
      `"${(t.title || '').replace(/"/g, '""')}"`,
      `"${this.statusLabel(t.status)}"`,
      `"${this.priorityLabel(t.priority)}"`,
      `"${(t.category || '').replace(/"/g, '""')}"`,
      `"${this.ownerName(t.assignee_id)}"`,
      t.total_time_minutes || 0,
      `"${this.formatDuration(t.total_time_minutes || 0)}"`,
      t.created_at ? new Date(t.created_at).toLocaleDateString('fr-FR') : '',
    ]);
    const csvContent =
      '\uFEFF' + [headers.join(';'), ...rows.map((r) => r.join(';'))].join('\r\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `koradesk_tickets_${this.currentOrgName.toLowerCase().replace(/[^a-z0-9]/g, '_')}_${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
    this.message = 'Rapport CSV exporté avec succès';
  }
  printReport() {
    if (typeof window !== 'undefined') {
      window.print();
    }
  }
  async openAdmin() {
    this.view = 'Administration';
    await this.run(async () => {
      this.operatorOrgs = await this.api('operator/organisations');
    });
  }
  async generateTestData() {
    await this.run(async () => {
      await this.client.request('dev/seed', this.orgId, 'POST', {});
      this.user = await this.api('auth/me');
      await this.loadOrganisations();
      this.message =
        'Données de test générées avec succès ! 3 organisations créées avec projets, tickets et employés.';
    });
  }

  website: OrganisationWebsite | null = null;
  websitePosts: WebsitePost[] = [];
  websitePostsPage = 1;
  websitePostsPageSize = 10;
  websitePostsTotal = 0;
  websiteBusy = false;
  websiteMessage = '';
  websiteError = '';

  get websitePostsPageCount(): number {
    return Math.max(1, Math.ceil(this.websitePostsTotal / this.websitePostsPageSize));
  }

  async loadWebsite(page = this.websitePostsPage) {
    if (!this.orgId) return;
    const targetPage = Math.max(1, page);
    this.websiteBusy = true;
    this.websiteError = '';
    try {
      const data = await this.api(`website?page=${targetPage}&pageSize=${this.websitePostsPageSize}`);
      this.zone.run(() => {
        this.website = data.website;
        this.websitePosts = data.posts || [];
        this.websitePostsTotal =
          typeof data.postsTotal === 'number' ? data.postsTotal : this.websitePosts.length;
        this.websitePostsPage = typeof data.postsPage === 'number' ? data.postsPage : targetPage;
      });
    } catch (e: any) {
      this.zone.run(() => {
        this.websiteError = e?.message ?? 'Impossible de charger le site vitrine';
      });
    } finally {
      this.zone.run(() => {
        this.websiteBusy = false;
      });
    }
  }

  async saveWebsite(patch: Partial<OrganisationWebsite>) {
    if (!this.orgId) return;
    this.websiteBusy = true;
    this.websiteError = '';
    this.websiteMessage = '';
    try {
      const updated = await this.api('website', 'PATCH', patch);
      this.zone.run(() => {
        this.website = updated;
        this.websiteMessage = 'Configuration du site vitrine enregistrée avec succès !';
      });
    } catch (e: any) {
      this.zone.run(() => {
        this.websiteError = e?.message ?? 'Erreur lors de l’enregistrement';
      });
    } finally {
      this.zone.run(() => {
        this.websiteBusy = false;
      });
    }
  }

  async uploadWebsiteMedia(
    file: File,
  ): Promise<{ id: string; url: string; media_type: 'image' | 'video'; filename: string; size_bytes: number }> {
    const formData = new FormData();
    formData.append('file', file);
    return this.api('website/media', 'POST', formData);
  }

  async createWebsitePost(post: { title: string; content: string; media_url?: string; media_type?: string }) {
    if (!this.orgId) return;
    this.websiteBusy = true;
    this.websiteError = '';
    this.websiteMessage = '';
    try {
      const created = await this.api('website/posts', 'POST', post);
      this.zone.run(() => {
        this.websitePosts = [created, ...this.websitePosts].slice(0, this.websitePostsPageSize);
        this.websitePostsTotal = this.websitePostsTotal + 1;
        this.websitePostsPage = 1;
        this.websiteMessage = 'Nouvelle publication enregistrée avec succès !';
      });
    } catch (e: any) {
      this.zone.run(() => {
        this.websiteError = e?.message ?? 'Erreur lors de la publication';
      });
    } finally {
      this.zone.run(() => {
        this.websiteBusy = false;
      });
    }
  }

  async deleteWebsitePost(postId: string) {
    if (!this.orgId) return;
    this.websiteBusy = true;
    this.websiteError = '';
    try {
      await this.api(`website/posts/${postId}`, 'DELETE');
      this.zone.run(() => {
        this.websitePosts = this.websitePosts.filter((p) => p.id !== postId);
        this.websitePostsTotal = Math.max(0, this.websitePostsTotal - 1);
        this.websiteMessage = 'Publication supprimée.';
      });
      if (!this.websitePosts.length && this.websitePostsPage > 1) {
        await this.loadWebsite(this.websitePostsPage - 1);
      }
    } catch (e: any) {
      this.zone.run(() => {
        this.websiteError = e?.message ?? 'Erreur lors de la suppression';
      });
    } finally {
      this.zone.run(() => {
        this.websiteBusy = false;
      });
    }
  }
}
