import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';

@Component({
  selector: 'kora-audit-page',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './audit.component.html',
})
export class AuditComponent implements OnInit {
  readonly vm = inject(WorkspaceState);
  private readonly cdr = inject(ChangeDetectorRef);

  busy = false;
  error = '';
  items: any[] = [];
  actors: Array<{ id: string; name: string; email: string }> = [];
  total = 0;
  page = 1;
  readonly pageSize = 25;

  moduleFilter = '';
  actorFilter = '';
  query = '';
  private timer: any = null;

  readonly modules = [
    { key: '', label: 'Tous' },
    { key: 'documents', label: '🗂️ Dossiers' },
    { key: 'cabinet', label: '🏛️ Cabinet' },
    { key: 'security', label: '🔐 Sécurité' },
    { key: 'projects', label: '📁 Projets' },
    { key: 'members', label: '👥 Équipe' },
    { key: 'tickets', label: '🎫 Tickets' },
  ];

  private sync() {
    try {
      this.cdr.detectChanges();
    } catch {
      // ignore
    }
  }

  ngOnInit() {
    void this.load(1);
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.total / this.pageSize));
  }

  moduleBadge(mod: string): string {
    switch (mod) {
      case 'documents':
        return '🗂️ Dossiers';
      case 'cabinet':
        return '🏛️ Cabinet';
      case 'security':
        return '🔐 Sécurité';
      case 'projects':
        return '📁 Projets';
      case 'members':
        return '👥 Équipe';
      case 'tickets':
        return '🎫 Tickets';
      default:
        return '⚙️ Système';
    }
  }

  selectModule(mod: string) {
    this.moduleFilter = mod;
    void this.load(1);
  }

  onSearch(val: string) {
    this.query = val;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.load(1), 220);
  }

  async load(page = 1) {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.pageSize),
      });
      if (this.moduleFilter) qs.set('module', this.moduleFilter);
      if (this.actorFilter) qs.set('actorId', this.actorFilter);
      if (this.query.trim()) qs.set('q', this.query.trim());
      const data = await this.vm.api(`audit?${qs.toString()}`);
      this.items = data.items || [];
      this.total = data.total ?? this.items.length;
      this.page = data.page ?? page;
      if (Array.isArray(data.actors)) this.actors = data.actors;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger l’historique.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async exportCsv() {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const qs = new URLSearchParams();
      if (this.moduleFilter) qs.set('module', this.moduleFilter);
      if (this.actorFilter) qs.set('actorId', this.actorFilter);
      if (this.query.trim()) qs.set('q', this.query.trim());
      const suffix = qs.toString() ? `?${qs.toString()}` : '';
      const blob = await this.vm.api(`audit/export${suffix}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Historique_Audit_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error = e?.message || 'Export CSV impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }
}
