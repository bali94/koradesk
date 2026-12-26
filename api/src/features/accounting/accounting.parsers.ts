export {
  buildMissionLetterDocx,
  buildMissionLetterPdf,
  DEFAULT_GENERAL_CONDITIONS_TEXT,
  LogoAsset,
  MissionLetterMedia,
  normalizeBrandHex,
  numberToFrenchWords,
} from './mission-letter.generator';
export {
  parseFneCsvBuffer,
  parseFneJsonBuffer,
  parseFneSpreadsheetBuffer,
  parseFneUploadedFile,
  parseFneXmlBuffer,
} from './fne-formats.parser';
export {
  buildFneAnalysisPdf,
  buildFneAnomaliesPdf,
  computeFneBatchAnalysis,
  FneBatchAnalysis,
} from './accounting.analytics';
export {
  BankStatementAnalysis,
  buildBankAnalysisPdf,
  computeBankStatementAnalysis,
} from './bank.analytics';

export type FneLineItem = {
  ref: string;
  designation: string;
  amount_ht: number;
};

export type ParsedFneInvoice = {
  filename: string;
  invoice_number: string;
  invoice_date: string;
  direction: 'purchase' | 'sale';
  supplier_name: string;
  supplier_ncc: string;
  client_name: string;
  client_ncc: string;
  payment_mode: string;
  total_ht: number;
  total_tva: number;
  other_taxes: number;
  total_ttc: number;
  tva_category: string;
  tva_rate: number;
  journal_code: string;
  account_code: string;
  third_party_account: string;
  is_asset_alert: boolean;
  arithmetic_ok: boolean;
  notes: string;
  items: FneLineItem[];
};

export type BankOperation = {
  index: number;
  date: string;
  value_date: string;
  description: string;
  reference: string;
  cheque_number: string;
  debit: number;
  credit: number;
  suggested_account: string;
  stamp_duty: number;
  category: string;
  page?: number;
};

export type ParsedBankStatement = {
  filename: string;
  bank_name: string;
  account_number: string;
  client_name: string;
  period_label: string;
  pages_found: number;
  pages_expected: number;
  missing_pages: number[];
  is_scanned: boolean;
  total_debit: number;
  total_credit: number;
  stated_debit: number | null;
  stated_credit: number | null;
  closing_balance: number | null;
  operations: BankOperation[];
};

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

function parseFrenchAmount(raw: string | undefined | null): number {
  if (!raw) return 0;
  const cleaned = raw
    .replace(/\u00a0/g, ' ')
    .replace(/[^0-9,.\-]/g, '')
    .trim();
  if (!cleaned) return 0;
  // Handle "642,242,105.00" or "2 400 000" or "73 220" or "12,500" or OCR "1.123 232 163"
  if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(cleaned)) {
    return Math.round(parseFloat(cleaned.replace(/,/g, '')));
  }
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(cleaned)) {
    return Math.round(parseFloat(cleaned.replace(/\./g, '').replace(',', '.')));
  }
  // OCR speck / mixed space+dot thousands separator (e.g. "1.123 232 163" -> "1.123232163")
  if (/^\d+[.,]\d{3,}$/.test(cleaned)) {
    return Math.round(parseFloat(cleaned.replace(/[.,]/g, '')));
  }
  const normalized = cleaned.replace(/,/g, '.');
  const val = parseFloat(normalized);
  return isNaN(val) ? 0 : Math.round(val);
}

function cleanSpaces(s: string): string {
  return (s || '').replace(/\s+/g, ' ').trim();
}

