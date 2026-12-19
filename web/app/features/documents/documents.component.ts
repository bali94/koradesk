import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';

@Component({
  selector: 'kora-documents-page',
  standalone: true,
  imports: [DatePipe],
  templateUrl: './documents.component.html',
})
export class DocumentsComponent implements OnInit {
  readonly vm = inject(WorkspaceState);
  private readonly cdr = inject(ChangeDetectorRef);

  busy = false;
  error = '';
  notice = '';

  /* --- Liste des dossiers --- */
  folders: any[] = [];
  foldersTotal = 0;
  foldersPage = 1;
  readonly foldersPageSize = 20;
  folderSearch = '';
  private searchTimer: any = null;

  /* --- Création / Édition de dossier --- */
  showFolderForm = false;
  editingFolderId: string | null = null;
  draftName = '';
  draftClientName = '';
  draftDescription = '';
  draftAccessScope: 'all' | 'restricted' = 'all';

  /* --- Dossier ouvert (fichiers) --- */
  activeFolder: any = null;
  files: any[] = [];
  filesTotal = 0;
  filesPage = 1;
  readonly filesPageSize = 25;
  fileSearch = '';
  private fileSearchTimer: any = null;
  uploadingFiles = false;
  uploadDragOver = false;
  uploadNotes = '';

  /* --- Modale Gestion des accès --- */
  accessModalFolder: any = null;
  accessScopeDraft: 'all' | 'restricted' = 'all';
  accessMembers: Array<{
    id: string;
    name: string;
    email: string;
    role: string;
    enabled: boolean;
    permission: 'view' | 'edit';
  }> = [];
  savingAccess = false;

  private sync() {
    try {
      this.cdr.detectChanges();
    } catch {
      // view destroyed
    }
  }

  ngOnInit() {
    void this.loadFolders(1);
  }

  get foldersPageCount(): number {
    return Math.max(1, Math.ceil(this.foldersTotal / this.foldersPageSize));
  }

  get filesPageCount(): number {
    return Math.max(1, Math.ceil(this.filesTotal / this.filesPageSize));
  }

  get canEditActiveFolder(): boolean {
    const p = this.activeFolder?.my_permission;
    return p === 'edit' || p === 'manage';
  }

  get canManageActiveFolder(): boolean {
    return this.activeFolder?.my_permission === 'manage';
  }

