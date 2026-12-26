import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { DomSanitizer, SafeResourceUrl } from '@angular/platform-browser';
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
    description: 'Relevés bancaires, analyses et écritures banque',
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
  host: { '(document:keydown.escape)': 'onEscapeKey()' },
})
export class DocumentsComponent implements OnInit, OnDestroy {
  readonly vm = inject(WorkspaceState);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly sanitizer = inject(DomSanitizer);

  busy = false;
  error = '';
  notice = '';

  /* --- Mode racine : Dossiers vs Recherche globale multi-dossiers --- */
  rootViewMode: 'folders' | 'search' = 'folders';
  globalSearchQuery = '';
  globalSearchPeriod = '';
  globalSearchReview = '';
  globalSearchItems: any[] = [];
  globalSearchTotal = 0;
  globalSearchPage = 1;
  readonly globalSearchPageSize = 25;
  globalSearchLoading = false;
  globalAvailablePeriods: string[] = [];
  private globalSearchTimer: any = null;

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
  existingClientProfiles: any[] = [];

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
  filePeriodFilter = '';
  fileReviewFilter = '';
  availablePeriods: string[] = [];
  private fileSearchTimer: any = null;
  uploadingFiles = false;
  uploadDragOver = false;
  uploadNotes = '';
  uploadPeriod = new Date().toISOString().slice(0, 7);
  uploadChunkIndex = 0;
  uploadChunksTotal = 0;
  uploadProcessed = 0;
  uploadTotal = 0;
  lastWarnings: Array<{ filename: string; reason: string }> = [];
  exportingZip = false;
  processingCabinetDocId: string | null = null;
  processingFolderFne = false;

  /* --- Sélection multiple pour suppression groupée --- */
  selectedFolderIds = new Set<string>();
  selectedSubfolderIds = new Set<string>();
  selectedFileIds = new Set<string>();
  selectedGlobalFileIds = new Set<string>();
  bulkDeleting = false;

  /* --- Menu déroulant d'actions (instantané avec backdrop) --- */
  openActionMenuKey: string | null = null;
  actionMenuPos: { top: number | null; bottom: number | null; right: number } = {
    top: 0,
    bottom: null,
    right: 0,
  };

  /* --- Aperçu intégré PDF / Image --- */
  previewFileItem: any = null;
  previewBlobUrl = '';
  previewSafeUrl: SafeResourceUrl | null = null;
  previewKind: 'pdf' | 'image' | 'text' | 'unsupported' = 'unsupported';
  previewTextContent = '';
  previewLoading = false;

