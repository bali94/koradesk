import { DatePipe } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { WorkspaceState } from '../../workspace/workspace.state';
import { BankChartsComponent } from './bank-charts.component';
import { FneChartsComponent } from './fne-charts.component';
import {
  plainBulletsToRichHtml,
  plainParagraphsToRichHtml,
  RichEditorComponent,
} from './rich-editor.component';

type MissionRow = {
  label: string;
  monthly: number;
  annual: number;
};

const SECTOR_PRESETS: Record<string, { specificities: string; controls: string }> = {
  'Immobilier & Aménagement Foncier': {
    specificities:
      '• Traitement des purges coutumières (dotations) : inscription à l’actif sur la base des conventions signées et enregistrées.\n• Capitalisation des travaux d’aménagement (VRD, voirie, réseaux, terrassement) : neutralisation annuelle de l’exhaustivité des charges engagées.\n• Dation en paiement : suivi juridique et fiscal des transferts de parcelles viabilisées en rémunération des prestations.',
    controls:
      '• Conventions d’aménagement originales signées avec les autorités coutumières et enregistrées.\n• Procès-verbaux de palabres ou arrêtés de lotissement approuvés par le Ministère de la Construction et de l’Urbanisme.\n• Pistes d’audit financières strictes pour le versement des purges (chèques, virements, reçus de caisse dûment signés).',
  },
  'Commerce & Distribution': {
    specificities:
      '• Suivi mensuel des factures normalisées électroniques (FNE DGI) achats et ventes avec ventilation TVA 18 % et opérations exonérées.\n• Contrôle des marges commerciales, valorisation des stocks (CMP / FIFO) et suivi des créances clients / fournisseurs.\n• Gestion des retenues à la source (AIRSI) et déclarations fiscales mensuelles (TVA, ITS, CNPS).',
    controls:
      '• Conservation obligatoire de toutes les factures normalisées FNE comportant le NCC et le QR Code DGI.\n• Justification stricte des mouvements de caisse et remises bancaires avec pièces numérotées.\n• Inventaire physique annuel des stocks certifié par la direction.',
  },
  'BTP & Génie Civil': {
    specificities:
      '• Comptabilisation des chantiers à l’avancement selon le SYSCOHADA révisé (factures à établir, retenues de garantie, avances de démarrage).\n• Suivi analytique par chantier : matériaux, sous-traitance, main-d’œuvre et amortissement des engins.\n• Vigilance fiscale sur les retenues BNC / sous-traitants et les attestations de régularité fiscale.',
    controls:
      '• Décomptes de travaux validés par les maîtres d’ouvrage et contrats de sous-traitance enregistrés.\n• Justificatifs des cautions bancaires et retenues de garantie.\n• Pointage mensuel des équipes de chantier et feuilles de présence signées.',
  },
  'Services & Conseil': {
    specificities:
      '• Suivi de la facturation d’honoraires normalisés (FNE) et cut-off de fin d’exercice (produits constatés d’avance / factures à établir).\n• Maîtrise des charges sociales (ITS, CNPS, FDFP) et déclarations fiscales périodiques.\n• Optimisation du suivi des frais généraux et des immobilisations informatiques.',
    controls:
      '• Contrats clients et bons de commande validés pour chaque prestation facturée.\n• Justificatifs conformes FNE pour toute charge déductible.\n• Rapprochement bancaire mensuel systématique avant le 10 du mois suivant.',
  },
};

@Component({
  selector: 'kora-accounting-page',
  standalone: true,
  imports: [DatePipe, RichEditorComponent, FneChartsComponent, BankChartsComponent],
  templateUrl: './accounting.component.html',
  host: { '(document:keydown.escape)': 'closeActionMenu()' },
})
export class AccountingComponent implements OnInit {
  readonly vm = inject(WorkspaceState);
  private readonly cdr = inject(ChangeDetectorRef);

  activeTab: 'letters' | 'fne' | 'bank' = 'letters';
  busy = false;
  error = '';
  notice = '';
  /* --- Paramètres d'export Sage 100 i7 v8.01 (sauvegardés localement) --- */
  showSageConfig = false;
  sageExportOpts = {
    journalPurchase: 'ACH',
    journalSale: 'VTE',
    journalBank: 'BQE',
    accountLength: 7,
    supplierAccount: '4011000',
    clientAccount: '4111000',
    tvaDeductibleAccount: '4452000',
    tvaCollectedAccount: '4431000',
    includeTiers: true,
  };

