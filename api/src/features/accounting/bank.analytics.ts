import { FnePeriodFilter, resolveFnePeriodBounds } from './accounting.analytics';
import { BankOperation, suggestBankLedgerAccount } from './accounting.parsers';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');

export type BankStatementRecord = {
  id: string;
  dossier_name?: string;
  bank_name?: string;
  account_number?: string;
  period_label?: string;
  pages_found?: number;
  pages_expected?: number;
  missing_pages?: number[];
  stated_debit?: number | string | null;
  stated_credit?: number | string | null;
  closing_balance?: number | string | null;
  operations?: BankOperation[];
  reconciliation?: any;
};

export type BankStatementAnalysis = {
  statement_id: string;
  dossier_name: string;
  bank_name: string;
  account_number: string;
  scope: 'statement' | 'dossier';
  period_label: string;
  date_from: string;
  date_to: string;
  available_years: string[];
  generated_at: string;
  kpis: {
    operations_count: number;
    debit_count: number;
    credit_count: number;
    total_debit: number;
    total_credit: number;
    net_cashflow: number;
    stated_debit: number | null;
    stated_credit: number | null;
    closing_balance: number | null;
    estimated_opening_balance: number | null;
    min_running_balance: number;
    max_running_balance: number;
    debit_diff: number | null;
    credit_diff: number | null;
    totals_match: boolean;
    bank_fees_total: number;
    tob_total: number;
    expected_tob_10pct: number;
    tob_gap: number;
    stamp_duty_total: number;
    unpaid_fees_total: number;
    total_bank_cost: number;
    bank_cost_ratio_pct: number;
    cheques_count: number;
    cheques_total: number;
    unpaid_cheques_count: number;
    unpaid_cheques_total: number;
    high_cash_count: number;
    high_cash_total: number;
    duplicate_suspects_count: number;
    unidentified_count: number;
    pages_found: number;
    pages_expected: number;
    missing_pages: number[];
  };
  reconciliation_summary: {
    has_reconciliation: boolean;
    match_rate_pct: number;
    matched_count: number;
    bank_only_count: number;
    bank_only_amount: number;
    ledger_only_count: number;
    ledger_only_amount: number;
  };
  monthly: Array<{
    month: string;
    count: number;
    credits: number;
    debits: number;
    net: number;
    fees: number;
  }>;
  yearly: Array<{
    year: string;
    count: number;
    credits: number;
    debits: number;
    net: number;
    fees: number;
  }>;
  cashflow_curve: Array<{
    label: string;
    date: string;
    balance: number;
    credit: number;
    debit: number;
  }>;
  categories: Array<{
    key: string;
    label: string;
    count: number;
    debit: number;
    credit: number;
    volume: number;
    share_pct: number;
  }>;
  cost_breakdown: Array<{
    label: string;
    account: string;
    amount: number;
    share_pct: number;
  }>;
  cheques_inventory: Array<{
    cheque_number: string;
    date: string;
    kind: 'emis' | 'remis' | 'impaye';
    description: string;
    amount: number;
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
  alerts: Array<{
    severity: 'danger' | 'warning' | 'info';
    kind: 'missing_pages' | 'totals_gap' | 'tob_gap' | 'unpaid_cheque' | 'duplicate' | 'high_cash';
    date: string;
    amount: number;
    title: string;
    message: string;
  }>;
};

function num(v: unknown): number {
  const n = Number(v);
  return Number.isFinite(n) ? Math.round(n) : 0;
}

function normStr(s: unknown): string {
  return String(s || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toUpperCase();
}

function bankAccountLabel(code: string): string {
  if (code.startsWith('521')) return 'Banques locales (Trésorerie)';
  if (code.startsWith('6318')) return 'Frais bancaires & commissions';
  if (code.startsWith('631')) return 'Frais bancaires';
  if (code.startsWith('646')) return 'Droits de timbre & enregistrement';
  if (code.startsWith('445')) return 'État, TOB / Taxes sur services bancaires';
  if (code.startsWith('401')) return 'Fournisseurs — Règlements';
  if (code.startsWith('411')) return 'Clients — Encaissements';
  if (code.startsWith('471')) return 'Comptes d’attente à imputer';
  return 'Compte général SYSCOHADA';
}

export function computeBankStatementAnalysis(
  statement: BankStatementRecord,
  allStatements: BankStatementRecord[],
  filter?: FnePeriodFilter,
): BankStatementAnalysis {
  const scope: 'statement' | 'dossier' = filter?.scope === 'dossier' ? 'dossier' : 'statement';
  const sourceStatements = scope === 'dossier' && allStatements.length ? allStatements : [statement];

  const allOps: BankOperation[] = [];
  for (const st of sourceStatements) {
    if (Array.isArray(st.operations)) {
      allOps.push(...st.operations);
    }
  }

  const yearSet = new Set<string>();
  for (const op of allOps) {
    if (op.date && /^\d{4}/.test(op.date)) yearSet.add(op.date.slice(0, 4));
  }
  const availableYears = Array.from(yearSet).sort((a, b) => b.localeCompare(a));

  const bounds = resolveFnePeriodBounds(filter);
  const ops = (
    bounds.dateFrom || bounds.dateTo
      ? allOps.filter((op) => {
          const d = String(op.date || '').slice(0, 10);
          if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) return false;
          if (bounds.dateFrom && d < bounds.dateFrom) return false;
          if (bounds.dateTo && d > bounds.dateTo) return false;
          return true;
        })
      : allOps
  )
    .slice()
    .sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));

  const bankLedgerAcc = suggestBankLedgerAccount(statement.bank_name);
  const HIGH_CASH_THRESHOLD = 500000;

  let totalDebit = 0;
  let totalCredit = 0;
  let debitCount = 0;
  let creditCount = 0;

  let bankFeesTotal = 0;
  let unpaidFeesTotal = 0;
  let tobTotal = 0;
  let stampDutyTotal = 0;

  let chequesCount = 0;
  let chequesTotal = 0;
  let unpaidChequesCount = 0;
  let unpaidChequesTotal = 0;
  let highCashCount = 0;
  let highCashTotal = 0;
  let unidentifiedCount = 0;

  const monthMap = new Map<
    string,
    { month: string; count: number; credits: number; debits: number; net: number; fees: number }
  >();
  const yearMap = new Map<
    string,
    { year: string; count: number; credits: number; debits: number; net: number; fees: number }
  >();
  const catMap = new Map<
    string,
    { key: string; label: string; count: number; debit: number; credit: number; volume: number }
  >();
  const balanceMap = new Map<string, { account: string; label: string; debit: number; credit: number }>();
  const chequesInventory: BankStatementAnalysis['cheques_inventory'] = [];
  const alerts: BankStatementAnalysis['alerts'] = [];

  const addLedger = (account: string, debit: number, credit: number) => {
    const acc = String(account || '471000').trim();
    const cur = balanceMap.get(acc) || { account: acc, label: bankAccountLabel(acc), debit: 0, credit: 0 };
    cur.debit += debit;
    cur.credit += credit;
    balanceMap.set(acc, cur);
  };

  const addCat = (key: string, label: string, debit: number, credit: number) => {
    const cur = catMap.get(key) || { key, label, count: 0, debit: 0, credit: 0, volume: 0 };
    cur.count++;
    cur.debit += debit;
    cur.credit += credit;
    cur.volume += debit + credit;
    catMap.set(key, cur);
  };

  // Duplicate detection window (same debit > 0 within 2 days)
  const seenDebits = new Map<number, Array<{ date: string; desc: string }>>();
  let duplicateSuspectsCount = 0;

  // Daily aggregation for smooth cashflow curve
  const dayMap = new Map<string, { date: string; credit: number; debit: number }>();

  for (const op of ops) {
    const debit = Math.max(0, num(op.debit));
    const credit = Math.max(0, num(op.credit));
    const amt = debit || credit;
    const upper = normStr(op.description);
    const catUpper = normStr(op.category);
    const date = String(op.date || '').slice(0, 10);

    if (debit > 0) {
      debitCount++;
      totalDebit += debit;
    }
    if (credit > 0) {
      creditCount++;
      totalCredit += credit;
    }

    const stamp = Math.max(0, num(op.stamp_duty));
    if (stamp > 0) stampDutyTotal += stamp;
    if (/TIMBRE/.test(upper) && debit > 0 && stamp === 0) {
      stampDutyTotal += debit;
    }

    const isTob =
      /MONTANT\s+DE\s+LA\s+TAXE|TAXE\s+SUR\s+OP|\bTOB\b|TVA\s+SUR\s+FRAIS|TAF\b/.test(upper) ||
      /TAXE|TOB/.test(catUpper);
    const isUnpaid = /IMPAYE|REJET\s*CHQ|CHQ\s*IMPAYE/.test(upper);
    const isFee =
      !isTob &&
      (/FRAIS|COMMISSION|AGIOS|TENUE\s+DE\s+COMPTE|ARRETE|INTERET\s+DEBITEUR|CERTIFICATION/.test(
        upper,
      ) ||
        /FRAIS/.test(catUpper) ||
        String(op.suggested_account || '').startsWith('631'));
    const isCheque = Boolean(op.cheque_number) || /CHEQUE|\bCHQ\b/.test(upper);
    const isVirement = /VIREMENT|\bVIR\b|TRANSFERT/.test(upper);
    const isCash = /VERSEMENT|ESPECE|RETRAIT\s+ESPECE|\bGAB\b|\bDAB\b|GUICHET/.test(upper);

    let opFee = 0;
    if (isTob && debit > 0) {
      tobTotal += debit;
      opFee += debit;
      addCat('tob', 'TOB & Taxes bancaires', debit, credit);
    } else if (isFee && debit > 0) {
      bankFeesTotal += debit;
      if (isUnpaid) unpaidFeesTotal += debit;
      opFee += debit;
      addCat('fees', 'Frais & Commissions bancaires', debit, credit);
    } else if (isUnpaid) {
      unpaidChequesCount++;
      unpaidChequesTotal += amt;
      addCat('unpaid', 'Chèques impayés / Rejets', debit, credit);
      alerts.push({
        severity: 'danger',
        kind: 'unpaid_cheque',
        date,
        amount: amt,
        title: 'Chèque impayé / rejet',
        message: `${op.description || 'Chèque impayé'} — régulariser le compte client et recouvrer`,
      });
    } else if (isCheque) {
      addCat('cheques', 'Chèques (émis & remis)', debit, credit);
    } else if (isVirement) {
      addCat('virements', 'Virements & Transferts', debit, credit);
    } else if (isCash) {
      addCat('cash', 'Versements & Retraits espèces', debit, credit);
    } else {
      addCat('other', 'Autres opérations', debit, credit);
    }

    if (isCheque && !isFee && !isTob) {
      chequesCount++;
      chequesTotal += amt;
      if (chequesInventory.length < 80) {
        chequesInventory.push({
          cheque_number: op.cheque_number || '—',
          date,
          kind: isUnpaid ? 'impaye' : debit > 0 ? 'emis' : 'remis',
          description: op.description || '',
          amount: amt,
        });
      }
    }

    if (isCash && amt >= HIGH_CASH_THRESHOLD) {
      highCashCount++;
      highCashTotal += amt;
      alerts.push({
        severity: 'warning',
        kind: 'high_cash',
        date,
        amount: amt,
        title: 'Opération espèces importante (CENTIF / DGI)',
        message: `${op.description || 'Opération espèces'} (${fmtMoney(amt)}) — conserver justificatif d’origine / bordereau`,
      });
    }

    // Duplicate debit suspect check (ignore small bank fees/stamps < 5000 F)
    if (debit >= 5000 && !isFee && !isTob) {
      const prevs = seenDebits.get(debit) || [];
      const curTs = date ? Date.parse(date) : NaN;
      const dupMatch = prevs.find((p) => {
        if (!p.date || isNaN(curTs)) return false;
        const pTs = Date.parse(p.date);
        return !isNaN(pTs) && Math.abs(curTs - pTs) <= 2 * 86400000;
      });
      if (dupMatch) {
        duplicateSuspectsCount++;
        alerts.push({
          severity: 'warning',
          kind: 'duplicate',
          date,
          amount: debit,
          title: 'Doublon bancaire suspect',
          message: `Débit identique de ${fmtMoney(debit)} détecté à ≤ 48h d’intervalle (${dupMatch.date} et ${date}) — vérifier qu’il ne s’agit pas d’un double prélèvement`,
        });
      }
      prevs.push({ date, desc: op.description || '' });
      seenDebits.set(debit, prevs);
    }

    // Monthly & Yearly aggregation
    const month = /^\d{4}-\d{2}/.test(date) ? date.slice(0, 7) : 'Sans date';
    const mEntry = monthMap.get(month) || { month, count: 0, credits: 0, debits: 0, net: 0, fees: 0 };
    mEntry.count++;
    mEntry.credits += credit;
    mEntry.debits += debit;
    mEntry.net = mEntry.credits - mEntry.debits;
    mEntry.fees += opFee + stamp;
    monthMap.set(month, mEntry);

    const yr = /^\d{4}/.test(date) ? date.slice(0, 4) : 'Sans date';
    const yEntry = yearMap.get(yr) || { year: yr, count: 0, credits: 0, debits: 0, net: 0, fees: 0 };
    yEntry.count++;
    yEntry.credits += credit;
    yEntry.debits += debit;
    yEntry.net = yEntry.credits - yEntry.debits;
    yEntry.fees += opFee + stamp;
    yearMap.set(yr, yEntry);

    const dayKey = /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : 'Sans date';
    const dEntry = dayMap.get(dayKey) || { date: dayKey, credit: 0, debit: 0 };
    dEntry.credit += credit;
    dEntry.debit += debit;
    dayMap.set(dayKey, dEntry);

    // SYSCOHADA pre-accounting balance (matches Sage bank export!)
    const rawAcc = String(op.suggested_account || '').trim();
    const mappedAcc = isTob
      ? '445400'
      : rawAcc === '631000'
        ? '631800'
        : rawAcc === '401000'
          ? '401100'
          : rawAcc === '411000'
            ? '411100'
            : rawAcc || (debit > 0 ? '401100' : '411100');
    if (mappedAcc === '471000') unidentifiedCount++;
    if (debit > 0) {
      addLedger(mappedAcc, debit, 0);
      addLedger(bankLedgerAcc, 0, debit);
    } else if (credit > 0) {
      addLedger(bankLedgerAcc, credit, 0);
      addLedger(mappedAcc, 0, credit);
    }
  }

  // Compute running cashflow curve
  const netCashflow = totalCredit - totalDebit;
  const closingBalance =
    scope === 'statement' && bounds.period === 'all' && statement.closing_balance != null
      ? num(statement.closing_balance)
      : null;
  const estimatedOpeningBalance =
    closingBalance !== null ? closingBalance - netCashflow : null;

  let running = estimatedOpeningBalance ?? 0;
  let minRunning = running;
  let maxRunning = running;
  const cashflowCurve: BankStatementAnalysis['cashflow_curve'] = [];
  const sortedDays = Array.from(dayMap.values()).sort((a, b) => a.date.localeCompare(b.date));
  for (const d of sortedDays) {
    running += d.credit - d.debit;
    if (running < minRunning) minRunning = running;
    if (running > maxRunning) maxRunning = running;
    cashflowCurve.push({
      label: d.date.length === 10 ? `${d.date.slice(8, 10)}/${d.date.slice(5, 7)}` : d.date,
      date: d.date,
      balance: running,
      credit: d.credit,
      debit: d.debit,
    });
  }

  // Statement integrity & TOB 10% audit
  const statedDebit =
    scope === 'statement' && bounds.period === 'all' && statement.stated_debit != null
      ? num(statement.stated_debit)
      : null;
  const statedCredit =
    scope === 'statement' && bounds.period === 'all' && statement.stated_credit != null
      ? num(statement.stated_credit)
      : null;
  const debitDiff = statedDebit !== null ? totalDebit - statedDebit : null;
  const creditDiff = statedCredit !== null ? totalCredit - statedCredit : null;
  const totalsMatch =
    (debitDiff === null || Math.abs(debitDiff) <= 2) &&
    (creditDiff === null || Math.abs(creditDiff) <= 2);

  const missingPages = Array.isArray(statement.missing_pages) ? statement.missing_pages : [];
  if (missingPages.length) {
    alerts.unshift({
      severity: 'danger',
      kind: 'missing_pages',
      date: '',
      amount: 0,
      title: `Page(s) manquante(s) dans le scan (${missingPages.join(', ')})`,
      message: `Le relevé comporte ${statement.pages_found || 0}/${statement.pages_expected || 0} pages — réclamer les pages manquantes avant clôture comptable`,
    });
  }
  if (!totalsMatch) {
    alerts.unshift({
      severity: 'danger',
      kind: 'totals_gap',
      date: '',
      amount: Math.abs((debitDiff || 0) + (creditDiff || 0)),
      title: 'Écart avec les totaux annoncés par la banque',
      message: `Écart Débits : ${fmtMoney(debitDiff || 0)} · Écart Crédits : ${fmtMoney(creditDiff || 0)} — vérifier une page manquante ou une ligne tronquée`,
    });
  }

  const expectedTob = Math.round(bankFeesTotal * 0.1);
  const tobGap = tobTotal - expectedTob;
  if (bankFeesTotal > 0 && tobTotal > 0 && Math.abs(tobGap) > 500) {
    alerts.push({
      severity: 'warning',
      kind: 'tob_gap',
      date: '',
      amount: Math.abs(tobGap),
      title: 'Écart sur contrôle TOB 10 %',
      message: `TOB prélevée (${fmtMoney(tobTotal)}) vs 10 % des commissions (${fmtMoney(expectedTob)}) → écart de ${fmtMoney(tobGap)} à vérifier auprès de la banque`,
    });
  }

  const totalBankCost = bankFeesTotal + tobTotal + stampDutyTotal;
  const totalVolume = totalDebit + totalCredit;
  const bankCostRatioPct =
    totalVolume > 0 ? Math.round((totalBankCost / totalVolume) * 10000) / 100 : 0;

  const costBreakdown = [
    {
      label: 'Commissions & Frais bancaires',
      account: '631800',
      amount: Math.max(0, bankFeesTotal - unpaidFeesTotal),
    },
    { label: 'Commissions chèques impayés', account: '631800', amount: unpaidFeesTotal },
    { label: 'TOB / Taxes sur opérations bancaires', account: '445400', amount: tobTotal },
    { label: 'Droits de timbre (100 F / versement)', account: '646000', amount: stampDutyTotal },
  ]
    .filter((c) => c.amount > 0)
    .map((c) => ({
      ...c,
      share_pct: totalBankCost > 0 ? Math.round((c.amount / totalBankCost) * 1000) / 10 : 0,
    }));

  const categories = Array.from(catMap.values())
    .sort((a, b) => b.volume - a.volume)
    .map((c) => ({
      ...c,
      share_pct: totalVolume > 0 ? Math.round((c.volume / totalVolume) * 1000) / 10 : 0,
    }));

  const balanceRows = Array.from(balanceMap.values())
    .sort((a, b) => a.account.localeCompare(b.account))
    .map((r) => ({ ...r, balance: r.debit - r.credit }));
  const balDebit = balanceRows.reduce((s, r) => s + r.debit, 0);
  const balCredit = balanceRows.reduce((s, r) => s + r.credit, 0);

  // Reconciliation summary if already reconciled with Ledger
  const rec = statement.reconciliation;
  const hasRec = Boolean(rec && typeof rec === 'object');
  const matchedCnt = hasRec ? Number(rec.matched_count ?? rec.matched?.length ?? 0) : 0;
  const bankOnlyList = hasRec && Array.isArray(rec.bank_only) ? rec.bank_only : [];
  const ledgerOnlyList = hasRec && Array.isArray(rec.ledger_only) ? rec.ledger_only : [];
  const recTotalBase = matchedCnt + bankOnlyList.length;

  return {
    statement_id: statement.id,
    dossier_name: statement.dossier_name || 'Dossier Banque',
    bank_name: statement.bank_name || 'Banque',
    account_number: statement.account_number || '',
    scope,
    period_label: bounds.label,
    date_from: bounds.dateFrom,
    date_to: bounds.dateTo,
    available_years: availableYears,
    generated_at: new Date().toISOString(),
    kpis: {
      operations_count: ops.length,
      debit_count: debitCount,
      credit_count: creditCount,
      total_debit: totalDebit,
      total_credit: totalCredit,
      net_cashflow: netCashflow,
      stated_debit: statedDebit,
      stated_credit: statedCredit,
      closing_balance: closingBalance,
      estimated_opening_balance: estimatedOpeningBalance,
      min_running_balance: minRunning,
      max_running_balance: maxRunning,
      debit_diff: debitDiff,
      credit_diff: creditDiff,
      totals_match: totalsMatch,
      bank_fees_total: bankFeesTotal,
      tob_total: tobTotal,
      expected_tob_10pct: expectedTob,
      tob_gap: tobGap,
      stamp_duty_total: stampDutyTotal,
      unpaid_fees_total: unpaidFeesTotal,
      total_bank_cost: totalBankCost,
      bank_cost_ratio_pct: bankCostRatioPct,
      cheques_count: chequesCount,
      cheques_total: chequesTotal,
      unpaid_cheques_count: unpaidChequesCount,
      unpaid_cheques_total: unpaidChequesTotal,
      high_cash_count: highCashCount,
      high_cash_total: highCashTotal,
      duplicate_suspects_count: duplicateSuspectsCount,
      unidentified_count: unidentifiedCount,
      pages_found: Number(statement.pages_found) || 0,
      pages_expected: Number(statement.pages_expected) || 0,
      missing_pages: missingPages,
    },
    reconciliation_summary: {
      has_reconciliation: hasRec,
      match_rate_pct: recTotalBase > 0 ? Math.round((matchedCnt / recTotalBase) * 1000) / 10 : 0,
      matched_count: matchedCnt,
      bank_only_count: bankOnlyList.length,
      bank_only_amount: bankOnlyList.reduce(
        (s: number, x: any) => s + Math.abs(num(x.debit) || num(x.credit) || num(x.amount)),
        0,
      ),
      ledger_only_count: ledgerOnlyList.length,
      ledger_only_amount: ledgerOnlyList.reduce(
        (s: number, x: any) => s + Math.abs(num(x.debit) || num(x.credit) || num(x.amount)),
        0,
      ),
    },
    monthly: Array.from(monthMap.values()).sort((a, b) => a.month.localeCompare(b.month)),
    yearly: Array.from(yearMap.values()).sort((a, b) => a.year.localeCompare(b.year)),
    cashflow_curve: cashflowCurve.slice(-45),
    categories,
    cost_breakdown: costBreakdown,
    cheques_inventory: chequesInventory,
    syscohada_balance: {
      rows: balanceRows,
      total_debit: balDebit,
      total_credit: balCredit,
      balanced: Math.abs(balDebit - balCredit) <= 2,
    },
    alerts: alerts.slice(0, 50),
  };
}

