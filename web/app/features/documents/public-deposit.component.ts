import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';

declare const __KORA_API_BASE__: string;

const MAX_SINGLE_FILE_BYTES = 100 * 1024 * 1024; // 100 Mo
const MAX_CHUNK_BYTES = 12 * 1024 * 1024; // 12 Mo par requête pour ménager la RAM et éviter les timeouts
const MAX_CHUNK_FILES = 10; // 10 fichiers par paquet (fluide pour 1 000 à 5 000+ factures)
const MAX_CHUNK_RETRIES = 3;
const BLOCKED_EXT = /\.(html?|xhtml|svg|js|mjs|cjs|ts|php|exe|bat|cmd|sh|ps1|dll|msi)$/i;

const FRENCH_MONTHS = [
  'Janvier', 'Février', 'Mars', 'Avril', 'Mai', 'Juin',
  'Juillet', 'Août', 'Septembre', 'Octobre', 'Novembre', 'Décembre',
];

function periodToSubfolderName(ym: string): string {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return '';
  const idx = parseInt(m[2], 10) - 1;
  if (idx < 0 || idx > 11) return '';
  return `${FRENCH_MONTHS[idx]} ${m[1]}`;
}

@Component({
  selector: 'kora-public-deposit',
  standalone: true,
  template: `
    <div class="deposit-portal-shell">
      <div class="deposit-portal-card">
        <div class="deposit-portal-header">
          @if (info?.logo_url) {
            <img [src]="info.logo_url" [alt]="info.cabinet_name" class="deposit-portal-logo" />
          } @else {
            <div class="deposit-portal-mark">K</div>
          }
          <div>
            <div class="deposit-portal-cabinet">{{ info?.cabinet_name || 'KoraDesk' }}</div>
            <div class="deposit-portal-sub">Espace sécurisé de dépôt de pièces</div>
          </div>
        </div>

        @if (loading) {
          <div style="text-align: center; padding: 36px 12px;">
            <span class="kora-spinner"></span>
            <p class="muted" style="margin-top: 12px;">Vérification du lien sécurisé…</p>
          </div>
        } @else if (loadError) {
          <div class="live-alert" role="alert" style="margin-top: 12px;">
            {{ loadError }}
          </div>
        } @else if (info && !info.is_active) {
          <div class="live-alert" role="alert" style="margin-top: 12px;">
            {{
              info.expired
                ? 'Ce lien de dépôt a expiré. Contactez votre cabinet pour recevoir un nouveau lien.'
                : 'Ce lien de dépôt a été désactivé par le cabinet.'
            }}
          </div>
        } @else if (info) {
          <div class="deposit-portal-target">
            <h1 style="margin: 0 0 6px; font-size: 21px;">{{ info.title }}</h1>
            <div class="muted" style="font-size: 13px;">
              @if (info.client_name) {
                <span>🏢 <strong>{{ info.client_name }}</strong> · </span>
              }
              <span>📂 Dossier cible : <strong>{{ info.folder_name }}</strong></span>
            </div>
            @if (info.instructions) {
              <p class="deposit-portal-instructions">{{ info.instructions }}</p>
            }
          </div>

          @if (error) {
            <div class="live-alert" role="alert" style="margin: 12px 0;">
              <div style="flex: 1;">{{ error }}</div>
              <button type="button" class="icon-button" (click)="error = ''">×</button>
            </div>
          }

          @if (skippedItems.length) {
            <div class="deposit-warnings-box">
              <strong>⚠️ {{ skippedItems.length }} fichier(s) non envoyé(s) ou ignoré(s) :</strong>
              <ul>
                @for (w of skippedItems.slice(0, 15); track w.filename + w.reason) {
                  <li><strong>{{ w.filename }}</strong> — {{ w.reason }}</li>
                }
                @if (skippedItems.length > 15) {
                  <li class="muted">… et {{ skippedItems.length - 15 }} autre(s) fichier(s).</li>
                }
              </ul>
            </div>
          }

          @if (successCount > 0 && !uploading) {
            <div class="deposit-portal-success">
              <div style="font-size: 26px; margin-bottom: 6px;">✅</div>
              <strong>{{ successCount }} document(s) transmis avec succès !</strong>
              <p class="muted" style="margin: 6px 0 12px; font-size: 13px;">
                Vos pièces ont été classées directement dans
                <strong>{{ lastTargetFolderName || info.folder_name }}</strong>
                chez <strong>{{ info.cabinet_name }}</strong>.
              </p>
              <button type="button" class="btn small outline" (click)="resetForMore()">
                + Déposer d’autres documents
              </button>
            </div>
          } @else {
            <form (submit)="submitUpload($event)" style="margin-top: 14px;">
              <div class="form-grid" style="gap: 10px;">
                <label style="margin: 0;">
                  <span>Votre nom ou société *</span>
                  <input
                    required
                    [disabled]="uploading"
                    [value]="depositorName"
                    (input)="depositorName = $any($event.target).value"
                    placeholder="Ex: Kouassi Jean — DISMA-CI"
                  />
                </label>
                <label style="margin: 0;">
                  <span>Période / Mois concerné</span>
                  <input
                    type="month"
                    [disabled]="uploading"
                    [value]="periodLabel"
                    (input)="onPeriodChanged($any($event.target).value)"
                  />
                </label>
                <div class="full-width" style="padding: 10px 12px; background: #f8fafc; border: 1px solid #cbd5e1; border-radius: 10px;">
                  <label style="display: flex; flex-direction: row; align-items: center; gap: 8px; margin: 0 0 8px; cursor: pointer; font-weight: 600; font-size: 13px;">
                    <input
                      type="checkbox"
                      style="width: auto; margin: 0;"
                      [disabled]="uploading"
                      [checked]="useSubfolder"
                      (change)="useSubfolder = $any($event.target).checked; sync()"
                    />
                    <span>📂 Classer automatiquement dans un sous-dossier dédié (recommandé pour séparer chaque mois)</span>
                  </label>
                  @if (useSubfolder) {
                    <div style="display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
                      <input
                        style="flex: 1; min-width: 200px;"
                        [disabled]="uploading"
                        [value]="subfolderName"
                        (input)="subfolderName = $any($event.target).value; subfolderManuallyEdited = true"
                        placeholder="Ex: Octobre 2026, Novembre 2026…"
                      />
                      <small class="muted" style="font-size: 12px;">
                        Destination : <strong>{{ info.folder_name }} / {{ subfolderName.trim() || periodToLabel(periodLabel) || 'Dépôt' }}</strong>
                      </small>
                    </div>
                  }
                </div>
                @if (info.has_pin) {
                  <label class="full-width" style="margin: 0;">
                    <span>🔐 Code d’accès (PIN communiqué par le cabinet) *</span>
                    <input
                      type="password"
                      required
                      autocomplete="off"
                      [disabled]="uploading"
                      [value]="pin"
                      (input)="pin = $any($event.target).value"
                      placeholder="Saisissez le code PIN"
                    />
                  </label>
                }
                <label class="full-width" style="margin: 0;">
                  <span>Message ou précision (optionnel)</span>
                  <input
                    [disabled]="uploading"
                    [value]="notes"
                    (input)="notes = $any($event.target).value"
                    placeholder="Ex: Factures FNE + relevé BACI de janvier 2026"
                  />
                </label>
              </div>

              <div
                class="drop-zone"
                [class.drag-over]="dragOver"
                style="margin-top: 14px; padding: 20px 14px; text-align: center; cursor: pointer;"
                (dragover)="onDragOver($event)"
                (dragleave)="onDragLeave($event)"
                (drop)="onDrop($event)"
                (click)="!uploading && fileInput.click()"
              >
                <div style="font-size: 26px; margin-bottom: 6px;">📎</div>
                <strong>Glissez-déposez vos documents ici (envoi illimité par paquets)</strong>
                <div class="muted" style="font-size: 12.5px; margin-top: 4px;">
                  PDF, ZIP (jusqu’à 100 Mo), Excel (.xlsx), CSV, Word, images · Pour 3 000+ factures FNE, privilégiez votre export Excel/CSV DGI ou une archive .zip.
                </div>
                <input
                  #fileInput
                  type="file"
                  multiple
                  style="display: none;"
                  [disabled]="uploading"
                  (change)="onFilesPicked($event)"
                />
              </div>

              @if (pickedFiles.length) {
                <div class="deposit-files-list">
                  <div style="display: flex; justify-content: space-between; align-items: center; font-size: 12.5px;">
                    <strong>{{ pickedFiles.length }} fichier(s) sélectionné(s) ({{ formatSize(totalPickedBytes) }})</strong>
                    <button
                      type="button"
                      class="admin-btn-action danger"
                      [disabled]="uploading"
                      (click)="clearPickedFiles()"
                    >
                      ✕ Tout vider
                    </button>
                  </div>
                  @for (f of pickedFiles.slice(0, 12); track f.name + f.size + $index; let i = $index) {
                    <div class="deposit-file-row">
                      <span>📄 {{ f.name }} <small class="muted">({{ formatSize(f.size) }})</small></span>
                      <button
                        type="button"
                        class="admin-btn-action danger"
                        [disabled]="uploading"
                        (click)="removeFile(i)"
                      >
                        ×
                      </button>
                    </div>
                  }
                  @if (pickedFiles.length > 12) {
                    <div class="muted" style="font-size: 12px; padding: 4px 2px;">
                      … et {{ pickedFiles.length - 12 }} autre(s) fichier(s) prêt(s) pour l’envoi automatique par paquets.
                    </div>
                  }
                </div>
              }

              @if (uploading) {
                <div class="upload-progress-card" style="margin-top: 12px;">
                  <div class="upload-progress-head">
                    <span class="kora-spinner"></span>
                    <div style="flex: 1;">
                      <strong>Transmission sécurisée — {{ uploadPercent }} %</strong>
                      <div class="muted" style="font-size: 12px;">
                        Paquet {{ uploadChunkIndex }} / {{ uploadChunksTotal }} · {{ uploadSentCount }} / {{ uploadTotalCount }} fichier(s) envoyé(s) · Ne fermez pas cette page.
                      </div>
                    </div>
                  </div>
                  <div class="upload-progress-track">
                    <div class="upload-progress-fill" [style.width.%]="uploadPercent || 5"></div>
                  </div>
                </div>
              }

              <div style="margin-top: 16px;">
                <button
                  type="submit"
                  class="btn dark"
                  style="width: 100%;"
                  [disabled]="uploading || !pickedFiles.length || !depositorName.trim() || (info.has_pin && !pin.trim())"
                >
                  @if (uploading) {
                    <span class="kora-spinner-sm"></span> Envoi en cours ({{ uploadSentCount }} / {{ uploadTotalCount }})…
                  } @else {
                    🚀 Transmettre {{ pickedFiles.length || '' }} document(s) au cabinet
                  }
                </button>
              </div>
            </form>
          }
        }

        <div class="deposit-portal-footer">
          🔒 Transfert chiffré · Propulsé par <strong>KoraDesk</strong>
        </div>
      </div>
    </div>
  `,
})
export class PublicDepositComponent implements OnInit {
  private readonly cdr = inject(ChangeDetectorRef);

