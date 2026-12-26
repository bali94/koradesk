import JSZip from 'jszip';
import * as XLSX from 'xlsx';
import {
  normalizeNcc,
  ParsedFneInvoice,
  parseFneInvoiceText,
} from './accounting.parsers';

const ASSET_KEYWORDS = [
  'SPLIT',
  'CLIMATISEUR',
  'ORDINATEUR',
  'LAPTOP',
  'SERVEUR',
  'IMPRIMANTE',
  'PHOTOCOPIEUR',
  'VEHICULE',
  'CAMION',
  'MOTO',
  'GROUPE ELECTROGENE',
  'ONDULEUR',
  'MOBILIER',
  'BUREAU',
  'ARMOIRE',
  'REFRIGERATEUR',
  'CONGELATEUR',
  'TELEVISEUR',
  'PROJECTEUR',
  'MACHINE',
];

const MAX_ZIP_ENTRIES = 1500;
const MAX_ZIP_ENTRY_BYTES = 15 * 1024 * 1024;

function cleanText(v: unknown): string {
  if (v === null || v === undefined) return '';
  return String(v).replace(/\s+/g, ' ').trim();
}

function normKey(raw: string): string {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function parseAmountValue(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw) : 0;
  if (raw === null || raw === undefined) return 0;
  const s = String(raw)
    .replace(/\u00a0/g, ' ')
    .replace(/fcfa|xof|cfa/gi, '')
    .replace(/[^0-9,.\-]/g, '')
    .trim();
  if (!s) return 0;
  if (/^-?\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(s)) {
    return Math.round(parseFloat(s.replace(/,/g, '')));
  }
  if (/^-?\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s)) {
    return Math.round(parseFloat(s.replace(/\./g, '').replace(',', '.')));
  }
  const n = parseFloat(s.replace(/,/g, '.'));
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function parseRateValue(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 0 && raw < 1 ? Math.round(raw * 10000) / 100 : raw;
  }
  const s = cleanText(raw);
  if (!s) return null;
  if (/exo|exon|00,00%|0%|sans\s*tva/i.test(s)) return 0;
  const m = s.match(/(\d{1,2}(?:[.,]\d{1,2})?)/);
  if (!m) return null;
  const v = parseFloat(m[1].replace(',', '.'));
  return Number.isFinite(v) ? v : null;
}

function parseDateValue(raw: unknown): string {
  if (!raw) return '';
  if (raw instanceof Date && !isNaN(raw.getTime())) {
    const y = raw.getFullYear();
    const m = String(raw.getMonth() + 1).padStart(2, '0');
    const d = String(raw.getDate()).padStart(2, '0');
    return `${y}-${m}-${d}`;
  }
  if (typeof raw === 'number' && raw > 25000 && raw < 70000) {
    // Excel serial date
    const epoch = Date.UTC(1899, 11, 30);
    const dt = new Date(epoch + Math.round(raw) * 86400000);
    if (!isNaN(dt.getTime())) return dt.toISOString().slice(0, 10);
  }
  const s = cleanText(raw);
  const iso = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (iso) {
    return `${iso[1]}-${iso[2].padStart(2, '0')}-${iso[3].padStart(2, '0')}`;
  }
  const fr = s.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/);
  if (fr) {
    const yyyy = fr[3].length === 2 ? `20${fr[3]}` : fr[3];
    return `${yyyy}-${fr[2].padStart(2, '0')}-${fr[1].padStart(2, '0')}`;
  }
  return '';
}

function buildThirdPartyAccount(prefix: '401' | '411', ncc: string, name: string): string {
  const cleanNcc = normalizeNcc(ncc);
  if (cleanNcc) return `${prefix}${cleanNcc.slice(0, 7)}`;
  const slug = (name || 'TIERS').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return `${prefix}${slug || '0000'}`;
}

type RawStructuredInvoice = {
  filename: string;
  invoice_number?: string;
  invoice_date?: string;
  direction_hint?: string;
  supplier_name?: string;
  supplier_ncc?: string;
  client_name?: string;
  client_ncc?: string;
  payment_mode?: string;
  total_ht?: number;
  total_tva?: number;
  other_taxes?: number;
  total_ttc?: number;
  tva_category?: string;
  tva_rate?: number | null;
  designation?: string;
  items?: Array<{ ref: string; designation: string; amount_ht: number }>;
};

