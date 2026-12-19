import { ChangeDetectorRef, Component, EventEmitter, Output, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';

@Component({
  selector: 'kora-security-modal',
  standalone: true,
  template: `
    <div class="overlay" (click)="close.emit()">
      <div class="modal" style="max-width: 500px;" (click)="$event.stopPropagation()">
        <div class="panel-heading" style="margin-bottom: 10px;">
          <h3 style="margin: 0;">🔐 Double authentification (2FA)</h3>
          <button type="button" class="icon-button" (click)="close.emit()">×</button>
        </div>

        @if (error) {
          <div class="live-alert" style="margin-bottom: 10px;">{{ error }}</div>
        }
        @if (notice) {
          <p class="live-message" style="margin-bottom: 10px;">{{ notice }}</p>
        }

        @if (backupCodes.length) {
          <div class="backup-codes-box">
            <strong>⚠️ Conservez ces 8 codes de secours (usage unique)</strong>
            <p class="muted" style="font-size: 12px; margin: 4px 0 10px;">
              Si vous perdez votre téléphone, chaque code ci-dessous vous permet de vous connecter une fois. Ils ne seront plus réaffichés.
            </p>
            <div class="backup-codes-grid">
              @for (c of backupCodes; track c) {
                <code>{{ c }}</code>
              }
            </div>
            <div style="display: flex; gap: 8px; margin-top: 12px;">
              <button type="button" class="btn small outline" (click)="copyBackupCodes()">
                📋 Copier les codes
              </button>
              <button type="button" class="btn small dark" (click)="close.emit()">
                J’ai sauvegardé mes codes
              </button>
            </div>
          </div>
        } @else if (vm.user?.totp_enabled) {
          <div style="padding: 12px; border-radius: 8px; background: #ecfdf5; border: 1px solid #a7f3d0; margin-bottom: 14px;">
            <strong style="color: #065f46;">✅ 2FA activé sur votre compte</strong>
            <p class="muted" style="font-size: 12.5px; margin: 4px 0 0;">
              Votre connexion est protégée par un code à 6 chiffres (Google / Microsoft Authenticator).
            </p>
          </div>
          <form (submit)="disable2fa($event)">
            <label>
              <span>Mot de passe actuel (pour désactiver le 2FA)</span>
              <input
                type="password"
                required
                [value]="disablePassword"
                (input)="disablePassword = $any($event.target).value"
                placeholder="Votre mot de passe actuel"
              />
            </label>
            <div class="form-actions" style="margin-top: 12px; justify-content: flex-end;">
              <button type="button" class="btn small outline" (click)="close.emit()">Fermer</button>
              <button type="submit" class="btn small danger" [disabled]="busy">
                {{ busy ? 'Désactivation…' : 'Désactiver le 2FA' }}
              </button>
            </div>
          </form>
        } @else if (qrDataUrl) {
          <p style="font-size: 13px; margin: 0 0 10px;">
            1. Scannez ce QR Code avec <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong> ou <strong>Authy</strong> :
          </p>
          <div style="text-align: center; margin-bottom: 10px;">
            <img [src]="qrDataUrl" alt="QR Code 2FA" style="width: 190px; height: 190px; border: 1px solid #e2e8f0; border-radius: 8px; padding: 6px; background: #fff;" />
          </div>
          <div class="muted" style="font-size: 11.5px; text-align: center; margin-bottom: 12px;">
            Clé manuelle : <code style="user-select: all;">{{ manualSecret }}</code>
          </div>
          <form (submit)="confirmEnable($event)">
            <label>
              <span>2. Saisissez le code à 6 chiffres affiché sur votre téléphone</span>
              <input
                type="text"
                inputmode="numeric"
                maxlength="8"
                required
                autocomplete="one-time-code"
                [value]="verifyCode"
                (input)="verifyCode = $any($event.target).value"
                placeholder="Ex: 482910"
                style="text-align: center; font-size: 18px; letter-spacing: 4px; font-weight: 700;"
              />
            </label>
            <div class="form-actions" style="margin-top: 12px; justify-content: flex-end;">
              <button type="button" class="btn small outline" (click)="close.emit()">Annuler</button>
              <button type="submit" class="btn small dark" [disabled]="busy">
                {{ busy ? 'Vérification…' : 'Activer le 2FA' }}
              </button>
            </div>
          </form>
        } @else {
          <p style="font-size: 13.5px; margin: 0 0 12px;">
            Protégez votre compte KoraDesk avec la <strong>double authentification (2FA)</strong>. À chaque connexion, un code à 6 chiffres généré sur votre téléphone vous sera demandé en plus de votre mot de passe.
          </p>
          <ul class="muted" style="font-size: 12.5px; margin: 0 0 14px; padding-left: 18px; line-height: 1.7;">
            <li>Compatible Google Authenticator, Microsoft Authenticator, Authy</li>
            <li>Fonctionne hors-ligne (zéro SMS, zéro délai)</li>
            <li>8 codes de secours fournis en cas de perte du téléphone</li>
          </ul>
          <div class="form-actions" style="justify-content: flex-end;">
            <button type="button" class="btn small outline" (click)="close.emit()">Plus tard</button>
            <button type="button" class="btn small dark" [disabled]="busy" (click)="startSetup()">
              {{ busy ? 'Génération…' : '🔐 Configurer le 2FA' }}
            </button>
          </div>
        }
      </div>
    </div>
  `,
})
export class SecurityModalComponent {
  readonly vm = inject(WorkspaceState);
  private readonly cdr = inject(ChangeDetectorRef);
  @Output() close = new EventEmitter<void>();

  busy = false;
  error = '';
  notice = '';
  qrDataUrl = '';
  manualSecret = '';
  verifyCode = '';
  disablePassword = '';
  backupCodes: string[] = [];

  private sync() {
    try {
      this.cdr.detectChanges();
    } catch {
      // ignore
    }
  }

  async startSetup() {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const res = await this.vm.api('auth/2fa/setup', 'POST', {});
      this.qrDataUrl = res.qr_data_url || '';
      this.manualSecret = res.secret || '';
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’initialiser le 2FA.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async confirmEnable(event: Event) {
    event.preventDefault();
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const res = await this.vm.api('auth/2fa/enable', 'POST', { code: this.verifyCode });
      if (this.vm.user) this.vm.user = { ...this.vm.user, totp_enabled: true };
      this.backupCodes = res.backup_codes || [];
      this.notice = 'Double authentification 2FA activée avec succès !';
    } catch (e: any) {
      this.error = e?.message || 'Code invalide.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async disable2fa(event: Event) {
    event.preventDefault();
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      await this.vm.api('auth/2fa/disable', 'POST', { password: this.disablePassword });
      if (this.vm.user) this.vm.user = { ...this.vm.user, totp_enabled: false };
      this.disablePassword = '';
      this.notice = 'Le 2FA a été désactivé.';
    } catch (e: any) {
      this.error = e?.message || 'Impossible de désactiver le 2FA.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  copyBackupCodes() {
    const text = this.backupCodes.join('\n');
    navigator.clipboard?.writeText(text).then(
      () => {
        this.notice = 'Codes de secours copiés dans le presse-papiers !';
        this.sync();
      },
      () => {},
    );
  }
}