  token = '';
  loading = true;
  loadError = '';
  info: any = null;

  depositorName = '';
  periodLabel = new Date().toISOString().slice(0, 7);
  useSubfolder = true;
  subfolderName = periodToSubfolderName(new Date().toISOString().slice(0, 7));
  subfolderManuallyEdited = false;
  lastTargetFolderName = '';
  pin = '';
  notes = '';

  periodToLabel(ym: string): string {
    return periodToSubfolderName(ym);
  }

  onPeriodChanged(nextYm: string) {
    this.periodLabel = nextYm;
    if (!this.subfolderManuallyEdited) {
      this.subfolderName = periodToSubfolderName(nextYm);
    }
    this.sync();
  }
  pickedFiles: File[] = [];
  dragOver = false;
  uploading = false;
  uploadChunkIndex = 0;
  uploadChunksTotal = 0;
  uploadSentCount = 0;
  uploadTotalCount = 0;
  error = '';
  skippedItems: Array<{ filename: string; reason: string }> = [];
  successCount = 0;

  private sync() {
    try {
      this.cdr.detectChanges();
    } catch {
      // ignore
    }
  }

  get totalPickedBytes(): number {
    return this.pickedFiles.reduce((s, f) => s + (f.size || 0), 0);
  }

  get uploadPercent(): number {
    if (!this.uploadTotalCount) return 0;
    return Math.min(100, Math.round((this.uploadSentCount / this.uploadTotalCount) * 100));
  }