export function normalizeNcc(ncc: string | undefined | null): string {
  return (ncc || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function buildThirdPartyAccount(prefix: '401' | '411', ncc: string, name: string): string {
  const cleanNcc = normalizeNcc(ncc);
  if (cleanNcc) {
    return `${prefix}${cleanNcc.slice(0, 7)}`;
  }
  const slug = (name || 'TIERS').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  return `${prefix}${slug || '0000'}`;
}

export function parseFneInvoiceText(
  rawText: string,
  filename: string,
  dossierNcc = '',
): ParsedFneInvoice {
  const text = (rawText || '').replace(/\r/g, '');
  const lines = text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

  // Split around "Client" marker so supplier NCC & client NCC never collide
  const clientMarkerIdx = lines.findIndex((l) => /^Client$/i.test(l));
  const headerLines = clientMarkerIdx > 0 ? lines.slice(0, clientMarkerIdx) : lines.slice(0, 20);
  const clientLines =
    clientMarkerIdx > 0 ? lines.slice(clientMarkerIdx, clientMarkerIdx + 10) : [];

  const supplierName =
    headerLines.find(
      (l) =>
        !/^(NCC|Régime|Centre|RCCM|Références|Établissement|Adresse|Nº|Mail|Nom|Date|Mode|Facture)/i.test(
          l,
        ),
    ) ||
    cleanSpaces(headerLines.find((l) => /^Établissement\s*:/i.test(l))?.split(':').slice(1).join(':') || '') ||
    'Fournisseur inconnu';

  const supplierNccMatch = headerLines.join('\n').match(/NCC\s*:\s*([A-Z0-9]+)/i);
  const supplierNcc = normalizeNcc(supplierNccMatch?.[1] || '');

  const clientBlock = clientLines.join('\n');
  const clientNameMatch = clientBlock.match(/Nom\s*:\s*([^\n]+)/i);
  const clientName = cleanSpaces(clientNameMatch?.[1] || '');
  const clientNccMatch = clientBlock.match(/NCC\s*:\s*([A-Z0-9]+)/i);
  const clientNcc = normalizeNcc(clientNccMatch?.[1] || '');

  const invoiceNoMatch = text.match(
    /Facture\s+(?:de\s+vente|d['’]avoir|d['’]acompte)?\s*N[º°o]?\s*([A-Z0-9\-]+)/i,
  );
  const invoiceNumber = cleanSpaces(invoiceNoMatch?.[1] || '');

  const dateMatch = text.match(/Date\s+et\s+heure\s*:\s*(\d{2}\/\d{2}\/\d{4})/i);
  let invoiceDate = '';
  if (dateMatch?.[1]) {
    const [dd, mm, yyyy] = dateMatch[1].split('/');
    invoiceDate = `${yyyy}-${mm}-${dd}`;
  }

  const paymentMatch = text.match(/Mode\s+de\s+paiement\s*:\s*([^\n]+)/i);
  const paymentMode = cleanSpaces(paymentMatch?.[1] || '');

  const totalHtAfterDiscountMatch = text.match(
    /TOTAL\s+HT\s+APR[ÈE]S\s+REMISE\s*[:.]?\s*([0-9][0-9\s.,]*)/i,
  );
  const totalHtBrutMatch = text.match(/TOTAL\s+HT(?!\s+APR[ÈE]S)\s*[:.]?\s*([0-9][0-9\s.,]*)/i);
  const remiseMatch = text.match(/\nREMISE\s*[:.]?\s*([0-9][0-9\s.,]*)/i);
  const tvaMatch = text.match(/\nTVA\s*[:.]?\s*([0-9][0-9\s.,]*)/i);
  const totalTtcMatch = text.match(/TOTAL\s+TTC\s*[:.]?\s*([0-9][0-9\s.,]*)/i);
  const otherTaxesMatch = text.match(/AUTRES\s+TAXES\s*[:.]?\s*([0-9][0-9\s.,]*)/i);
  const totalPayMatch = text.match(/TOTAL\s+A\s+PAYER\s*[:.]?\s*([0-9][0-9\s.,]*)/i);

  const totalHtBrut = parseFrenchAmount(totalHtBrutMatch?.[1]);
  const totalHtAfterDiscount = parseFrenchAmount(totalHtAfterDiscountMatch?.[1]);
  const remiseAmount = parseFrenchAmount(remiseMatch?.[1]);
  const totalTva = parseFrenchAmount(tvaMatch?.[1]);
  const otherTaxes = parseFrenchAmount(otherTaxesMatch?.[1]);
  const totalTtc = parseFrenchAmount(totalPayMatch?.[1] || totalTtcMatch?.[1]);

  // SYSCOHADA: commercial discounts on the initial invoice are netted directly into HT (Net commercial)
  const totalHt =
    totalHtAfterDiscount > 0
      ? totalHtAfterDiscount
      : remiseAmount > 0 &&
          totalHtBrut > remiseAmount &&
          Math.abs(totalHtBrut - remiseAmount + totalTva + otherTaxes - totalTtc) <= 2
        ? totalHtBrut - remiseAmount
        : totalHtBrut;

  // TVA category from RESUME DE LA FACTURE
  let tvaCategory = 'TVA normal 18% - A';
  let tvaRate = 18;
  const resumeIdx = text.search(/RESUME\s+DE\s+LA\s+FACTURE/i);
  if (resumeIdx >= 0) {
    const resumeSlice = text.slice(resumeIdx);
    const catMatch = resumeSlice.match(/(TVA[^\n]*?-\s*[A-Z])/i);
    if (catMatch?.[1]) {
      tvaCategory = cleanSpaces(catMatch[1]);
    }
    const rateMatch = resumeSlice.match(/(\d{1,2}(?:[.,]\d{1,2})?)%/);
    if (rateMatch?.[1]) {
      tvaRate = parseFloat(rateMatch[1].replace(',', '.'));
    } else if (/00,00%|exo/i.test(tvaCategory)) {
      tvaRate = 0;
    }
  } else if (totalTva === 0) {
    tvaCategory = 'Exonéré 0%';
    tvaRate = 0;
  }

  // Extract product lines roughly between table header and TOTAL HT
  const items: FneLineItem[] = [];
  const tableStart = text.search(/Montant\s+HT/i);
  const tableEnd = text.search(/TOTAL\s+HT/i);
  const tableBody =
    tableStart >= 0 && tableEnd > tableStart ? text.slice(tableStart + 10, tableEnd).trim() : '';
  if (tableBody) {
    const chunks = tableBody.split(/\n(?=[A-Z0-9_\-]{3,})/);
    for (const chunk of chunks) {
      const compact = cleanSpaces(chunk);
      if (compact.length < 6) continue;
      const amtMatch = compact.match(/([0-9]{1,3}(?:\s[0-9]{3})+|[0-9]{4,})$/);
      items.push({
        ref: compact.split(' ')[0].slice(0, 24),
        designation: compact.slice(0, 140),
        amount_ht: amtMatch ? parseFrenchAmount(amtMatch[1]) : 0,
      });
    }
  }

  // Determine direction (purchase vs sale) using dossier NCC
  const cleanDossierNcc = normalizeNcc(dossierNcc);
  let direction: 'purchase' | 'sale' = 'purchase';
  if (cleanDossierNcc) {
    if (supplierNcc && supplierNcc === cleanDossierNcc) {
      direction = 'sale';
    } else if (clientNcc && clientNcc === cleanDossierNcc) {
      direction = 'purchase';
    }
  }

  // Detect potential fixed asset (immobilisation), avoiding false positives like "LESSIVE MACHINE"
  const upperBody = (tableBody + ' ' + supplierName)
    .toUpperCase()
    .replace(/LESSIVE\s+MACHINE|POUDRE\s+MACHINE|SAVON\s+MACHINE/g, '');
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
    filename,
    invoice_number: invoiceNumber,
    invoice_date: invoiceDate,
    direction,
    supplier_name: cleanSpaces(supplierName),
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

export function suggestBankLedgerAccount(bankName: string | undefined | null): string {
  const upper = (bankName || '').toUpperCase();
  if (/NSIA/.test(upper)) return '521102';
  if (/ORABANK/.test(upper)) return '521103';
  if (/BGFI/.test(upper)) return '521104';
  if (/SGCI|SOCIETE\s+GENERALE/.test(upper)) return '521105';
  if (/CORIS/.test(upper)) return '521106';
  return '521100';
}

function suggestBankAccount(description: string, isDebit: boolean): { account: string; category: string; stampDuty: number } {
  const upper = (description || '').toUpperCase();
  const hasStamp = /100\s*F\s*TIMBRE|TIMBRE/.test(upper);
  if (/TAXE\s+DUE|TOB|TVA/.test(upper)) {
    return { account: '445400', category: 'TOB / Taxe bancaire', stampDuty: 0 };
  }
  if (/CHQ\s+IMPAYE|EFFET|IMPAYE/.test(upper)) {
    return { account: '631200', category: 'Frais sur effets / chèques impayés', stampDuty: 0 };
  }
  if (/AGIOS|INTERET/.test(upper)) {
    return { account: '674800', category: 'Agios & intérêts bancaires', stampDuty: 0 };
  }
  if (/FRAIS|COMMISSION|TENUE\s+DE\s+COMPTE|DEMANDE\s+RELEVE|CRPDANT|CORRESPDT|DOM\s+IMP|DEBIT\s+DIVERS/.test(upper)) {
    return { account: '631800', category: 'Frais & commissions bancaires', stampDuty: 0 };
  }
  if (/TRANSFERT\s+EN\s+DEVISE/.test(upper)) {
    return { account: '401100', category: 'Transfert en devise', stampDuty: 0 };
  }
  if (/PAIEMENT\s+CHEQUE|RETRAIT\s+CHEQ|RET\.\s*DEPL\.\s*CHEQ|CHQ|CHEQUE/.test(upper) && isDebit) {
    return { account: '401100', category: 'Règlement fournisseur (chèque)', stampDuty: 0 };
  }
  if (/REMISE\s+CHEQUE|VERSEMENT|VIREMENT\s+RECU|VIR\s+RECU|RGLT\s+FACTURE|RCL\d|CREDIT\s+DIVERS/.test(upper) && !isDebit) {
    return {
      account: '411100',
      category: hasStamp ? 'Versement client (dont 100 F timbre)' : 'Encaissement client',
      stampDuty: hasStamp ? 100 : 0,
    };
  }
  if (/VIREMENT\s+EMIS/.test(upper)) {
    return { account: '401100', category: 'Virement émis', stampDuty: 0 };
  }
  if (/CNPS/.test(upper)) return { account: '431300', category: 'CNPS / Social', stampDuty: 0 };
  if (/DGI|IMPOT/.test(upper)) return { account: '442000', category: 'Impôts & Taxes (DGI)', stampDuty: 0 };
  if (/CIE/.test(upper)) return { account: '605200', category: 'Électricité (CIE)', stampDuty: 0 };
  if (/SODECI/.test(upper)) return { account: '605100', category: 'Eau (SODECI)', stampDuty: 0 };
  return {
    account: isDebit ? '401100' : '411100',
    category: isDebit ? 'Décaissement' : 'Encaissement',
    stampDuty: hasStamp ? 100 : 0,
  };
}

function normalizeBankDate(raw: string): string {
  const clean = cleanSpaces(raw).toUpperCase();
  // DD/MM/YYYY
  const dmy = clean.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (dmy) return `${dmy[3]}-${dmy[2]}-${dmy[1]}`;
  // YYYY-MM-DD
  if (/^\d{4}-\d{2}-\d{2}$/.test(clean)) return clean;
  // DD MMM YY (ex: 01 SEP 26)
  const months: Record<string, string> = {
    JAN: '01', FEV: '02', FEB: '02', MAR: '03', AVR: '04', APR: '04',
    MAI: '05', MAY: '05', JUN: '06', JUI: '06', JUL: '07', AOU: '08', AUG: '08',
    SEP: '09', OCT: '10', NOV: '11', DEC: '12',
  };
  const m = clean.match(/(\d{1,2})\s+([A-Z]{3})\s+(\d{2,4})/);
  if (m && months[m[2]]) {
    const year = m[3].length === 2 ? `20${m[3]}` : m[3];
    return `${year}-${months[m[2]]}-${m[1].padStart(2, '0')}`;
  }
  return clean;
}

function fixOcrNumericToken(raw: string): string {
  return raw
    .replace(/[Il|!]/g, '1')
    .replace(/[Oo]/g, '0')
    .replace(/[Ss]/g, '5')
    .replace(/B/g, '8');
}

function fixOcrDateToken(raw: string): string {
  const fixed = raw.replace(/[Il|!]/g, '1').replace(/[Oo]/g, '0');
  const m = fixed.match(/(\d{2})\/(\d{2})\/(\d{2,4})/);
  if (!m) return '';
  const year = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${m[1]}/${m[2]}/${year}`;
}

function parseOcrAmountCell(raw: string): number | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  if (!/^[-+]?[0-9Il|!Oo.,\s]+$/.test(trimmed)) return null;
  const fixed = fixOcrNumericToken(trimmed);
  const digitsOnly = fixed.replace(/[^\d]/g, '');
  if (!digitsOnly || digitsOnly.length > 12) return null;
  const val = parseFrenchAmount(fixed);
  return Number.isFinite(val) && val > 0 ? val : null;
}

function extractTrailingAmounts(segment: string): number[] {
  const out: number[] = [];
  const cells = segment.includes('\t')
    ? segment.split('\t').map((c) => c.trim()).filter(Boolean)
    : [];
  if (cells.length >= 2) {
    for (const c of cells) {
      const n = parseOcrAmountCell(c);
      if (n !== null) out.push(n);
    }
    if (out.length) return out;
  }
  const normalized = segment
    .replace(/(?<=\s|^)[Il|!](?=\s?\d{3}\b)/g, '1')
    .replace(/(?<=\d)[Il|!](?=\d)/g, '1')
    .replace(/(?<=\d)[Oo](?=\d)/g, '0');
  const numRegex = /\b\d{1,3}(?:[\s,.]\d{3})+(?:[,.]\d{2})?\b|\b\d{3,11}\b/g;
  for (const m of normalized.matchAll(numRegex)) {
    const val = parseFrenchAmount(m[0]);
    if (val > 0) out.push(val);
  }
  return out;
}

export function parseBankStatementText(
  rawText: string,
  numPages: number,
  filename: string,
): ParsedBankStatement {
  const text = (rawText || '').replace(/\r/g, '');

  // Detect Bank Name (all major Ivory Coast / UEMOA banks)
  let bankName = 'Banque non identifiée';
  if (/BANQUE\s+ATLANTIQUE|BACI/i.test(text)) bankName = 'Banque Atlantique Côte d’Ivoire (BACI)';
  else if (/CORIS\s*BANK|CORICIAB|CI166/i.test(text)) bankName = 'Coris Bank International CI';
  else if (/SGBCI|SGCI|SOCIETE\s+GENERALE/i.test(text)) bankName = 'Société Générale CI (SGCI)';
  else if (/NSIA\s+BANQUE/i.test(text)) bankName = 'NSIA Banque CI';
  else if (/ECOBANK/i.test(text)) bankName = 'Ecobank Côte d’Ivoire';
  else if (/SIB\b|SOCIETE\s+IVOIRIENNE\s+DE\s+BANQUE/i.test(text)) bankName = 'SIB';
  else if (/BNI\b|BANQUE\s+NATIONALE/i.test(text)) bankName = 'BNI';
  else if (/UBA\b|UNITED\s+BANK\s+FOR\s+AFRICA/i.test(text)) bankName = 'UBA Côte d’Ivoire';
  else if (/BANK\s+OF\s+AFRICA|\bBOA\b/i.test(text)) bankName = 'Bank of Africa CI (BOA)';
  else if (/BRIDGE\s+BANK/i.test(text)) bankName = 'Bridge Bank Group CI';
  else if (/ORABANK/i.test(text)) bankName = 'Orabank Côte d’Ivoire';
  else if (/VERSUS\s+BANK/i.test(text)) bankName = 'Versus Bank';
  else if (/AFRILAND/i.test(text)) bankName = 'Afriland First Bank CI';

  const acctExplicit = text.match(
    /(?:N[°o]\s*(?:de\s*)?compte|COMPTES?\s+COURANTS?\s+N[°o]?)\s*[:.]?\s*([0-9Il|\s-]{8,24})/i,
  );
  const accountNumber = acctExplicit
    ? cleanSpaces(fixOcrNumericToken(acctExplicit[1])).replace(/\s*-\s*/g, '-')
    : (text.match(/\b(\d{10,16})\b/)?.[1] || '');

  const clientMatch =
    text.match(/TITULAIRE\s+DU\s+COMPTE\s*[:.]?[ \t]*\n?[ \t]*([A-Z0-9][A-Z0-9 \-&'.]{2,65})/i) ||
    text.match(/CLIEN[TÏ]\s*[:.]?[ \t]*\n+[ \t]*([A-Z0-9][A-Z0-9 \-&'.]{2,60})/i);
  const clientName = cleanSpaces(clientMatch?.[1] || '');

  const periodMatchDmy = text.match(
    /(?:du|p[ée]riode\s*[:.]?\s*du)\s+([0-9Il|]{2}\/[0-9Il|]{2}\/[0-9Il|]{4})\s+au\s+([0-9Il|]{2}\/[0-9Il|]{2}\/[0-9Il|]{4})/i,
  );
  const periodMatchAlpha = text.match(
    /(\d{2}\s+[A-Z]{3}\s+\d{4})\s+(?:Au\s+)?(\d{2}\s+[A-Z]{3}\s+\d{4})/i,
  );
  const periodLabel = periodMatchDmy
    ? `${fixOcrDateToken(periodMatchDmy[1])} → ${fixOcrDateToken(periodMatchDmy[2])}`
    : periodMatchAlpha
      ? `${periodMatchAlpha[1]} → ${periodMatchAlpha[2]}`
      : (text.match(/\d{2}\s+(?:JAN|FEV|MAR|AVR|MAI|JUN|JUL|AOU|SEP|OCT|NOV|DEC)\s+\d{4}/i)?.[0] || '');

  // Detect Page X / Y markers (handles "Page 4 / 9", noisy OCR "419", and footer "1 / 2")
  const foundPages = new Set<number>();
  let expectedPages = numPages;
  const pageBlocks = [
    ...text.matchAll(/Page[\s\S]{0,80}?(\d{1,3})\s*(?:\/|l|t|I|\|)\s*(\d{1,3})/gi),
    ...text.matchAll(/(?:^|\n)\s*([0-9Il|]{1,3})\s*\/\s*([0-9Il|]{1,3})\s*(?=\n|$)/g),
  ];
  for (const m of pageBlocks) {
    const p = parseInt(fixOcrNumericToken(m[1]), 10);
    const total = parseInt(fixOcrNumericToken(m[2]), 10);
    if (p >= 1 && total >= p && total <= 300) {
      foundPages.add(p);
      if (total > expectedPages) expectedPages = total;
    }
  }
  const noisyBlocks = [...text.matchAll(/Page[\s\S]{0,80}?\n([1-9])1([1-9])(?=\s|$|\d{2}\s+[a-zA-Z])/gi)];
  for (const m of noisyBlocks) {
    const p = parseInt(m[1], 10);
    const total = parseInt(m[2], 10);
    if (p >= 1 && total >= p && total <= 9) {
      foundPages.add(p);
      if (total > expectedPages) expectedPages = total;
    }
  }

  const missingPages: number[] = [];
  if (foundPages.size >= 2 && expectedPages > foundPages.size) {
    for (let i = 1; i <= expectedPages; i++) {
      if (!foundPages.has(i)) missingPages.push(i);
    }
  }

  // Detect stated summary totals (BACI format + Coris Bank / standard format)
  let statedDebit: number | null = null;
  let statedCredit: number | null = null;
  let closingBalance: number | null = null;
  let openingBalance: number | null = null;

  const openMatch = text.match(/Solde\s+pr[ée]c[ée]dent[^\n]*?([0-9Il|][0-9Il|\s,.]{2,20})/i);
  if (openMatch) {
    const amts = extractTrailingAmounts(openMatch[0]);
    if (amts.length) openingBalance = amts[amts.length - 1];
  }

  const totalMvtMatch = text.match(/Total\s+des\s+mouvements[^\n]*/i);
  if (totalMvtMatch) {
    const amts = extractTrailingAmounts(totalMvtMatch[0]);
    if (amts.length >= 2) {
      statedDebit = amts[0];
      statedCredit = amts[1];
    } else if (amts.length === 1) {
      statedDebit = amts[0];
    }
  }

  const soldeAuMatch = text.match(/Solde\s+au\s*[:.]?[^\n]*/i);
  if (soldeAuMatch) {
    const afterDate = soldeAuMatch[0].replace(/Solde\s+au\s*[:.]?\s*[0-9Il|/]{6,12}/i, '');
    const amts = extractTrailingAmounts(afterDate);
    if (amts.length) closingBalance = amts[amts.length - 1];
  }

  if (statedDebit === null && statedCredit === null) {
    const summaryMatch = text.match(
      /M[o0]n[tl]an[tl][\s\S]{0,160}?(\d[\d,.O@]{5,20})\s+(\d[\d,.O@]{5,20})\s+(\d[\d,.O@]{4,20})/i,
    );
    if (summaryMatch) {
      const cleanAmt = (s: string) =>
        parseFrenchAmount(s.replace(/O/g, '0').replace(/@/g, '00'));
      const d = cleanAmt(summaryMatch[1]);
      const c = cleanAmt(summaryMatch[2]);
      const s = cleanAmt(summaryMatch[3]);
      if (d > 0) statedDebit = d;
      if (c > 0) statedCredit = c;
      if (s > 0) closingBalance = s;
    }
  }

  const isScanned = /CLIENÏ|Monlanl|sEP|qôô|B,BOO|\/ercompnf/i.test(text) || missingPages.length > 0;

  // ENGINE 1: BACI reference-anchored parser (FT.../TT.../TDC...)
  const operations: BankOperation[] = [];
  const linePattern =
    /\b(\d{2}\s+(?:JAN|FEV|FEB|MAR|AVR|APR|MAI|MAY|JUN|JUL|AOU|AUG|SEP|OCT|NOV|DEC)\s+\d{2}|\d{2}\/\d{2}\/\d{4})\b/gi;
  const refPattern = /\b([FT]T\d{5}[A-Z0-9]{4,8}|TDC\d{5,8}|\d{12}-\d{8})\b/g;

  const matches = [...text.matchAll(refPattern)];
  for (let i = 0; i < matches.length; i++) {
    const ref = matches[i][1];
    const pos = matches[i].index ?? 0;
    const before = text.slice(Math.max(0, pos - 260), pos);
    const after = text.slice(pos + ref.length, pos + ref.length + 180);

    const dateHits = [...before.matchAll(linePattern)];
    const opDate = dateHits.length ? normalizeBankDate(dateHits[dateHits.length - 1][1]) : '';
    const valHits = [...after.matchAll(linePattern)];
    const valDate = valHits.length ? normalizeBankDate(valHits[0][1]) : opDate;

    const descLines = before
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l.length > 2 && !/^(Date|Description|Référence|Débit|Crédit|\d{2}\s+[A-Z]{3})/i.test(l))
      .slice(-2);
    const description = cleanSpaces(descLines.join(' — ')) || `Opération ${ref}`;

    const chequeMatch = description.match(/(?:Cheque|Chq|N)\s*[:.]?\s*0*([0-9]{4,8})/i);
    const chequeNumber = chequeMatch?.[1] || '';

    const amountMatch = after.match(/\b(\d{1,3}(?:[,\s]\d{3})+(?:\.\d{2})?)\b/);
    const amount = amountMatch ? parseFrenchAmount(amountMatch[1]) : 0;

    const isDebit =
      /PAIEMENT|FRAIS|COMMISSION|TAXE|DEBIT\s+DIVERS/i.test(description) ||
      (ref.startsWith('FT') && /PAIEMENT|CHEQUE/i.test(description) && !/REMISE|VIREMENT\s+RECU/i.test(description));

    const suggestion = suggestBankAccount(description, isDebit);
    operations.push({
      index: i + 1,
      date: opDate,
      value_date: valDate,
      description,
      reference: ref,
      cheque_number: chequeNumber,
      debit: isDebit ? amount : 0,
      credit: isDebit ? 0 : amount,
      suggested_account: suggestion.account,
      stamp_duty: suggestion.stampDuty,
      category: suggestion.category,
    });
  }

  // ENGINE 2: Universal tabular date-row parser (Coris Bank, SGCI, NSIA, Ecobank, SIB, BOA, BNI, UBA...)
  // Uses running balance arithmetic (prevBalance - debit + credit = currentBalance) for exact direction!
  if (operations.length === 0) {
    const rawLines = text.split('\n');
    let runningBalance: number | null = openingBalance;
    const rowStartDateRe = /^\s*([0-9Il|]{2}\/[0-9Il|]{2}\/[0-9Il|]{2,4})\b/;
    const anyDateRe = /\b([0-9Il|]{2}\/[0-9Il|]{2}\/[0-9Il|]{2,4})\b/g;

    for (const rawLine of rawLines) {
      const trimmed = rawLine.trim();
      if (!trimmed) continue;

      if (/^(?:Solde\s+pr[ée]c[ée]dent|Report)\b/i.test(trimmed) || /\bReport\b/i.test(trimmed)) {
        const amts = extractTrailingAmounts(trimmed);
        if (amts.length) runningBalance = amts[amts.length - 1];
        continue;
      }
      if (/^(?:Date|Nombre\s+de\s+transactions|Total\s+des\s+mouvements|Solde\s+au)/i.test(trimmed)) {
        continue;
      }

      const startM = trimmed.match(rowStartDateRe);
      if (!startM) continue;
      const opDateRaw = fixOcrDateToken(startM[1]);
      if (!opDateRaw) continue;
      const opDate = normalizeBankDate(opDateRaw);

      const rest = trimmed.slice(startM[0].length).trim();
      const dateMatches = [...rest.matchAll(anyDateRe)];
      let valDate = opDate;
      let descPart = rest;
      let amountsPart = rest;

      if (dateMatches.length > 0) {
        const lastDateHit = dateMatches[dateMatches.length - 1];
        const fixedVal = fixOcrDateToken(lastDateHit[1]);
        if (fixedVal) valDate = normalizeBankDate(fixedVal);
        const splitIdx = lastDateHit.index ?? 0;
        descPart = rest.slice(0, splitIdx).trim();
        amountsPart = rest.slice(splitIdx + lastDateHit[0].length).trim();
      } else {
        const firstTab = rest.indexOf('\t');
        if (firstTab > 0) {
          descPart = rest.slice(0, firstTab).trim();
          amountsPart = rest.slice(firstTab + 1).trim();
        }
      }

      const amounts = extractTrailingAmounts(amountsPart);
      if (!amounts.length) continue;

      let amount = 0;
      let lineBalance: number | null = null;
      if (amounts.length >= 2) {
        amount = amounts[0];
        lineBalance = amounts[amounts.length - 1];
      } else {
        amount = amounts[0];
      }

      let isDebit: boolean;
      if (runningBalance !== null && lineBalance !== null) {
        const diffDebit = Math.abs(runningBalance - amount - lineBalance);
        const diffCredit = Math.abs(runningBalance + amount - lineBalance);
        if (diffDebit <= 5 && diffDebit <= diffCredit) {
          isDebit = true;
        } else if (diffCredit <= 5 && diffCredit < diffDebit) {
          isDebit = false;
        } else {
          const delta = runningBalance - lineBalance;
          if (delta !== 0) {
            isDebit = delta > 0;
            const absDelta = Math.abs(delta);
            const sAmt = String(Math.round(amount));
            const sDel = String(Math.round(absDelta));
            if (absDelta > 0 && sAmt.length === sDel.length) {
              amount = absDelta;
            }
          } else {
            isDebit = !/VIREMENT\s+RECU|RGLT\s+FACTURE|REMISE|VERSEMENT|RCL\d/i.test(descPart);
          }
        }
        runningBalance = lineBalance;
      } else {
        isDebit = !/VIREMENT\s+RECU|RGLT\s+FACTURE|REMISE|VERSEMENT|RCL\d/i.test(descPart);
        if (runningBalance !== null) {
          runningBalance = isDebit ? runningBalance - amount : runningBalance + amount;
        }
      }

      const description =
        cleanSpaces(
          descPart
            .replace(/\t+/g, ' ')
            .replace(/^[\s|¦!]+/, '')
            .replace(/[\s|¦]+$/, ''),
        ) || `Opération du ${opDateRaw}`;
      const chequeMatch = description.match(/(?:CHEQUE|CHEQ|CHQ)\s*(?:N[°o]?|NO)?\s*[:.]?\s*0*([0-9Il|]{4,10})/i);
      const chequeNumber = chequeMatch ? fixOcrNumericToken(chequeMatch[1]) : '';
      const refMatch = description.match(/\b((?:TRV|RCL|IMP)\s*[0-9A-Z/-]{4,18}|N[°o]\s*[0-9A-Z/-]{4,16})\b/i);
      const reference = refMatch ? cleanSpaces(refMatch[1]) : chequeNumber ? `CHQ-${chequeNumber}` : '';

      const suggestion = suggestBankAccount(description, isDebit);
      operations.push({
        index: operations.length + 1,
        date: opDate,
        value_date: valDate,
        description,
        reference,
        cheque_number: chequeNumber,
        debit: isDebit ? amount : 0,
        credit: isDebit ? 0 : amount,
        suggested_account: suggestion.account,
        stamp_duty: suggestion.stampDuty,
        category: suggestion.category,
      });
    }
  }

  const totalDebit = operations.reduce((s, o) => s + (o.debit || 0), 0);
  const totalCredit = operations.reduce((s, o) => s + (o.credit || 0), 0);

  return {
    filename,
    bank_name: bankName,
    account_number: accountNumber,
    client_name: clientName,
    period_label: periodLabel,
    pages_found: foundPages.size || numPages,
    pages_expected: expectedPages,
    missing_pages: missingPages,
    is_scanned: isScanned,
    total_debit: totalDebit,
    total_credit: totalCredit,
    stated_debit: statedDebit,
    stated_credit: statedCredit,
    closing_balance: closingBalance,
    operations,
  };
}

export function parseBankStatementCsv(csvText: string, filename: string): ParsedBankStatement {
  const lines = (csvText || '')
    .replace(/^\uFEFF/, '')
    .replace(/\r/g, '')
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) {
    return {
      filename,
      bank_name: 'Import CSV',
      account_number: '',
      client_name: '',
      period_label: '',
      pages_found: 1,
      pages_expected: 1,
      missing_pages: [],
      is_scanned: false,
      total_debit: 0,
      total_credit: 0,
      stated_debit: null,
      stated_credit: null,
      closing_balance: null,
      operations: [],
    };
  }
  const sep = lines[0].includes(';') ? ';' : ',';
  const splitRow = (line: string) =>
    line.split(sep).map((c) => c.replace(/^"|"$/g, '').trim());

  const headers = splitRow(lines[0]).map((h) => h.toLowerCase());
  const dateIdx = headers.findIndex((h) => h.includes('date'));
  const descIdx = headers.findIndex((h) => h.includes('libell') || h.includes('desc') || h.includes('op'));
  const refIdx = headers.findIndex((h) => h.includes('ref') || h.includes('pi') || h.includes('ch'));
  const debitIdx = headers.findIndex((h) => h.includes('deb') || h.includes('déb'));
  const creditIdx = headers.findIndex((h) => h.includes('cred') || h.includes('créd'));

  const startRow = dateIdx >= 0 || descIdx >= 0 ? 1 : 0;
  const operations: BankOperation[] = [];
  for (let i = startRow; i < lines.length; i++) {
    const cols = splitRow(lines[i]);
    if (cols.length < 3) continue;
    const date = normalizeBankDate(cols[dateIdx >= 0 ? dateIdx : 0] || '');
    const description = cols[descIdx >= 0 ? descIdx : 1] || `Ligne ${i}`;
    const reference = refIdx >= 0 ? cols[refIdx] || '' : '';
    const debit = parseFrenchAmount(cols[debitIdx >= 0 ? debitIdx : Math.max(2, cols.length - 2)]);
    const credit = parseFrenchAmount(cols[creditIdx >= 0 ? creditIdx : Math.max(3, cols.length - 1)]);
    if (!debit && !credit) continue;
    const chequeMatch = (description + ' ' + reference).match(/(?:Cheque|Chq|N)\s*[:.]?\s*0*([0-9]{4,8})/i);
    const suggestion = suggestBankAccount(description, debit > 0);
    operations.push({
      index: operations.length + 1,
      date,
      value_date: date,
      description,
      reference,
      cheque_number: chequeMatch?.[1] || '',
      debit,
      credit,
      suggested_account: suggestion.account,
      stamp_duty: suggestion.stampDuty,
      category: suggestion.category,
    });
  }

  return {
    filename,
    bank_name: 'Import CSV / E-Banking',
    account_number: '',
    client_name: '',
    period_label:
      operations.length > 0
        ? `${operations[0].date} → ${operations[operations.length - 1].date}`
        : '',
    pages_found: 1,
    pages_expected: 1,
    missing_pages: [],
    is_scanned: false,
    total_debit: operations.reduce((s, o) => s + o.debit, 0),
    total_credit: operations.reduce((s, o) => s + o.credit, 0),
    stated_debit: null,
    stated_credit: null,
    closing_balance: null,
    operations,
  };
}

export function reconcileBankWithLedger(bankOps: BankOperation[], ledgerCsv: string) {
  const parsedLedger = parseBankStatementCsv(ledgerCsv, 'grand-livre.csv').operations;
  const usedLedger = new Set<number>();
  const matched: any[] = [];
  const bankOnly: any[] = [];

  for (const b of bankOps) {
    const bAmt = b.debit > 0 ? b.debit : b.credit;
    const bIsDebit = b.debit > 0;
    // In accounting (521), bank debit = accounting credit, and vice-versa; also accept same-side match if user exported same sign
    let matchIdx = -1;
    for (let j = 0; j < parsedLedger.length; j++) {
      if (usedLedger.has(j)) continue;
      const l = parsedLedger[j];
      const lAmt = l.debit > 0 ? l.debit : l.credit;
      if (lAmt !== bAmt) continue;
      const chequeMatches =
        b.cheque_number && l.cheque_number && b.cheque_number === l.cheque_number;
      const oppositeSide = (bIsDebit && l.credit === bAmt) || (!bIsDebit && l.debit === bAmt);
      if (chequeMatches || oppositeSide || lAmt === bAmt) {
        matchIdx = j;
        break;
      }
    }
    if (matchIdx >= 0) {
      usedLedger.add(matchIdx);
      matched.push({
        bank: b,
        ledger: parsedLedger[matchIdx],
      });
    } else {
      bankOnly.push(b);
    }
  }

  const ledgerOnly = parsedLedger.filter((_, idx) => !usedLedger.has(idx));
  return {
    matched_count: matched.length,
    bank_only_count: bankOnly.length,
    ledger_only_count: ledgerOnly.length,
    matched: matched.slice(0, 200),
    bank_only: bankOnly.slice(0, 200),
    ledger_only: ledgerOnly.slice(0, 200),
  };
}

/* =====================================================================
 * 5. EXPORT FORMAT SAGE 100 NATIF (#FLG 000 / #VER 18 / #MECG / #FIN)
 * ===================================================================== */
export type SageMecgEntry = {
  journal: string;
  datePiece: string; // JJMMAA
  dateSaisie: string; // JJMMAA
  numPiece: string;
  numFacture?: string;
  reference?: string;
  compteGeneral: string;
  compteGeneralContrepartie?: string;
  compteTiers?: string;
  compteTiersContrepartie?: string;
  libelle: string;
  sens: 0 | 1; // 0 = Débit, 1 = Crédit
  montant: number;
  codeTaxe?: string;
};

function sanitizeSageField(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/[\t\r\n]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

export function padSageAccount(code: unknown, targetLength = 7): string {
  const clean = sanitizeSageField(code, 13).replace(/\s+/g, '');
  if (!clean) return '';
  const len = Math.max(4, Math.min(13, Math.floor(Number(targetLength) || 7)));
  if (/^\d+$/.test(clean) && clean.length < len) {
    return clean.padEnd(len, '0');
  }
  return clean;
}

function formatSageAmount(amount: number): string {
  const clean = Math.abs(Number(amount) || 0);
  // FCFA amounts in Sage 100 i7 v8.01 are integer amounts without decimals
  const rounded = Math.round(clean);
  return String(rounded);
}

export type NormalizedFneSageAmounts = {
  ht: number;
  tva: number;
  otherTaxes: number;
  ttc: number;
  isCreditNote: boolean;
};

/**
 * Normalizes an FNE invoice's integer FCFA amounts so that every exported Sage 100
 * piece strictly satisfies ht + tva + otherTaxes === ttc (0 FCFA imbalance).
 */
export function normalizeFneInvoiceAmounts(inv: {
  total_ht?: number | string | null;
  total_tva?: number | string | null;
  other_taxes?: number | string | null;
  total_ttc?: number | string | null;
}): NormalizedFneSageAmounts {
  const rawHt = Math.round(Number(inv.total_ht) || 0);
  const rawTva = Math.round(Number(inv.total_tva) || 0);
  const rawOther = Math.round(Number(inv.other_taxes) || 0);
  const rawTtc = Math.round(Number(inv.total_ttc) || 0);

  const isCreditNote = rawTtc < 0 || (rawTtc === 0 && rawHt < 0);

  let ht = Math.abs(rawHt);
  let tva = Math.abs(rawTva);
  let otherTaxes = Math.abs(rawOther);
  let ttc = Math.abs(rawTtc);

  if (ttc === 0) {
    ttc = ht + tva + otherTaxes;
  }
  if (ttc <= 0) {
    return { ht: 0, tva: 0, otherTaxes: 0, ttc: 0, isCreditNote };
  }

  if (ht + tva + otherTaxes !== ttc) {
    let adjustedHt = ttc - tva - otherTaxes;
    if (adjustedHt >= 0) {
      ht = adjustedHt;
    } else {
      otherTaxes = Math.max(0, ttc - tva);
      adjustedHt = ttc - tva - otherTaxes;
      if (adjustedHt >= 0) {
        ht = adjustedHt;
      } else {
        tva = ttc;
        otherTaxes = 0;
        ht = 0;
      }
    }
  }

  return { ht, tva, otherTaxes, ttc, isCreditNote };
}

export function buildSageFormatFile(entries: SageMecgEntry[]): Buffer {
  const lines: string[] = ['#FLG 000', '#VER 18', '#DEV '];
  for (const e of entries) {
    // Exact 39-field #MECG record matching Sage 100 Comptabilité i7 v8.01 (#VER 18)
    lines.push(
      '#MECG',
      sanitizeSageField(e.journal, 6).toUpperCase(), // 01 Code journal (ex: ACH, VTE, BQE)
      sanitizeSageField(e.datePiece, 6), // 02 Date de pièce (JJMMAA)
      sanitizeSageField(e.dateSaisie || e.datePiece, 6), // 03 Date de saisie (JJMMAA)
      sanitizeSageField(e.numPiece, 13), // 04 N° de pièce
      sanitizeSageField(e.numFacture || '', 17), // 05 N° de facture
      sanitizeSageField(e.reference || '', 17), // 06 Référence
      sanitizeSageField(e.compteGeneral, 13), // 07 Compte général
      sanitizeSageField(e.compteGeneralContrepartie || '', 13), // 08 Compte général contrepartie
      sanitizeSageField(e.compteTiers || '', 17), // 09 Compte tiers
      '', // 10 Compte tiers contrepartie (toujours vide sur Sage 100 i7 v8.01)
      sanitizeSageField(e.libelle, 35).toUpperCase(), // 11 Libellé écriture
      '0', // 12 Mode de règlement
      '', // 13 Date d'échéance
      '0,000000', // 14 Parité devise
      '0,00', // 15 Quantité / montant devise
      '0', // 16 N° devise
      e.sens === 1 ? '1' : '0', // 17 Sens (0=Débit, 1=Crédit)
      formatSageAmount(e.montant), // 18 Montant
      '', // 19 Lettrage
      '', // 20 Pointage
      sanitizeSageField(e.codeTaxe || '', 5), // 21 Code taxe
      '0', // 22
      '0', // 23
      '0', // 24
      '', // 25
      '', // 26
      '0', // 27
      '0', // 28
      '0', // 29
      '', // 30
      '', // 31
      '', // 32
      '', // 33
      '0', // 34
      '0', // 35
      '', // 36
      '', // 37
      '0', // 38
      '', // 39
    );
  }
  lines.push('#FIN');
  return Buffer.from(lines.join('\r\n') + '\r\n', 'latin1');
}