function finalizeStructuredFne(
  raw: RawStructuredInvoice,
  dossierNcc = '',
): ParsedFneInvoice | null {
  const invoiceNumber = cleanText(raw.invoice_number);
  const supplierName = cleanText(raw.supplier_name) || 'Fournisseur inconnu';
  const supplierNcc = normalizeNcc(raw.supplier_ncc);
  const clientName = cleanText(raw.client_name);
  const clientNcc = normalizeNcc(raw.client_ncc);
  const paymentMode = cleanText(raw.payment_mode);
  const invoiceDate = cleanText(raw.invoice_date);

  let totalHt = Math.max(0, Math.round(raw.total_ht || 0));
  let totalTva = Math.max(0, Math.round(raw.total_tva || 0));
  const otherTaxes = Math.max(0, Math.round(raw.other_taxes || 0));
  let totalTtc = Math.max(0, Math.round(raw.total_ttc || 0));
  let tvaRate = raw.tva_rate ?? null;

  // Skip completely empty / summary footer rows
  if (!invoiceNumber && totalHt === 0 && totalTtc === 0) return null;

  // Reconcile missing total components cleanly when table exports omit one column
  if (totalTtc === 0 && totalHt > 0) {
    if (totalTva === 0 && tvaRate && tvaRate > 0) {
      totalTva = Math.round((totalHt * tvaRate) / 100);
    }
    totalTtc = totalHt + totalTva + otherTaxes;
  } else if (totalHt === 0 && totalTtc > 0) {
    if (totalTva > 0) {
      totalHt = Math.max(0, totalTtc - totalTva - otherTaxes);
    } else if (tvaRate !== null && tvaRate > 0) {
      totalHt = Math.round((totalTtc - otherTaxes) / (1 + tvaRate / 100));
      totalTva = Math.max(0, totalTtc - otherTaxes - totalHt);
    } else {
      totalHt = Math.max(0, totalTtc - otherTaxes);
    }
  } else if (totalTva === 0 && totalHt > 0 && totalTtc > totalHt + otherTaxes) {
    totalTva = totalTtc - totalHt - otherTaxes;
  }

  if (tvaRate === null) {
    if (totalTva === 0) tvaRate = 0;
    else if (totalHt > 0) tvaRate = Math.round((totalTva / totalHt) * 1000) / 10;
    else tvaRate = 18;
  }

  const tvaCategory =
    cleanText(raw.tva_category) ||
    (tvaRate === 0 ? 'Exonéré 0%' : `TVA normal ${tvaRate}% - A`);

  // Determine direction: dossierNcc ALWAYS wins when matched
  const cleanDossierNcc = normalizeNcc(dossierNcc);
  let direction: 'purchase' | 'sale' = 'purchase';
  const hint = normKey(raw.direction_hint || '');
  if (/(achat|purchase|fournisseur|acht|entree|recu|recue)/.test(hint)) {
    direction = 'purchase';
  } else if (/(vente|sale|client|vtes|emis|emise|sortie)/.test(hint) && !cleanDossierNcc) {
    direction = 'sale';
  }
  if (cleanDossierNcc) {
    if (supplierNcc && supplierNcc === cleanDossierNcc) direction = 'sale';
    else if (clientNcc && clientNcc === cleanDossierNcc) direction = 'purchase';
  }

  const designationText = cleanText(raw.designation);
  const items = Array.isArray(raw.items) && raw.items.length
    ? raw.items
    : designationText
      ? [{ ref: invoiceNumber.slice(0, 24) || 'LIGNE', designation: designationText.slice(0, 140), amount_ht: totalHt }]
      : [];

  const upperBody = (
    designationText +
    ' ' +
    items.map((i) => i.designation).join(' ') +
    ' ' +
    supplierName
  ).toUpperCase();
  const matchedAsset = ASSET_KEYWORDS.find((kw) => upperBody.includes(kw));
  const isAssetAlert = direction === 'purchase' && Boolean(matchedAsset);

  const journalCode = direction === 'sale' ? 'VTES' : 'ACHT';
  let accountCode =
    direction === 'sale' ? (tvaRate === 0 ? '701101' : '701100') : '601100';
  if (isAssetAlert) {
    accountCode = /VEHICULE|CAMION|MOTO/.test(matchedAsset || '')
      ? '245100'
      : /ORDINATEUR|LAPTOP|SERVEUR|IMPRIMANTE/.test(matchedAsset || '')
        ? '244200'
        : '244100';
  }
  const thirdPartyAccount =
    direction === 'sale'
      ? buildThirdPartyAccount('411', clientNcc, clientName)
      : buildThirdPartyAccount('401', supplierNcc, supplierName);

  const arithmeticOk =
    totalTtc > 0 && Math.abs(totalHt + totalTva + otherTaxes - totalTtc) <= 2;

  const notes: string[] = [];
  if (isAssetAlert) notes.push(`Immobilisation potentielle (${matchedAsset}) — vérifier compte 24x`);
  if (!arithmeticOk) notes.push('Écart arithmétique détecté entre HT + TVA et Total à payer');
  if (tvaRate === 0) notes.push('Opération exonérée / TVA 0 %');

  return {
    filename: raw.filename,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    direction,
    supplier_name: supplierName,
    supplier_ncc: supplierNcc,
    client_name: clientName,
    client_ncc: clientNcc,
    payment_mode: paymentMode,
    total_ht: totalHt,
    total_tva: totalTva,
    other_taxes: otherTaxes,
    total_ttc: totalTtc,
    tva_category: tvaCategory,
    tva_rate: tvaRate,
    journal_code: journalCode,
    account_code: accountCode,
    third_party_account: thirdPartyAccount,
    is_asset_alert: isAssetAlert,
    arithmetic_ok: arithmeticOk,
    notes: notes.join(' · '),
    items,
  };
}