  /* --- Modale Liens de dépôt client sécurisés --- */
  depositModalFolder: any = null;
  depositLinks: any[] = [];
  depositLinksLoading = false;
  creatingDepositLink = false;
  depositTitle = '';
  depositInstructions = '';
  depositPin = '';
  depositPeriod = new Date().toISOString().slice(0, 7);
  depositExpiresDays = 30;
  copiedLinkId: string | null = null;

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
    if (this.vm.pendingOpenFolderId) {
      const targetId = this.vm.pendingOpenFolderId;
      this.vm.pendingOpenFolderId = null;
      void this.openFolder({ id: targetId }, 1);
    } else {
      void this.loadFolders(1);
    }
  }

  ngOnDestroy() {
    this.revokePreviewUrl();
  }

  onEscapeKey() {
    if (this.openActionMenuKey) this.closeActionMenu();
    else if (this.previewFileItem) this.closePreviewModal();
    else if (this.depositModalFolder) this.closeDepositModal();
    else if (this.accessModalFolder) this.closeAccessModal();
  }

  toggleActionMenu(key: string, event: MouseEvent, estimatedHeight = 220) {
    event.preventDefault();
    event.stopPropagation();
    if (this.openActionMenuKey === key) {
      this.openActionMenuKey = null;
      this.sync();
      return;
    }
    const target = event.currentTarget as HTMLElement | null;
    const btn =
      target ?? ((event.target as HTMLElement | null)?.closest('button') as HTMLElement | null);
    if (btn) {
      const rect = btn.getBoundingClientRect();
      const vw = window.innerWidth || 1280;
      const vh = window.innerHeight || 800;
      const spaceBelow = vh - rect.bottom;
      const openUp = spaceBelow < estimatedHeight && rect.top > spaceBelow;
      this.actionMenuPos = {
        top: openUp ? null : Math.min(vh - 60, rect.bottom + 6),
        bottom: openUp ? Math.max(8, vh - rect.top + 6) : null,
        right: Math.max(8, vw - rect.right),
      };
    }
    this.openActionMenuKey = key;
    this.sync();
  }

  closeActionMenu(event?: Event) {
    if (event) event.stopPropagation();
    if (this.openActionMenuKey !== null) {
      this.openActionMenuKey = null;
      this.sync();
    }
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
      case 'client_portal':
        return '🌐 Portail client';
      default:
        return 'Importé';
    }
  }

  canPreviewFile(file: any): boolean {
    const mime = String(file?.mime_type || '').toLowerCase();
    const name = String(file?.filename || '').toLowerCase();
    return (
      mime === 'application/pdf' ||
      mime.startsWith('image/') ||
      mime === 'text/plain' ||
      /\.(pdf|png|jpe?g|webp|txt)$/i.test(name)
    );
  }

  canSendToFne(file: any): boolean {
    if (!this.vm.isAccountingOrg) return false;
    const name = String(file?.filename || '').toLowerCase();
    return /\.(pdf|zip|xlsx|xls|csv|json|xml|txt)$/i.test(name);
  }

  canSendToBank(file: any): boolean {
    if (!this.vm.isAccountingOrg) return false;
    const name = String(file?.filename || '').toLowerCase();
    return /\.(pdf|csv)$/i.test(name);
  }

  get globalSearchPageCount(): number {
    return Math.max(1, Math.ceil(this.globalSearchTotal / this.globalSearchPageSize));
  }

  switchRootView(mode: 'folders' | 'search') {
    this.rootViewMode = mode;
    this.closeActionMenu();
    if (mode === 'search' && !this.globalSearchItems.length) {
      void this.runGlobalSearch(1);
    }
    this.sync();
  }

  onGlobalSearchInput(value: string) {
    this.globalSearchQuery = value;
    if (this.globalSearchTimer) clearTimeout(this.globalSearchTimer);
    this.globalSearchTimer = setTimeout(() => void this.runGlobalSearch(1), 220);
  }

  async runGlobalSearch(page = 1) {
    this.globalSearchLoading = true;
    this.error = '';
    this.sync();
    try {
      const qs = new URLSearchParams({
        page: String(page),
        pageSize: String(this.globalSearchPageSize),
      });
      if (this.globalSearchQuery.trim()) qs.set('q', this.globalSearchQuery.trim());
      if (this.globalSearchPeriod) qs.set('period', this.globalSearchPeriod);
      if (this.globalSearchReview) qs.set('reviewStatus', this.globalSearchReview);
      const data = await this.vm.api(`documents/search?${qs.toString()}`);
      this.globalSearchItems = data.items || [];
      this.globalSearchTotal = data.total ?? this.globalSearchItems.length;
      this.globalSearchPage = data.page ?? page;
      this.selectedGlobalFileIds.clear();
      this.globalAvailablePeriods = Array.isArray(data.available_periods)
        ? data.available_periods
        : [];
    } catch (e: any) {
      this.error = e?.message || 'Recherche globale impossible.';
    } finally {
      this.globalSearchLoading = false;
      this.sync();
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

  toggleSelection(set: Set<string>, itemId: string, event?: Event) {
    event?.stopPropagation();
    if (set.has(itemId)) set.delete(itemId);
    else set.add(itemId);
    this.sync();
  }

  toggleAllSelection(set: Set<string>, items: any[], checked: boolean) {
    if (checked) {
      for (const it of items) {
        if (it?.id) set.add(it.id);
      }
    } else {
      for (const it of items) {
        if (it?.id) set.delete(it.id);
      }
    }
    this.sync();
  }

  areAllSelected(set: Set<string>, items: any[]): boolean {
    if (!items.length) return false;
    return items.every((it) => it?.id && set.has(it.id));
  }

  get editableGlobalSearchItems(): any[] {
    return this.globalSearchItems.filter((it) => it.folder_permission !== 'view');
  }

  async bulkDeleteSelectedFolders(source: 'root' | 'sub') {
    const targetSet = source === 'root' ? this.selectedFolderIds : this.selectedSubfolderIds;
    const ids = Array.from(targetSet);
    if (!ids.length) return;
    const label = source === 'root' ? 'dossier(s)' : 'sous-dossier(s)';
    if (
      !confirm(
        `Supprimer définitivement les ${ids.length} ${label} sélectionné(s) ainsi que tout leur contenu ?`,
      )
    ) {
      return;
    }
    this.bulkDeleting = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const res = await this.vm.api('documents/folders/bulk-delete', 'POST', { ids });
      targetSet.clear();
      this.notice = `${res.deleted || ids.length} ${label} supprimé(s).`;
      if (source === 'root') {
        await this.loadFolders(this.foldersPage);
      } else if (this.activeFolder) {
        await this.openFolder(this.activeFolder, this.filesPage);
      }
    } catch (e: any) {
      this.error = e?.message || 'Suppression groupée des dossiers impossible.';
    } finally {
      this.bulkDeleting = false;
      this.sync();
    }
  }

  async bulkDeleteSelectedFiles(source: 'folder' | 'global') {
    const targetSet = source === 'folder' ? this.selectedFileIds : this.selectedGlobalFileIds;
    const ids = Array.from(targetSet);
    if (!ids.length) return;
    if (!confirm(`Supprimer définitivement les ${ids.length} document(s) sélectionné(s) ?`)) {
      return;
    }
    this.bulkDeleting = true;
    this.error = '';
    this.notice = '';
    this.lastWarnings = [];
    this.sync();
    try {
      const res = await this.vm.api('documents/files/bulk-delete', 'POST', { ids });
      targetSet.clear();
      if (Array.isArray(res?.skipped) && res.skipped.length) {
        this.lastWarnings = res.skipped;
      }
      this.notice = `${res.deleted || ids.length} document(s) supprimé(s).`;
      if (source === 'folder' && this.activeFolder) {
        await this.openFolder(this.activeFolder, this.filesPage);
      } else {
        await this.runGlobalSearch(this.globalSearchPage);
      }
    } catch (e: any) {
      this.error = e?.message || 'Suppression groupée des documents impossible.';
    } finally {
      this.bulkDeleting = false;
      this.sync();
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
      this.selectedFolderIds.clear();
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
    if (this.showFolderForm && this.vm.isAccountingOrg) {
      void this.loadExistingClientProfiles();
    }
    this.sync();
  }

  async loadExistingClientProfiles() {
    try {
      const data = await this.vm.api('accounting/clients');
      this.existingClientProfiles = Array.isArray(data?.items) ? data.items : [];
      this.sync();
    } catch {
      this.existingClientProfiles = [];
    }
  }

  pickExistingClientProfile(profileId: string) {
    const prof = this.existingClientProfiles.find((p) => p.id === profileId);
    if (!prof) return;
    this.draftName = prof.client_name || '';
    this.draftClientName = prof.client_name || '';
    this.draftDescription = [prof.activity_sector, prof.client_ncc ? `NCC : ${prof.client_ncc}` : '']
      .filter(Boolean)
      .join(' · ');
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
      if (this.filePeriodFilter) qs.set('period', this.filePeriodFilter);
      if (this.fileReviewFilter) qs.set('reviewStatus', this.fileReviewFilter);
      const data = await this.vm.api(`documents/folders/${folder.id}/files?${qs.toString()}`);
      this.activeFolder = data.folder;
      this.activeSubfolders = Array.isArray(data.subfolders) ? data.subfolders : [];
      this.availablePeriods = Array.isArray(data.available_periods) ? data.available_periods : [];
      this.files = data.items || [];
      this.selectedFileIds.clear();
      this.selectedSubfolderIds.clear();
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
    this.filePeriodFilter = '';
    this.fileReviewFilter = '';
    await this.openFolder({ id: this.activeFolder.parent_id }, 1);
  }

  closeFolder() {
    this.activeFolder = null;
    this.activeSubfolders = [];
    this.availablePeriods = [];
    this.files = [];
    this.historyItems = [];
    this.historyTotal = 0;
    this.fileSearch = '';
    this.filePeriodFilter = '';
    this.fileReviewFilter = '';
    this.uploadNotes = '';
    this.showSubfolderForm = false;
    this.closeActionMenu();
    if (this.rootViewMode === 'search') {
      void this.runGlobalSearch(this.globalSearchPage);
    } else {
      void this.loadFolders(this.foldersPage);
    }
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

  get uploadProgressPercent(): number {
    if (!this.uploadTotal) return 0;
    return Math.min(100, Math.round((this.uploadProcessed / this.uploadTotal) * 100));
  }

  get canBatchProcessActiveFolderFne(): boolean {
    if (!this.vm.isAccountingOrg || !this.activeFolder || this.isHistorySubfolder) return false;
    return this.activeFolder.folder_kind === 'fne' || this.filesTotal > 0;
  }

  async uploadFiles(picked: File[]) {
    if (!this.activeFolder || !this.canEditActiveFolder) return;
    const MAX_SINGLE = 100 * 1024 * 1024;
    const MAX_CHUNK_BYTES = 45 * 1024 * 1024;
    const MAX_CHUNK_FILES = 20;
    const BLOCKED_EXT = /\.(html?|xhtml|svg|js|mjs|cjs|ts|php|exe|bat|cmd|sh|ps1|dll|msi)$/i;

    const valid: File[] = [];
    const warnings: Array<{ filename: string; reason: string }> = [];
    for (const f of picked) {
      if (f.size === 0) {
        warnings.push({ filename: f.name, reason: 'Fichier vide (0 octet).' });
      } else if (BLOCKED_EXT.test(f.name)) {
        warnings.push({ filename: f.name, reason: 'Extension bloquée pour sécurité.' });
      } else if (f.size > MAX_SINGLE) {
        warnings.push({
          filename: f.name,
          reason: `Trop volumineux (${this.formatSize(f.size)} > limite 100 Mo).`,
        });
      } else {
        valid.push(f);
      }
    }

    if (!valid.length) {
      this.lastWarnings = warnings;
      this.error = 'Aucun fichier valide à envoyer. Consultez les détails ci-dessous.';
      this.sync();
      return;
    }

    const chunks: File[][] = [];
    let cur: File[] = [];
    let curBytes = 0;
    for (const f of valid) {
      if (cur.length >= MAX_CHUNK_FILES || (cur.length > 0 && curBytes + f.size > MAX_CHUNK_BYTES)) {
        chunks.push(cur);
        cur = [];
        curBytes = 0;
      }
      cur.push(f);
      curBytes += f.size;
    }
    if (cur.length) chunks.push(cur);

    this.uploadingFiles = true;
    this.error = '';
    this.notice = '';
    this.lastWarnings = warnings;
    this.uploadChunkIndex = 0;
    this.uploadChunksTotal = chunks.length;
    this.uploadProcessed = 0;
    this.uploadTotal = valid.length;
    let uploadedTotal = 0;
    this.sync();

    try {
      for (let i = 0; i < chunks.length; i++) {
        const slice = chunks[i];
        this.uploadChunkIndex = i + 1;
        this.sync();
        const fd = new FormData();
        if (this.uploadNotes.trim()) fd.append('notes', this.uploadNotes.trim());
        if (this.uploadPeriod.trim()) fd.append('period_label', this.uploadPeriod.trim());
        for (const f of slice) {
          fd.append('files', f);
        }
        try {
          const res = await this.vm.api(`documents/folders/${this.activeFolder.id}/files`, 'POST', fd);
          uploadedTotal += Number(res?.uploaded) || 0;
          if (Array.isArray(res?.skipped) && res.skipped.length) {
            this.lastWarnings = [...this.lastWarnings, ...res.skipped];
          }
        } catch (err: any) {
          const msg = err?.message || `Erreur au paquet ${i + 1}/${chunks.length}`;
          for (const f of slice) {
            this.lastWarnings = [...this.lastWarnings, { filename: f.name, reason: msg }];
          }
        }
        this.uploadProcessed += slice.length;
        this.sync();
      }

      this.uploadNotes = '';
      if (uploadedTotal > 0) {
        this.notice =
          this.lastWarnings.length > 0
            ? `${uploadedTotal} document(s) ajouté(s), ${this.lastWarnings.length} fichier(s) ignoré(s) (voir détail ci-dessous).`
            : `${uploadedTotal} document(s) ajouté(s) au dossier !`;
        await this.openFolder(this.activeFolder, 1);
      } else {
        this.error = 'Aucun document n’a pu être envoyé. Consultez les détails ci-dessous.';
      }
    } finally {
      this.uploadingFiles = false;
      this.sync();
    }
  }

  async processFolderInCabinetFne() {
    if (!this.activeFolder || this.processingFolderFne) return;
    const periodLabel = this.filePeriodFilter || '';
    const scopeLabel = periodLabel
      ? `la période ${periodLabel} de « ${this.activeFolder.name} »`
      : `tout le dossier « ${this.activeFolder.name} »`;
    if (
      !confirm(
        `Extraire et consolider tous les fichiers FNE (PDF, ZIP, Excel, CSV) de ${scopeLabel} dans un seul lot FNE (Cabinet) ?`,
      )
    ) {
      return;
    }
    this.processingFolderFne = true;
    this.error = '';
    this.notice = '';
    this.lastWarnings = [];
    this.sync();
    try {
      const res = await this.vm.api(
        `accounting/fne/import-from-folder/${this.activeFolder.id}`,
        'POST',
        {
          period_label: periodLabel || undefined,
          only_pending: this.fileReviewFilter === 'pending',
        },
      );
      if (Array.isArray(res?.skipped_files) && res.skipped_files.length) {
        this.lastWarnings = res.skipped_files;
      }
      const dupTxt = res.duplicates_count ? `, ${res.duplicates_count} doublon(s)` : '';
      const alertTxt = res.alerts_count ? `, ${res.alerts_count} alerte(s)` : '';
      const warnTxt = res.skipped_total ? ` · ⚠️ ${res.skipped_total} fichier(s) ignoré(s) (voir détail ci-dessous)` : '';
      this.notice = `✅ Lot FNE consolidé créé : ${res.invoices_imported} facture(s) extraites depuis ${res.files_processed}/${res.files_scanned} fichier(s)${dupTxt}${alertTxt}${warnTxt}. Ouvrez l’onglet 💼 Cabinet → Factures FNE pour les exporter en Sage 100 i7 ou voir les analyses !`;
      await this.openFolder(this.activeFolder, this.filesPage);
    } catch (e: any) {
      this.error = e?.message || 'Traitement massif FNE impossible.';
    } finally {
      this.processingFolderFne = false;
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
      this.globalSearchItems = this.globalSearchItems.filter((f) => f.id !== file.id);
      this.notice = `Document « ${file.filename} » supprimé.`;
      this.sync();
    } catch (e: any) {
      this.error = e?.message || 'Suppression du document impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- Statut de révision & période d'un document --- */
  async updateFileReview(file: any, reviewStatus: string) {
    const prev = file.review_status;
    file.review_status = reviewStatus;
    this.sync();
    try {
      await this.vm.api(`documents/files/${file.id}`, 'PATCH', { review_status: reviewStatus });
    } catch (e: any) {
      file.review_status = prev;
      this.error = e?.message || 'Impossible de mettre à jour le statut.';
      this.sync();
    }
  }

  async updateFilePeriod(file: any, periodLabel: string) {
    const prev = file.period_label;
    file.period_label = periodLabel;
    this.sync();
    try {
      await this.vm.api(`documents/files/${file.id}`, 'PATCH', { period_label: periodLabel });
      if (periodLabel && !this.availablePeriods.includes(periodLabel)) {
        this.availablePeriods = [periodLabel, ...this.availablePeriods].sort().reverse();
      }
      this.sync();
    } catch (e: any) {
      file.period_label = prev;
      this.error = e?.message || 'Impossible de mettre à jour la période.';
      this.sync();
    }
  }

  /* --- Aperçu intégré PDF / Image / Texte --- */
  private revokePreviewUrl() {
    if (this.previewBlobUrl) {
      URL.revokeObjectURL(this.previewBlobUrl);
      this.previewBlobUrl = '';
    }
    this.previewSafeUrl = null;
  }

  async openPreviewModal(file: any) {
    this.revokePreviewUrl();
    this.previewFileItem = file;
    this.previewLoading = true;
    this.previewTextContent = '';
    this.error = '';
    const mime = String(file?.mime_type || '').toLowerCase();
    const name = String(file?.filename || '').toLowerCase();
    if (mime === 'application/pdf' || name.endsWith('.pdf')) {
      this.previewKind = 'pdf';
    } else if (mime.startsWith('image/') || /\.(png|jpe?g|webp)$/i.test(name)) {
      this.previewKind = 'image';
    } else if (mime === 'text/plain' || name.endsWith('.txt') || name.endsWith('.csv')) {
      this.previewKind = 'text';
    } else {
      this.previewKind = 'unsupported';
    }
    this.sync();
    try {
      const blob: Blob = await this.vm.api(`documents/files/${file.id}/preview`);
      if (this.previewKind === 'text') {
        this.previewTextContent = (await blob.text()).slice(0, 60000);
      } else {
        this.previewBlobUrl = URL.createObjectURL(blob);
        this.previewSafeUrl = this.sanitizer.bypassSecurityTrustResourceUrl(this.previewBlobUrl);
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de prévisualiser ce document.';
      this.previewFileItem = null;
    } finally {
      this.previewLoading = false;
      this.sync();
    }
  }

  closePreviewModal() {
    this.revokePreviewUrl();
    this.previewFileItem = null;
    this.previewTextContent = '';
    this.sync();
  }

  /* --- Export ZIP complet d'un dossier (+ sous-dossiers) --- */
  async downloadFolderZip(folder: any) {
    if (!folder) return;
    this.exportingZip = true;
    this.error = '';
    this.sync();
    try {
      const blob = await this.vm.api(`documents/folders/${folder.id}/zip`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const safe = String(folder.name || 'dossier').replace(/[^a-zA-Z0-9_-]+/g, '_');
      a.download = `Dossier_${safe}_${new Date().toISOString().slice(0, 10)}.zip`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.notice = `Archive ZIP du dossier « ${folder.name} » téléchargée !`;
    } catch (e: any) {
      this.error = e?.message || 'Export ZIP impossible (dossier peut-être vide).';
    } finally {
      this.exportingZip = false;
      this.sync();
    }
  }

  /* --- Pont direct Dossiers -> Cabinet (FNE ou Relevé Bancaire) --- */
  async processFileInCabinet(file: any, kind: 'fne' | 'bank') {
    this.processingCabinetDocId = file.id;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const endpoint =
        kind === 'fne'
          ? `accounting/fne/import-from-document/${file.id}`
          : `accounting/bank/import-from-document/${file.id}`;
      const res = await this.vm.api(endpoint, 'POST', {});
      if (kind === 'fne') {
        const count = res?.invoices?.length ?? res?.imported ?? res?.batch?.invoice_count ?? 1;
        this.notice = `✅ « ${file.filename} » traité en lot FNE (${count} facture(s)). Retrouvez-le dans l’onglet 💼 Cabinet → Factures FNE !`;
      } else {
        const ops = res?.operations_count ?? res?.operations?.length ?? 0;
        this.notice = `✅ « ${file.filename} » analysé en relevé bancaire (${ops} opération(s)). Retrouvez-le dans l’onglet 💼 Cabinet → Relevés Bancaires !`;
      }
      file.review_status = 'validated';
      void this.vm.api(`documents/files/${file.id}`, 'PATCH', { review_status: 'validated' }).catch(() => {});
    } catch (e: any) {
      this.error = e?.message || `Traitement ${kind === 'fne' ? 'FNE' : 'bancaire'} impossible pour ce fichier.`;
    } finally {
      this.processingCabinetDocId = null;
      this.sync();
    }
  }

  /* --- Modale Liens de dépôt client sécurisés --- */
  async openDepositModal(folder: any) {
    this.depositModalFolder = folder;
    this.depositLinks = [];
    this.depositLinksLoading = true;
    this.depositTitle = `Dépôt de pièces — ${folder.parent_name ? `${folder.parent_name} (${folder.name})` : folder.name}`;
    this.depositInstructions = '';
    this.depositPin = '';
    this.depositPeriod = new Date().toISOString().slice(0, 7);
    this.depositExpiresDays = 30;
    this.copiedLinkId = null;
    this.error = '';
    this.sync();
    try {
      const data = await this.vm.api(`documents/folders/${folder.id}/deposit-links`);
      this.depositLinks = data.items || [];
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les liens de dépôt.';
    } finally {
      this.depositLinksLoading = false;
      this.sync();
    }
  }

  closeDepositModal() {
    this.depositModalFolder = null;
    this.depositLinks = [];
    this.sync();
  }

  buildPublicDepositUrl(token: string): string {
    const slug = this.vm.activeOrg?.slug;
    if (slug && typeof window !== 'undefined' && window.location.hostname.endsWith('koradesk.net')) {
      return `https://${slug}.koradesk.net/depot/${token}`;
    }
    return `${window.location.origin}/depot/${token}`;
  }

  async createDepositLink(event: Event) {
    event.preventDefault();
    if (!this.depositModalFolder) return;
    this.creatingDepositLink = true;
    this.error = '';
    this.sync();
    try {
      const created = await this.vm.api(
        `documents/folders/${this.depositModalFolder.id}/deposit-links`,
        'POST',
        {
          title: this.depositTitle.trim(),
          instructions: this.depositInstructions.trim(),
          pin: this.depositPin.trim(),
          default_period: this.depositPeriod.trim(),
          expires_in_days: this.depositExpiresDays,
        },
      );
      this.depositLinks = [created, ...this.depositLinks];
      this.depositPin = '';
      this.depositInstructions = '';
      this.notice = 'Lien de dépôt client créé ! Copiez-le et envoyez-le par WhatsApp ou email.';
    } catch (e: any) {
      this.error = e?.message || 'Création du lien de dépôt impossible.';
    } finally {
      this.creatingDepositLink = false;
      this.sync();
    }
  }

  async copyDepositUrl(link: any) {
    const url = this.buildPublicDepositUrl(link.token);
    try {
      await navigator.clipboard.writeText(url);
      this.copiedLinkId = link.id;
      this.sync();
      setTimeout(() => {
        if (this.copiedLinkId === link.id) {
          this.copiedLinkId = null;
          this.sync();
        }
      }, 2500);
    } catch {
      window.prompt('Copiez ce lien de dépôt :', url);
    }
  }

  async toggleDepositLinkActive(link: any) {
    try {
      const updated = await this.vm.api(`documents/deposit-links/${link.id}`, 'PATCH', {
        is_active: !link.is_active,
      });
      link.is_active = updated.is_active;
      this.sync();
    } catch (e: any) {
      this.error = e?.message || 'Mise à jour du lien impossible.';
      this.sync();
    }
  }

  async deleteDepositLink(link: any) {
    if (!confirm('Révoquer et supprimer définitivement ce lien de dépôt ?')) return;
    try {
      await this.vm.api(`documents/deposit-links/${link.id}`, 'DELETE');
      this.depositLinks = this.depositLinks.filter((l) => l.id !== link.id);
      this.sync();
    } catch (e: any) {
      this.error = e?.message || 'Suppression du lien impossible.';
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
