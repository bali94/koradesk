import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';

type SubfolderDraft = {
  name: string;
  folder_kind: string;
  description: string;
  selected: boolean;
  custom?: boolean;
};

const ACCOUNTING_DEFAULT_SUBFOLDERS: Array<{ name: string; folder_kind: string; description: string }> = [
  {
    name: 'FNE',
    folder_kind: 'fne',
    description: 'Factures normalisées électroniques (DGI), exports Sage & CSV',
  },
  {
    name: 'Relevés Bancaires',
    folder_kind: 'bank',
    description: 'Relevés bancaires, rapprochements et écritures banque',
  },
  {
    name: 'Lettres de mission',
    folder_kind: 'mission_letters',
    description: 'Lettres de mission Word / PDF et avenants signés',
  },
  {
    name: 'Analyses',
    folder_kind: 'analyses',
    description: 'Rapports d’analyses financières, synthèses TVA DGI et balances SYSCOHADA',
  },
  {
    name: 'Historique des modifications',
    folder_kind: 'history',
    description: 'Journal automatique de toutes les actions et modifications sur ce client',
  },
];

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

  /* --- Liste des dossiers (racine) --- */
  folders: any[] = [];
  foldersTotal = 0;
  foldersPage = 1;
  readonly foldersPageSize = 20;
  folderSearch = '';
  private searchTimer: any = null;

  /* --- Création / Édition de dossier (ou Dossier Client pour cabinet comptable) --- */
  showFolderForm = false;
  editingFolderId: string | null = null;
  draftName = '';
  draftClientName = '';
  draftDescription = '';
  draftAccessScope: 'all' | 'restricted' = 'all';

  /* --- Sous-dossiers automatiques à la création d'un client (cabinet comptable) --- */
  draftSubfolders: SubfolderDraft[] = [];
  customSubfolderInput = '';
  readonly quickSubfolderSuggestions = [
    'Déclarations TVA',
    'Bilans & États financiers',
    'Paie & CNPS',
    'Juridique / RCCM',
  ];

  /* --- Dossier ouvert (sous-dossiers + fichiers + historique client) --- */
  activeFolder: any = null;
  activeSubfolders: any[] = [];
  files: any[] = [];
  filesTotal = 0;
  filesPage = 1;
  readonly filesPageSize = 25;
  fileSearch = '';
  private fileSearchTimer: any = null;
  uploadingFiles = false;
  uploadDragOver = false;
  uploadNotes = '';

  /* --- Ajout rapide d'un sous-dossier dans un dossier client ouvert --- */
  showSubfolderForm = false;
  newSubfolderName = '';
  newSubfolderDesc = '';

  /* --- Historique des modifications du client (dans le sous-dossier Historique) --- */
  historyItems: any[] = [];
  historyTotal = 0;
  historyPage = 1;
  readonly historyPageSize = 25;
  historyLoading = false;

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
    this.resetDraftSubfolders();
    void this.loadFolders(1);
  }

  private resetDraftSubfolders() {
    this.draftSubfolders = ACCOUNTING_DEFAULT_SUBFOLDERS.map((s) => ({
      ...s,
      selected: true,
      custom: false,
    }));
    this.customSubfolderInput = '';
  }

  get foldersPageCount(): number {
    return Math.max(1, Math.ceil(this.foldersTotal / this.foldersPageSize));
  }

  get filesPageCount(): number {
    return Math.max(1, Math.ceil(this.filesTotal / this.filesPageSize));
  }

  get historyPageCount(): number {
    return Math.max(1, Math.ceil(this.historyTotal / this.historyPageSize));
  }

  get canEditActiveFolder(): boolean {
    const p = this.activeFolder?.my_permission;
    return p === 'edit' || p === 'manage';
  }

  get canManageActiveFolder(): boolean {
    return this.activeFolder?.my_permission === 'manage';
  }

  get isClientRootFolder(): boolean {
    return (
      !!this.activeFolder &&
      !this.activeFolder.parent_id &&
      (this.activeFolder.folder_kind === 'client' || this.activeSubfolders.length > 0)
    );
  }

  get isHistorySubfolder(): boolean {
    return this.activeFolder?.folder_kind === 'history';
  }

  get selectedSubfoldersCount(): number {
    return this.draftSubfolders.filter((s) => s.selected).length;
  }

  folderIcon(kind?: string): string {
    switch (kind) {
      case 'client':
        return '🏢';
      case 'fne':
        return '📄';
      case 'bank':
        return '🏦';
      case 'mission_letters':
        return '📑';
      case 'analyses':
        return '📊';
      case 'history':
        return '🕒';
      default:
        return '📁';
    }
  }

  formatSize(bytes: number | string | null | undefined): string {
    const b = Number(bytes) || 0;
    if (b < 1024) return `${b} o`;
    if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} Ko`;
    return `${(b / (1024 * 1024)).toFixed(2)} Mo`;
  }

  fileIcon(filename: string, source?: string): string {
    if (source === 'fne_sage' || source === 'bank_sage') return '⚙️';
    if (source === 'fne_report' || source === 'bank_report') return '📊';
    if (source === 'letter_pdf' || source === 'letter_docx') return '📑';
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
      case 'fne_report':
        return 'FNE · Analyse PDF';
      case 'bank_sage':
        return 'Banque · Sage';
      case 'bank_csv':
        return 'Banque · CSV';
      case 'bank_report':
        return 'Banque · Audit PDF';
      case 'letter_pdf':
        return 'Lettre · PDF';
      case 'letter_docx':
        return 'Lettre · Word';
      default:
        return 'Importé';
    }
  }

  moduleBadge(mod: string): string {
    switch (mod) {
      case 'cabinet':
        return '🏛️ Cabinet';
      case 'security':
        return '🔐 Accès';
      case 'documents':
        return '🗂️ Dossiers';
      default:
        return '⚙️ Système';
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
    this.resetDraftSubfolders();
    this.showFolderForm = !this.showFolderForm;
    this.error = '';
    this.sync();
  }

  toggleDraftSubfolder(item: SubfolderDraft) {
    item.selected = !item.selected;
    this.sync();
  }

  addCustomSubfolder(presetName?: string) {
    const raw = (presetName ?? this.customSubfolderInput).trim();
    if (!raw) return;
    const exists = this.draftSubfolders.find(
      (s) => s.name.toLowerCase() === raw.toLowerCase(),
    );
    if (exists) {
      exists.selected = true;
    } else {
      this.draftSubfolders = [
        ...this.draftSubfolders,
        { name: raw.slice(0, 100), folder_kind: 'custom', description: '', selected: true, custom: true },
      ];
    }
    if (!presetName) this.customSubfolderInput = '';
    this.sync();
  }

  removeCustomSubfolder(index: number) {
    this.draftSubfolders = this.draftSubfolders.filter((_, i) => i !== index);
    this.sync();
  }

  hasSuggestionAdded(name: string): boolean {
    return this.draftSubfolders.some(
      (s) => s.name.toLowerCase() === name.toLowerCase() && s.selected,
    );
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
      this.error = this.vm.isAccountingOrg
        ? 'Veuillez saisir le nom du client.'
        : 'Veuillez saisir un nom de dossier.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.notice = '';
    this.sync();

    const isAccountingNewClient = !this.editingFolderId && this.vm.isAccountingOrg;
    const selectedSubs = isAccountingNewClient
      ? this.draftSubfolders
          .filter((s) => s.selected)
          .map((s) => ({
            name: s.name,
            folder_kind: s.folder_kind,
            description: s.description,
          }))
      : [];

    const payload: any = {
      name: this.draftName.trim(),
      client_name: isAccountingNewClient
        ? this.draftName.trim()
        : this.draftClientName.trim(),
      description: this.draftDescription.trim(),
      access_scope: this.draftAccessScope,
    };

    if (isAccountingNewClient) {
      payload.folder_kind = 'client';
      payload.subfolders = selectedSubs;
    }

    try {
      if (this.editingFolderId) {
        const editedId = this.editingFolderId;
        await this.vm.api(`documents/folders/${editedId}`, 'PATCH', payload);
        this.notice = `Dossier « ${payload.name} » mis à jour.`;
        if (this.activeFolder?.id === editedId) {
          this.activeFolder = { ...this.activeFolder, ...payload };
        }
        this.showFolderForm = false;
        this.editingFolderId = null;
        await this.loadFolders(this.foldersPage);
      } else {
        const created = await this.vm.api('documents/folders', 'POST', payload);
        this.showFolderForm = false;
        this.editingFolderId = null;
        if (isAccountingNewClient && created?.id) {
          await this.openFolder(created, 1);
          this.notice = `Dossier client « ${created.name} » créé avec ${created.subfolder_count || selectedSubs.length} sous-dossier(s) !`;
        } else {
          this.notice = `Dossier « ${created.name} » créé !`;
          await this.loadFolders(1);
        }
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer le dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async createSubfolderInActive(event: Event) {
    event.preventDefault();
    if (!this.activeFolder || !this.newSubfolderName.trim()) return;
    this.busy = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const created = await this.vm.api('documents/folders', 'POST', {
        parent_id: this.activeFolder.id,
        name: this.newSubfolderName.trim(),
        description: this.newSubfolderDesc.trim(),
        folder_kind: 'custom',
      });
      this.newSubfolderName = '';
      this.newSubfolderDesc = '';
      this.showSubfolderForm = false;
      await this.openFolder(this.activeFolder, this.filesPage);
      this.notice = `Sous-dossier « ${created.name} » ajouté !`;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de créer ce sous-dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteFolder(folder: any) {
    const label = folder.parent_id ? 'le sous-dossier' : 'le dossier';
    const extra =
      !folder.parent_id && folder.subfolder_count
        ? ` ses ${folder.subfolder_count} sous-dossier(s) et`
        : '';
    if (
      !confirm(
        `Supprimer ${label} « ${folder.name} »,${extra} ses ${folder.file_count || 0} document(s) ?`,
      )
    ) {
      return;
    }
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      await this.vm.api(`documents/folders/${folder.id}`, 'DELETE');
      if (folder.parent_id && this.activeFolder?.id === folder.parent_id) {
        this.activeSubfolders = this.activeSubfolders.filter((s) => s.id !== folder.id);
        this.notice = `Sous-dossier « ${folder.name} » supprimé.`;
        this.sync();
      } else {
        this.folders = this.folders.filter((f) => f.id !== folder.id);
        this.foldersTotal = Math.max(0, this.foldersTotal - 1);
        if (this.activeFolder?.id === folder.id) {
          this.activeFolder = null;
          this.activeSubfolders = [];
          this.files = [];
        }
        this.notice = `Dossier « ${folder.name} » supprimé.`;
        this.sync();
        await this.loadFolders(this.foldersPage);
      }
    } catch (e: any) {
      this.error = e?.message || 'Suppression du dossier impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- Ouverture d'un dossier / sous-dossier --- */
  async openFolder(folder: any, page = 1) {
    this.busy = true;
    this.error = '';
    this.notice = '';
    this.showSubfolderForm = false;
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.filesPageSize),
      });
      if (this.fileSearch.trim()) qs.set('q', this.fileSearch.trim());
      const data = await this.vm.api(`documents/folders/${folder.id}/files?${qs.toString()}`);
      this.activeFolder = data.folder;
      this.activeSubfolders = Array.isArray(data.subfolders) ? data.subfolders : [];
      this.files = data.items || [];
      this.filesTotal = data.total ?? this.files.length;
      this.filesPage = data.page ?? page;
      this.historyItems = [];
      this.historyTotal = 0;

      if (this.activeFolder?.folder_kind === 'history') {
        void this.loadFolderHistory(1);
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’ouvrir ce dossier.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async openParentFolder() {
    if (!this.activeFolder?.parent_id) {
      this.closeFolder();
      return;
    }
    this.fileSearch = '';
    await this.openFolder({ id: this.activeFolder.parent_id }, 1);
  }

  closeFolder() {
    this.activeFolder = null;
    this.activeSubfolders = [];
    this.files = [];
    this.historyItems = [];
    this.historyTotal = 0;
    this.fileSearch = '';
    this.uploadNotes = '';
    this.showSubfolderForm = false;
    void this.loadFolders(this.foldersPage);
  }

  async loadFolderHistory(page = 1) {
    if (!this.activeFolder) return;
    this.historyLoading = true;
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.historyPageSize),
      });
      const data = await this.vm.api(
        `documents/folders/${this.activeFolder.id}/history?${qs.toString()}`,
      );
      this.historyItems = data.items || [];
      this.historyTotal = data.total ?? this.historyItems.length;
      this.historyPage = data.page ?? page;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger l’historique du client.';
    } finally {
      this.historyLoading = false;
      this.sync();
    }
  }

  async downloadFolderHistoryCsv() {
    if (!this.activeFolder) return;
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      const blob = await this.vm.api(`documents/folders/${this.activeFolder.id}/history/export`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safeName = String(
        this.activeFolder.client_name || this.activeFolder.parent_name || 'client',
      ).replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.download = `Historique_${safeName}_${new Date().toISOString().slice(0, 10)}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error = e?.message || 'Export CSV de l’historique impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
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
      this.notice = `Accès du dossier « ${this.accessModalFolder.name} » (et ses sous-dossiers) mis à jour !`;
      if (this.activeFolder?.id === this.accessModalFolder.id) {
        this.activeFolder = { ...this.activeFolder, access_scope: this.accessScopeDraft };
      }
      this.accessModalFolder = null;
      if (this.activeFolder) {
        await this.openFolder(this.activeFolder, this.filesPage);
      } else {
        await this.loadFolders(this.foldersPage);
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer les droits d’accès.';
    } finally {
      this.savingAccess = false;
      this.sync();
    }
  }
}