type ColumnMap = {
  invoiceNumber?: number;
  invoiceDate?: number;
  direction?: number;
  supplierName?: number;
  supplierNcc?: number;
  clientName?: number;
  clientNcc?: number;
  paymentMode?: number;
  totalHt?: number;
  totalTva?: number;
  otherTaxes?: number;
  totalTtc?: number;
  tvaCategory?: number;
  tvaRate?: number;
  designation?: number;
  genericNcc?: number;
  genericTiers?: number;
};

function detectColumnMap(headers: string[]): { map: ColumnMap; score: number } {
  const map: ColumnMap = {};
  let score = 0;

  headers.forEach((rawH, idx) => {
    const h = normKey(rawH);
    if (!h) return;

    if (
      map.invoiceNumber === undefined &&
      /(numero|num|n°|no|ref|reference|facture|invoice|fne|sticker)/.test(h) &&
      !/(ncc|client|fournisseur|compte|telephone|tel|rccm)/.test(h)
    ) {
      map.invoiceNumber = idx;
      score += 2;
      return;
    }
    if (map.invoiceDate === undefined && /(date|emission|emise|jour)/.test(h)) {
      map.invoiceDate = idx;
      score += 2;
      return;
    }
    if (
      map.direction === undefined &&
      /(sens|type|nature|operation|journal|categorie facture|invoice type)/.test(h) &&
      !/(tva|taxe|paiement)/.test(h)
    ) {
      map.direction = idx;
      score += 1;
      return;
    }
    if (
      map.supplierNcc === undefined &&
      /ncc/.test(h) &&
      /(fournisseur|emetteur|vendeur|seller|supplier|etablissement)/.test(h)
    ) {
      map.supplierNcc = idx;
      score += 2;
      return;
    }
    if (
      map.clientNcc === undefined &&
      /ncc/.test(h) &&
      /(client|acheteur|destinataire|buyer|customer)/.test(h)
    ) {
      map.clientNcc = idx;
      score += 2;
      return;
    }
    if (map.genericNcc === undefined && /(^ncc$|ncc tiers|numero cc|compte contribuable)/.test(h)) {
      map.genericNcc = idx;
      score += 1;
      return;
    }
    if (
      map.supplierName === undefined &&
      /(fournisseur|emetteur|vendeur|seller|supplier|etablissement|raison sociale emetteur)/.test(h) &&
      !/ncc/.test(h)
    ) {
      map.supplierName = idx;
      score += 2;
      return;
    }
    if (
      map.clientName === undefined &&
      /(client|acheteur|destinataire|buyer|customer|nom client)/.test(h) &&
      !/ncc/.test(h)
    ) {
      map.clientName = idx;
      score += 2;
      return;
    }
    if (
      map.genericTiers === undefined &&
      /(tiers|raison sociale|societe|entreprise|partenaire|nom$)/.test(h) &&
      !/ncc/.test(h)
    ) {
      map.genericTiers = idx;
      score += 1;
      return;
    }
    if (map.paymentMode === undefined && /(paiement|reglement|payment|mode)/.test(h)) {
      map.paymentMode = idx;
      score += 1;
      return;
    }
    if (
      map.totalHt === undefined &&
      /(^ht$|total ht|montant ht|hors taxe|base ht|sous total|net ht|amount ht)/.test(h)
    ) {
      map.totalHt = idx;
      score += 3;
      return;
    }
    if (
      map.tvaRate === undefined &&
      /(taux tva|taux taxe|vat rate|pourcentage tva|^taux$)/.test(h)
    ) {
      map.tvaRate = idx;
      score += 1;
      return;
    }
    if (
      map.tvaCategory === undefined &&
      /(regime tva|categorie tva|code tva|type tva|tax category)/.test(h)
    ) {
      map.tvaCategory = idx;
      score += 1;
      return;
    }
    if (
      map.totalTva === undefined &&
      /(^tva$|montant tva|total tva|vat|taxe tva)/.test(h) &&
      !/(taux|regime|categorie|code)/.test(h)
    ) {
      map.totalTva = idx;
      score += 3;
      return;
    }
    if (map.otherTaxes === undefined && /(autre taxe|autres taxes|airsi|timbre|other tax)/.test(h)) {
      map.otherTaxes = idx;
      score += 1;
      return;
    }
    if (
      map.totalTtc === undefined &&
      /(^ttc$|total ttc|montant ttc|total a payer|net a payer|a payer|total general|montant total|amount|total$)/.test(
        h,
      )
    ) {
      map.totalTtc = idx;
      score += 3;
      return;
    }
    if (
      map.designation === undefined &&
      /(designation|libelle|description|article|produit|objet|intitule)/.test(h)
    ) {
      map.designation = idx;
      score += 1;
    }
  });

  return { map, score };
}