  ngOnInit() {
    const match = window.location.pathname.match(/^\/depot\/([A-Za-z0-9_-]+)/);
    this.token = match ? match[1] : '';
    if (!this.token) {
      this.loading = false;
      this.loadError = 'Lien de dépôt invalide.';
      return;
    }
    void this.loadPortal();
  }

  private async loadPortal() {
    this.loading = true;
    this.loadError = '';
    this.sync();
    try {
      const res = await fetch(`${__KORA_API_BASE__}/documents/portal/${encodeURIComponent(this.token)}`, {
        cache: 'no-store',
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.message || 'Lien de dépôt introuvable ou expiré.');
      }
      this.info = data;
      if (data.default_period && /^\d{4}-\d{2}$/.test(data.default_period)) {
        this.periodLabel = data.default_period;
      }
      this.subfolderName = periodToSubfolderName(this.periodLabel);
    } catch (e: any) {
      this.loadError = e?.message || 'Impossible de charger ce lien de dépôt.';
    } finally {
      this.loading = false;
      this.sync();
    }
  }

  formatSize(bytes: number): string {
    if (bytes < 1024) return `${bytes} o`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} Ko`;
    return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  }

  private appendFiles(incoming: File[]) {
    const valid: File[] = [];
    const rejected: Array<{ filename: string; reason: string }> = [];
    for (const f of incoming) {
      if (f.size === 0) {
        rejected.push({ filename: f.name, reason: 'Fichier vide (0 octet).' });
      } else if (BLOCKED_EXT.test(f.name)) {
        rejected.push({ filename: f.name, reason: 'Type de fichier non autorisé pour des raisons de sécurité.' });
      } else if (f.size > MAX_SINGLE_FILE_BYTES) {
        rejected.push({
          filename: f.name,
          reason: `Trop volumineux (${this.formatSize(f.size)} > limite 100 Mo). Découpez en plusieurs archives.`,
        });
      } else {
        valid.push(f);
      }
    }
    if (rejected.length) {
      this.skippedItems = [...this.skippedItems, ...rejected];
    }
    if (valid.length) {
      this.pickedFiles = [...this.pickedFiles, ...valid];
    }
    this.sync();
  }

  onFilesPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (files.length) this.appendFiles(files);
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = true;
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = false;
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.dragOver = false;
    const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    if (dropped.length) this.appendFiles(dropped);
  }

  removeFile(index: number) {
    this.pickedFiles = this.pickedFiles.filter((_, i) => i !== index);
    this.sync();
  }

  clearPickedFiles() {
    this.pickedFiles = [];
    this.skippedItems = [];
    this.error = '';
    this.sync();
  }

  resetForMore() {
    this.successCount = 0;
    this.pickedFiles = [];
    this.skippedItems = [];
    this.notes = '';
    this.error = '';
    this.sync();
  }

  private buildChunks(files: File[]): File[][] {
    const chunks: File[][] = [];
    let current: File[] = [];
    let currentBytes = 0;
    for (const f of files) {
      if (
        current.length >= MAX_CHUNK_FILES ||
        (current.length > 0 && currentBytes + f.size > MAX_CHUNK_BYTES)
      ) {
        chunks.push(current);
        current = [];
        currentBytes = 0;
      }
      current.push(f);
      currentBytes += f.size;
    }
    if (current.length) chunks.push(current);
    return chunks;
  }

  async submitUpload(event: Event) {
    event.preventDefault();
    if (!this.pickedFiles.length || !this.depositorName.trim()) return;
    const chunks = this.buildChunks(this.pickedFiles);
    this.uploading = true;
    this.error = '';
    this.uploadChunkIndex = 0;
    this.uploadChunksTotal = chunks.length;
    this.uploadSentCount = 0;
    this.uploadTotalCount = this.pickedFiles.length;
    let totalUploaded = 0;
    this.sync();

    try {
      for (let i = 0; i < chunks.length; i++) {
        const slice = chunks[i];
        this.uploadChunkIndex = i + 1;
        this.sync();

        const fd = new FormData();
        fd.append('depositor_name', this.depositorName.trim());
        if (this.periodLabel.trim()) fd.append('period_label', this.periodLabel.trim());
        const effectiveSubfolder = this.useSubfolder
          ? this.subfolderName.trim() || periodToSubfolderName(this.periodLabel)
          : '';
        if (effectiveSubfolder) fd.append('subfolder_name', effectiveSubfolder);
        if (this.notes.trim()) fd.append('notes', this.notes.trim());
        if (this.pin.trim()) fd.append('pin', this.pin.trim());
        if (i < chunks.length - 1) fd.append('batch_summary_only', '1');
        for (const f of slice) {
          fd.append('files', f);
        }

        let res: Response | null = null;
        for (let attempt = 1; attempt <= MAX_CHUNK_RETRIES; attempt++) {
          try {
            const candidate = await fetch(
              `${__KORA_API_BASE__}/documents/portal/${encodeURIComponent(this.token)}/upload`,
              { method: 'POST', body: fd },
            );
            if (candidate.status >= 500 || candidate.status === 429) {
              if (attempt < MAX_CHUNK_RETRIES) {
                await new Promise((r) => setTimeout(r, attempt * 1500));
                continue;
              }
            }
            res = candidate;
            break;
          } catch {
            if (attempt < MAX_CHUNK_RETRIES) {
              await new Promise((r) => setTimeout(r, attempt * 1500));
              continue;
            }
          }
        }
        if (!res) {
          throw new Error(
            `Connexion interrompue au paquet ${i + 1}/${chunks.length} après ${MAX_CHUNK_RETRIES} tentatives (${totalUploaded} fichier(s) déjà transmis). Vérifiez votre connexion internet et renvoyez les fichiers restants.`,
          );
        }

        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          let msg = typeof data?.message === 'string' ? data.message : '';
          if (res.status === 413 || /file too large/i.test(msg)) {
            msg = 'Paquet ou fichier trop volumineux (limite 100 Mo par fichier).';
          } else if (res.status === 403) {
            throw new Error(msg || 'Accès refusé (code PIN incorrect ou lien expiré).');
          } else if (!msg) {
            msg = `Erreur serveur HTTP ${res.status} au paquet ${i + 1}/${chunks.length}.`;
          }
          for (const f of slice) {
            this.skippedItems = [...this.skippedItems, { filename: f.name, reason: msg }];
          }
          this.uploadSentCount += slice.length;
          this.sync();
          continue;
        }

        totalUploaded += Number(data?.uploaded) || 0;
        if (data?.target_folder_name) {
          this.lastTargetFolderName = data.target_folder_name;
        }
        if (Array.isArray(data?.skipped) && data.skipped.length) {
          this.skippedItems = [...this.skippedItems, ...data.skipped];
        }
        this.uploadSentCount += slice.length;
        this.sync();
        if (i < chunks.length - 1) {
          await new Promise((r) => setTimeout(r, 80));
        }
      }

      if (totalUploaded > 0) {
        this.successCount = totalUploaded;
        this.pickedFiles = [];
      } else {
        this.error =
          'Aucun fichier n’a pu être transmis. Consultez le détail des erreurs ci-dessous.';
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’envoyer les fichiers.';
    } finally {
      this.uploading = false;
      this.sync();
    }
  }
}
