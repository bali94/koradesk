import { Component, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
import { OperatorOrganisation } from '../../workspace/workspace.models';

@Component({
  selector: 'kora-operator-page',
  standalone: true,
  templateUrl: './operator.component.html',
})
export class OperatorComponent {
  readonly vm = inject(WorkspaceState);

  searchQuery = '';
  page = 1;
  readonly pageSize = 15;
  useExistingAdmin = false;
  editingId: string | null = null;
  savingId: string | null = null;

  editName = '';
  editPlan = 'essential';
  editStatus = 'active';
  editPaidThrough = '';
  editReason = '';

  get filteredOrgs(): OperatorOrganisation[] {
    const q = this.searchQuery.trim().toLowerCase();
    if (!q) return this.vm.operatorOrgs;
    return this.vm.operatorOrgs.filter((o) => {
      const matchName = o.name?.toLowerCase().includes(q);
      const matchSector = o.sector?.toLowerCase().includes(q);
      const matchPlan = o.plan?.toLowerCase().includes(q);
      const matchStatus = o.status?.toLowerCase().includes(q);
      const matchId = o.id?.toLowerCase().includes(q);
      return matchName || matchSector || matchPlan || matchStatus || matchId;
    });
  }

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.filteredOrgs.length / this.pageSize));
  }

  get pagedOrgs(): OperatorOrganisation[] {
    const safePage = Math.min(this.page, this.pageCount);
    const start = (safePage - 1) * this.pageSize;
    return this.filteredOrgs.slice(start, start + this.pageSize);
  }

  goPage(next: number) {
    if (next < 1 || next > this.pageCount) return;
    this.page = next;
  }

  get stats() {
    const total = this.vm.operatorOrgs.length;
    let active = 0;
    let suspended = 0;
    let trial = 0;
    for (const o of this.vm.operatorOrgs) {
      if (o.status === 'active') active++;
      else if (o.status === 'suspended') suspended++;
      else if (o.status === 'trial') trial++;
    }
    return { total, active, suspended, trial };
  }

  sectorLabel(id?: string): string {
    if (!id) return 'Général';
    return this.vm.sectors.find((s) => s.id === id)?.label ?? id;
  }

  planLabel(plan: string): string {
    switch (plan) {
      case 'essential':
        return 'Essentiel';
      case 'team':
        return 'Équipe';
      case 'organisation':
        return 'Organisation';
      default:
        return plan;
    }
  }

  statusLabel(status: string): string {
    switch (status) {
      case 'active':
        return 'Actif';
      case 'suspended':
        return 'Suspendu';
      case 'trial':
        return 'Essai';
      default:
        return status;
    }
  }

  formatDate(d?: string | null): string {
    if (!d) return '—';
    try {
      const dt = new Date(d);
      if (isNaN(dt.getTime())) return '—';
      return dt.toLocaleDateString('fr-FR', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
      });
    } catch {
      return '—';
    }
  }

  isExpired(d?: string | null): boolean {
    if (!d) return false;
    return new Date(d).getTime() < Date.now();
  }

  startEdit(org: OperatorOrganisation) {
    this.editingId = org.id;
    this.editName = org.name;
    this.editPlan = org.plan;
    this.editStatus = org.status;
    this.editPaidThrough = org.paid_through
      ? org.paid_through.slice(0, 10)
      : org.trial_ends_at
        ? org.trial_ends_at.slice(0, 10)
        : '';
    this.editReason = '';
  }

  cancelEdit() {
    this.editingId = null;
    this.savingId = null;
  }

  async saveEdit(org: OperatorOrganisation) {
    if (!this.editName.trim()) {
      this.vm.error = 'Le nom de l’organisation ne peut pas être vide.';
      return;
    }
    this.savingId = org.id;
    await this.vm.run(async () => {
      try {
        const payload: any = {
          name: this.editName.trim(),
          plan: this.editPlan,
          status: this.editStatus,
          reason: this.editReason.trim() || 'Modification administrative en ligne',
        };
        if (this.editPaidThrough) {
          payload.paidThrough = this.editPaidThrough + 'T23:59:59.000Z';
        }
        await this.vm.api('operator/organisations/' + org.id + '/subscription', 'PATCH', payload);
        this.vm.operatorOrgs = await this.vm.api('operator/organisations');
        if (org.id === this.vm.orgId) {
          this.vm.subscription = await this.vm.api('billing');
        }
        this.vm.message = `Organisation « ${this.editName} » enregistrée avec succès.`;
        this.editingId = null;
      } finally {
        this.savingId = null;
      }
    });
  }

  async quickToggleStatus(org: OperatorOrganisation) {
    const isCurrentlyActive = org.status === 'active';
    const newStatus = isCurrentlyActive ? 'suspended' : 'active';
    const reason = isCurrentlyActive
      ? 'Suspension administrative rapide'
      : 'Réactivation administrative directe (30 jours)';

    const nextDate = !isCurrentlyActive
      ? new Date(Date.now() + 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10) + 'T23:59:59.000Z'
      : null;

    this.savingId = org.id;
    await this.vm.run(async () => {
      try {
        await this.vm.api('operator/organisations/' + org.id + '/subscription', 'PATCH', {
          status: newStatus,
          reason,
          paidThrough: nextDate,
        });
        this.vm.operatorOrgs = await this.vm.api('operator/organisations');
        if (org.id === this.vm.orgId) {
          this.vm.subscription = await this.vm.api('billing');
        }
        this.vm.message = `Organisation « ${org.name} » : statut mis à jour en « ${this.statusLabel(newStatus)} ».`;
      } finally {
        this.savingId = null;
      }
    });
  }

  async createOrganisation(event: Event, form: HTMLFormElement) {
    event.preventDefault();
    const fields = new FormData(form);
    const existingAdmin = this.useExistingAdmin;
    await this.vm.run(async () => {
      const payload: Record<string, unknown> = {
        organisation: fields.get('organisation'),
        sector: fields.get('sector'),
        email: fields.get('email'),
        plan: fields.get('plan'),
        status: fields.get('status'),
        existingAdmin,
      };
      if (!existingAdmin) {
        payload['name'] = fields.get('name');
        payload['password'] = fields.get('password');
      }
      await this.vm.api('operator/organisations', 'POST', payload);
      form.reset();
      this.useExistingAdmin = false;
      this.vm.operatorOrgs = await this.vm.api('operator/organisations');
      this.vm.message = existingAdmin
        ? 'Nouvelle organisation créée et rattachée au dirigeant existant. Il peut la sélectionner depuis sa barre latérale.'
        : 'Organisation et compte administrateur créés. Transmettez les identifiants par un canal sécurisé ; aucun email automatique n’est envoyé.';
    });
  }
}