function parseTabularRows(
  rows: unknown[][],
  filename: string,
  dossierNcc: string,
): ParsedFneInvoice[] {
  if (!rows.length) return [];

  // Scan first 10 rows to locate the actual table header row
  let headerIdx = 0;
  let best: { map: ColumnMap; score: number } = { map: {}, score: -1 };
  const limit = Math.min(rows.length, 10);
  for (let i = 0; i < limit; i++) {
    const candidate = (rows[i] || []).map((c) => cleanText(c));
    if (candidate.filter(Boolean).length < 2) continue;
    const res = detectColumnMap(candidate);
    if (res.score > best.score) {
      best = res;
      headerIdx = i;
    }
  }

  if (best.score < 3) return [];
  const { map } = best;
  const out: ParsedFneInvoice[] = [];

  for (let r = headerIdx + 1; r < rows.length; r++) {
    const row = rows[r];
    if (!Array.isArray(row) || !row.some((c) => cleanText(c))) continue;

    const cell = (idx?: number) => (idx !== undefined ? row[idx] : undefined);
    const invNo = cleanText(cell(map.invoiceNumber));
    // Skip grand total footer lines in Excel/CSV exports
    if (/^(total|sous-total|somme|grand total)/i.test(invNo)) continue;
    const firstNonEmpty = cleanText(row.find((c) => cleanText(c)));
    if (/^(total|sous-total|somme|grand total)/i.test(firstNonEmpty)) continue;

    const dirHint = cleanText(cell(map.direction));
    const supName = cleanText(cell(map.supplierName)) || cleanText(cell(map.genericTiers));
    const supNcc = cleanText(cell(map.supplierNcc)) || cleanText(cell(map.genericNcc));
    const cliName = cleanText(cell(map.clientName));
    const cliNcc = cleanText(cell(map.clientNcc));

    const parsed = finalizeStructuredFne(
      {
        filename,
        invoice_number: invNo,
        invoice_date: parseDateValue(cell(map.invoiceDate)),
        direction_hint: dirHint,
        supplier_name: supName,
        supplier_ncc: supNcc,
        client_name: cliName,
        client_ncc: cliNcc,
        payment_mode: cleanText(cell(map.paymentMode)),
        total_ht: parseAmountValue(cell(map.totalHt)),
        total_tva: parseAmountValue(cell(map.totalTva)),
        other_taxes: parseAmountValue(cell(map.otherTaxes)),
        total_ttc: parseAmountValue(cell(map.totalTtc)),
        tva_category: cleanText(cell(map.tvaCategory)),
        tva_rate: parseRateValue(cell(map.tvaRate)),
        designation: cleanText(cell(map.designation)),
      },
      dossierNcc,
    );
    if (parsed) out.push(parsed);
  }

  return out;
}

