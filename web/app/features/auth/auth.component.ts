import { Component, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
@Component({
  selector: 'kora-auth-page',
  standalone: true,
  templateUrl: './auth.component.html',
})
export class AuthComponent {
  readonly vm = inject(WorkspaceState);
  async authenticate(event: Event, email: string, password: string) {
    event.preventDefault();
    await this.vm.run(async () => {
      await this.vm.api('auth/login', 'POST', {
        email,
        password,
      });
      this.vm.user = await this.vm.api('auth/me');
      await this.vm.loadOrganisations();
    });
  }
}
