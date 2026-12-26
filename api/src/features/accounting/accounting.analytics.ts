// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');

export type FneAnalysisRow = {
  id?: string;
  filename?: string;
  invoice_number?: string;
  invoice_date?: string;
  direction: 'purchase' | 'sale' | string;
  supplier_name?: string;
  supplier_ncc?: string;
  client_name?: string;
  client_ncc?: string;
  payment_mode?: string;
  total_ht: number | string;
  total_tva: number | string;
  other_taxes?: number | string;
  total_ttc: number | string;
  tva_category?: string;
  tva_rate?: number | string;
  journal_code?: string;
  account_code?: string;
  third_party_account?: string;
  is_asset_alert?: boolean;
  arithmetic_ok?: boolean;
  is_duplicate?: boolean;
  notes?: string;
};

export type FnePeriodFilter = {
  period?: 'all' | 'year' | 'quarter' | 'month' | 'custom' | string;
  year?: string;
  quarter?: string;
  month?: string;
  dateFrom?: string;
  dateTo?: string;
  scope?: 'batch' | 'dossier' | string;
};

export type FneBatchAnalysis = {
  batch_id: string;
  dossier_name: string;
  dossier_ncc: string;
  scope: 'batch' | 'dossier';
  period_label: string;
  date_from: string;
  date_to: string;
  available_years: string[];
  generated_at: string;
  kpis: {
    valid_count: number;
    duplicate_count: number;
    purchase_count: number;
    sale_count: number;
    sales_ht: number;
    sales_tva: number;
    sales_ttc: number;
    purchases_ht: number;
    purchases_tva: number;
    purchases_ttc: number;
    other_taxes: number;
    gross_margin_ht: number;
    gross_margin_rate: number | null;
    tva_collected: number;
    tva_deductible: number;
    tva_net_payable: number; // > 0 = à payer DGI, < 0 = crédit de TVA
    assets_ht: number;
    assets_count: number;
    arithmetic_errors_count: number;
    exempt_count: number;
  };
  tva_breakdown: Array<{
    direction: 'purchase' | 'sale';
    category: string;
    rate: number;
    count: number;
    base_ht: number;
    tva_amount: number;
    other_taxes: number;
    total_ttc: number;
  }>;
  monthly: Array<{
    month: string; // YYYY-MM or 'Sans date'
    purchase_count: number;
    sale_count: number;
    sales_ht: number;
    purchases_ht: number;
    tva_collected: number;
    tva_deductible: number;
    tva_net: number;
    total_ttc: number;
  }>;
  yearly: Array<{
    year: string; // YYYY or 'Sans date'
    purchase_count: number;
    sale_count: number;
    sales_ht: number;
    purchases_ht: number;
    tva_collected: number;
    tva_deductible: number;
    tva_net: number;
    total_ttc: number;
  }>;
  top_suppliers: Array<{
    ncc: string;
    name: string;
    account: string;
    count: number;
    total_ht: number;
    total_tva: number;
    total_ttc: number;
    share_pct: number;
  }>;
  top_clients: Array<{
    ncc: string;
    name: string;
    account: string;
    count: number;
    total_ht: number;
    total_tva: number;
    total_ttc: number;
    share_pct: number;
  }>;
  syscohada_balance: {
    rows: Array<{
      account: string;
      label: string;
      debit: number;
      credit: number;
      balance: number;
    }>;
    total_debit: number;
    total_credit: number;
    balanced: boolean;
  };
  payment_modes: Array<{
    mode: string;
    count: number;
    total_ttc: number;
    share_pct: number;
  }>;
  alerts: Array<{
    severity: 'warning' | 'danger' | 'info';
    kind: 'asset' | 'duplicate' | 'arithmetic' | 'exempt' | 'cash_risk' | 'completeness';
    invoice_number: string;
    invoice_date: string;
    third_party: string;
    amount_ttc: number;
    account_code: string;
    message: string;
  }>;
  audit_insights: {
    cash_threshold_fcfa: number;
    cash_risk_count: number;
    cash_risk_total_ttc: number;
    top3_suppliers_share_pct: number;
    top3_clients_share_pct: number;
    avg_purchase_ttc: number;
    avg_sale_ttc: number;
    missing_ncc_count: number;
    missing_date_count: number;
    sale_sequence_gaps: string[];
  };
  bank_cross_check: {
    bank_statements_found: number;
    matched_count: number;
    matched_ttc: number;
    unmatched_count: number;
    unmatched_ttc: number;
    match_rate_pct: number;
    unpaid_items: Array<{
      invoice_number: string;
      invoice_date: string;
      direction: 'purchase' | 'sale';
      third_party: string;
      amount_ttc: number;
    }>;
  };
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function accountLabel(code: string): string {
  if (code.startsWith('601')) return 'Achats de marchandises';
  if (code.startsWith('60')) return 'Achats & variations de stocks';
  if (code.startsWith('61')) return 'Transports';
  if (code.startsWith('62') || code.startsWith('63')) return 'Services extérieurs';
  if (code.startsWith('2441')) return 'Matériel & mobilier (Immobilisation)';
  if (code.startsWith('2442')) return 'Matériel informatique (Immobilisation)';
  if (code.startsWith('245')) return 'Matériel de transport (Immobilisation)';
  if (code.startsWith('24')) return 'Matériel & Immobilisations corporelles';
  if (code.startsWith('4452')) return 'État, TVA récupérable sur achats';
  if (code.startsWith('4451')) return 'État, TVA récupérable sur immobilisations';
  if (code.startsWith('4431')) return 'État, TVA facturée sur ventes';
  if (code.startsWith('445') || code.startsWith('443')) return 'État, TVA & taxes assimilées';
  if (code.startsWith('401')) return 'Fournisseurs — Dettes en compte';
  if (code.startsWith('411')) return 'Clients — Créances en compte';
  if (code.startsWith('701101')) return 'Ventes de marchandises exonérées';
  if (code.startsWith('701')) return 'Ventes de marchandises';
  if (code.startsWith('70')) return 'Ventes & prestations de services';
  return 'Compte général SYSCOHADA';
}

const FRENCH_MONTHS = [
  'Janvier',
  'Février',
  'Mars',
  'Avril',
  'Mai',
  'Juin',
  'Juillet',
  'Août',
  'Septembre',
  'Octobre',
  'Novembre',
  'Décembre',
];

export function resolveFnePeriodBounds(filter?: FnePeriodFilter): {
  period: string;
  dateFrom: string;
  dateTo: string;
  label: string;
} {
  const rawPeriod = String(filter?.period || 'all').trim().toLowerCase();
  const yearMatch = String(filter?.year || '').match(/^\d{4}$/);
  const year = yearMatch ? yearMatch[0] : '';

  if (rawPeriod === 'year' && year) {
    return {
      period: 'year',
      dateFrom: `${year}-01-01`,
      dateTo: `${year}-12-31`,
      label: `Année ${year}`,
    };
  }
  if (rawPeriod === 'quarter' && year) {
    const q = Math.min(4, Math.max(1, parseInt(String(filter?.quarter || '1'), 10) || 1));
    const startM = String((q - 1) * 3 + 1).padStart(2, '0');
    const endMonthNum = q * 3;
    const endM = String(endMonthNum).padStart(2, '0');
    const lastDay = new Date(Date.UTC(Number(year), endMonthNum, 0)).getUTCDate();
    return {
      period: 'quarter',
      dateFrom: `${year}-${startM}-01`,
      dateTo: `${year}-${endM}-${String(lastDay).padStart(2, '0')}`,
      label: `Trimestre ${q} · ${year}`,
    };
  }
  if (rawPeriod === 'month' && year) {
    const mNum = Math.min(12, Math.max(1, parseInt(String(filter?.month || '1'), 10) || 1));
    const mm = String(mNum).padStart(2, '0');
    const lastDay = new Date(Date.UTC(Number(year), mNum, 0)).getUTCDate();
    return {
      period: 'month',
      dateFrom: `${year}-${mm}-01`,
      dateTo: `${year}-${mm}-${String(lastDay).padStart(2, '0')}`,
      label: `${FRENCH_MONTHS[mNum - 1]} ${year}`,
    };
  }
  if (rawPeriod === 'custom') {
    const df = /^\d{4}-\d{2}-\d{2}$/.test(String(filter?.dateFrom || ''))
      ? String(filter!.dateFrom)
      : '';
    const dt = /^\d{4}-\d{2}-\d{2}$/.test(String(filter?.dateTo || ''))
      ? String(filter!.dateTo)
      : '';
    const fmt = (iso: string) => iso.split('-').reverse().join('/');
    if (df && dt) {
      return { period: 'custom', dateFrom: df, dateTo: dt, label: `Du ${fmt(df)} au ${fmt(dt)}` };
    }
    if (df) {
      return { period: 'custom', dateFrom: df, dateTo: '', label: `À partir du ${fmt(df)}` };
    }
    if (dt) {
      return { period: 'custom', dateFrom: '', dateTo: dt, label: `Jusqu’au ${fmt(dt)}` };
    }
  }
  return { period: 'all', dateFrom: '', dateTo: '', label: 'Toute la période' };
}

export type BankCrossCheckOp = {
  date?: string;
  debit?: number;
  credit?: number;
  description?: string;
};

export function computeFneBatchAnalysis(
  batch: { id: string; dossier_name?: string; dossier_ncc?: string },
  allInvoices: FneAnalysisRow[],
  filter?: FnePeriodFilter,
  bankContext?: { statementsCount: number; operations: BankCrossCheckOp[] },
): FneBatchAnalysis {
  const yearSet = new Set<string>();
  for (const inv of allInvoices) {
    if (inv.invoice_date && /^\d{4}/.test(inv.invoice_date)) {
      yearSet.add(inv.invoice_date.slice(0, 4));
    }
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  const bounds = resolveFnePeriodBounds(filter);
  const invoices =
    bounds.dateFrom || bounds.dateTo
      ? allInvoices.filter((inv) => {
          const d = String(inv.invoice_date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
          if (bounds.dateFrom && d < bounds.dateFrom) return false;
          if (bounds.dateTo && d > bounds.dateTo) return false;
          return true;
        })
      : allInvoices;

  const valid = invoices.filter((i) => !i.is_duplicate);
  const duplicates = invoices.filter((i) => Boolean(i.is_duplicate));

  let salesHt = 0;
  let salesTva = 0;
  let salesTtc = 0;
  let purchasesHt = 0;
  let purchasesTva = 0;
  let purchasesTtc = 0;
  let otherTaxesTotal = 0;
  let purchaseCount = 0;
  let saleCount = 0;
  let assetsHt = 0;
  let assetsCount = 0;
  let arithmeticErrorsCount = 0;
  let exemptCount = 0;
  let cashRiskCount = 0;
  let cashRiskTotalTtc = 0;
  let missingNccCount = 0;
  let missingDateCount = 0;
  const CASH_THRESHOLD = 250000;

  const tvaMap = new Map<
    string,
    {
      direction: 'purchase' | 'sale';
      category: string;
      rate: number;
      count: number;
      base_ht: number;
      tva_amount: number;
      other_taxes: number;
      total_ttc: number;
    }
  >();

  const monthMap = new Map<
    string,
    {
      month: string;
      purchase_count: number;
      sale_count: number;
      sales_ht: number;
      purchases_ht: number;
      tva_collected: number;
      tva_deductible: number;
      tva_net: number;
      total_ttc: number;
    }
  >();

  const yearMap = new Map<
    string,
    {
      year: string;
      purchase_count: number;
      sale_count: number;
      sales_ht: number;
      purchases_ht: number;
      tva_collected: number;
      tva_deductible: number;
      tva_net: number;
      total_ttc: number;
    }
  >();

  const supplierMap = new Map<
    string,
    { ncc: string; name: string; account: string; count: number; total_ht: number; total_tva: number; total_ttc: number }
  >();
  const clientMap = new Map<
    string,
    { ncc: string; name: string; account: string; count: number; total_ht: number; total_tva: number; total_ttc: number }
  >();
  const balanceMap = new Map<string, { account: string; label: string; debit: number; credit: number }>();
  const paymentMap = new Map<string, { mode: string; count: number; total_ttc: number }>();
  const alerts: FneBatchAnalysis['alerts'] = [];

  const addLedger = (account: string, debit: number, credit: number) => {
    const acc = String(account || '471000').trim();
    const cur = balanceMap.get(acc) || { account: acc, label: accountLabel(acc), debit: 0, credit: 0 };
    cur.debit += debit;
    cur.credit += credit;
    balanceMap.set(acc, cur);
  };

  for (const inv of duplicates) {
    const isSale = inv.direction === 'sale';
    alerts.push({
      severity: 'danger',
      kind: 'duplicate',
      invoice_number: inv.invoice_number || inv.filename || '—',
      invoice_date: inv.invoice_date || '',
      third_party: isSale ? inv.client_name || 'Client' : inv.supplier_name || 'Fournisseur',
      amount_ttc: num(inv.total_ttc),
      account_code: inv.account_code || '',
      message: 'Doublon FNE détecté — exclu des totaux et de l’export Sage',
    });
  }

  for (const inv of valid) {
    const isSale = inv.direction === 'sale';
    const dir: 'purchase' | 'sale' = isSale ? 'sale' : 'purchase';
    const ht = num(inv.total_ht);
    const tva = num(inv.total_tva);
    const other = num(inv.other_taxes);
    const ttc = num(inv.total_ttc);
    const rate = Number(inv.tva_rate ?? (tva > 0 ? 18 : 0)) || 0;
    const cat = String(inv.tva_category || (rate === 0 ? 'Exonéré 0%' : `TVA normal ${rate}%`)).trim();
    const chargeAcc = String(inv.account_code || (isSale ? '701100' : '601100')).trim();
    const isAsset = Boolean(inv.is_asset_alert) || (!isSale && chargeAcc.startsWith('24'));

    otherTaxesTotal += other;

    if (isSale) {
      saleCount++;
      salesHt += ht;
      salesTva += tva;
      salesTtc += ttc;
    } else {
      purchaseCount++;
      purchasesHt += ht;
      purchasesTva += tva;
      purchasesTtc += ttc;
      if (isAsset) {
        assetsCount++;
        assetsHt += ht;
      }
    }

    if (rate === 0 || tva === 0) exemptCount++;

    // TVA breakdown
    const tvaKey = `${dir}|${rate}|${cat}`;
    const tvaEntry = tvaMap.get(tvaKey) || {
      direction: dir,
      category: cat,
      rate,
      count: 0,
      base_ht: 0,
      tva_amount: 0,
      other_taxes: 0,
      total_ttc: 0,
    };
    tvaEntry.count++;
    tvaEntry.base_ht += ht;
    tvaEntry.tva_amount += tva;
    tvaEntry.other_taxes += other;
    tvaEntry.total_ttc += ttc;
    tvaMap.set(tvaKey, tvaEntry);

    // Monthly series
    const month =
      inv.invoice_date && /^\d{4}-\d{2}/.test(inv.invoice_date)
        ? inv.invoice_date.slice(0, 7)
        : 'Sans date';
    const mEntry = monthMap.get(month) || {
      month,
      purchase_count: 0,
      sale_count: 0,
      sales_ht: 0,
      purchases_ht: 0,
      tva_collected: 0,
      tva_deductible: 0,
      tva_net: 0,
      total_ttc: 0,
    };
    if (isSale) {
      mEntry.sale_count++;
      mEntry.sales_ht += ht;
      mEntry.tva_collected += tva;
    } else {
      mEntry.purchase_count++;
      mEntry.purchases_ht += ht;
      mEntry.tva_deductible += tva;
    }
    mEntry.tva_net = mEntry.tva_collected - mEntry.tva_deductible;
    mEntry.total_ttc += ttc;
    monthMap.set(month, mEntry);

    // Yearly series
    const yr =
      inv.invoice_date && /^\d{4}/.test(inv.invoice_date)
        ? inv.invoice_date.slice(0, 4)
        : 'Sans date';
    const yEntry = yearMap.get(yr) || {
      year: yr,
      purchase_count: 0,
      sale_count: 0,
      sales_ht: 0,
      purchases_ht: 0,
      tva_collected: 0,
      tva_deductible: 0,
      tva_net: 0,
      total_ttc: 0,
    };
    if (isSale) {
      yEntry.sale_count++;
      yEntry.sales_ht += ht;
      yEntry.tva_collected += tva;
    } else {
      yEntry.purchase_count++;
      yEntry.purchases_ht += ht;
      yEntry.tva_deductible += tva;
    }
    yEntry.tva_net = yEntry.tva_collected - yEntry.tva_deductible;
    yEntry.total_ttc += ttc;
    yearMap.set(yr, yEntry);

    // Third-party aggregation (grouped by NCC when present!)
    if (isSale) {
      const ncc = String(inv.client_ncc || '').trim();
      const name = String(inv.client_name || 'Client inconnu').trim();
      const key = ncc || name.toUpperCase();
      const cur = clientMap.get(key) || {
        ncc: ncc || '—',
        name,
        account: inv.third_party_account || '411000',
        count: 0,
        total_ht: 0,
        total_tva: 0,
        total_ttc: 0,
      };
      cur.count++;
      cur.total_ht += ht;
      cur.total_tva += tva;
      cur.total_ttc += ttc;
      if (name.length > cur.name.length) cur.name = name;
      clientMap.set(key, cur);
    } else {
      const ncc = String(inv.supplier_ncc || '').trim();
      const name = String(inv.supplier_name || 'Fournisseur inconnu').trim();
      const key = ncc || name.toUpperCase();
      const cur = supplierMap.get(key) || {
        ncc: ncc || '—',
        name,
        account: inv.third_party_account || '401000',
        count: 0,
        total_ht: 0,
        total_tva: 0,
        total_ttc: 0,
      };
      cur.count++;
      cur.total_ht += ht;
      cur.total_tva += tva;
      cur.total_ttc += ttc;
      if (name.length > cur.name.length) cur.name = name;
      supplierMap.set(key, cur);
    }

    // SYSCOHADA pre-accounting balance (matches exact Sage 100 v7 entries!)
    const thirdAcc = isSale ? '411000' : '401000';
    if (isSale) {
      if (ttc > 0) addLedger(thirdAcc, ttc, 0);
      if (ht > 0) addLedger(chargeAcc, 0, ht);
      if (tva > 0) addLedger('443100', 0, tva);
      if (other > 0) addLedger('445800', 0, other);
    } else {
      const tvaAcc = isAsset ? '445100' : '445200';
      if (ht > 0) addLedger(chargeAcc, ht, 0);
      if (tva > 0) addLedger(tvaAcc, tva, 0);
      if (other > 0) addLedger('646000', other, 0);
      if (ttc > 0) addLedger(thirdAcc, 0, ttc);
    }

    // Payment mode breakdown
    const rawMode = String(inv.payment_mode || '').trim();
    const modeLabel = rawMode || 'Non précisé';
    const pEntry = paymentMap.get(modeLabel.toLowerCase()) || {
      mode: modeLabel,
      count: 0,
      total_ttc: 0,
    };
    pEntry.count++;
    pEntry.total_ttc += ttc;
    paymentMap.set(modeLabel.toLowerCase(), pEntry);

    // Quality alerts
    if (inv.arithmetic_ok === false) {
      arithmeticErrorsCount++;
      alerts.push({
        severity: 'danger',
        kind: 'arithmetic',
        invoice_number: inv.invoice_number || inv.filename || '—',
        invoice_date: inv.invoice_date || '',
        third_party: isSale ? inv.client_name || 'Client' : inv.supplier_name || 'Fournisseur',
        amount_ttc: ttc,
        account_code: chargeAcc,
        message: `Écart arithmétique : HT (${ht}) + TVA (${tva}) + Taxes (${other}) ≠ TTC (${ttc})`,
      });
    }
    if (isAsset) {
      alerts.push({
        severity: 'warning',
        kind: 'asset',
        invoice_number: inv.invoice_number || inv.filename || '—',
        invoice_date: inv.invoice_date || '',
        third_party: inv.supplier_name || 'Fournisseur',
        amount_ttc: ttc,
        account_code: chargeAcc,
        message: inv.notes || `Immobilisation détectée (compte ${chargeAcc}) — à inscrire au registre des immobilisations`,
      });
    }
    if (rate === 0 && ttc > 0) {
      alerts.push({
        severity: 'info',
        kind: 'exempt',
        invoice_number: inv.invoice_number || inv.filename || '—',
        invoice_date: inv.invoice_date || '',
        third_party: isSale ? inv.client_name || 'Client' : inv.supplier_name || 'Fournisseur',
        amount_ttc: ttc,
        account_code: chargeAcc,
        message: `Opération exonérée / TVA 0 % (${cat}) — conserver justificatif d’exonération DGI`,
      });
    }

    // Contrôle fiscal DGI Côte d'Ivoire : paiement espèces >= 250 000 FCFA
    const normMode = rawMode
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
    if (/(espece|cash|caisse|liquide)/.test(normMode) && ttc >= CASH_THRESHOLD) {
      cashRiskCount++;
      cashRiskTotalTtc += ttc;
      alerts.push({
        severity: 'danger',
        kind: 'cash_risk',
        invoice_number: inv.invoice_number || inv.filename || '—',
        invoice_date: inv.invoice_date || '',
        third_party: isSale ? inv.client_name || 'Client' : inv.supplier_name || 'Fournisseur',
        amount_ttc: ttc,
        account_code: chargeAcc,
        message: `Paiement en espèces ≥ 250 000 FCFA — risque de rejet fiscal DGI (privilégier chèque ou virement)`,
      });
    }

    // Complétude DGI (NCC & date)
    const relevantNcc = isSale ? inv.client_ncc : inv.supplier_ncc;
    if (!String(relevantNcc || '').trim()) {
      missingNccCount++;
    }
    if (!inv.invoice_date || !/^\d{4}-\d{2}-\d{2}/.test(inv.invoice_date)) {
      missingDateCount++;
    }
  }

  const totalTtcAll = salesTtc + purchasesTtc;
  const topSuppliers = Array.from(supplierMap.values())
    .sort((a, b) => b.total_ttc - a.total_ttc)
    .slice(0, 15)
    .map((s) => ({
      ...s,
      share_pct: purchasesTtc > 0 ? Math.round((s.total_ttc / purchasesTtc) * 1000) / 10 : 0,
    }));

  const topClients = Array.from(clientMap.values())
    .sort((a, b) => b.total_ttc - a.total_ttc)
    .slice(0, 15)
    .map((c) => ({
      ...c,
      share_pct: salesTtc > 0 ? Math.round((c.total_ttc / salesTtc) * 1000) / 10 : 0,
    }));

  const balanceRows = Array.from(balanceMap.values())
    .sort((a, b) => a.account.localeCompare(b.account))
    .map((r) => ({ ...r, balance: r.debit - r.credit }));
  const totalDebit = balanceRows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = balanceRows.reduce((s, r) => s + r.credit, 0);

  const paymentModes = Array.from(paymentMap.values())
    .sort((a, b) => b.total_ttc - a.total_ttc)
    .map((p) => ({
      ...p,
      share_pct: totalTtcAll > 0 ? Math.round((p.total_ttc / totalTtcAll) * 1000) / 10 : 0,
    }));

  const monthly = Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month));
  const yearly = Array.from(yearMap.values()).sort((a, b) => a.year.localeCompare(b.year));
  const tvaBreakdown = Array.from(tvaMap.values()).sort((a, b) => {
    if (a.direction !== b.direction) return a.direction === 'sale' ? -1 : 1;
    return b.rate - a.rate;
  });

  const grossMarginHt = salesHt - purchasesHt;
  const grossMarginRate = salesHt > 0 ? Math.round((grossMarginHt / salesHt) * 1000) / 10 : null;

  // Concentration Pareto (Top 3 tiers) + ticket moyen + rupture séquence ventes
  const top3SuppliersSharePct =
    Math.round(topSuppliers.slice(0, 3).reduce((s, x) => s + x.share_pct, 0) * 10) / 10;
  const top3ClientsSharePct =
    Math.round(topClients.slice(0, 3).reduce((s, x) => s + x.share_pct, 0) * 10) / 10;
  const avgPurchaseTtc = purchaseCount > 0 ? Math.round(purchasesTtc / purchaseCount) : 0;
  const avgSaleTtc = saleCount > 0 ? Math.round(salesTtc / saleCount) : 0;

  const saleSeqByPrefix = new Map<string, number[]>();
  for (const inv of valid) {
    if (inv.direction !== 'sale' || !inv.invoice_number) continue;
    const m = String(inv.invoice_number).trim().match(/^(.*?)(\d{4,})$/);
    if (!m) continue;
    const list = saleSeqByPrefix.get(m[1]) || [];
    list.push(parseInt(m[2], 10));
    saleSeqByPrefix.set(m[1], list);
  }
  const saleSequenceGaps: string[] = [];
  for (const [prefix, nums] of saleSeqByPrefix.entries()) {
    const uniq = Array.from(new Set(nums)).sort((a, b) => a - b);
    for (let i = 1; i < uniq.length; i++) {
      if (uniq[i] - uniq[i - 1] > 1 && uniq[i] - uniq[i - 1] <= 50) {
        saleSequenceGaps.push(`${prefix}${uniq[i - 1]} → ${prefix}${uniq[i]} (${uniq[i] - uniq[i - 1] - 1} manquant(s))`);
        if (saleSequenceGaps.length >= 10) break;
      }
    }
  }

  // Croisement automatique FNE <-> Relevés bancaires du client
  const bankOps = bankContext?.operations || [];
  const usedBankIdx = new Set<number>();
  let matchedCount = 0;
  let matchedTtc = 0;
  let unmatchedCount = 0;
  let unmatchedTtc = 0;
  const unpaidItems: FneBatchAnalysis['bank_cross_check']['unpaid_items'] = [];

  if (bankOps.length) {
    for (const inv of valid) {
      const isSale = inv.direction === 'sale';
      const ttc = num(inv.total_ttc);
      if (ttc <= 0) continue;
      const invTs = inv.invoice_date ? Date.parse(inv.invoice_date) : NaN;

      let foundIdx = -1;
      for (let i = 0; i < bankOps.length; i++) {
        if (usedBankIdx.has(i)) continue;
        const op = bankOps[i];
        const opAmt = isSale ? num(op.credit) : num(op.debit);
        if (opAmt <= 0 || Math.abs(opAmt - ttc) > 100) continue;
        if (!isNaN(invTs) && op.date) {
          const opTs = Date.parse(op.date);
          if (!isNaN(opTs)) {
            const diffDays = (opTs - invTs) / 86400000;
            if (diffDays < -7 || diffDays > 120) continue;
          }
        }
        foundIdx = i;
        break;
      }

      if (foundIdx >= 0) {
        usedBankIdx.add(foundIdx);
        matchedCount++;
        matchedTtc += ttc;
      } else {
        unmatchedCount++;
        unmatchedTtc += ttc;
        if (unpaidItems.length < 15) {
          unpaidItems.push({
            invoice_number: inv.invoice_number || inv.filename || '—',
            invoice_date: inv.invoice_date || '',
            direction: isSale ? 'sale' : 'purchase',
            third_party: isSale ? inv.client_name || 'Client' : inv.supplier_name || 'Fournisseur',
            amount_ttc: ttc,
          });
        }
      }
    }
  }
  const totalCheckCount = matchedCount + unmatchedCount;
  const matchRatePct =
    totalCheckCount > 0 ? Math.round((matchedCount / totalCheckCount) * 1000) / 10 : 0;

  return {
    batch_id: batch.id,
    dossier_name: batch.dossier_name || 'Dossier Client FNE',
    dossier_ncc: batch.dossier_ncc || '',
    scope: filter?.scope === 'dossier' ? 'dossier' : 'batch',
    period_label: bounds.label,
    date_from: bounds.dateFrom,
    date_to: bounds.dateTo,
    available_years: availableYears,
    generated_at: new Date().toISOString(),
    kpis: {
      valid_count: valid.length,
      duplicate_count: duplicates.length,
      purchase_count: purchaseCount,
      sale_count: saleCount,
      sales_ht: salesHt,
      sales_tva: salesTva,
      sales_ttc: salesTtc,
      purchases_ht: purchasesHt,
      purchases_tva: purchasesTva,
      purchases_ttc: purchasesTtc,
      other_taxes: otherTaxesTotal,
      gross_margin_ht: grossMarginHt,
      gross_margin_rate: grossMarginRate,
      tva_collected: salesTva,
      tva_deductible: purchasesTva,
      tva_net_payable: salesTva - purchasesTva,
      assets_ht: assetsHt,
      assets_count: assetsCount,
      arithmetic_errors_count: arithmeticErrorsCount,
      exempt_count: exemptCount,
    },
    tva_breakdown: tvaBreakdown,
    monthly,
    yearly,
    top_suppliers: topSuppliers,
    top_clients: topClients,
    syscohada_balance: {
      rows: balanceRows,
      total_debit: totalDebit,
      total_credit: totalCredit,
      balanced: Math.abs(totalDebit - totalCredit) <= 2,
    },
    payment_modes: paymentModes,
    alerts: alerts.slice(0, 60),
    audit_insights: {
      cash_threshold_fcfa: CASH_THRESHOLD,
      cash_risk_count: cashRiskCount,
      cash_risk_total_ttc: cashRiskTotalTtc,
      top3_suppliers_share_pct: top3SuppliersSharePct,
      top3_clients_share_pct: top3ClientsSharePct,
      avg_purchase_ttc: avgPurchaseTtc,
      avg_sale_ttc: avgSaleTtc,
      missing_ncc_count: missingNccCount,
      missing_date_count: missingDateCount,
      sale_sequence_gaps: saleSequenceGaps,
    },
    bank_cross_check: {
      bank_statements_found: bankContext?.statementsCount || 0,
      matched_count: matchedCount,
      matched_ttc: matchedTtc,
      unmatched_count: unmatchedCount,
      unmatched_ttc: unmatchedTtc,
      match_rate_pct: matchRatePct,
      unpaid_items: unpaidItems,
    },
  };
}

function fmtMoney(n: number): string {
  return (
    Math.round(Number(n) || 0)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA'
  );
}

export async function buildFneAnalysisPdf(
  analysis: FneBatchAnalysis,
  cabinetName = 'Cabinet Comptable',
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      margins: { top: 44, bottom: 44, left: 42, right: 42 },
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const pageW = doc.page.width - 84;
    const left = 42;
    const primary = '#0369A1';
    const dark = '#0F172A';
    const muted = '#475569';
    const border = '#CBD5E1';

    const ensureSpace = (needed: number) => {
      if (doc.y + needed > doc.page.height - 54) {
        doc.addPage();
      }
    };

    const drawSectionTitle = (title: string) => {
      ensureSpace(46);
      doc.moveDown(0.5);
      doc.font('Helvetica-Bold').fontSize(11.5).fillColor(primary).text(title, left, doc.y);
      const y = doc.y + 2;
      doc.moveTo(left, y).lineTo(left + pageW, y).strokeColor('#BAE6FD').lineWidth(1).stroke();
      doc.y = y + 8;
    };

    const drawTable = (
      headers: Array<{ label: string; width: number; align?: 'left' | 'right' }>,
      rows: string[][],
    ) => {
      const rowH = 19;
      ensureSpace(rowH * 2 + 10);
      const drawHeader = () => {
        const y = doc.y;
        doc.rect(left, y, pageW, rowH).fill('#F0F9FF');
        let x = left;
        doc.font('Helvetica-Bold').fontSize(8.5).fillColor(dark);
        for (const h of headers) {
          doc.text(h.label, x + 4, y + 5, {
            width: h.width - 8,
            align: h.align || 'left',
            lineBreak: false,
          });
          x += h.width;
        }
        doc.moveTo(left, y + rowH).lineTo(left + pageW, y + rowH).strokeColor(border).lineWidth(0.7).stroke();
        doc.y = y + rowH;
      };
      drawHeader();

      for (let i = 0; i < rows.length; i++) {
        if (doc.y + rowH > doc.page.height - 52) {
          doc.addPage();
          drawHeader();
        }
        const y = doc.y;
        if (i % 2 === 1) {
          doc.rect(left, y, pageW, rowH).fill('#F8FAFC');
        }
        let x = left;
        doc.font('Helvetica').fontSize(8.5).fillColor(dark);
        for (let c = 0; c < headers.length; c++) {
          const val = String(rows[i][c] ?? '');
          doc.text(val, x + 4, y + 5, {
            width: headers[c].width - 8,
            align: headers[c].align || 'left',
            ellipsis: true,
            lineBreak: false,
          });
          x += headers[c].width;
        }
        doc.moveTo(left, y + rowH).lineTo(left + pageW, y + rowH).strokeColor('#E2E8F0').lineWidth(0.4).stroke();
        doc.y = y + rowH;
      }
      doc.moveDown(0.3);
    };

    // Header banner
    doc.rect(left, 36, pageW, 56).fill('#0F2942');
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#FFFFFF').text(
      `RAPPORT D'ANALYSE COMPTABLE & FISCALE FNE`,
      left + 14,
      46,
      { width: pageW - 28 },
    );
    const subtitle = `${cabinetName}  |  Dossier : ${analysis.dossier_name}${analysis.dossier_ncc ? ' (NCC : ' + analysis.dossier_ncc + ')' : ''}  |  Periode : ${analysis.period_label}  |  Genere le ${new Date(analysis.generated_at).toLocaleDateString('fr-FR')}`;
    doc.font('Helvetica').fontSize(9).fillColor('#BAE6FD').text(subtitle, left + 14, 67, {
      width: pageW - 28,
      lineBreak: false,
    });
    doc.y = 104;

    // 1. KPIs Summary Boxes (4 boxes)
    const k = analysis.kpis;
    const boxW = (pageW - 18) / 4;
    const kpiBoxes = [
      {
        title: 'ACHATS & IMMO (TTC)',
        val: fmtMoney(k.purchases_ttc),
        sub: `HT : ${fmtMoney(k.purchases_ht)} (${k.purchase_count} fact.)`,
      },
      {
        title: 'VENTES / CA (TTC)',
        val: fmtMoney(k.sales_ttc),
        sub: `HT : ${fmtMoney(k.sales_ht)} (${k.sale_count} fact.)`,
      },
      {
        title: k.tva_net_payable >= 0 ? 'TVA NETTE A PAYER' : 'CREDIT DE TVA DGI',
        val: fmtMoney(Math.abs(k.tva_net_payable)),
        sub: `Coll. ${fmtMoney(k.tva_collected)} / Ded. ${fmtMoney(k.tva_deductible)}`,
      },
      {
        title: 'CONTROLE QUALITE',
        val: `${k.valid_count} fact. valides`,
        sub: `${k.assets_count} immo · ${k.duplicate_count} doubl. · ${k.arithmetic_errors_count} ecart`,
      },
    ];
    const kpiY = doc.y;
    for (let i = 0; i < kpiBoxes.length; i++) {
      const bx = left + i * (boxW + 6);
      doc.rect(bx, kpiY, boxW, 52).fillAndStroke('#F8FAFC', border);
      doc.font('Helvetica-Bold').fontSize(7).fillColor(muted).text(kpiBoxes[i].title, bx + 7, kpiY + 7, {
        width: boxW - 14,
        lineBreak: false,
      });
      doc.font('Helvetica-Bold').fontSize(10.5).fillColor(dark).text(kpiBoxes[i].val, bx + 7, kpiY + 20, {
        width: boxW - 14,
        lineBreak: false,
      });
      doc.font('Helvetica').fontSize(7.2).fillColor(muted).text(kpiBoxes[i].sub, bx + 7, kpiY + 36, {
        width: boxW - 14,
        lineBreak: false,
      });
    }
    doc.y = kpiY + 62;

    // 2. Synthèse TVA DGI
    drawSectionTitle('1. Synthese Declaration TVA (DGI Cote d\'Ivoire)');
    drawTable(
      [
        { label: 'Sens', width: 65 },
        { label: 'Regime / Categorie TVA', width: 160 },
        { label: 'Taux', width: 42, align: 'right' },
        { label: 'Nb', width: 34, align: 'right' },
        { label: 'Base HT', width: 72, align: 'right' },
        { label: 'TVA', width: 68, align: 'right' },
        { label: 'Total TTC', width: pageW - 441, align: 'right' },
      ],
      analysis.tva_breakdown.map((r) => [
        r.direction === 'sale' ? 'Vente' : 'Achat',
        r.category,
        `${r.rate}%`,
        String(r.count),
        fmtMoney(r.base_ht),
        fmtMoney(r.tva_amount),
        fmtMoney(r.total_ttc),
      ]),
    );

    // 3. Synthèse annuelle & mensuelle
    if (analysis.yearly.length) {
      drawSectionTitle('2. Synthese Annuelle (HT & Position TVA)');
      drawTable(
        [
          { label: 'Annee', width: 68 },
          { label: 'Ventes HT', width: 88, align: 'right' },
          { label: 'Achats HT', width: 88, align: 'right' },
          { label: 'TVA Collectee', width: 88, align: 'right' },
          { label: 'TVA Deductible', width: 88, align: 'right' },
          { label: 'TVA Nette', width: pageW - 420, align: 'right' },
        ],
        analysis.yearly.map((y) => [
          y.year,
          fmtMoney(y.sales_ht),
          fmtMoney(y.purchases_ht),
          fmtMoney(y.tva_collected),
          fmtMoney(y.tva_deductible),
          (y.tva_net >= 0 ? '' : '- ') + fmtMoney(Math.abs(y.tva_net)),
        ]),
      );
    }

    if (analysis.monthly.length) {
      drawSectionTitle('Evolution Mensuelle (HT & Position TVA)');
      drawTable(
        [
          { label: 'Periode', width: 68 },
          { label: 'Ventes HT', width: 88, align: 'right' },
          { label: 'Achats HT', width: 88, align: 'right' },
          { label: 'TVA Collectee', width: 88, align: 'right' },
          { label: 'TVA Deductible', width: 88, align: 'right' },
          { label: 'TVA Nette', width: pageW - 420, align: 'right' },
        ],
        analysis.monthly.map((m) => [
          m.month,
          fmtMoney(m.sales_ht),
          fmtMoney(m.purchases_ht),
          fmtMoney(m.tva_collected),
          fmtMoney(m.tva_deductible),
          (m.tva_net >= 0 ? '' : '- ') + fmtMoney(Math.abs(m.tva_net)),
        ]),
      );
    }

    // 4. Top Fournisseurs / Clients
    if (analysis.top_suppliers.length) {
      drawSectionTitle('3. Top Fournisseurs (regroupes par NCC)');
      drawTable(
        [
          { label: 'Fournisseur', width: 160 },
          { label: 'NCC', width: 68 },
          { label: 'Compte', width: 66 },
          { label: 'Nb', width: 30, align: 'right' },
          { label: 'Total HT', width: 75, align: 'right' },
          { label: 'Total TTC', width: 76, align: 'right' },
          { label: 'Part', width: pageW - 475, align: 'right' },
        ],
        analysis.top_suppliers.slice(0, 10).map((s) => [
          s.name,
          s.ncc,
          s.account,
          String(s.count),
          fmtMoney(s.total_ht),
          fmtMoney(s.total_ttc),
          `${s.share_pct}%`,
        ]),
      );
    }
    if (analysis.top_clients.length) {
      drawSectionTitle('Top Clients (regroupes par NCC)');
      drawTable(
        [
          { label: 'Client', width: 160 },
          { label: 'NCC', width: 68 },
          { label: 'Compte', width: 66 },
          { label: 'Nb', width: 30, align: 'right' },
          { label: 'Total HT', width: 75, align: 'right' },
          { label: 'Total TTC', width: 76, align: 'right' },
          { label: 'Part', width: pageW - 475, align: 'right' },
        ],
        analysis.top_clients.slice(0, 10).map((c) => [
          c.name,
          c.ncc,
          c.account,
          String(c.count),
          fmtMoney(c.total_ht),
          fmtMoney(c.total_ttc),
          `${c.share_pct}%`,
        ]),
      );
    }

    // 5. Balance pré-comptable SYSCOHADA
    drawSectionTitle(
      `4. Balance Pre-comptable SYSCOHADA (${analysis.syscohada_balance.balanced ? 'Equilibree' : 'Ecart detecte'})`,
    );
    drawTable(
      [
        { label: 'Compte', width: 66 },
        { label: 'Intitule SYSCOHADA', width: 204 },
        { label: 'Debit', width: 82, align: 'right' },
        { label: 'Credit', width: 82, align: 'right' },
        { label: 'Solde', width: pageW - 434, align: 'right' },
      ],
      [
        ...analysis.syscohada_balance.rows.map((r) => [
          r.account,
          r.label,
          r.debit ? fmtMoney(r.debit) : '—',
          r.credit ? fmtMoney(r.credit) : '—',
          (r.balance >= 0 ? 'D ' : 'C ') + fmtMoney(Math.abs(r.balance)),
        ]),
        [
          'TOTAL',
          'Total mouvements pre-comptables',
          fmtMoney(analysis.syscohada_balance.total_debit),
          fmtMoney(analysis.syscohada_balance.total_credit),
          analysis.syscohada_balance.balanced ? 'Equilibre OK' : 'A verifier',
        ],
      ],
    );

    // 6. Contrôle Fiscal DGI & Audit
    drawSectionTitle('5. Controle Fiscal DGI, Concentration & Rapprochement Banque');
    const ai = analysis.audit_insights;
    const bc = analysis.bank_cross_check;
    drawTable(
      [
        { label: 'Indicateur d\'audit', width: 220 },
        { label: 'Resultat', width: 120, align: 'right' },
        { label: 'Observation', width: pageW - 340 },
      ],
      [
        [
          'Paiements especes >= 250 000 FCFA (DGI)',
          `${ai.cash_risk_count} fact.`,
          ai.cash_risk_count > 0
            ? `Montant a risque : ${fmtMoney(ai.cash_risk_total_ttc)}`
            : 'Conforme — aucun paiement especes au-dessus du seuil',
        ],
        [
          'Concentration Top 3 Fournisseurs (Pareto)',
          `${ai.top3_suppliers_share_pct}%`,
          ai.top3_suppliers_share_pct >= 70
            ? 'Dependance fournisseur elevee (>= 70%)'
            : 'Repartition fournisseurs equilibree',
        ],
        [
          'Ticket moyen Achat / Vente (TTC)',
          fmtMoney(ai.avg_purchase_ttc),
          `Vente moyenne : ${fmtMoney(ai.avg_sale_ttc)}`,
        ],
        [
          'Completude FNE (NCC & Dates)',
          `${ai.missing_ncc_count + ai.missing_date_count} manq.`,
          `${ai.missing_ncc_count} sans NCC · ${ai.missing_date_count} sans date`,
        ],
        [
          'Croisement FNE <-> Releves Bancaires',
          bc.bank_statements_found > 0 ? `${bc.match_rate_pct}%` : 'Aucun releve',
          bc.bank_statements_found > 0
            ? `${bc.matched_count} reglee(s) · ${bc.unmatched_count} non retrouvee(s) (${fmtMoney(bc.unmatched_ttc)})`
            : 'Importez un releve bancaire du meme client pour activer le croisement',
        ],
      ],
    );

    // 7. Alertes & points d'attention
    if (analysis.alerts.length) {
      drawSectionTitle(`6. Points d'attention & Controles (${analysis.alerts.length})`);
      drawTable(
        [
          { label: 'Type', width: 74 },
          { label: 'N° Facture', width: 108 },
          { label: 'Tiers', width: 108 },
          { label: 'Montant TTC', width: 76, align: 'right' },
          { label: 'Observation', width: pageW - 366 },
        ],
        analysis.alerts.slice(0, 25).map((a) => [
          a.kind === 'asset'
            ? 'Immobilisation'
            : a.kind === 'duplicate'
              ? 'Doublon'
              : a.kind === 'cash_risk'
                ? 'Especes DGI'
                : a.kind === 'arithmetic'
                  ? 'Ecart calcul'
                  : 'Exonere 0%',
          a.invoice_number,
          a.third_party,
          fmtMoney(a.amount_ttc),
          a.message,
        ]),
      );
    }

    // Footer on all pages (no auto page break)
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .font('Helvetica')
        .fontSize(8)
        .fillColor(muted)
        .text(
          `KoraDesk Cabinet · ${cabinetName} — Dossier ${analysis.dossier_name} — Page ${i + 1} / ${range.count}`,
          left,
          doc.page.height - 26,
          { width: pageW, align: 'center', lineBreak: false },
        );
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}

