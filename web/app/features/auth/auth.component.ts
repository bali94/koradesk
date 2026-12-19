import { Component, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
@Component({
  selector: 'kora-auth-page',
  standalone: true,
  templateUrl: './auth.component.html',
})
export class AuthComponent {
  readonly vm = inject(WorkspaceState);
  challengeToken = '';
  twoFactorCode = '';

  async authenticate(event: Event, email: string, password: string) {
    event.preventDefault();
    await this.vm.run(async () => {
      const res = await this.vm.api('auth/login', 'POST', {
        email,
        password,
      });
      if (res?.requires_2fa && res?.challenge_token) {
        this.challengeToken = res.challenge_token;
        this.twoFactorCode = '';
        return;
      }
      this.vm.user = await this.vm.api('auth/me');
      await this.vm.loadOrganisations();
    });
  }

  async verify2fa(event: Event) {
    event.preventDefault();
    if (!this.challengeToken || !this.twoFactorCode.trim()) return;
    await this.vm.run(async () => {
      await this.vm.api('auth/2fa/verify-login', 'POST', {
        challenge_token: this.challengeToken,
        code: this.twoFactorCode.trim(),
      });
      this.challengeToken = '';
      this.twoFactorCode = '';
      this.vm.user = await this.vm.api('auth/me');
      await this.vm.loadOrganisations();
    });
  }

  cancel2fa() {
    this.challengeToken = '';
    this.twoFactorCode = '';
    this.vm.error = '';
  }
}
