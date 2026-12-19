import { Component, inject } from '@angular/core';
import { Member } from '../../workspace/workspace.models';
import { WorkspaceState } from '../../workspace/workspace.state';

@Component({
  selector: 'kora-members-page',
  standalone: true,
  templateUrl: './members.component.html',
})
export class MembersComponent {
  readonly vm = inject(WorkspaceState);
  page = 1;
  readonly pageSize = 15;

  get pageCount(): number {
    return Math.max(1, Math.ceil(this.vm.members.length / this.pageSize));
  }

  get pagedMembers(): Member[] {
    const start = (this.page - 1) * this.pageSize;
    return this.vm.members.slice(start, start + this.pageSize);
  }

  roleLabel(role: string): string {
    switch (role) {
      case 'admin':
        return 'Administrateur';
      case 'manager':
        return 'Responsable';
      case 'member':
        return 'Collaborateur';
      case 'requester':
        return 'Demandeur / Client';
      default:
        return role;
    }
  }

  goPage(next: number) {
    if (next < 1 || next > this.pageCount) return;
    this.page = next;
  }

  async addEmployee(
    event: Event,
    name: HTMLInputElement,
    email: HTMLInputElement,
    password: HTMLInputElement,
    role: string,
  ) {
    event.preventDefault();
    await this.vm.run(async () => {
      await this.vm.api('members', 'POST', {
        name: name.value,
        email: email.value,
        password: password.value,
        role,
      });
      this.vm.members = await this.vm.api('members');
      name.value = '';
      email.value = '';
      password.value = '';
      this.vm.message = 'Collaborateur créé. Aucun email envoyé.';
    });
  }

  async resetMember2fa(member: Member) {
    if (!confirm(`Réinitialiser la double authentification (2FA) de ${member.name} ?`)) return;
    await this.vm.run(async () => {
      await this.vm.api(`members/${member.id}/reset-2fa`, 'POST', {});
      this.vm.members = await this.vm.api('members');
      if (this.vm.user && this.vm.user.id === member.id) {
        this.vm.user = { ...this.vm.user, totp_enabled: false };
      }
      this.vm.message = `2FA réinitialisé pour ${member.name}.`;
    });
  }
}