export function parseCsvText(rawText: string): string[][] {
  const text = rawText.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const firstLines = text
    .split('\n')
    .filter((l) => l.trim())
    .slice(0, 5)
    .join('\n');
  const semiCount = (firstLines.match(/;/g) || []).length;
  const commaCount = (firstLines.match(/,/g) || []).length;
  const tabCount = (firstLines.match(/\t/g) || []).length;
  const delim =
    tabCount > semiCount && tabCount > commaCount
      ? '\t'
      : semiCount >= commaCount
        ? ';'
        : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

function decodeTextBuffer(buf: Buffer): string {
  const utf8 = buf.toString('utf8');
  if (utf8.includes('\uFFFD')) {
    return buf.toString('latin1');
  }
  return utf8;
}

export function parseFneSpreadsheetBuffer(
  buffer: Buffer,
  filename: string,
  dossierNcc = '',
): ParsedFneInvoice[] {
  const wb = XLSX.read(buffer, { type: 'buffer', cellDates: true });
  const all: ParsedFneInvoice[] = [];
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const rows = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' }) as unknown[][];
    const parsed = parseTabularRows(rows, filename, dossierNcc);
    all.push(...parsed);
  }
  return all;
}

export function parseFneCsvBuffer(
  buffer: Buffer,
  filename: string,
  dossierNcc = '',
): ParsedFneInvoice[] {
  const text = decodeTextBuffer(buffer);
  const rows = parseCsvText(text);
  return parseTabularRows(rows, filename, dossierNcc);
}

function pickObj(obj: Record<string, any>, keys: string[]): unknown {
  if (!obj || typeof obj !== 'object') return undefined;
  const entries = Object.entries(obj);
  for (const target of keys) {
    const tn = normKey(target);
    for (const [k, v] of entries) {
      if (v !== undefined && v !== null && v !== '' && normKey(k) === tn) {
        return v;
      }
    }
  }
  return undefined;
}