  formatSize(bytes: number | string | null | undefined): string {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} o`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
    return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
  }

  fileIcon(filename: string, source?: string): string {
    if (source === 'fne_sage' || source === 'bank_sage') return '⚙️';
    const lower = String(filename || '').toLowerCase();
    if (lower.endsWith('.pdf')) return '📄';
    if (lower.endsWith('.doc') || lower.endsWith('.docx')) return '📝';
    if (lower.endsWith('.xls') || lower.endsWith('.xlsx') || lower.endsWith('.csv')) return '📊';
    if (/\.(png|jpe?g|webp|gif)$/.test(lower)) return '🖼️';
    if (lower.endsWith('.zip')) return '🗜️';
    return '📎';
  }

  sourceBadge(source: string): string {
    switch (source) {
      case 'fne_sage':
        return 'FNE · Sage';
      case 'fne_csv':
        return 'FNE · CSV';
      case 'bank_sage':
        return 'Banque · Sage';
      case 'bank_csv':
        return 'Banque · CSV';
      default:
        return 'Importé';
    }
  }

  onFolderSearchInput(value: string) {
    this.folderSearch = value;
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.loadFolders(1), 220);
  }

  async loadFolders(page = 1) {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.foldersPageSize),
      });
      if (this.folderSearch.trim()) qs.set('q', this.folderSearch.trim());
      const data = await this.vm.api(`documents/folders?${qs.toString()}`);
      this.folders = data.items || [];
      this.foldersTotal = data.total ?? this.folders.length;
      this.foldersPage = data.page ?? page;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les dossiers.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  openNewFolderForm() {
    this.editingFolderId = null;
    this.draftName = '';
    this.draftClientName = '';
    this.draftDescription = '';
    this.draftAccessScope = 'all';
    this.showFolderForm = !this.showFolderForm;
    this.error = '';
    this.sync();
  }

  startEditFolder(folder: any) {
    this.editingFolderId = folder.id;
    this.draftName = folder.name || '';
    this.draftClientName = folder.client_name || '';
    this.draftDescription = folder.description || '';
    this.draftAccessScope = folder.access_scope === 'restricted' ? 'restricted' : 'all';
    this.showFolderForm = true;
    this.error = '';
    this.sync();
  }

  async saveFolder(event: Event) {
    event.preventDefault();
    if (!this.draftName.trim()) {
      this.error = 'Veuillez saisir un nom de dossier.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.notice = '';
    this.sync();
    const payload = {
      name: this.draftName.trim(),
      client_name: this.draftClientName.trim(),
      description: this.draftDescription.trim(),
      access_scope: this.draftAccessScope,
    };
    try {
      if (this.editingFolderId) {
        await this.vm.api(`documents/folders/${this.editingFolderId}`, 'PATCH', payload);
        this.notice = `Dossier « ${payload.name} » mis à jour.`;
        if (this.activeFolder?.id === this.editingFolderId) {
          this.activeFolder = { ...this.activeFolder, ...payload };
        }
      } else {
        const created = await this.vm.api('documents/folders', 'POST', payload);
        this.notice = `Dossier « ${created.name} » créé !`;
      }
      this.showFolderForm = false;
      this.editingFolderId = null;
      await this.loadFolders(this.editingFolderId ? this.foldersPage : 1);
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer le dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteFolder(folder: any) {
    if (
      !confirm(
        `Supprimer le dossier « ${folder.name} » et ses ${folder.file_count || 0} document(s) ?`,
      )
    ) {
      return;
    }
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      await this.vm.api(`documents/folders/${folder.id}`, 'DELETE');
      this.folders = this.folders.filter((f) => f.id !== folder.id);
      this.foldersTotal = Math.max(0, this.foldersTotal - 1);
      if (this.activeFolder?.id === folder.id) {
        this.activeFolder = null;
        this.files = [];
      }
      this.notice = `Dossier « ${folder.name} » supprimé.`;
      this.sync();
      await this.loadFolders(this.foldersPage);
    } catch (e: any) {
      this.error = e?.message || 'Suppression du dossier impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- Ouverture d'un dossier & Gestion des fichiers --- */
  async openFolder(folder: any, page = 1) {
    this.busy = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.filesPageSize),
      });
      if (this.fileSearch.trim()) qs.set('q', this.fileSearch.trim());
      const data = await this.vm.api(`documents/folders/${folder.id}/files?${qs.toString()}`);
      this.activeFolder = data.folder;
      this.files = data.items || [];
      this.filesTotal = data.total ?? this.files.length;
      this.filesPage = data.page ?? page;
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’ouvrir ce dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  closeFolder() {
    this.activeFolder = null;
    this.files = [];
    this.fileSearch = '';
    this.uploadNotes = '';
    void this.loadFolders(this.foldersPage);
  }

  onFileSearchInput(value: string) {
    this.fileSearch = value;
    if (this.fileSearchTimer) clearTimeout(this.fileSearchTimer);
    if (this.activeFolder) {
      this.fileSearchTimer = setTimeout(() => void this.openFolder(this.activeFolder, 1), 220);
    }
  }

  onFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (picked.length) void this.uploadFiles(picked);
  }

  onFilesDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.uploadDragOver = true;
  }

  onFilesDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.uploadDragOver = false;
  }

  onFilesDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.uploadDragOver = false;
    const dropped = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    if (dropped.length) void this.uploadFiles(dropped);
  }

  async uploadFiles(picked: File[]) {
    if (!this.activeFolder || !this.canEditActiveFolder) return;
    this.uploadingFiles = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const fd = new FormData();
      if (this.uploadNotes.trim()) fd.append('notes', this.uploadNotes.trim());
      for (const f of picked.slice(0, 20)) {
        fd.append('files', f);
      }
      const res = await this.vm.api(`documents/folders/${this.activeFolder.id}/files`, 'POST', fd);
      this.uploadNotes = '';
      this.notice = `${res.uploaded || picked.length} document(s) ajouté(s) au dossier !`;
      await this.openFolder(this.activeFolder, 1);
    } catch (e: any) {
      this.error = e?.message || 'Erreur lors de l’envoi des documents.';
    } finally {
      this.uploadingFiles = false;
      this.sync();
    }
  }

  async downloadFile(file: any) {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const blob = await this.vm.api(`documents/files/${file.id}/download`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.filename || 'document';
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error = e?.message || 'Téléchargement impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteFile(file: any) {
    if (!confirm(`Supprimer le document « ${file.filename} » ?`)) return;
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      await this.vm.api(`documents/files/${file.id}`, 'DELETE');
      this.files = this.files.filter((f) => f.id !== file.id);
      this.filesTotal = Math.max(0, this.filesTotal - 1);
      this.notice = `Document « ${file.filename} » supprimé.`;
      this.sync();
    } catch (e: any) {
      this.error = e?.message || 'Suppression du document impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- Gestion des accès par dossier --- */
  async openAccessModal(folder: any) {
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const data = await this.vm.api(`documents/folders/${folder.id}/access`);
      const grantMap = new Map<string, 'view' | 'edit'>();
      for (const g of data.grants || []) {
        grantMap.set(g.user_id, g.permission === 'edit' ? 'edit' : 'view');
      }
      this.accessModalFolder = { id: data.folder_id, name: data.folder_name };
      this.accessScopeDraft = data.access_scope === 'restricted' ? 'restricted' : 'all';
      this.accessMembers = (data.members || []).map((m: any) => ({
        id: m.id,
        name: m.name,
        email: m.email,
        role: m.role,
        enabled: grantMap.has(m.id),
        permission: grantMap.get(m.id) || 'view',
      }));
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les accès de ce dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  closeAccessModal() {
    this.accessModalFolder = null;
    this.sync();
  }

  async saveAccess() {
    if (!this.accessModalFolder) return;
    this.savingAccess = true;
    this.error = '';
    this.sync();
    try {
      const grants = this.accessMembers
        .filter((m) => m.enabled && m.role !== 'admin' && m.role !== 'manager')
        .map((m) => ({ user_id: m.id, permission: m.permission }));
      await this.vm.api(`documents/folders/${this.accessModalFolder.id}/access`, 'PUT', {
        access_scope: this.accessScopeDraft,
        grants,
      });
      this.notice = `Accès du dossier « ${this.accessModalFolder.name} » mis à jour !`;
      if (this.activeFolder?.id === this.accessModalFolder.id) {
        this.activeFolder = { ...this.activeFolder, access_scope: this.accessScopeDraft };
      }
      this.accessModalFolder = null;
      await this.loadFolders(this.foldersPage);
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer les droits d’accès.';
    } finally {
      this.savingAccess = false;
      this.sync();
    }
  }
}