export type FneAnomalyPdfInput = {
  batch: {
    dossier_name: string;
    dossier_ncc?: string;
    invoice_count: number;
    total_ht?: number;
    total_tva?: number;
    total_ttc?: number;
  };
  counts: {
    total: number;
    duplicates: number;
    assets: number;
    arithmetic: number;
    mixed_tva?: number;
  };
  anomalies: Array<{
    invoice_date?: string;
    invoice_number?: string;
    filename?: string;
    direction?: string;
    supplier_name?: string;
    supplier_ncc?: string;
    client_name?: string;
    client_ncc?: string;
    total_ht?: number;
    total_tva?: number;
    other_taxes?: number;
    total_ttc?: number;
    tva_rate?: number;
    account_code?: string;
    third_party_account?: string;
    is_duplicate?: boolean;
    is_asset_alert?: boolean;
    arithmetic_ok?: boolean;
    notes?: string;
  }>;
};

function fmtNumPlain(n: number): string {
  const v = Math.round(Number(n) || 0);
  return v.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

export async function buildFneAnomaliesPdf(
  input: FneAnomalyPdfInput,
  cabinetName = 'Cabinet Comptable',
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({
      size: 'A4',
      layout: 'landscape',
      margins: { top: 36, bottom: 36, left: 32, right: 32 },
      bufferPages: true,
    });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const left = 32;
    const pageW = doc.page.width - 64;
    const dark = '#0F172A';
    const muted = '#475569';
    const amber = '#B45309';
    const red = '#B91C1C';
    const border = '#CBD5E1';

    // Banner
    doc.rect(left, 28, pageW, 52).fill('#0F2942');
    doc
      .font('Helvetica-Bold')
      .fontSize(13.5)
      .fillColor('#FFFFFF')
      .text('RAPPORT DE CONTROLE & ANOMALIES FACTURES FNE (DGI)', left + 14, 38, {
        width: pageW - 28,
      });
    const dossierLabel = input.batch.dossier_name || 'Dossier FNE';
    const nccLabel = input.batch.dossier_ncc ? ` (NCC : ${input.batch.dossier_ncc})` : '';
    doc
      .font('Helvetica')
      .fontSize(9)
      .fillColor('#BAE6FD')
      .text(
        `${cabinetName}  |  Dossier : ${dossierLabel}${nccLabel}  |  Lot de ${fmtNumPlain(input.batch.invoice_count)} facture(s)  |  Edite le ${new Date().toLocaleDateString('fr-FR')}`,
        left + 14,
        58,
        { width: pageW - 28, lineBreak: false },
      );

    // KPI strip (5 boxes)
    const totalGapAbs = input.anomalies.reduce((s, a) => {
      if (a.is_duplicate || a.arithmetic_ok) return s;
      const g =
        Math.round(Number(a.total_ht) || 0) +
        Math.round(Number(a.total_tva) || 0) +
        Math.round(Number(a.other_taxes) || 0) -
        Math.round(Number(a.total_ttc) || 0);
      return s + Math.abs(g);
    }, 0);

    const kpis = [
      { label: 'TOTAL ANOMALIES', value: `${input.counts.total}`, sub: `sur ${input.batch.invoice_count} factures`, color: amber },
      { label: 'DOUBLONS FNE', value: `${input.counts.duplicates}`, sub: 'Exclus auto de Sage 100', color: red },
      { label: 'IMMOBILISATIONS', value: `${input.counts.assets}`, sub: 'A verifier en classe 2', color: '#0369A1' },
      { label: 'ECARTS DE CALCUL', value: `${input.counts.arithmetic}`, sub: `Cumul abs. : ${fmtNumPlain(totalGapAbs)} F`, color: red },
      { label: 'FACTURES MULTI-TVA', value: `${input.counts.mixed_tva ?? 0}`, sub: 'Taux mixtes (0% / 9% / 18%)', color: '#4338CA' },
    ];
    const gap = 8;
    const boxW = (pageW - gap * (kpis.length - 1)) / kpis.length;
    const boxY = 90;
    const boxH = 44;
    kpis.forEach((k, idx) => {
      const bx = left + idx * (boxW + gap);
      doc.rect(bx, boxY, boxW, boxH).fillAndStroke('#F8FAFC', '#E2E8F0');
      doc.font('Helvetica-Bold').fontSize(7.2).fillColor(muted).text(k.label, bx + 8, boxY + 6, { width: boxW - 16, lineBreak: false });
      doc.font('Helvetica-Bold').fontSize(13).fillColor(k.color).text(k.value, bx + 8, boxY + 16, { width: boxW - 16, lineBreak: false });
      doc.font('Helvetica').fontSize(7.2).fillColor(muted).text(k.sub, bx + 8, boxY + 32, { width: boxW - 16, lineBreak: false });
    });

    // Methodological note for the Chief Accountant / Partner
    const noteY = boxY + boxH + 8;
    const noteH = 38;
    doc.rect(left, noteY, pageW, noteH).fillAndStroke('#FFFBEB', '#F59E0B');
    doc
      .font('Helvetica-Bold')
      .fontSize(8)
      .fillColor('#92400E')
      .text(
        'Note methodologique — Equilibrage comptable Sage 100 i7 (0 FCFA d\'ecart) :',
        left + 10,
        noteY + 6,
        { width: pageW - 20 },
      );
    doc
      .font('Helvetica')
      .fontSize(7.6)
      .fillColor('#78350F')
      .text(
        '1) Les doublons FNE sont automatiquement exclus de l\'export Sage.  2) La TVA DGI (4452/4431) et le Total TTC Tiers (4011/4111) sont preserves intacts ; les petits arrondis (1-5 F) et timbres non ventiles sont ajustes automatiquement sur le compte de charge afin de garantir Debit = Credit au franc pres dans Sage 100.  3) Chaque montant (HT, TVA, Autres taxes, TTC) et chaque compte reste modifiable dans KoraDesk avant export.',
        left + 10,
        noteY + 17,
        { width: pageW - 20 },
      );

    doc.y = noteY + noteH + 10;

    // Detailed Table (Landscape width = ~778pt)
    const cols: Array<{ label: string; width: number; align?: 'left' | 'right' }> = [
      { label: 'Date', width: 56 },
      { label: 'N° Facture FNE', width: 108 },
      { label: 'Tiers / NCC', width: 136 },
      { label: 'Anomalie detectee', width: 130 },
      { label: 'HT (F)', width: 68, align: 'right' },
      { label: 'TVA (F)', width: 60, align: 'right' },
      { label: 'Autres', width: 46, align: 'right' },
      { label: 'TTC (F)', width: 68, align: 'right' },
      { label: 'Ecart (F)', width: 58, align: 'right' },
      { label: 'Compte', width: 48 },
    ];
    const rowH = 19;

    const drawHeader = () => {
      const y = doc.y;
      doc.rect(left, y, pageW, rowH).fill('#0F2942');
      let x = left;
      doc.font('Helvetica-Bold').fontSize(7.6).fillColor('#FFFFFF');
      for (const c of cols) {
        doc.text(c.label, x + 3, y + 6, {
          width: c.width - 6,
          align: c.align || 'left',
          lineBreak: false,
        });
        x += c.width;
      }
      doc.y = y + rowH;
    };

    if (!input.anomalies.length) {
      doc
        .font('Helvetica-Bold')
        .fontSize(10.5)
        .fillColor('#15803D')
        .text('Aucune anomalie detectee sur ce lot FNE. Toutes les factures sont conformes et equilibrees.', left, doc.y + 10);
    } else {
      drawHeader();
      for (let i = 0; i < input.anomalies.length; i++) {
        if (doc.y + rowH > doc.page.height - 42) {
          doc.addPage();
          drawHeader();
        }
        const a = input.anomalies[i];
        const y = doc.y;
        if (i % 2 === 1) {
          doc.rect(left, y, pageW, rowH).fill('#F8FAFC');
        }
        const ht = Math.round(Number(a.total_ht) || 0);
        const tva = Math.round(Number(a.total_tva) || 0);
        const other = Math.round(Number(a.other_taxes) || 0);
        const ttc = Math.round(Number(a.total_ttc) || 0);
        const gapVal = ht + tva + other - ttc;

        const tags: string[] = [];
        if (a.is_duplicate) tags.push('DOUBLON (exclu)');
        if (a.is_asset_alert) tags.push('IMMOBILISATION');
        if (!a.arithmetic_ok) {
          tags.push(
            Math.abs(gapVal) <= 5
              ? 'Arrondi DGI'
              : gapVal < 0 && Math.abs(gapVal) <= 5000
                ? 'Timbre / Taxe annexe'
                : 'Ecart HT+TVA vs TTC',
          );
        }
        const party = a.direction === 'sale' ? a.client_name : a.supplier_name;
        const ncc = a.direction === 'sale' ? a.client_ncc : a.supplier_ncc;
        const rowValues = [
          a.invoice_date || '-',
          a.invoice_number || a.filename || '-',
          `${party || '-'}${ncc ? ' (' + ncc + ')' : ''}`,
          tags.join(' + ') || 'Controle',
          fmtNumPlain(ht),
          fmtNumPlain(tva),
          other ? fmtNumPlain(other) : '0',
          fmtNumPlain(ttc),
          gapVal === 0 ? '0' : (gapVal > 0 ? '+' : '') + fmtNumPlain(gapVal),
          a.account_code || '-',
        ];

        let x = left;
        for (let c = 0; c < cols.length; c++) {
          const isGapCol = c === 8 && gapVal !== 0;
          const isTagCol = c === 3;
          doc
            .font(isGapCol || isTagCol ? 'Helvetica-Bold' : 'Helvetica')
            .fontSize(7.4)
            .fillColor(isGapCol ? red : isTagCol ? amber : dark)
            .text(rowValues[c], x + 3, y + 6, {
              width: cols[c].width - 6,
              align: cols[c].align || 'left',
              ellipsis: true,
              lineBreak: false,
            });
          x += cols[c].width;
        }
        doc
          .moveTo(left, y + rowH)
          .lineTo(left + pageW, y + rowH)
          .strokeColor(border)
          .lineWidth(0.35)
          .stroke();
        doc.y = y + rowH;
      }
    }

    // Footer with page numbering
    const range = doc.bufferedPageRange();
    for (let i = range.start; i < range.start + range.count; i++) {
      doc.switchToPage(i);
      const savedBottom = doc.page.margins.bottom;
      doc.page.margins.bottom = 0;
      doc
        .font('Helvetica')
        .fontSize(7.8)
        .fillColor(muted)
        .text(
          `KoraDesk Cabinet · ${cabinetName} — Rapport d'Anomalies FNE (${dossierLabel}) — Page ${i + 1} / ${range.count}`,
          left,
          doc.page.height - 22,
          { width: pageW, align: 'center', lineBreak: false },
        );
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}