function parseJsonRecord(
  rec: Record<string, any>,
  filename: string,
  dossierNcc: string,
): ParsedFneInvoice | null {
  const invObj =
    rec?.invoice && typeof rec.invoice === 'object' ? { ...rec, ...rec.invoice } : rec;
  const supplierObj =
    (invObj.supplier && typeof invObj.supplier === 'object' && invObj.supplier) ||
    (invObj.seller && typeof invObj.seller === 'object' && invObj.seller) ||
    (invObj.fournisseur && typeof invObj.fournisseur === 'object' && invObj.fournisseur) ||
    (invObj.emetteur && typeof invObj.emetteur === 'object' && invObj.emetteur) ||
    null;
  const clientObj =
    (invObj.client && typeof invObj.client === 'object' && invObj.client) ||
    (invObj.buyer && typeof invObj.buyer === 'object' && invObj.buyer) ||
    (invObj.customer && typeof invObj.customer === 'object' && invObj.customer) ||
    (invObj.destinataire && typeof invObj.destinataire === 'object' && invObj.destinataire) ||
    null;

  const rawItems = Array.isArray(invObj.items)
    ? invObj.items
    : Array.isArray(invObj.lines)
      ? invObj.lines
      : Array.isArray(invObj.lignes)
        ? invObj.lignes
        : [];
  const items = rawItems.slice(0, 50).map((it: any) => ({
    ref: cleanText(pickObj(it, ['reference', 'ref', 'code']) || '').slice(0, 24),
    designation: cleanText(
      pickObj(it, ['description', 'designation', 'libelle', 'name', 'label']) || '',
    ).slice(0, 140),
    amount_ht: parseAmountValue(
      pickObj(it, ['amount', 'amountHt', 'montantHt', 'totalHt', 'price', 'total']),
    ),
  }));

  const supplierName =
    cleanText(
      pickObj(invObj, [
        'supplierName',
        'sellerName',
        'fournisseur',
        'emetteur',
        'establishment',
        'etablissement',
      ]),
    ) ||
    cleanText(
      supplierObj
        ? pickObj(supplierObj, ['companyName', 'name', 'nom', 'raisonSociale', 'title'])
        : '',
    );

  const supplierNcc =
    cleanText(pickObj(invObj, ['supplierNcc', 'sellerNcc', 'nccFournisseur', 'nccEmetteur', 'ncc'])) ||
    cleanText(supplierObj ? pickObj(supplierObj, ['ncc', 'taxId', 'nif']) : '');

  const clientName =
    cleanText(
      pickObj(invObj, ['clientCompanyName', 'clientName', 'buyerName', 'client', 'destinataire']),
    ) ||
    cleanText(
      clientObj ? pickObj(clientObj, ['companyName', 'name', 'nom', 'raisonSociale']) : '',
    );

  const clientNcc =
    cleanText(pickObj(invObj, ['clientNcc', 'buyerNcc', 'nccClient', 'nccDestinataire'])) ||
    cleanText(clientObj ? pickObj(clientObj, ['ncc', 'taxId', 'nif']) : '');

  return finalizeStructuredFne(
    {
      filename,
      invoice_number: cleanText(
        pickObj(invObj, ['reference', 'invoiceNumber', 'invoice_number', 'numero', 'number', 'fneNumber']),
      ),
      invoice_date: parseDateValue(
        pickObj(invObj, ['date', 'invoiceDate', 'invoice_date', 'createdAt', 'dateEmission', 'issuedAt']),
      ),
      direction_hint: cleanText(
        pickObj(invObj, ['direction', 'sens', 'invoiceType', 'type', 'journal']),
      ),
      supplier_name: supplierName,
      supplier_ncc: supplierNcc,
      client_name: clientName,
      client_ncc: clientNcc,
      payment_mode: cleanText(
        pickObj(invObj, ['paymentMethod', 'payment_mode', 'modePaiement', 'paymentMode']),
      ),
      total_ht: parseAmountValue(
        pickObj(invObj, ['totalHt', 'total_ht', 'amountHt', 'montantHt', 'subtotal', 'subTotal']),
      ),
      total_tva: parseAmountValue(
        pickObj(invObj, ['vatAmount', 'totalTva', 'total_tva', 'montantTva', 'tva', 'vat']),
      ),
      other_taxes: parseAmountValue(
        pickObj(invObj, ['otherTaxes', 'other_taxes', 'autresTaxes', 'airsi']),
      ),
      total_ttc: parseAmountValue(
        pickObj(invObj, [
          'totalTtc',
          'total_ttc',
          'totalToPay',
          'amount',
          'totalAmount',
          'montantTtc',
          'totalAPayer',
          'total',
        ]),
      ),
      tva_category: cleanText(pickObj(invObj, ['tvaCategory', 'tva_category', 'regimeTva', 'taxCategory'])),
      tva_rate: parseRateValue(pickObj(invObj, ['tvaRate', 'tva_rate', 'vatRate', 'tauxTva'])),
      designation: cleanText(pickObj(invObj, ['designation', 'description', 'libelle'])),
      items,
    },
    dossierNcc,
  );
}