  private loadSageExportOpts() {
    try {
      const raw = localStorage.getItem('koradesk_sage_export_opts');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          this.sageExportOpts = { ...this.sageExportOpts, ...parsed };
        }
      }
    } catch {
      // Ignore storage errors
    }
  }

  saveSageExportOpts() {
    try {
      localStorage.setItem('koradesk_sage_export_opts', JSON.stringify(this.sageExportOpts));
    } catch {
      // Ignore storage errors
    }
    this.sync();
  }

  private buildSageQueryParams(): string {
    const p = new URLSearchParams();
    p.set('journalPurchase', this.sageExportOpts.journalPurchase || 'ACH');
    p.set('journalSale', this.sageExportOpts.journalSale || 'VTE');
    p.set('journalBank', this.sageExportOpts.journalBank || 'BQE');
    p.set('accountLength', String(this.sageExportOpts.accountLength || 7));
    p.set('supplierAccount', this.sageExportOpts.supplierAccount || '4011000');
    p.set('clientAccount', this.sageExportOpts.clientAccount || '4111000');
    p.set('tvaDeductibleAccount', this.sageExportOpts.tvaDeductibleAccount || '4452000');
    p.set('tvaCollectedAccount', this.sageExportOpts.tvaCollectedAccount || '4431000');
    p.set('includeTiers', this.sageExportOpts.includeTiers ? '1' : '0');
    return p.toString();
  }

  /* --- Sélection multiple pour suppression groupée (Cabinet) --- */
  selectedClientProfileIds = new Set<string>();
  selectedLetterIds = new Set<string>();
  selectedFneBatchIds = new Set<string>();
  selectedFneInvoiceIds = new Set<string>();
  selectedBankStatementIds = new Set<string>();
  bulkDeleting = false;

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

  async bulkDelete(
    kind: 'clients' | 'letters' | 'fneBatches' | 'fneInvoices' | 'bankStatements',
  ) {
    const config: Record<
      typeof kind,
      { set: Set<string>; endpoint: string; label: string }
    > = {
      clients: {
        set: this.selectedClientProfileIds,
        endpoint: 'accounting/clients/bulk-delete',
        label: 'profil(s) client(s)',
      },
      letters: {
        set: this.selectedLetterIds,
        endpoint: 'accounting/mission-letters/bulk-delete',
        label: 'lettre(s) de mission',
      },
      fneBatches: {
        set: this.selectedFneBatchIds,
        endpoint: 'accounting/fne/batches/bulk-delete',
        label: 'lot(s) FNE',
      },
      fneInvoices: {
        set: this.selectedFneInvoiceIds,
        endpoint: 'accounting/fne/invoices/bulk-delete',
        label: 'facture(s) FNE',
      },
      bankStatements: {
        set: this.selectedBankStatementIds,
        endpoint: 'accounting/bank/statements/bulk-delete',
        label: 'relevé(s) bancaire(s)',
      },
    };
    const cfg = config[kind];
    const ids = Array.from(cfg.set);
    if (!ids.length) return;
    if (!confirm(`Supprimer définitivement les ${ids.length} ${cfg.label} sélectionné(s) ?`)) {
      return;
    }
    this.bulkDeleting = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const res = await this.vm.api(cfg.endpoint, 'POST', { ids });
      cfg.set.clear();
      const deletedCount = res?.deleted ?? ids.length;
      this.notice = `${deletedCount} ${cfg.label} supprimé(s).`;
      if (kind === 'clients') {
        await this.loadClientProfiles();
      } else if (kind === 'letters') {
        await this.loadLetters(this.lettersPage);
      } else if (kind === 'fneBatches') {
        if (this.selectedFneBatch && ids.includes(this.selectedFneBatch.id)) {
          this.selectedFneBatch = null;
          this.fneInvoices = [];
        }
        await this.loadFneBatches(this.fneBatchesPage);
      } else if (kind === 'fneInvoices') {
        if (this.selectedFneBatch) {
          await this.openFneBatch(this.selectedFneBatch.id, this.fneInvoicesPage, this.fneBatchView);
          await this.loadFneBatches(this.fneBatchesPage);
        }
      } else if (kind === 'bankStatements') {
        if (this.selectedStatement && ids.includes(this.selectedStatement.id)) {
          this.selectedStatement = null;
          this.bankOps = [];
        }
        await this.loadBankStatements(this.bankPage);
      }
    } catch (e: any) {
      this.error = e?.message || `Suppression groupée impossible (${cfg.label}).`;
    } finally {
      this.bulkDeleting = false;
      this.sync();
    }
  }

  private lettersLoaded = false;
  private fneLoaded = false;
  private bankLoaded = false;

  /* --- Menu déroulant d'actions (positionné au viewport pour ne jamais être coupé) --- */
  openActionMenuKey: string | null = null;
  actionMenuPos: { top: number | null; bottom: number | null; right: number } = {
    top: 0,
    bottom: null,
    right: 0,
  };

  toggleActionMenu(key: string, event: MouseEvent, estimatedHeight = 290) {
    event.preventDefault();
    event.stopPropagation();
    if (this.openActionMenuKey === key) {
      this.openActionMenuKey = null;
      this.sync();
      return;
    }
    const target = event.currentTarget as HTMLElement | null;
    const btn = target ?? ((event.target as HTMLElement | null)?.closest('button') as HTMLElement | null);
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
    if (event) {
      event.stopPropagation();
    }
    if (this.openActionMenuKey !== null) {
      this.openActionMenuKey = null;
      this.sync();
    }
  }

  private sync() {
    try {
      this.cdr.detectChanges();
    } catch {
      // Ignore if view already destroyed
    }
  }

  /* --- 1. Lettres de mission --- */
  letters: any[] = [];
  lettersTotal = 0;
  lettersPage = 1;
  readonly lettersPageSize = 10;
  letterSearch = '';
  letterStatusFilter: '' | 'draft' | 'sent' | 'signed' = '';
  letterCounts = { all: 0, draft: 0, sent: 0, signed: 0 };
  private letterSearchTimer: any = null;
  showLetterForm = false;
  showCabinetSettings = false;
  showGeneralConditions = false;
  savingSettings = false;
  editingLetterId: string | null = null;
  editingLetterRef = '';

  sectorPresetKeys = Object.keys(SECTOR_PRESETS);

  defaultGeneralConditions = '';
  draftReference = '';
  draftCabinetName = '';
  draftCabinetNetwork = 'Membre du réseau Empacta';
  draftBrandColor = '#0369A1';
  draftSignatoryName = '';
  draftSignatoryTitle = 'Associé, Manager technique';
  draftSignatoryRef = '';
  draftLogoMediaId: string | null = null;
  draftLogoUrl = '';
  logoDragOver = false;
  uploadingLogo = false;

  draftClientName = '';
  draftClientSubtitle = '';
  draftClientLogoMediaId: string | null = null;
  draftClientLogoUrl = '';
  uploadingClientLogo = false;
  draftClientImages: Array<{ id: string; url: string }> = [];
  uploadingClientImages = false;
  readonly fontFamilies = [
    'Times New Roman',
    'Arial',
    'Calibri',
    'Georgia',
    'Cambria',
    'Courier New',
  ];
  draftFontFamily = 'Times New Roman';
  draftFontSize = 11;
  draftLetterStyle: 'classic' | 'modern' | 'sober' = 'classic';
  draftAccentColor = '#2E74B5';
  draftLegalForm = 'SARL';
  draftClientNcc = '';
  draftClientRccm = '';
  draftClientAddress = 'Abidjan, Côte d’Ivoire';
  draftDirectorTitle = 'Président Directeur Général';
  draftDirectorName = '';
  draftSector = 'Immobilier & Aménagement Foncier';
  draftActivityDesc = '';
  draftEffectiveDate = new Date().toISOString().slice(0, 10);
  draftSpecificitiesHtml = plainBulletsToRichHtml(
    SECTOR_PRESETS['Immobilier & Aménagement Foncier'].specificities,
  );
  draftControlsHtml = plainBulletsToRichHtml(
    SECTOR_PRESETS['Immobilier & Aménagement Foncier'].controls,
  );
  draftGeneralConditions = '';
  draftMissions: MissionRow[] = [
    {
      label: 'Tenue générale de la comptabilité, rapprochements bancaires et déclarations fiscales & sociales',
      monthly: 300000,
      annual: 3600000,
    },
    { label: 'Élaboration et présentation des états financiers annuels (Bilan SYSCOHADA)', monthly: 0, annual: 1000000 },
    { label: 'Rédaction du procès-verbal d’Assemblée Générale (PV d’AG)', monthly: 0, annual: 250000 },
  ];

  /* --- 2. Factures FNE --- */
  fneBatches: any[] = [];
  fneBatchesTotal = 0;
  fneBatchesPage = 1;
  selectedFneBatch: any = null;
  fneInvoices: any[] = [];
  fneInvoicesTotal = 0;
  fneInvoicesPage = 1;
  fneDossierName = 'DISMA-CI';
  fneDossierNcc = '0601425B';
  selectedFneFiles: File[] = [];
  fneDragOver = false;
  fneImporting = false;
  fneImportTotal = 0;
  fneImportProcessed = 0;
  fneImportChunk = 0;
  fneImportChunksTotal = 0;

  /* --- 3. Relevés Bancaires --- */
  bankStatements: any[] = [];
  bankTotal = 0;
  bankPage = 1;
  selectedStatement: any = null;
  bankOpsPage = 1;
  readonly bankOpsPageSize = 15;
  bankDossierName = 'CODIPAD SARL';
  selectedBankFile: File | null = null;
  bankDragOver = false;
  bankImporting = false;
  reconcileDragOver = false;
  reconciling = false;

  ngOnInit() {
    this.loadSageExportOpts();
    this.draftCabinetName = this.vm.currentOrgName;
    void Promise.all([this.loadLetterDefaults(), this.loadLetters(1), this.loadClientProfiles()]);
  }

  /* --- Profils Clients (logo, photos, infos réutilisables) --- */
  showClientProfiles = false;
  clientProfiles: any[] = [];
  clientProfilesLoading = false;
  clientProfileSearch = '';
  showClientProfileForm = false;
  editingClientProfileId: string | null = null;
  savingClientProfile = false;
  uploadingProfileLogo = false;
  uploadingProfileImage = false;
  selectedLetterClientProfileId = '';

  cpName = '';
  cpSubtitle = '';
  cpLegalForm = 'SARL';
  cpNcc = '';
  cpRccm = '';
  cpAddress = '';
  cpPhone = '';
  cpEmail = '';
  cpDirectorTitle = 'Monsieur le Gérant';
  cpDirectorName = '';
  cpSector = 'Commerce & Distribution';
  cpActivityDesc = '';
  cpLogoMediaId: string | null = null;
  cpLogoUrl = '';
  cpImages: Array<{ id: string; url: string }> = [];

  get filteredClientProfiles(): any[] {
    const q = this.clientProfileSearch.trim().toLowerCase();
    if (!q) return this.clientProfiles;
    return this.clientProfiles.filter(
      (c) =>
        String(c.client_name || '').toLowerCase().includes(q) ||
        String(c.client_ncc || '').toLowerCase().includes(q) ||
        String(c.director_name || '').toLowerCase().includes(q) ||
        String(c.activity_sector || '').toLowerCase().includes(q),
    );
  }

  async loadClientProfiles() {
    this.clientProfilesLoading = true;
    try {
      const res = await this.vm.api('accounting/clients');
      this.clientProfiles = res.items || [];
    } catch {
      // non-blocking
    } finally {
      this.clientProfilesLoading = false;
      this.sync();
    }
  }

  openNewClientProfileForm() {
    this.editingClientProfileId = null;
    this.cpName = '';
    this.cpSubtitle = '';
    this.cpLegalForm = 'SARL';
    this.cpNcc = '';
    this.cpRccm = '';
    this.cpAddress = '';
    this.cpPhone = '';
    this.cpEmail = '';
    this.cpDirectorTitle = 'Monsieur le Gérant';
    this.cpDirectorName = '';
    this.cpSector = 'Commerce & Distribution';
    this.cpActivityDesc = '';
    this.cpLogoMediaId = null;
    this.cpLogoUrl = '';
    this.cpImages = [];
    this.showClientProfileForm = true;
    this.showClientProfiles = true;
    this.sync();
  }

  startEditClientProfile(p: any) {
    this.editingClientProfileId = p.id;
    this.cpName = p.client_name || '';
    this.cpSubtitle = p.client_subtitle || '';
    this.cpLegalForm = p.legal_form || 'SARL';
    this.cpNcc = p.client_ncc || '';
    this.cpRccm = p.client_rccm || '';
    this.cpAddress = p.client_address || '';
    this.cpPhone = p.client_phone || '';
    this.cpEmail = p.client_email || '';
    this.cpDirectorTitle = p.director_title || 'Monsieur le Gérant';
    this.cpDirectorName = p.director_name || '';
    this.cpSector = p.activity_sector || 'Commerce & Distribution';
    this.cpActivityDesc = p.activity_description || '';
    this.cpLogoMediaId = p.logo_media_id || null;
    this.cpLogoUrl = p.logo_url || '';
    this.cpImages = Array.isArray(p.images) ? p.images.map((i: any) => ({ ...i })) : [];
    this.showClientProfileForm = true;
    this.showClientProfiles = true;
    this.sync();
  }

  async onProfileLogoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    this.uploadingProfileLogo = true;
    this.error = '';
    this.sync();
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await this.vm.api('accounting/media', 'POST', fd);
      this.cpLogoMediaId = res.id;
      this.cpLogoUrl = res.url;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de téléverser le logo client.';
    } finally {
      this.uploadingProfileLogo = false;
      this.sync();
    }
  }

  async onProfileImagesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (!files.length) return;
    const slots = Math.max(0, 3 - this.cpImages.length);
    if (!slots) {
      this.error = 'Maximum 3 photos par profil client.';
      this.sync();
      return;
    }
    this.uploadingProfileImage = true;
    this.error = '';
    this.sync();
    try {
      for (const file of files.slice(0, slots)) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await this.vm.api('accounting/media', 'POST', fd);
        this.cpImages = [...this.cpImages, { id: res.id, url: res.url }];
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de téléverser la photo.';
    } finally {
      this.uploadingProfileImage = false;
      this.sync();
    }
  }

  removeProfileImage(idx: number) {
    this.cpImages = this.cpImages.filter((_, i) => i !== idx);
    this.sync();
  }

  async saveClientProfile(event: Event) {
    event.preventDefault();
    if (!this.cpName.trim()) {
      this.error = 'Veuillez saisir la raison sociale du client.';
      return;
    }
    this.savingClientProfile = true;
    this.error = '';
    this.notice = '';
    this.sync();
    const payload = {
      client_name: this.cpName.trim(),
      client_subtitle: this.cpSubtitle.trim(),
      legal_form: this.cpLegalForm,
      client_ncc: this.cpNcc.trim(),
      client_rccm: this.cpRccm.trim(),
      client_address: this.cpAddress.trim(),
      client_phone: this.cpPhone.trim(),
      client_email: this.cpEmail.trim(),
      director_title: this.cpDirectorTitle.trim(),
      director_name: this.cpDirectorName.trim(),
      activity_sector: this.cpSector,
      activity_description: this.cpActivityDesc.trim(),
      logo_media_id: this.cpLogoMediaId,
      image_media_ids: this.cpImages.map((i) => i.id).slice(0, 3),
    };
    try {
      if (this.editingClientProfileId) {
        await this.vm.api(`accounting/clients/${this.editingClientProfileId}`, 'PATCH', payload);
        this.notice = `Profil client « ${payload.client_name} » mis à jour !`;
      } else {
        await this.vm.api('accounting/clients', 'POST', payload);
        this.notice = `Profil client « ${payload.client_name} » enregistré !`;
      }
      this.showClientProfileForm = false;
      this.editingClientProfileId = null;
      await this.loadClientProfiles();
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer le profil client.';
    } finally {
      this.savingClientProfile = false;
      this.sync();
    }
  }

  async deleteClientProfile(p: any) {
    if (!confirm(`Supprimer le profil client « ${p.client_name} » ?`)) return;
    this.busy = true;
    this.error = '';
    this.sync();
    try {
      await this.vm.api(`accounting/clients/${p.id}`, 'DELETE');
      this.clientProfiles = this.clientProfiles.filter((x) => x.id !== p.id);
      if (this.selectedLetterClientProfileId === p.id) this.selectedLetterClientProfileId = '';
      this.notice = `Profil client « ${p.client_name} » supprimé.`;
    } catch (e: any) {
      this.error = e?.message || 'Suppression du profil impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  applyClientProfileToLetter(profileId: string, openForm = false) {
    this.selectedLetterClientProfileId = profileId;
    const p = this.clientProfiles.find((c) => c.id === profileId);
    if (!p) return;
    this.draftClientName = p.client_name || '';
    this.draftClientSubtitle = p.client_subtitle || '';
    this.draftLegalForm = p.legal_form || 'SARL';
    this.draftClientNcc = p.client_ncc || '';
    this.draftClientRccm = p.client_rccm || '';
    this.draftClientAddress = p.client_address || '';
    this.draftDirectorTitle = p.director_title || 'Monsieur le Gérant';
    this.draftDirectorName = p.director_name || '';
    if (p.activity_sector) this.applySectorPreset(p.activity_sector);
    if (p.activity_description) this.draftActivityDesc = p.activity_description;
    this.draftClientLogoMediaId = p.logo_media_id || null;
    this.draftClientLogoUrl = p.logo_url || '';
    this.draftClientImages = Array.isArray(p.images) ? p.images.map((i: any) => ({ ...i })) : [];
    if (openForm) {
      this.editingLetterId = null;
      this.editingLetterRef = '';
      this.draftReference = '';
      if (!this.draftGeneralConditions && this.defaultGeneralConditions) {
        this.draftGeneralConditions = plainParagraphsToRichHtml(this.defaultGeneralConditions);
      }
      this.showLetterForm = true;
      this.showClientProfiles = false;
    }
    this.notice = `Profil client « ${p.client_name} » chargé (infos, logo et ${this.draftClientImages.length} photo(s)) !`;
    this.sync();
  }

  async saveCurrentLetterAsClientProfile() {
    if (!this.draftClientName.trim()) {
      this.error = 'Saisissez au moins la raison sociale du client.';
      this.sync();
      return;
    }
    this.savingClientProfile = true;
    this.error = '';
    this.notice = '';
    this.sync();
    const payload = {
      client_name: this.draftClientName.trim(),
      client_subtitle: this.draftClientSubtitle.trim(),
      legal_form: this.draftLegalForm,
      client_ncc: this.draftClientNcc.trim(),
      client_rccm: this.draftClientRccm.trim(),
      client_address: this.draftClientAddress.trim(),
      director_title: this.draftDirectorTitle.trim(),
      director_name: this.draftDirectorName.trim(),
      activity_sector: this.draftSector,
      activity_description: this.draftActivityDesc.trim(),
      logo_media_id: this.draftClientLogoMediaId,
      image_media_ids: this.draftClientImages.map((i) => i.id).slice(0, 3),
    };
    try {
      const existing =
        (this.selectedLetterClientProfileId &&
          this.clientProfiles.find((c) => c.id === this.selectedLetterClientProfileId)) ||
        this.clientProfiles.find(
          (c) => String(c.client_name || '').trim().toLowerCase() === payload.client_name.toLowerCase(),
        );
      if (existing) {
        const updated = await this.vm.api(`accounting/clients/${existing.id}`, 'PATCH', payload);
        this.selectedLetterClientProfileId = updated.id;
        this.notice = `Profil client « ${payload.client_name} » mis à jour !`;
      } else {
        const created = await this.vm.api('accounting/clients', 'POST', payload);
        this.selectedLetterClientProfileId = created.id;
        this.notice = `Profil client « ${payload.client_name} » enregistré pour vos prochaines lettres !`;
      }
      await this.loadClientProfiles();
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer le profil client.';
    } finally {
      this.savingClientProfile = false;
      this.sync();
    }
  }

  async loadLetterDefaults() {
    try {
      const data = await this.vm.api('accounting/mission-letters/defaults');
      this.defaultGeneralConditions = data.default_general_conditions || '';
      const b = data.latest_branding || {};
      if (!this.editingLetterId) {
        if (b.cabinet_name) this.draftCabinetName = b.cabinet_name;
        if (b.cabinet_network !== undefined) this.draftCabinetNetwork = b.cabinet_network;
        if (b.signatory_name) this.draftSignatoryName = b.signatory_name;
        if (b.signatory_title) this.draftSignatoryTitle = b.signatory_title;
        if (b.signatory_ref) this.draftSignatoryRef = b.signatory_ref;
        if (b.brand_color) this.draftBrandColor = b.brand_color;
        if (b.logo_media_id) {
          this.draftLogoMediaId = b.logo_media_id;
          this.draftLogoUrl = b.logo_url || `/api/website/media/${b.logo_media_id}`;
        }
        this.draftGeneralConditions = plainParagraphsToRichHtml(
          b.general_conditions || this.defaultGeneralConditions,
        );
      }
      this.sync();
    } catch {
      // Non-blocking fallback
    }
  }

  selectSubTab(tab: 'letters' | 'fne' | 'bank') {
    this.activeTab = tab;
    this.error = '';
    this.notice = '';
    if (tab === 'letters' && !this.lettersLoaded) void this.loadLetters(this.lettersPage);
    else if (tab === 'fne' && !this.fneLoaded) void this.loadFneBatches(this.fneBatchesPage);
    else if (tab === 'bank' && !this.bankLoaded) void this.loadBankStatements(this.bankPage);
    this.sync();
  }

  formatFcfa(n: number | string | null | undefined): string {
    const val = Math.round(Number(n) || 0);
    return val.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA';
  }

  get draftTotalAnnual(): number {
    return this.draftMissions.reduce((sum, m) => sum + (Number(m.annual) || 0), 0);
  }

  toggleNewLetterForm() {
    if (this.showLetterForm) {
      this.showLetterForm = false;
      this.editingLetterId = null;
      this.editingLetterRef = '';
      return;
    }
    this.editingLetterId = null;
    this.editingLetterRef = '';
    this.draftReference = '';
    this.draftClientName = '';
    this.draftClientSubtitle = '';
    this.draftClientLogoMediaId = null;
    this.draftClientLogoUrl = '';
    this.draftClientImages = [];
    this.draftClientNcc = '';
    this.draftClientRccm = '';
    this.draftDirectorName = '';
    if (!this.draftGeneralConditions && this.defaultGeneralConditions) {
      this.draftGeneralConditions = plainParagraphsToRichHtml(this.defaultGeneralConditions);
    }
    this.showLetterForm = true;
  }

  async startEditLetter(letter: any) {
    this.busy = true;
    this.error = '';
    try {
      const full = await this.vm.api(`accounting/mission-letters/${letter.id}`);
      this.populateDraftFromLetter(full, false);
      this.editingLetterId = full.id;
      this.editingLetterRef = full.reference || '';
      this.draftReference = full.reference || '';
      this.showLetterForm = true;
      this.notice = `Modification de la lettre N° ${full.reference} (${full.client_name}).`;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger cette lettre.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async duplicateLetter(letter: any) {
    this.busy = true;
    this.error = '';
    try {
      const full = await this.vm.api(`accounting/mission-letters/${letter.id}`);
      this.populateDraftFromLetter(full, true);
      this.editingLetterId = null;
      this.editingLetterRef = '';
      this.draftReference = '';
      this.showLetterForm = true;
      this.notice = `Modèle dupliqué depuis la lettre N° ${full.reference}. Saisissez le nouveau client et enregistrez.`;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de dupliquer cette lettre.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  private populateDraftFromLetter(letter: any, forDuplicate: boolean) {
    this.draftCabinetName = letter.cabinet_name || this.vm.currentOrgName;
    this.draftCabinetNetwork = letter.cabinet_network || '';
    this.draftBrandColor = letter.brand_color || '#0369A1';
    this.draftSignatoryName = letter.signatory_name || '';
    this.draftSignatoryTitle = letter.signatory_title || 'Associé, Manager technique';
    this.draftSignatoryRef = letter.signatory_ref || '';
    this.draftLogoMediaId = letter.logo_media_id || this.draftLogoMediaId || null;
    this.draftLogoUrl = this.draftLogoMediaId ? `/api/website/media/${this.draftLogoMediaId}` : '';

    this.draftLegalForm = letter.legal_form || 'SARL';
    this.draftClientAddress = letter.client_address || 'Abidjan, Côte d’Ivoire';
    this.draftDirectorTitle = letter.director_title || 'Président Directeur Général';
    this.draftSector = letter.activity_sector || 'Immobilier & Aménagement Foncier';
    this.draftActivityDesc = forDuplicate
      ? ''
      : plainParagraphsToRichHtml(letter.activity_description || '');
    this.draftClientName = forDuplicate ? '' : letter.client_name || '';
    this.draftClientSubtitle = forDuplicate ? '' : letter.client_subtitle || '';
    this.draftClientLogoMediaId = forDuplicate ? null : letter.client_logo_media_id || null;
    this.draftClientLogoUrl = this.draftClientLogoMediaId
      ? `/api/website/media/${this.draftClientLogoMediaId}`
      : '';
    const imgIds: string[] =
      !forDuplicate && Array.isArray(letter.client_image_media_ids)
        ? letter.client_image_media_ids.slice(0, 3)
        : [];
    this.draftClientImages = imgIds.map((mid) => ({
      id: mid,
      url: `/api/website/media/${mid}`,
    }));
    this.draftFontFamily = letter.font_family || 'Times New Roman';
    this.draftFontSize = Number(letter.font_size) || 11;
    this.draftLetterStyle =
      letter.letter_style === 'modern' || letter.letter_style === 'sober'
        ? letter.letter_style
        : 'classic';
    this.draftAccentColor = letter.accent_color || '#2E74B5';
    this.draftClientNcc = forDuplicate ? '' : letter.client_ncc || '';
    this.draftClientRccm = forDuplicate ? '' : letter.client_rccm || '';
    this.draftDirectorName = forDuplicate ? '' : letter.director_name || '';

    const rawDate = letter.effective_date ? String(letter.effective_date).slice(0, 10) : '';
    this.draftEffectiveDate =
      forDuplicate || !/^\d{4}-\d{2}-\d{2}$/.test(rawDate)
        ? new Date().toISOString().slice(0, 10)
        : rawDate;

    this.draftSpecificitiesHtml = plainBulletsToRichHtml(letter.specificities);
    this.draftControlsHtml = plainBulletsToRichHtml(letter.internal_controls);
    this.draftGeneralConditions = plainParagraphsToRichHtml(
      letter.general_conditions || this.defaultGeneralConditions,
    );
    const rows = Array.isArray(letter.missions) ? letter.missions : [];
    this.draftMissions = rows.length
      ? rows.map((m: any) => ({
          label: String(m.label || ''),
          monthly: Number(m.monthly) || 0,
          annual: Number(m.annual) || 0,
        }))
      : [{ label: '', monthly: 0, annual: 0 }];
  }

  resetGeneralConditions() {
    this.draftGeneralConditions = plainParagraphsToRichHtml(this.defaultGeneralConditions);
  }

  onLogoFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.uploadLogoFile(file);
    input.value = '';
  }

  onClientLogoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) void this.uploadClientLogo(file);
    input.value = '';
  }

  async uploadClientLogo(file: File) {
    if (!/^image\/(png|jpeg|jpg)$/i.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) {
      this.error = 'Format logo client non supporté : utilisez PNG ou JPG.';
      this.sync();
      return;
    }
    this.uploadingClientLogo = true;
    this.error = '';
    this.sync();
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await this.vm.api('accounting/media', 'POST', fd);
      this.draftClientLogoMediaId = res.id;
      this.draftClientLogoUrl = res.url;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de téléverser le logo client.';
    } finally {
      this.uploadingClientLogo = false;
      this.sync();
    }
  }

  removeClientLogo() {
    this.draftClientLogoMediaId = null;
    this.draftClientLogoUrl = '';
    this.sync();
  }

  onClientImagesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = input.files ? Array.from(input.files) : [];
    input.value = '';
    if (files.length) void this.uploadClientImages(files);
  }

  async uploadClientImages(files: File[]) {
    const remaining = Math.max(0, 3 - this.draftClientImages.length);
    if (!remaining) {
      this.error = 'Vous pouvez ajouter au maximum 3 photos de l’entreprise cliente.';
      this.sync();
      return;
    }
    const valid = files
      .filter((f) => /^image\/(png|jpeg|jpg)$/i.test(f.type) || /\.(png|jpe?g)$/i.test(f.name))
      .slice(0, remaining);
    if (!valid.length) {
      this.error = 'Sélectionnez des images PNG ou JPG (max 3).';
      this.sync();
      return;
    }
    this.uploadingClientImages = true;
    this.error = '';
    this.sync();
    try {
      for (const file of valid) {
        const fd = new FormData();
        fd.append('file', file);
        const res = await this.vm.api('accounting/media', 'POST', fd);
        this.draftClientImages = [...this.draftClientImages, { id: res.id, url: res.url }].slice(0, 3);
        this.sync();
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de téléverser une photo client.';
    } finally {
      this.uploadingClientImages = false;
      this.sync();
    }
  }

  removeClientImage(idx: number) {
    this.draftClientImages = this.draftClientImages.filter((_, i) => i !== idx);
    this.sync();
  }

  onLogoDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = true;
  }

  onLogoDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = false;
  }

  onLogoDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.logoDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|jpg)$/i.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name)) {
      this.error = 'Format logo non supporté : déposez une image PNG ou JPG.';
      return;
    }
    void this.uploadLogoFile(file);
  }

  async uploadLogoFile(file: File) {
    this.uploadingLogo = true;
    this.error = '';
    try {
      const formData = new FormData();
      formData.append('file', file);
      const res = await this.vm.api('accounting/logo', 'POST', formData);
      this.draftLogoMediaId = res.id;
      this.draftLogoUrl = res.url;
      this.notice = 'Logo du cabinet enregistré définitivement ! Il sera appliqué automatiquement à toutes vos lettres Word & PDF.';
    } catch (e: any) {
      this.error = e?.message || 'Impossible de téléverser le logo.';
    } finally {
      this.uploadingLogo = false;
      this.sync();
    }
  }

  async saveCabinetSettings(event?: Event) {
    if (event) event.preventDefault();
    this.savingSettings = true;
    this.error = '';
    this.notice = '';
    try {
      await this.vm.api('accounting/settings', 'PATCH', {
        cabinet_name: this.draftCabinetName || this.vm.currentOrgName,
        cabinet_network: this.draftCabinetNetwork,
        brand_color: this.draftBrandColor || '#0369A1',
        signatory_name: this.draftSignatoryName,
        signatory_title: this.draftSignatoryTitle,
        signatory_ref: this.draftSignatoryRef,
      });
      this.showCabinetSettings = false;
      this.notice = 'Profil & charte du cabinet enregistrés définitivement ! Toutes vos lettres Word & PDF l’utiliseront automatiquement.';
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer le profil du cabinet.';
    } finally {
      this.savingSettings = false;
      this.sync();
    }
  }

  async clearCabinetLogo() {
    this.uploadingLogo = true;
    this.error = '';
    try {
      await this.vm.api('accounting/logo', 'DELETE');
      this.draftLogoMediaId = null;
      this.draftLogoUrl = '';
      this.notice = 'Logo du cabinet retiré.';
    } catch (e: any) {
      this.error = e?.message || 'Impossible de retirer le logo.';
    } finally {
      this.uploadingLogo = false;
      this.sync();
    }
  }

  applySectorPreset(sector: string) {
    this.draftSector = sector;
    const preset = SECTOR_PRESETS[sector];
    if (preset) {
      this.draftSpecificitiesHtml = plainBulletsToRichHtml(preset.specificities);
      this.draftControlsHtml = plainBulletsToRichHtml(preset.controls);
    }
  }

  updateMissionMonthly(m: MissionRow, val: string) {
    const num = Math.max(0, parseInt(val, 10) || 0);
    m.monthly = num;
    if (num > 0) m.annual = num * 12;
  }

  updateMissionAnnual(m: MissionRow, val: string) {
    m.annual = Math.max(0, parseInt(val, 10) || 0);
  }

  addMissionRow() {
    this.draftMissions = [...this.draftMissions, { label: '', monthly: 0, annual: 0 }];
  }

  removeMissionRow(idx: number) {
    this.draftMissions = this.draftMissions.filter((_, i) => i !== idx);
  }

  /* --- API : Lettres de mission --- */
  get lettersPageCount(): number {
    return Math.max(1, Math.ceil(this.lettersTotal / this.lettersPageSize));
  }

  onLetterSearchInput(val: string) {
    this.letterSearch = val;
    if (this.letterSearchTimer) clearTimeout(this.letterSearchTimer);
    this.letterSearchTimer = setTimeout(() => {
      void this.loadLetters(1);
    }, 220);
  }

  clearLetterSearch() {
    this.letterSearch = '';
    if (this.letterSearchTimer) clearTimeout(this.letterSearchTimer);
    void this.loadLetters(1);
  }

  setLetterStatusFilter(status: '' | 'draft' | 'sent' | 'signed') {
    if (this.letterStatusFilter === status) return;
    this.letterStatusFilter = status;
    void this.loadLetters(1);
  }

  async loadLetters(page = 1) {
    this.busy = true;
    this.error = '';
    try {
      const params = new URLSearchParams({
        page: String(page),
        pageSize: String(this.lettersPageSize),
      });
      if (this.letterSearch.trim()) params.set('q', this.letterSearch.trim());
      if (this.letterStatusFilter) params.set('status', this.letterStatusFilter);
      const data = await this.vm.api(`accounting/mission-letters?${params.toString()}`);
      this.letters = data.items || [];
      this.lettersTotal = data.total ?? this.letters.length;
      if (data.counts) this.letterCounts = data.counts;
      this.lettersPage = data.page ?? page;
      this.lettersLoaded = true;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les lettres de mission.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async saveLetter(event: Event) {
    event.preventDefault();
    if (!this.draftClientName.trim()) {
      this.error = 'Veuillez saisir le nom du client.';
      return;
    }
    this.busy = true;
    this.error = '';
    this.notice = '';
    const payload = {
      reference: this.draftReference.trim() || undefined,
      cabinet_name: this.draftCabinetName || this.vm.currentOrgName,
      cabinet_network: this.draftCabinetNetwork,
      brand_color: this.draftBrandColor || '#0369A1',
      signatory_name: this.draftSignatoryName,
      signatory_title: this.draftSignatoryTitle,
      signatory_ref: this.draftSignatoryRef,
      logo_media_id: this.draftLogoMediaId,
      client_logo_media_id: this.draftClientLogoMediaId,
      client_image_media_ids: this.draftClientImages.map((img) => img.id).slice(0, 3),
      font_family: this.draftFontFamily,
      font_size: Number(this.draftFontSize) || 11,
      letter_style: this.draftLetterStyle,
      accent_color: this.draftAccentColor || '#2E74B5',
      client_name: this.draftClientName.trim(),
      client_subtitle: this.draftClientSubtitle.trim(),
      legal_form: this.draftLegalForm,
      client_ncc: this.draftClientNcc,
      client_rccm: this.draftClientRccm,
      client_address: this.draftClientAddress,
      director_title: this.draftDirectorTitle,
      director_name: this.draftDirectorName,
      activity_sector: this.draftSector,
      activity_description: this.draftActivityDesc,
      missions: this.draftMissions.filter((m) => m.label.trim()),
      specificities: this.draftSpecificitiesHtml,
      internal_controls: this.draftControlsHtml,
      general_conditions: this.draftGeneralConditions,
      effective_date: this.draftEffectiveDate,
    };

    try {
      if (this.editingLetterId) {
        const updated = await this.vm.api(
          `accounting/mission-letters/${this.editingLetterId}`,
          'PATCH',
          payload,
        );
        this.showLetterForm = false;
        this.editingLetterId = null;
        this.editingLetterRef = '';
        this.notice = `Lettre de mission N° ${updated.reference} mise à jour ! Téléchargez la nouvelle version Word ou PDF.`;
        await this.loadLetters(this.lettersPage);
      } else {
        const created = await this.vm.api('accounting/mission-letters', 'POST', payload);
        this.showLetterForm = false;
        this.draftClientName = '';
        this.draftClientSubtitle = '';
        this.draftClientLogoMediaId = null;
        this.draftClientLogoUrl = '';
        this.draftClientImages = [];
        this.draftClientNcc = '';
        this.draftDirectorName = '';
        this.notice = `Lettre de mission N° ${created.reference} générée ! Téléchargez-la en Word (.docx) ou en PDF (.pdf).`;
        await this.loadLetters(1);
      }
    } catch (e: any) {
      this.error = e?.message || 'Erreur lors de l’enregistrement de la lettre.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async changeLetterStatus(letter: any, status: string) {
    this.busy = true;
    this.error = '';
    try {
      await this.vm.api(`accounting/mission-letters/${letter.id}`, 'PATCH', { status });
      this.notice =
        status === 'sent'
          ? `Lettre N° ${letter.reference} marquée comme Envoyée ✉️`
          : status === 'signed'
            ? `Lettre N° ${letter.reference} marquée comme Signée ✅`
            : `Lettre N° ${letter.reference} remise en Brouillon.`;
      await this.loadLetters(this.lettersPage);
    } catch (e: any) {
      this.error = e?.message || 'Impossible de modifier le statut.';
      this.busy = false;
      this.sync();
    }
  }

  async downloadLetterDocx(letter: any) {
    this.busy = true;
    this.error = '';
    try {
      const blob = await this.vm.api(`accounting/mission-letters/${letter.id}/docx`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lettre_Mission_${String(letter.reference).replace(/\//g, '-')}_${String(letter.client_name).replace(/[^a-zA-Z0-9_-]+/g, '_')}.docx`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error = e?.message || 'Téléchargement Word impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async downloadLetterPdf(letter: any) {
    this.busy = true;
    this.error = '';
    try {
      const blob = await this.vm.api(`accounting/mission-letters/${letter.id}/pdf`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Lettre_Mission_${String(letter.reference).replace(/\//g, '-')}_${String(letter.client_name).replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e: any) {
      this.error = e?.message || 'Téléchargement PDF impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteLetter(letter: any) {
    if (!confirm(`Supprimer la lettre de mission N° ${letter.reference} (${letter.client_name}) ?`)) return;
    this.busy = true;
    this.error = '';
    try {
      await this.vm.api(`accounting/mission-letters/${letter.id}`, 'DELETE');
      this.letters = this.letters.filter((l) => l.id !== letter.id);
      this.lettersTotal = Math.max(0, this.lettersTotal - 1);
      this.notice = 'Lettre supprimée.';
      this.sync();
      const targetPage = this.letters.length === 0 && this.lettersPage > 1 ? this.lettersPage - 1 : this.lettersPage;
      await this.loadLetters(targetPage);
    } catch (e: any) {
      if (e?.status === 404) {
        this.letters = this.letters.filter((l) => l.id !== letter.id);
        this.sync();
        await this.loadLetters(1);
      } else {
        this.error = e?.message || 'Suppression impossible.';
      }
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- API : Factures FNE --- */
  get fneBatchesPageCount(): number {
    return Math.max(1, Math.ceil(this.fneBatchesTotal / 10));
  }

  get fneInvoicesPageCount(): number {
    return Math.max(1, Math.ceil(this.fneInvoicesTotal / 25));
  }

  onFneFilesSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    if (input.files?.length) {
      this.appendFneFiles(Array.from(input.files));
    }
  }

  onFneDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.fneDragOver = true;
  }

  onFneDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.fneDragOver = false;
  }

  private isSupportedFneFile(f: File): boolean {
    return (
      /\.(pdf|zip|xlsx|xls|csv|json|xml|txt)$/i.test(f.name) ||
      f.type === 'application/pdf' ||
      f.type.includes('zip') ||
      f.type.includes('spreadsheet') ||
      f.type.includes('excel') ||
      f.type.includes('csv') ||
      f.type.includes('json') ||
      f.type.includes('xml')
    );
  }

  fneFileIcon(filename: string): string {
    const lower = String(filename || '').toLowerCase();
    if (lower.endsWith('.zip')) return '🗜️';
    if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) return '📊';
    if (lower.endsWith('.csv') || lower.endsWith('.txt')) return '📋';
    if (lower.endsWith('.json') || lower.endsWith('.xml')) return '🧩';
    return '📄';
  }

  onFneDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.fneDragOver = false;
    const files = event.dataTransfer?.files ? Array.from(event.dataTransfer.files) : [];
    const supported = files.filter((f) => this.isSupportedFneFile(f));
    if (!supported.length) {
      this.error =
        'Formats FNE acceptés : PDF, ZIP (archive DGI), Excel (.xlsx / .xls), CSV, JSON ou XML.';
      return;
    }
    this.error = '';
    this.appendFneFiles(supported);
  }

  get visibleFneChips(): File[] {
    return this.selectedFneFiles.slice(0, 15);
  }

  get fneImportPercent(): number {
    if (!this.fneImportTotal) return 0;
    return Math.min(100, Math.round((this.fneImportProcessed / this.fneImportTotal) * 100));
  }

  private appendFneFiles(incoming: File[]) {
    const existingKeys = new Set(this.selectedFneFiles.map((f) => `${f.name}:${f.size}`));
    const merged = [...this.selectedFneFiles];
    for (const f of incoming) {
      const key = `${f.name}:${f.size}`;
      if (!existingKeys.has(key)) {
        existingKeys.add(key);
        merged.push(f);
      }
    }
    // Accept up to 5000 FNE PDFs — automatically split into chunks of 50 during upload
    this.selectedFneFiles = merged.slice(0, 5000);
    this.sync();
  }

  removeFneFile(index: number) {
    this.selectedFneFiles = this.selectedFneFiles.filter((_, i) => i !== index);
  }

  clearFneFiles(fileInput?: HTMLInputElement) {
    this.selectedFneFiles = [];
    if (fileInput) fileInput.value = '';
  }

  async importFne(event: Event, fileInput: HTMLInputElement) {
    event.preventDefault();
    if (!this.selectedFneFiles.length) {
      this.error = 'Sélectionnez au moins un fichier PDF FNE.';
      return;
    }
    const allFiles = [...this.selectedFneFiles];
    const CHUNK_SIZE = 50;
    const totalChunks = Math.ceil(allFiles.length / CHUNK_SIZE);

    this.busy = true;
    this.fneImporting = true;
    this.fneImportTotal = allFiles.length;
    this.fneImportProcessed = 0;
    this.fneImportChunk = 0;
    this.fneImportChunksTotal = totalChunks;
    this.error = '';
    this.notice = '';
    this.sync();

    try {
      let batchId = '';
      let lastBatch: any = null;
      const dossierName = this.fneDossierName.trim() || 'Dossier FNE';
      const dossierNcc = this.fneDossierNcc.trim();

      for (let c = 0; c < totalChunks; c++) {
        this.fneImportChunk = c + 1;
        this.sync();
        const chunk = allFiles.slice(c * CHUNK_SIZE, (c + 1) * CHUNK_SIZE);
        const formData = new FormData();
        formData.append('dossier_name', dossierName);
        formData.append('dossier_ncc', dossierNcc);
        if (batchId) formData.append('batch_id', batchId);
        for (const f of chunk) {
          formData.append('files', f);
        }
        const res = await this.vm.api('accounting/fne/import', 'POST', formData);
        lastBatch = res.batch;
        if (!batchId && res.batch?.id) batchId = res.batch.id;
        this.fneImportProcessed = Math.min(allFiles.length, (c + 1) * CHUNK_SIZE);
        this.sync();
      }

      this.selectedFneFiles = [];
      fileInput.value = '';
      if (lastBatch) {
        this.notice = `${lastBatch.invoice_count} facture(s) FNE analysée(s) avec succès ! Total TTC : ${this.formatFcfa(lastBatch.total_ttc)}.`;
        await this.loadFneBatches(1);
        await this.openFneBatch(lastBatch.id, 1);
      }
    } catch (e: any) {
      this.error = e?.message || 'Erreur lors de l’import des factures FNE.';
    } finally {
      this.fneImporting = false;
      this.busy = false;
      this.sync();
    }
  }

  async loadFneBatches(page = 1) {
    this.busy = true;
    this.error = '';
    try {
      const data = await this.vm.api(`accounting/fne/batches?page=${page}&pageSize=10`);
      this.fneBatches = data.items || [];
      this.fneBatchesTotal = data.total ?? this.fneBatches.length;
      this.fneBatchesPage = data.page ?? page;
      this.fneLoaded = true;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les lots FNE.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  fneBatchView: 'invoices' | 'analysis' = 'invoices';
  fneAnalysis: any = null;
  fneAnalysisLoading = false;
  fneBatchLoading = false;
  fneLoadingBatchId: string | null = null;
  fneDownloadingPdfId: string | null = null;

  /* --- Filtres de période pour les analyses FNE --- */
  analysisScope: 'batch' | 'dossier' = 'batch';
  analysisPeriod: 'all' | 'year' | 'quarter' | 'month' | 'custom' = 'all';
  analysisYear = String(new Date().getFullYear());
  analysisQuarter = '1';
  analysisMonth = String(new Date().getMonth() + 1).padStart(2, '0');
  analysisDateFrom = '';
  analysisDateTo = '';
  readonly frenchMonths = [
    { value: '01', label: 'Janvier' },
    { value: '02', label: 'Février' },
    { value: '03', label: 'Mars' },
    { value: '04', label: 'Avril' },
    { value: '05', label: 'Mai' },
    { value: '06', label: 'Juin' },
    { value: '07', label: 'Juillet' },
    { value: '08', label: 'Août' },
    { value: '09', label: 'Septembre' },
    { value: '10', label: 'Octobre' },
    { value: '11', label: 'Novembre' },
    { value: '12', label: 'Décembre' },
  ];

  get analysisYearOptions(): string[] {
    const fromData: string[] = Array.isArray(this.fneAnalysis?.available_years)
      ? this.fneAnalysis.available_years
      : [];
    const cur = String(new Date().getFullYear());
    const set = new Set<string>([cur, String(Number(cur) - 1), ...fromData]);
    return Array.from(set).sort((a, b) => b.localeCompare(a));
  }

  private buildAnalysisQueryString(): string {
    const qs = new URLSearchParams();
    qs.set('scope', this.analysisScope);
    qs.set('period', this.analysisPeriod);
    if (this.analysisPeriod === 'year' || this.analysisPeriod === 'quarter' || this.analysisPeriod === 'month') {
      qs.set('year', this.analysisYear);
    }
    if (this.analysisPeriod === 'quarter') {
      qs.set('quarter', this.analysisQuarter);
    }
    if (this.analysisPeriod === 'month') {
      qs.set('month', this.analysisMonth);
    }
    if (this.analysisPeriod === 'custom') {
      if (this.analysisDateFrom) qs.set('dateFrom', this.analysisDateFrom);
      if (this.analysisDateTo) qs.set('dateTo', this.analysisDateTo);
    }
    return qs.toString();
  }

  setAnalysisScope(scope: 'batch' | 'dossier') {
    if (this.analysisScope === scope) return;
    this.analysisScope = scope;
    if (this.selectedFneBatch?.id) void this.loadFneAnalysis(this.selectedFneBatch.id);
  }

  setAnalysisPeriod(period: 'all' | 'year' | 'quarter' | 'month' | 'custom') {
    this.analysisPeriod = period;
    if (
      (period === 'year' || period === 'quarter' || period === 'month') &&
      this.fneAnalysis?.available_years?.length &&
      !this.fneAnalysis.available_years.includes(this.analysisYear)
    ) {
      this.analysisYear = this.fneAnalysis.available_years[0];
    }
    if (period !== 'custom' && this.selectedFneBatch?.id) {
      void this.loadFneAnalysis(this.selectedFneBatch.id);
    } else {
      this.sync();
    }
  }

  applyAnalysisFilter() {
    if (this.selectedFneBatch?.id) {
      void this.loadFneAnalysis(this.selectedFneBatch.id);
    }
  }

  switchFneBatchView(tab: 'invoices' | 'analysis') {
    this.fneBatchView = tab;
    if (
      tab === 'analysis' &&
      this.selectedFneBatch?.id &&
      (!this.fneAnalysis || this.fneAnalysis.batch_id !== this.selectedFneBatch.id)
    ) {
      void this.loadFneAnalysis(this.selectedFneBatch.id);
    } else {
      this.sync();
    }
  }

  async loadFneAnalysis(batchId: string) {
    this.fneAnalysisLoading = true;
    this.sync();
    try {
      const qs = this.buildAnalysisQueryString();
      this.fneAnalysis = await this.vm.api(`accounting/fne/batches/${batchId}/analysis?${qs}`);
      if (
        this.fneAnalysis?.available_years?.length &&
        this.analysisPeriod === 'all' &&
        !this.fneAnalysis.available_years.includes(this.analysisYear)
      ) {
        this.analysisYear = this.fneAnalysis.available_years[0];
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les analyses FNE.';
    } finally {
      this.fneAnalysisLoading = false;
      this.sync();
    }
  }

  async openFneBatch(batchId: string, page = 1, tab: 'invoices' | 'analysis' = 'invoices') {
    const switchingBatch = this.selectedFneBatch?.id !== batchId;
    const summaryBatch = this.fneBatches.find((b) => b.id === batchId);
    if (switchingBatch && summaryBatch) {
      this.selectedFneBatch = summaryBatch;
      this.fneInvoices = [];
      this.fneAnalysis = null;
      this.analysisPeriod = 'all';
      this.analysisScope = 'batch';
    }
    this.fneBatchView = tab;
    this.busy = true;
    this.fneBatchLoading = true;
    this.fneLoadingBatchId = batchId;
    if (tab === 'analysis' || switchingBatch) {
      this.fneAnalysisLoading = true;
    }
    this.error = '';
    this.sync();
    try {
      const qs = this.buildAnalysisQueryString();
      const [data, analysis] = await Promise.all([
        this.vm.api(`accounting/fne/batches/${batchId}?page=${page}&pageSize=25`),
        this.vm.api(`accounting/fne/batches/${batchId}/analysis?${qs}`).catch(() => null),
      ]);
      this.selectedFneBatch = data.batch;
      this.fneInvoices = data.invoices || [];
      this.fneInvoicesTotal = data.total ?? this.fneInvoices.length;
      this.fneInvoicesPage = data.page ?? page;
      if (analysis) {
        this.fneAnalysis = analysis;
        if (analysis.available_years?.length) {
          this.analysisYear = analysis.available_years[0];
        }
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’ouvrir ce lot FNE.';
    } finally {
      this.busy = false;
      this.fneBatchLoading = false;
      this.fneAnalysisLoading = false;
      this.fneLoadingBatchId = null;
      this.sync();
    }
  }

  async downloadFneAnalysisPdf(batch: any) {
    this.busy = true;
    this.fneDownloadingPdfId = batch.id;
    this.error = '';
    this.sync();
    try {
      const useActiveFilter = this.selectedFneBatch?.id === batch.id;
      const qs = useActiveFilter ? `?${this.buildAnalysisQueryString()}` : '';
      const blob = await this.vm.api(`accounting/fne/batches/${batch.id}/analysis/pdf${qs}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rapport_Analyse_FNE_${String(batch.dossier_name || 'dossier').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.notice = 'Rapport d’Analyse Comptable & Fiscale FNE (.pdf) téléchargé !';
    } catch (e: any) {
      this.error = e?.message || 'Téléchargement du rapport PDF impossible.';
    } finally {
      this.busy = false;
      this.fneDownloadingPdfId = null;
      this.sync();
    }
  }

  async updateFneAccount(inv: any, field: 'account_code' | 'third_party_account', value: string) {
    try {
      const updated = await this.vm.api(`accounting/fne/invoices/${inv.id}`, 'PATCH', {
        [field]: value.trim(),
      });
      this.fneInvoices = this.fneInvoices.map((x) => (x.id === updated.id ? updated : x));
      if (this.selectedFneBatch?.id) {
        void this.loadFneAnalysis(this.selectedFneBatch.id);
      }
      this.sync();
    } catch (e: any) {
      this.error = e?.message || 'Impossible de mettre à jour le compte.';
      this.sync();
    }
  }

  async exportFne(batch: any, format: 'csv' | 'sage') {
    this.busy = true;
    try {
      const qs = format === 'sage' ? `&${this.buildSageQueryParams()}` : '';
      const blob = await this.vm.api(`accounting/fne/batches/${batch.id}/export?format=${format}${qs}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${format === 'sage' ? 'SAGE100i7_FNE' : 'ecritures_FNE'}_${String(batch.dossier_name).replace(/[^a-zA-Z0-9_-]+/g, '_')}.${format === 'sage' ? 'txt' : 'csv'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.notice = `Export ${format === 'sage' ? 'Sage 100 i7 v8.01 (.txt · #VER 18 · ANSI)' : 'Excel / CSV'} téléchargé !`;
    } catch (e: any) {
      this.error = e?.message || 'Export impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteFneBatch(batch: any) {
    if (!confirm(`Supprimer le lot FNE « ${batch.dossier_name} » (${batch.invoice_count} factures) ?`)) return;
    this.busy = true;
    this.error = '';
    try {
      await this.vm.api(`accounting/fne/batches/${batch.id}`, 'DELETE');
      this.fneBatches = this.fneBatches.filter((b) => b.id !== batch.id);
      this.fneBatchesTotal = Math.max(0, this.fneBatchesTotal - 1);
      if (this.selectedFneBatch?.id === batch.id) {
        this.selectedFneBatch = null;
        this.fneInvoices = [];
        this.fneInvoicesTotal = 0;
      }
      this.notice = `Lot FNE « ${batch.dossier_name} » supprimé.`;
      this.sync();
      const targetPage =
        this.fneBatches.length === 0 && this.fneBatchesPage > 1
          ? this.fneBatchesPage - 1
          : this.fneBatchesPage;
      await this.loadFneBatches(targetPage);
    } catch (e: any) {
      if (e?.status === 404) {
        this.fneBatches = this.fneBatches.filter((b) => b.id !== batch.id);
        if (this.selectedFneBatch?.id === batch.id) {
          this.selectedFneBatch = null;
          this.fneInvoices = [];
        }
        this.sync();
        await this.loadFneBatches(1);
      } else {
        this.error = e?.message || 'Suppression impossible.';
      }
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteFneInvoice(inv: any) {
    if (!confirm(`Supprimer la facture FNE ${inv.invoice_number || inv.filename} ?`)) return;
    this.busy = true;
    this.error = '';
    try {
      const res = await this.vm.api(`accounting/fne/invoices/${inv.id}`, 'DELETE');
      this.fneInvoices = this.fneInvoices.filter((i) => i.id !== inv.id);
      this.fneInvoicesTotal = Math.max(0, this.fneInvoicesTotal - 1);
      if (res?.batch) {
        this.selectedFneBatch = res.batch;
        this.fneBatches = this.fneBatches.map((b) => (b.id === res.batch.id ? res.batch : b));
        void this.loadFneAnalysis(res.batch.id);
      }
      this.notice = 'Facture FNE supprimée.';
      this.sync();
    } catch (e: any) {
      if (e?.status === 404) {
        this.fneInvoices = this.fneInvoices.filter((i) => i.id !== inv.id);
        this.sync();
      } else {
        this.error = e?.message || 'Impossible de supprimer cette facture FNE.';
      }
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- API : Relevés Bancaires & Rapprochement --- */
  get bankPageCount(): number {
    return Math.max(1, Math.ceil(this.bankTotal / 10));
  }

  get bankOpsTotal(): number {
    if (typeof this.selectedStatement?.operations_total === 'number') {
      return this.selectedStatement.operations_total;
    }
    return Array.isArray(this.selectedStatement?.operations)
      ? this.selectedStatement.operations.length
      : 0;
  }

  get bankOpsPageCount(): number {
    return Math.max(1, Math.ceil(this.bankOpsTotal / this.bankOpsPageSize));
  }

  get pagedBankOps(): any[] {
    const ops = Array.isArray(this.selectedStatement?.operations)
      ? this.selectedStatement.operations
      : [];
    if (typeof this.selectedStatement?.operations_total === 'number') {
      return ops;
    }
    const start = (this.bankOpsPage - 1) * this.bankOpsPageSize;
    return ops.slice(start, start + this.bankOpsPageSize);
  }

  onBankFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    this.selectedBankFile = input.files?.[0] || null;
  }

  onBankDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.bankDragOver = true;
  }

  onBankDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.bankDragOver = false;
  }

  onBankDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.bankDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    if (
      file.type !== 'application/pdf' &&
      !file.type.includes('csv') &&
      !/\.(pdf|csv)$/i.test(file.name)
    ) {
      this.error = 'Déposez un fichier PDF ou CSV de relevé bancaire.';
      return;
    }
    this.error = '';
    this.selectedBankFile = file;
  }

  onReconcileDragOver(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.reconcileDragOver = true;
  }

  onReconcileDragLeave(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.reconcileDragOver = false;
  }

  onReconcileDrop(event: DragEvent) {
    event.preventDefault();
    event.stopPropagation();
    this.reconcileDragOver = false;
    const file = event.dataTransfer?.files?.[0];
    if (!file) return;
    void this.runReconcileFile(file);
  }

  async importBank(event: Event, fileInput: HTMLInputElement) {
    event.preventDefault();
    if (!this.selectedBankFile) {
      this.error = 'Sélectionnez un relevé bancaire PDF ou CSV.';
      return;
    }
    this.busy = true;
    this.bankImporting = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const formData = new FormData();
      formData.append('dossier_name', this.bankDossierName.trim() || 'Dossier Banque');
      formData.append('file', this.selectedBankFile);
      const created = await this.vm.api('accounting/bank/import', 'POST', formData);
      this.selectedBankFile = null;
      fileInput.value = '';
      this.selectedStatement = {
        ...created,
        operations_total: Array.isArray(created.operations) ? created.operations.length : 0,
        operations: Array.isArray(created.operations) ? created.operations.slice(0, this.bankOpsPageSize) : [],
      };
      this.bankOpsPage = 1;
      const missing = Array.isArray(created.missing_pages) ? created.missing_pages : [];
      this.notice = missing.length
        ? `Relevé analysé : ⚠️ page(s) manquante(s) détectée(s) : ${missing.join(', ')} sur ${created.pages_expected} !`
        : `Relevé analysé avec succès (${created.operations?.length || 0} opérations extraites).`;
      await this.loadBankStatements(1);
    } catch (e: any) {
      this.error = e?.message || 'Erreur lors de l’analyse du relevé bancaire.';
    } finally {
      this.bankImporting = false;
      this.busy = false;
      this.sync();
    }
  }

  async loadBankStatements(page = 1) {
    this.busy = true;
    this.error = '';
    try {
      const data = await this.vm.api(`accounting/bank/statements?page=${page}&pageSize=10`);
      this.bankStatements = data.items || [];
      this.bankTotal = data.total ?? this.bankStatements.length;
      this.bankPage = data.page ?? page;
      this.bankLoaded = true;
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les relevés bancaires.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- Analyses & Audit Bancaire --- */
  bankDetailView: 'ops' | 'analysis' = 'ops';
  bankAnalysis: any = null;
  bankAnalysisLoading = false;
  bankDetailLoading = false;
  bankLoadingStatementId: string | null = null;
  bankDownloadingPdfId: string | null = null;
  bankAnalysisScope: 'statement' | 'dossier' = 'statement';
  bankAnalysisPeriod: 'all' | 'year' | 'quarter' | 'month' | 'custom' = 'all';
  bankAnalysisYear = String(new Date().getFullYear());
  bankAnalysisQuarter = '1';
  bankAnalysisMonth = String(new Date().getMonth() + 1).padStart(2, '0');
  bankAnalysisDateFrom = '';
  bankAnalysisDateTo = '';

  get bankAnalysisYearOptions(): string[] {
    const fromData: string[] = Array.isArray(this.bankAnalysis?.available_years)
      ? this.bankAnalysis.available_years
      : [];
    const cur = String(new Date().getFullYear());
    return Array.from(new Set<string>([cur, String(Number(cur) - 1), ...fromData])).sort((a, b) =>
      b.localeCompare(a),
    );
  }

  private buildBankAnalysisQueryString(): string {
    const qs = new URLSearchParams();
    qs.set('scope', this.bankAnalysisScope);
    qs.set('period', this.bankAnalysisPeriod);
    if (
      this.bankAnalysisPeriod === 'year' ||
      this.bankAnalysisPeriod === 'quarter' ||
      this.bankAnalysisPeriod === 'month'
    ) {
      qs.set('year', this.bankAnalysisYear);
    }
    if (this.bankAnalysisPeriod === 'quarter') qs.set('quarter', this.bankAnalysisQuarter);
    if (this.bankAnalysisPeriod === 'month') qs.set('month', this.bankAnalysisMonth);
    if (this.bankAnalysisPeriod === 'custom') {
      if (this.bankAnalysisDateFrom) qs.set('dateFrom', this.bankAnalysisDateFrom);
      if (this.bankAnalysisDateTo) qs.set('dateTo', this.bankAnalysisDateTo);
    }
    return qs.toString();
  }

  setBankAnalysisScope(scope: 'statement' | 'dossier') {
    if (this.bankAnalysisScope === scope) return;
    this.bankAnalysisScope = scope;
    if (this.selectedStatement?.id) void this.loadBankAnalysis(this.selectedStatement.id);
  }

  setBankAnalysisPeriod(period: 'all' | 'year' | 'quarter' | 'month' | 'custom') {
    this.bankAnalysisPeriod = period;
    if (
      (period === 'year' || period === 'quarter' || period === 'month') &&
      this.bankAnalysis?.available_years?.length &&
      !this.bankAnalysis.available_years.includes(this.bankAnalysisYear)
    ) {
      this.bankAnalysisYear = this.bankAnalysis.available_years[0];
    }
    if (period !== 'custom' && this.selectedStatement?.id) {
      void this.loadBankAnalysis(this.selectedStatement.id);
    } else {
      this.sync();
    }
  }

  applyBankAnalysisFilter() {
    if (this.selectedStatement?.id) void this.loadBankAnalysis(this.selectedStatement.id);
  }

  switchBankDetailView(tab: 'ops' | 'analysis') {
    this.bankDetailView = tab;
    if (
      tab === 'analysis' &&
      this.selectedStatement?.id &&
      (!this.bankAnalysis || this.bankAnalysis.statement_id !== this.selectedStatement.id)
    ) {
      void this.loadBankAnalysis(this.selectedStatement.id);
    } else {
      this.sync();
    }
  }

  async loadBankAnalysis(statementId: string) {
    this.bankAnalysisLoading = true;
    this.sync();
    try {
      const qs = this.buildBankAnalysisQueryString();
      this.bankAnalysis = await this.vm.api(
        `accounting/bank/statements/${statementId}/analysis?${qs}`,
      );
      if (
        this.bankAnalysis?.available_years?.length &&
        this.bankAnalysisPeriod === 'all' &&
        !this.bankAnalysis.available_years.includes(this.bankAnalysisYear)
      ) {
        this.bankAnalysisYear = this.bankAnalysis.available_years[0];
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger les analyses bancaires.';
    } finally {
      this.bankAnalysisLoading = false;
      this.sync();
    }
  }

  async openBankStatement(id: string, opsPage = 1, tab: 'ops' | 'analysis' = 'ops') {
    const switching = this.selectedStatement?.id !== id;
    const summary = this.bankStatements.find((s) => s.id === id);
    if (switching && summary) {
      this.selectedStatement = summary;
      this.bankAnalysis = null;
      this.bankAnalysisPeriod = 'all';
      this.bankAnalysisScope = 'statement';
    }
    this.bankDetailView = tab;
    this.busy = true;
    this.bankDetailLoading = true;
    this.bankLoadingStatementId = id;
    if (tab === 'analysis' || switching) this.bankAnalysisLoading = true;
    this.error = '';
    this.sync();
    try {
      const qs = this.buildBankAnalysisQueryString();
      const [stmt, analysis] = await Promise.all([
        this.vm.api(
          `accounting/bank/statements/${id}?opsPage=${opsPage}&opsPageSize=${this.bankOpsPageSize}`,
        ),
        this.vm.api(`accounting/bank/statements/${id}/analysis?${qs}`).catch(() => null),
      ]);
      this.selectedStatement = stmt;
      this.bankOpsPage = opsPage;
      if (analysis) {
        this.bankAnalysis = analysis;
        if (analysis.available_years?.length) this.bankAnalysisYear = analysis.available_years[0];
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’ouvrir ce relevé.';
    } finally {
      this.busy = false;
      this.bankDetailLoading = false;
      this.bankAnalysisLoading = false;
      this.bankLoadingStatementId = null;
      this.sync();
    }
  }

  async downloadBankAnalysisPdf(stmt: any) {
    this.busy = true;
    this.bankDownloadingPdfId = stmt.id;
    this.error = '';
    this.sync();
    try {
      const useActive = this.selectedStatement?.id === stmt.id;
      const qs = useActive ? `?${this.buildBankAnalysisQueryString()}` : '';
      const blob = await this.vm.api(`accounting/bank/statements/${stmt.id}/analysis/pdf${qs}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `Rapport_Audit_Banque_${String(stmt.dossier_name || 'banque').replace(/[^a-zA-Z0-9_-]+/g, '_')}.pdf`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.notice = 'Rapport d’Audit & Analyse Bancaire (.pdf) téléchargé !';
    } catch (e: any) {
      this.error = e?.message || 'Téléchargement du rapport bancaire impossible.';
    } finally {
      this.busy = false;
      this.bankDownloadingPdfId = null;
      this.sync();
    }
  }

  async reconcileWithLedger(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    await this.runReconcileFile(file);
  }

  private async runReconcileFile(file: File) {
    if (!this.selectedStatement) return;
    this.reconciling = true;
    this.error = '';
    this.notice = '';
    this.sync();
    try {
      const formData = new FormData();
      formData.append('file', file);
      const updated = await this.vm.api(
        `accounting/bank/statements/${this.selectedStatement.id}/reconcile`,
        'POST',
        formData,
      );
      this.selectedStatement = {
        ...this.selectedStatement,
        reconciliation: updated.reconciliation,
      };
      void this.loadBankAnalysis(this.selectedStatement.id);
      this.notice = `Rapprochement terminé : ${updated.reconciliation?.matched_count || 0} rapprochée(s), ${updated.reconciliation?.bank_only_count || 0} écart(s) banque, ${updated.reconciliation?.ledger_only_count || 0} suspens comptable(s).`;
    } catch (e: any) {
      this.error = e?.message || 'Erreur lors du rapprochement bancaire.';
    } finally {
      this.reconciling = false;
      this.sync();
    }
  }

  async exportBank(stmt: any, format: 'csv' | 'sage') {
    this.busy = true;
    try {
      const qs = format === 'sage' ? `&${this.buildSageQueryParams()}` : '';
      const blob = await this.vm.api(`accounting/bank/statements/${stmt.id}/export?format=${format}${qs}`);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `${format === 'sage' ? 'SAGE100i7_BANQUE' : 'ecritures_BANQUE'}_${String(stmt.dossier_name).replace(/[^a-zA-Z0-9_-]+/g, '_')}.${format === 'sage' ? 'txt' : 'csv'}`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      this.notice = `Export banque ${format === 'sage' ? 'Sage 100 i7 v8.01 (.txt · #VER 18 · ANSI)' : 'Excel / CSV'} téléchargé !`;
    } catch (e: any) {
      this.error = e?.message || 'Export impossible.';
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  async deleteBankStatement(stmt: any) {
    if (!confirm(`Supprimer ce relevé bancaire (${stmt.dossier_name}) ?`)) return;
    this.busy = true;
    this.error = '';
    try {
      await this.vm.api(`accounting/bank/statements/${stmt.id}`, 'DELETE');
      this.bankStatements = this.bankStatements.filter((s) => s.id !== stmt.id);
      this.bankTotal = Math.max(0, this.bankTotal - 1);
      if (this.selectedStatement?.id === stmt.id) this.selectedStatement = null;
      this.notice = 'Relevé bancaire supprimé.';
      this.sync();
      const targetPage =
        this.bankStatements.length === 0 && this.bankPage > 1 ? this.bankPage - 1 : this.bankPage;
      await this.loadBankStatements(targetPage);
    } catch (e: any) {
      if (e?.status === 404) {
        this.bankStatements = this.bankStatements.filter((s) => s.id !== stmt.id);
        this.sync();
        await this.loadBankStatements(1);
      } else {
        this.error = e?.message || 'Suppression impossible.';
      }
    } finally {
      this.busy = false;
      this.sync();
    }
  }

  /* --- 4. Enregistrer FNE / Relevé Bancaire / Lettre de mission dans un Dossier --- */
  saveFolderModal: { kind: 'fne' | 'bank' | 'letter'; id: string; label: string; clientHint?: string } | null = null;
  availableFolders: Array<{
    id: string;
    name: string;
    client_name?: string;
    parent_id?: string | null;
    parent_name?: string;
    folder_kind?: string;
    display_path?: string;
  }> = [];
  selectedTargetFolderId = '';
  selectedExportFormat: 'all' | 'both' | 'sage' | 'csv' | 'sage_and_report' | 'report_pdf' | 'pdf' | 'docx' = 'all';
  quickNewFolderName = '';
  savingToFolder = false;

  async openSaveToFolderModal(kind: 'fne' | 'bank' | 'letter', item: any) {
    this.error = '';
    this.notice = '';
    const label =
      kind === 'letter'
        ? `Lettre N° ${item.reference || ''} — ${item.client_name || ''}`.trim()
        : item.dossier_name || (kind === 'fne' ? 'Lot FNE' : 'Relevé Bancaire');
    const clientHint = String(item.client_name || item.dossier_name || '').trim().toLowerCase();
    this.saveFolderModal = {
      kind,
      id: item.id,
      label,
      clientHint,
    };
    this.selectedExportFormat = kind === 'letter' ? 'both' : 'all';
    this.quickNewFolderName = '';
    this.selectedTargetFolderId = '';
    this.sync();
    try {
      const res = await this.vm.api('documents/folders?writableOnly=1');
      this.availableFolders = res.items || [];
      if (this.availableFolders.length) {
        const expectedKind =
          kind === 'fne' ? 'fne' : kind === 'bank' ? 'bank' : 'mission_letters';
        const exactMatch =
          (clientHint &&
            this.availableFolders.find(
              (f) =>
                f.folder_kind === expectedKind &&
                (String(f.client_name || '').toLowerCase().includes(clientHint) ||
                  clientHint.includes(String(f.client_name || '').toLowerCase()) ||
                  String(f.parent_name || '').toLowerCase().includes(clientHint)),
            )) ||
          this.availableFolders.find((f) => f.folder_kind === expectedKind) ||
          this.availableFolders[0];
        this.selectedTargetFolderId = exactMatch.id;
      }
    } catch (e: any) {
      this.error = e?.message || 'Impossible de charger vos dossiers.';
    } finally {
      this.sync();
    }
  }

  onExportFormatChange(fmt: any) {
    this.selectedExportFormat = fmt;
    if (
      (this.saveFolderModal?.kind === 'fne' || this.saveFolderModal?.kind === 'bank') &&
      this.availableFolders.length
    ) {
      const expectedKind =
        fmt === 'report_pdf'
          ? 'analyses'
          : this.saveFolderModal.kind === 'bank'
            ? 'bank'
            : 'fne';
      const hint = this.saveFolderModal.clientHint || '';
      const best =
        (hint &&
          this.availableFolders.find(
            (f) =>
              f.folder_kind === expectedKind &&
              (String(f.client_name || '').toLowerCase().includes(hint) ||
                hint.includes(String(f.client_name || '').toLowerCase()) ||
                String(f.parent_name || '').toLowerCase().includes(hint)),
          )) ||
        this.availableFolders.find((f) => f.folder_kind === expectedKind);
      if (best) this.selectedTargetFolderId = best.id;
    }
    this.sync();
  }

  closeSaveToFolderModal() {
    this.saveFolderModal = null;
    this.sync();
  }

  async createQuickFolderForSave() {
    const name = this.quickNewFolderName.trim();
    if (!name) return;
    this.savingToFolder = true;
    this.error = '';
    this.sync();
    try {
      const created = await this.vm.api('documents/folders', 'POST', {
        name,
        client_name: this.saveFolderModal?.label || '',
        access_scope: 'all',
      });
      this.availableFolders = [{ ...created, display_path: created.name }, ...this.availableFolders];
      this.selectedTargetFolderId = created.id;
      this.quickNewFolderName = '';
    } catch (e: any) {
      this.error = e?.message || 'Impossible de créer ce dossier.';
    } finally {
      this.savingToFolder = false;
      this.sync();
    }
  }

  async confirmSaveToFolder() {
    if (!this.saveFolderModal || !this.selectedTargetFolderId) {
      this.error = 'Sélectionnez ou créez un dossier de destination.';
      this.sync();
      return;
    }
    this.savingToFolder = true;
    this.error = '';
    this.sync();
    try {
      const endpoint =
        this.saveFolderModal.kind === 'fne'
          ? `accounting/fne/batches/${this.saveFolderModal.id}/save-to-folder`
          : this.saveFolderModal.kind === 'bank'
            ? `accounting/bank/statements/${this.saveFolderModal.id}/save-to-folder`
            : `accounting/mission-letters/${this.saveFolderModal.id}/save-to-folder`;
      const payload: any = {
        folder_id: this.selectedTargetFolderId,
        format: this.selectedExportFormat,
      };
      if (this.saveFolderModal.kind === 'fne' && this.selectedFneBatch?.id === this.saveFolderModal.id) {
        payload.scope = this.analysisScope;
        payload.period = this.analysisPeriod;
        payload.year = this.analysisYear;
        payload.quarter = this.analysisQuarter;
        payload.month = this.analysisMonth;
        payload.dateFrom = this.analysisDateFrom;
        payload.dateTo = this.analysisDateTo;
      } else if (
        this.saveFolderModal.kind === 'bank' &&
        this.selectedStatement?.id === this.saveFolderModal.id
      ) {
        payload.scope = this.bankAnalysisScope;
        payload.period = this.bankAnalysisPeriod;
        payload.year = this.bankAnalysisYear;
        payload.quarter = this.bankAnalysisQuarter;
        payload.month = this.bankAnalysisMonth;
        payload.dateFrom = this.bankAnalysisDateFrom;
        payload.dateTo = this.bankAnalysisDateTo;
      }
      const res = await this.vm.api(endpoint, 'POST', payload);
      const count = res?.files?.length || 1;
      this.notice = `✅ ${count} fichier(s) enregistré(s) dans le dossier « ${res?.folder_name || 'Dossier'} » (onglet 🗂️ Dossiers).`;
      this.saveFolderModal = null;
    } catch (e: any) {
      this.error = e?.message || 'Impossible d’enregistrer dans le dossier.';
    } finally {
      this.savingToFolder = false;
      this.sync();
    }
  }
}