function fmtMoney(n: number): string {
  return (
    Math.round(Number(n) || 0)
      .toString()
      .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA'
  );
}

export async function buildBankAnalysisPdf(
  analysis: BankStatementAnalysis,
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
      if (doc.y + needed > doc.page.height - 54) doc.addPage();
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
        if (i % 2 === 1) doc.rect(left, y, pageW, rowH).fill('#F8FAFC');
        let x = left;
        doc.font('Helvetica').fontSize(8.5).fillColor(dark);
        for (let c = 0; c < headers.length; c++) {
          doc.text(String(rows[i][c] ?? ''), x + 4, y + 5, {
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

    // Banner
    doc.rect(left, 36, pageW, 56).fill('#0F2942');
    doc.font('Helvetica-Bold').fontSize(14).fillColor('#FFFFFF').text(
      `RAPPORT D'AUDIT & ANALYSE BANCAIRE`,
      left + 14,
      46,
      { width: pageW - 28 },
    );
    const sub = `${cabinetName}  |  Dossier : ${analysis.dossier_name} (${analysis.bank_name})  |  Periode : ${analysis.period_label}`;
    doc.font('Helvetica').fontSize(9).fillColor('#BAE6FD').text(sub, left + 14, 67, {
      width: pageW - 28,
      lineBreak: false,
    });
    doc.y = 104;

    const k = analysis.kpis;
    const boxW = (pageW - 18) / 4;
    const boxes = [
      {
        title: 'ENCAISSEMENTS (CREDITS)',
        val: fmtMoney(k.total_credit),
        sub: `${k.credit_count} operation(s)`,
      },
      {
        title: 'DECAISSEMENTS (DEBITS)',
        val: fmtMoney(k.total_debit),
        sub: `${k.debit_count} operation(s)`,
      },
      {
        title: 'FLUX NET DE TRESORERIE',
        val: (k.net_cashflow >= 0 ? '+ ' : '- ') + fmtMoney(Math.abs(k.net_cashflow)),
        sub: k.closing_balance !== null ? `Solde final : ${fmtMoney(k.closing_balance)}` : `${k.operations_count} operations`,
      },
      {
        title: 'COUT REEL DE LA BANQUE',
        val: fmtMoney(k.total_bank_cost),
        sub: `Frais ${fmtMoney(k.bank_fees_total)} · TOB ${fmtMoney(k.tob_total)}`,
      },
    ];
    const kpiY = doc.y;
    for (let i = 0; i < boxes.length; i++) {
      const bx = left + i * (boxW + 6);
      doc.rect(bx, kpiY, boxW, 52).fillAndStroke('#F8FAFC', border);
      doc.font('Helvetica-Bold').fontSize(7).fillColor(muted).text(boxes[i].title, bx + 7, kpiY + 7, {
        width: boxW - 14,
        lineBreak: false,
      });
      doc.font('Helvetica-Bold').fontSize(10).fillColor(dark).text(boxes[i].val, bx + 7, kpiY + 20, {
        width: boxW - 14,
        lineBreak: false,
      });
      doc.font('Helvetica').fontSize(7.2).fillColor(muted).text(boxes[i].sub, bx + 7, kpiY + 36, {
        width: boxW - 14,
        lineBreak: false,
      });
    }
    doc.y = kpiY + 62;

    // 1. Audit Frais Bancaires & TOB 10%
    drawSectionTitle('1. Audit des Frais Bancaires & Controle TOB 10%');
    drawTable(
      [
        { label: 'Poste de cout bancaire', width: 210 },
        { label: 'Compte SYSCOHADA', width: 95 },
        { label: 'Montant', width: 110, align: 'right' },
        { label: 'Part / Controle', width: pageW - 415, align: 'right' },
      ],
      [
        ...analysis.cost_breakdown.map((c) => [
          c.label,
          c.account,
          fmtMoney(c.amount),
          `${c.share_pct}%`,
        ]),
        [
          'Controle TOB 10% theorique vs prelevee',
          '445400',
          fmtMoney(k.expected_tob_10pct),
          Math.abs(k.tob_gap) <= 500 ? 'Conforme' : `Ecart : ${fmtMoney(k.tob_gap)}`,
        ],
        [
          'TOTAL COUT BANCAIRE',
          '631 / 646 / 445',
          fmtMoney(k.total_bank_cost),
          `${k.bank_cost_ratio_pct}% des flux`,
        ],
      ],
    );

    // 2. Synthese Annuelle & Mensuelle
    if (analysis.yearly.length) {
      drawSectionTitle('2. Synthese Annuelle de Tresorerie');
      drawTable(
        [
          { label: 'Annee', width: 65 },
          { label: 'Ops', width: 45, align: 'right' },
          { label: 'Encaissements', width: 100, align: 'right' },
          { label: 'Decaissements', width: 100, align: 'right' },
          { label: 'Flux Net', width: 100, align: 'right' },
          { label: 'Frais & TOB', width: pageW - 410, align: 'right' },
        ],
        analysis.yearly.map((y) => [
          y.year,
          String(y.count),
          fmtMoney(y.credits),
          fmtMoney(y.debits),
          (y.net >= 0 ? '+ ' : '- ') + fmtMoney(Math.abs(y.net)),
          fmtMoney(y.fees),
        ]),
      );
    }

    if (analysis.monthly.length) {
      drawSectionTitle('Evolution Mensuelle de Tresorerie');
      drawTable(
        [
          { label: 'Mois', width: 65 },
          { label: 'Ops', width: 45, align: 'right' },
          { label: 'Encaissements', width: 100, align: 'right' },
          { label: 'Decaissements', width: 100, align: 'right' },
          { label: 'Flux Net', width: 100, align: 'right' },
          { label: 'Frais & TOB', width: pageW - 410, align: 'right' },
        ],
        analysis.monthly.map((m) => [
          m.month,
          String(m.count),
          fmtMoney(m.credits),
          fmtMoney(m.debits),
          (m.net >= 0 ? '+ ' : '- ') + fmtMoney(Math.abs(m.net)),
          fmtMoney(m.fees),
        ]),
      );
    }

    // 3. Inventaire des cheques
    if (analysis.cheques_inventory.length) {
      drawSectionTitle(`3. Inventaire des Cheques (${analysis.cheques_inventory.length})`);
      drawTable(
        [
          { label: 'Date', width: 68 },
          { label: 'N° Cheque', width: 78 },
          { label: 'Sens', width: 60 },
          { label: 'Libelle', width: pageW - 296 },
          { label: 'Montant', width: 90, align: 'right' },
        ],
        analysis.cheques_inventory.slice(0, 30).map((c) => [
          c.date || '—',
          c.cheque_number,
          c.kind === 'impaye' ? 'Impaye' : c.kind === 'emis' ? 'Emis' : 'Remis',
          c.description,
          fmtMoney(c.amount),
        ]),
      );
    }

    // 4. Balance Pre-comptable SYSCOHADA
    drawSectionTitle('4. Balance Pre-comptable Banque SYSCOHADA');
    drawTable(
      [
        { label: 'Compte', width: 72 },
        { label: 'Intitule SYSCOHADA', width: 200 },
        { label: 'Debit', width: 82, align: 'right' },
        { label: 'Credit', width: 82, align: 'right' },
        { label: 'Solde', width: pageW - 436, align: 'right' },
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
          'Equilibre Banque',
          fmtMoney(analysis.syscohada_balance.total_debit),
          fmtMoney(analysis.syscohada_balance.total_credit),
          analysis.syscohada_balance.balanced ? 'OK' : 'Ecart',
        ],
      ],
    );

    // 5. Alertes d'Audit
    if (analysis.alerts.length) {
      drawSectionTitle(`5. Points d'Attention & Alertes d'Audit (${analysis.alerts.length})`);
      drawTable(
        [
          { label: 'Date', width: 64 },
          { label: 'Alerte', width: 130 },
          { label: 'Montant', width: 82, align: 'right' },
          { label: 'Detail / Action', width: pageW - 276 },
        ],
        analysis.alerts.slice(0, 25).map((a) => [
          a.date || '—',
          a.title,
          a.amount ? fmtMoney(a.amount) : '—',
          a.message,
        ]),
      );
    }

    // Footer on all pages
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
          `KoraDesk Cabinet · ${cabinetName} — Audit Bancaire ${analysis.dossier_name} — Page ${i + 1} / ${range.count}`,
          left,
          doc.page.height - 26,
          { width: pageW, align: 'center', lineBreak: false },
        );
      doc.page.margins.bottom = savedBottom;
    }

    doc.end();
  });
}