export function parseFneJsonBuffer(
  buffer: Buffer,
  filename: string,
  dossierNcc = '',
): ParsedFneInvoice[] {
  const raw = JSON.parse(decodeTextBuffer(buffer));
  let records: any[] = [];
  if (Array.isArray(raw)) {
    records = raw;
  } else if (raw && typeof raw === 'object') {
    const nested =
      raw.invoices || raw.factures || raw.data || raw.items || raw.results || raw.records;
    if (Array.isArray(nested)) records = nested;
    else records = [raw];
  }
  const out: ParsedFneInvoice[] = [];
  for (const rec of records.slice(0, 5000)) {
    if (!rec || typeof rec !== 'object') continue;
    const parsed = parseJsonRecord(rec, filename, dossierNcc);
    if (parsed) out.push(parsed);
  }
  return out;
}

function xmlTag(block: string, names: string[]): string {
  for (const name of names) {
    const re = new RegExp(`<(?:[a-z0-9_-]+:)?${name}\\b[^>]*>([\\s\\S]*?)<\\/(?:[a-z0-9_-]+:)?${name}>`, 'i');
    const m = block.match(re);
    if (m?.[1]) {
      const stripped = m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1').replace(/<[^>]+>/g, ' ');
      const txt = cleanText(stripped);
      if (txt) return txt;
    }
  }
  return '';
}

export function parseFneXmlBuffer(
  buffer: Buffer,
  filename: string,
  dossierNcc = '',
): ParsedFneInvoice[] {
  const xml = decodeTextBuffer(buffer);
  const blocks: string[] = [];
  const blockRe = /<(?:[a-z0-9_-]+:)?(facture|invoice|fne|document)\b[^>]*>[\s\S]*?<\/(?:[a-z0-9_-]+:)?\1>/gi;
  let m: RegExpExecArray | null;
  while ((m = blockRe.exec(xml)) !== null) {
    blocks.push(m[0]);
    if (blocks.length >= 5000) break;
  }
  if (!blocks.length && xml.includes('<')) blocks.push(xml);

  const out: ParsedFneInvoice[] = [];
  for (const b of blocks) {
    const supplierBlock =
      b.match(/<(?:fournisseur|emetteur|supplier|seller)\b[^>]*>[\s\S]*?<\/(?:fournisseur|emetteur|supplier|seller)>/i)?.[0] ||
      '';
    const clientBlock =
      b.match(/<(?:client|destinataire|buyer|customer)\b[^>]*>[\s\S]*?<\/(?:client|destinataire|buyer|customer)>/i)?.[0] ||
      '';

    const parsed = finalizeStructuredFne(
      {
        filename,
        invoice_number: xmlTag(b, ['reference', 'numero', 'invoiceNumber', 'numFacture', 'idFacture', 'fneNumber']),
        invoice_date: parseDateValue(xmlTag(b, ['date', 'dateEmission', 'invoiceDate', 'issuedAt'])),
        direction_hint: xmlTag(b, ['sens', 'direction', 'typeFacture', 'invoiceType', 'type']),
        supplier_name:
          xmlTag(supplierBlock, ['nom', 'raisonSociale', 'name', 'companyName']) ||
          xmlTag(b, ['nomFournisseur', 'supplierName', 'fournisseur', 'emetteur']),
        supplier_ncc:
          xmlTag(supplierBlock, ['ncc', 'nif', 'taxId']) ||
          xmlTag(b, ['nccFournisseur', 'supplierNcc', 'nccEmetteur']),
        client_name:
          xmlTag(clientBlock, ['nom', 'raisonSociale', 'name', 'companyName']) ||
          xmlTag(b, ['nomClient', 'clientName', 'client']),
        client_ncc:
          xmlTag(clientBlock, ['ncc', 'nif', 'taxId']) ||
          xmlTag(b, ['nccClient', 'clientNcc']),
        payment_mode: xmlTag(b, ['modePaiement', 'paymentMethod', 'paymentMode']),
        total_ht: parseAmountValue(xmlTag(b, ['totalHt', 'montantHt', 'amountHt', 'ht'])),
        total_tva: parseAmountValue(xmlTag(b, ['totalTva', 'montantTva', 'vatAmount', 'tva'])),
        other_taxes: parseAmountValue(xmlTag(b, ['autresTaxes', 'otherTaxes', 'airsi'])),
        total_ttc: parseAmountValue(xmlTag(b, ['totalAPayer', 'totalTtc', 'montantTtc', 'totalToPay', 'ttc'])),
        tva_category: xmlTag(b, ['categorieTva', 'regimeTva', 'tvaCategory']),
        tva_rate: parseRateValue(xmlTag(b, ['tauxTva', 'vatRate', 'tvaRate'])),
        designation: xmlTag(b, ['designation', 'description', 'libelle']),
      },
      dossierNcc,
    );
    if (parsed) out.push(parsed);
  }
  return out;
}

export async function parseFneUploadedFile(
  file: { buffer: Buffer; originalname?: string; mimetype?: string },
  dossierNcc: string,
  pdfParseFn: (buf: Buffer) => Promise<{ text?: string }>,
  depth = 0,
): Promise<ParsedFneInvoice[]> {
  if (!file?.buffer?.length) return [];
  const filename = String(file.originalname || 'facture.pdf').slice(0, 180);
  const lower = filename.toLowerCase();
  const mime = String(file.mimetype || '').toLowerCase();

  // 1. Archive ZIP (export massif DGI contenant PDFs, Excel, CSV, JSON, XML)
  if ((lower.endsWith('.zip') || mime.includes('zip')) && depth === 0) {
    const zip = await JSZip.loadAsync(file.buffer);
    const entries = Object.values(zip.files).filter(
      (e) =>
        !e.dir &&
        !e.name.startsWith('__MACOSX/') &&
        !e.name.split('/').some((seg) => seg.startsWith('.')) &&
        /\.(pdf|xlsx|xls|csv|txt|json|xml)$/i.test(e.name),
    );
    const results: ParsedFneInvoice[] = [];
    const CONCURRENCY = 6;
    const limited = entries.slice(0, MAX_ZIP_ENTRIES);
    for (let i = 0; i < limited.length; i += CONCURRENCY) {
      const slice = limited.slice(i, i + CONCURRENCY);
      const batch = await Promise.all(
        slice.map(async (entry) => {
          try {
            const buf = await entry.async('nodebuffer');
            if (!buf.length || buf.length > MAX_ZIP_ENTRY_BYTES) return [];
            const baseName = entry.name.split('/').pop() || entry.name;
            return await parseFneUploadedFile(
              { buffer: buf, originalname: baseName },
              dossierNcc,
              pdfParseFn,
              depth + 1,
            );
          } catch {
            return [];
          }
        }),
      );
      for (const list of batch) results.push(...list);
    }
    return results;
  }

  // 2. Excel (.xlsx / .xls)
  if (lower.endsWith('.xlsx') || lower.endsWith('.xls') || mime.includes('spreadsheet') || mime.includes('excel')) {
    try {
      return parseFneSpreadsheetBuffer(file.buffer, filename, dossierNcc);
    } catch {
      return [];
    }
  }

  // 3. CSV / Texte tabulaire (.csv / .txt)
  if (lower.endsWith('.csv') || lower.endsWith('.txt') || mime.includes('csv') || mime === 'text/plain') {
    try {
      return parseFneCsvBuffer(file.buffer, filename, dossierNcc);
    } catch {
      return [];
    }
  }

  // 4. JSON (.json)
  if (lower.endsWith('.json') || mime.includes('json')) {
    try {
      return parseFneJsonBuffer(file.buffer, filename, dossierNcc);
    } catch {
      return [];
    }
  }

  // 5. XML (.xml)
  if (lower.endsWith('.xml') || mime.includes('xml')) {
    try {
      return parseFneXmlBuffer(file.buffer, filename, dossierNcc);
    } catch {
      return [];
    }
  }

  // 6. PDF natif FNE DGI (par défaut)
  let rawText = '';
  try {
    const pdfData = await pdfParseFn(file.buffer);
    rawText = pdfData?.text || '';
  } catch {
    rawText = '';
  }
  const parsed = parseFneInvoiceText(rawText, filename, dossierNcc) as ParsedFneInvoice & {
    _sourceBuffer?: Buffer;
    _sourceMimeType?: string;
  };
  if (file.buffer.length <= 5 * 1024 * 1024) {
    parsed._sourceBuffer = file.buffer;
    parsed._sourceMimeType = 'application/pdf';
  }
  return [parsed];
}
