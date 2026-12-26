import * as XLSX from 'xlsx';
import { buildSageFormatFile, padSageAccount, SageMecgEntry } from './accounting.parsers';
import { ocrScannedPdfBuffer } from './pdf-ocr.util';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const PDFDocument = require('pdfkit');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const pdfParse = require('pdf-parse');

export type BalanceAccountRow = {
  account: string;
  label: string;
  class_num: number;
  open_debit: number;
  open_credit: number;
  mov_debit: number;
  mov_credit: number;
  close_debit: number;
  close_credit: number;
  arithmetic_ok: boolean;
};

export type BalanceStatedTotals = {
  bilan?: {
    open_debit: number;
    open_credit: number;
    mov_debit: number;
    mov_credit: number;
    close_debit: number;
    close_credit: number;
  };
  gestion?: {
    open_debit: number;
    open_credit: number;
    mov_debit: number;
    mov_credit: number;
    close_debit: number;
    close_credit: number;
  };
  balance?: {
    open_debit: number;
    open_credit: number;
    mov_debit: number;
    mov_credit: number;
    close_debit: number;
    close_credit: number;
  };
};

export type ParsedBalanceResult = {
  dossier_name: string;
  period_start: string;
  period_end: string;
  period_label: string;
  source_software: string;
  columns_mode: 2 | 4 | 6;
  pages_count: number;
  is_scanned: boolean;
  accounts: BalanceAccountRow[];
  total_open_debit: number;
  total_open_credit: number;
  total_mov_debit: number;
  total_mov_credit: number;
  total_close_debit: number;
  total_close_credit: number;
  net_result: number;
  is_balanced: boolean;
  stated_totals: BalanceStatedTotals;
};

type PdfItem = { x: number; r: number; y: number; str: string };
type PdfRow = { y: number; items: PdfItem[] };

const SYSCOHADA_CLASS_LABELS: Record<number, string> = {
  1: 'Ressources durables (Capitaux, Provisions, Dettes LMT)',
  2: 'Actif immobilisé & Amortissements',
  3: 'Stocks & En-cours',
  4: 'Comptes de tiers (Fournisseurs, Clients, État, Personnel)',
  5: 'Comptes de trésorerie (Banques, Caisses, Virements)',
  6: 'Charges des activités ordinaires',
  7: 'Produits des activités ordinaires',
  8: 'Autres charges & produits (HAO)',
};

function cleanStr(v: unknown): string {
  return String(v ?? '')
    .replace(/\u00a0/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normKey(v: string): string {
  return cleanStr(v)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase();
}

function isAmountToken(raw: string): boolean {
  const s = cleanStr(raw).replace(/[|]/g, '').trim();
  if (!s) return false;
  // Matches French integers/decimals like "1 000 000", "992 515 284", "12 345,67", "-500 000", "0,00"
  if (!/^-?\(?\d{1,3}(?:[\s.]\d{3})*(?:,\d{1,2})?\)?$/.test(s) && !/^-?\d+(?:[.,]\d{1,2})?$/.test(s)) {
    return false;
  }
  return /\d/.test(s);
}

function parseBalanceAmount(raw: unknown): number {
  if (typeof raw === 'number') return Number.isFinite(raw) ? Math.round(raw) : 0;
  const s0 = cleanStr(raw)
    .replace(/fcfa|xof|cfa/gi, '')
    .replace(/[|]/g, '')
    .trim();
  if (!s0 || s0 === '-' || s0 === '—') return 0;
  const neg = s0.startsWith('-') || (s0.startsWith('(') && s0.endsWith(')'));
  const s = s0.replace(/[()]/g, '').replace(/^-/, '').trim();

  // Strip spaces (thousands separators)
  const noSpaces = s.replace(/\s+/g, '');
  let val = 0;
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(noSpaces)) {
    val = parseFloat(noSpaces.replace(/\./g, '').replace(',', '.'));
  } else if (/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(noSpaces)) {
    val = parseFloat(noSpaces.replace(/,/g, ''));
  } else {
    val = parseFloat(noSpaces.replace(',', '.'));
  }
  if (!Number.isFinite(val)) return 0;
  const rounded = Math.round(val);
  return neg ? -rounded : rounded;
}

function parseFrDateToIso(raw: string): string {
  const m = cleanStr(raw).match(/(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})/);
  if (!m) return '';
  const dd = m[1].padStart(2, '0');
  const mm = m[2].padStart(2, '0');
  const yyyy = m[3].length === 2 ? `20${m[3]}` : m[3];
  return `${yyyy}-${mm}-${dd}`;
}

function toSageDate(iso: string): string {
  const m = String(iso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!m) return '';
  return `${m[3]}${m[2]}${m[1].slice(2)}`;
}

function toSageText(value: unknown, maxLen: number): string {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\t\r\n;]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
}

function clusterValues(values: number[], tolerance = 22): number[] {
  if (!values.length) return [];
  const sorted = [...values].sort((a, b) => a - b);
  const clusters: { sum: number; count: number; mean: number }[] = [];
  for (const v of sorted) {
    let best: (typeof clusters)[number] | null = null;
    let bestDist = Infinity;
    for (const c of clusters) {
      const d = Math.abs(v - c.mean);
      if (d <= tolerance && d < bestDist) {
        best = c;
        bestDist = d;
      }
    }
    if (best) {
      best.sum += v;
      best.count += 1;
      best.mean = best.sum / best.count;
    } else {
      clusters.push({ sum: v, count: 1, mean: v });
    }
  }
  // Keep clusters that actually hold numeric column values (filter lone noise if > 6 clusters)
  clusters.sort((a, b) => a.mean - b.mean);
  if (clusters.length > 6) {
    const top6 = [...clusters]
      .sort((a, b) => b.count - a.count)
      .slice(0, 6)
      .sort((a, b) => a.mean - b.mean);
    return top6.map((c) => Math.round(c.mean));
  }
  return clusters.map((c) => Math.round(c.mean));
}

function nearestAnchorIndex(r: number, anchors: number[], maxDist = 42): number {
  let bestIdx = -1;
  let bestDist = Infinity;
  for (let i = 0; i < anchors.length; i++) {
    const d = Math.abs(r - anchors[i]);
    if (d < bestDist && d <= maxDist) {
      bestDist = d;
      bestIdx = i;
    }
  }
  return bestIdx;
}

function finalizeBalanceResult(
  partial: Omit<
    ParsedBalanceResult,
    | 'total_open_debit'
    | 'total_open_credit'
    | 'total_mov_debit'
    | 'total_mov_credit'
    | 'total_close_debit'
    | 'total_close_credit'
    | 'net_result'
    | 'is_balanced'
  >,
): ParsedBalanceResult {
  let totalOpenDebit = 0;
  let totalOpenCredit = 0;
  let totalMovDebit = 0;
  let totalMovCredit = 0;
  let totalCloseDebit = 0;
  let totalCloseCredit = 0;
  let chargesNet = 0;
  let produitsNet = 0;
  let bilanCloseDebit = 0;
  let bilanCloseCredit = 0;

  const accounts: BalanceAccountRow[] = partial.accounts.map((row) => {
    const openD = Math.max(0, Math.round(row.open_debit || 0));
    const openC = Math.max(0, Math.round(row.open_credit || 0));
    const movD = Math.max(0, Math.round(row.mov_debit || 0));
    const movC = Math.max(0, Math.round(row.mov_credit || 0));
    let closeD = Math.max(0, Math.round(row.close_debit || 0));
    let closeC = Math.max(0, Math.round(row.close_credit || 0));

    // If 2-col or 4-col balance had no closing columns, compute closing net from open + mov
    const netFromMov = openD + movD - (openC + movC);
    const hasMovOrOpen = openD > 0 || openC > 0 || movD > 0 || movC > 0;
    const hasClose = closeD > 0 || closeC > 0;
    if (hasMovOrOpen && !hasClose && netFromMov !== 0) {
      // Only fill when closing columns weren't present at all (columns_mode === 2)
      if (partial.columns_mode === 2) {
        if (netFromMov > 0) closeD = netFromMov;
        else closeC = -netFromMov;
      }
    }

    const netClose = closeD - closeC;
    const arithmeticOk = hasMovOrOpen
      ? Math.abs(netFromMov - netClose) <= 1
      : true;

    totalOpenDebit += openD;
    totalOpenCredit += openC;
    totalMovDebit += movD;
    totalMovCredit += movC;
    totalCloseDebit += closeD;
    totalCloseCredit += closeC;

    const cls = Number(row.account[0]) || 0;
    if (cls >= 1 && cls <= 5) {
      bilanCloseDebit += closeD;
      bilanCloseCredit += closeC;
    } else if (cls === 6) {
      chargesNet += closeD - closeC;
    } else if (cls === 7) {
      produitsNet += closeC - closeD;
    } else if (cls === 8) {
      // SYSCOHADA Class 8: odd 2nd digit = charges HAO (81,83,85,87,89), even = produits HAO (82,84,86,88)
      const second = Number(row.account[1]) || 0;
      if (second % 2 === 1) chargesNet += closeD - closeC;
      else produitsNet += closeC - closeD;
    }

    return {
      account: row.account,
      label: row.label || `Compte ${row.account}`,
      class_num: cls,
      open_debit: openD,
      open_credit: openC,
      mov_debit: movD,
      mov_credit: movC,
      close_debit: closeD,
      close_credit: closeC,
      arithmetic_ok: arithmeticOk,
    };
  });

  // Net result: Produits - Charges (positive = Bénéfice, negative = Perte).
  // Cross-checked with Bilan net (bilanCloseDebit - bilanCloseCredit).
  const gestionResult = produitsNet - chargesNet;
  const bilanResult = bilanCloseDebit - bilanCloseCredit;
  const netResult =
    chargesNet !== 0 || produitsNet !== 0 ? gestionResult : bilanResult;

  const openBalanced = Math.abs(totalOpenDebit - totalOpenCredit) <= 1;
  const movBalanced = Math.abs(totalMovDebit - totalMovCredit) <= 1;
  const closeBalanced = Math.abs(totalCloseDebit - totalCloseCredit) <= 1;
  const isBalanced = openBalanced && movBalanced && closeBalanced && accounts.length > 0;

  return {
    ...partial,
    accounts,
    total_open_debit: totalOpenDebit,
    total_open_credit: totalOpenCredit,
    total_mov_debit: totalMovDebit,
    total_mov_credit: totalMovCredit,
    total_close_debit: totalCloseDebit,
    total_close_credit: totalCloseCredit,
    net_result: netResult,
    is_balanced: isBalanced,
  };
}

/**
 * Extracts structured Balance des comptes from a native PDF using exact pdf.js X/Y item coordinates.
 * Works on Sage 100 i7 v8.01 (6-col, 4-col, 2-col) and any tabular Balance PDF.
 */
export async function parseBalancePdfBuffer(
  buffer: Buffer,
  filename = 'balance.pdf',
): Promise<ParsedBalanceResult> {
  const pages: PdfRow[][] = [];
  let flatText = '';

  await pdfParse(buffer, {
    pagerender: (pageData: any) =>
      pageData.getTextContent().then((tc: any) => {
        const rows: PdfRow[] = [];
        for (const it of tc.items || []) {
          const str = cleanStr(it.str);
          if (!str) continue;
          const x = Math.round(Number(it.transform?.[4]) || 0);
          const w = Math.round(Number(it.width) || 0);
          const y = Math.round(Number(it.transform?.[5]) || 0);
          let target = rows.find((r) => Math.abs(r.y - y) <= 2.5);
          if (!target) {
            target = { y, items: [] };
            rows.push(target);
          }
          target.items.push({ x, r: x + w, y, str });
        }
        rows.sort((a, b) => b.y - a.y);
        for (const r of rows) {
          r.items.sort((a, b) => a.x - b.x);
        }
        pages.push(rows);
        const pageStr = rows.map((r) => r.items.map((i) => i.str).join(' ')).join('\n');
        flatText += pageStr + '\n';
        return pageStr;
      }),
  });

  // Fallback to local Poppler + Tesseract OCR if PDF is scanned (very little native text)
  if (flatText.trim().length < 80) {
    const ocr = await ocrScannedPdfBuffer(buffer, 30);
    if (ocr.available && ocr.text.trim().length > 40) {
      return parseBalancePlainText(ocr.text, filename, ocr.pagesOcred || pages.length || 1, true);
    }
  }

  // 1. Extract header metadata from Page 1 top rows
  let dossierName = '';
  let periodStart = '';
  let periodEnd = '';
  let sourceSoftware = '';
  let headerHintsText = '';

  const p1 = pages[0] || [];
  for (const row of p1.slice(0, 12)) {
    const lineText = row.items.map((i) => i.str).join(' ');
    headerHintsText += ' ' + lineText;

    if (!sourceSoftware && /sage\s*100|saari|ciel|ebp|odoo|quickbooks/i.test(lineText)) {
      const swItem = row.items.find((i) => /sage|saari|ciel|ebp|odoo|quickbooks/i.test(i.str));
      sourceSoftware = cleanStr((swItem?.str || lineText).replace(/^©\s*Sage\s*-\s*/i, ''));
    }

    // Dossier name: usually top-left item on page 1 before "Balance des comptes"
    if (!dossierName && row.items.length) {
      const left = row.items[0];
      if (
        left.x < 120 &&
        left.str.length >= 3 &&
        !/balance|p[ée]riode|date|page|num[ée]ro|intitul[ée]|©|sage|tenue/i.test(left.str) &&
        !/^\d+$/.test(left.str)
      ) {
        dossierName = left.str;
      }
    }

    // Period dates ("Période du 01/01/25" / "au 31/12/25" or "du 01/01/2025 au 31/12/2025")
    const bothDates = lineText.match(
      /(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\s*(?:au|à|-)\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/i,
    );
    if (bothDates) {
      periodStart = parseFrDateToIso(bothDates[1]);
      periodEnd = parseFrDateToIso(bothDates[2]);
    } else if (/p[ée]riode\s*du/i.test(lineText) && !periodStart) {
      const m = lineText.match(/(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/);
      if (m) periodStart = parseFrDateToIso(m[1]);
    } else if (/^\s*au\b/i.test(lineText) && periodStart && !periodEnd) {
      const m = lineText.match(/(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/);
      if (m) periodEnd = parseFrDateToIso(m[1]);
    }
  }

  // 2. Collect candidate account rows and numeric right-edge coordinates across all pages
  const rightEdges: number[] = [];
  const rawAccountRows: { account: string; row: PdfRow }[] = [];
  const totalsRows: { kind: 'bilan' | 'gestion' | 'balance'; row: PdfRow }[] = [];

  for (const pageRows of pages) {
    for (const row of pageRows) {
      if (!row.items.length) continue;
      const fullLine = row.items.map((i) => i.str).join(' ');
      const normLine = normKey(fullLine);

      // Capture stated totals lines
      if (/totaux?\s+comptes?\s+de\s+bilan/i.test(normLine)) {
        totalsRows.push({ kind: 'bilan', row });
        continue;
      }
      if (/totaux?\s+comptes?\s+de\s+gestion/i.test(normLine)) {
        totalsRows.push({ kind: 'gestion', row });
        continue;
      }
      if (/totaux?\s+de\s+la\s+balance|total\s+g[ée]n[ée]ral/i.test(normLine)) {
        totalsRows.push({ kind: 'balance', row });
        continue;
      }

      // Skip carry-overs, headers, footers
      if (/^(report|a reporter|sous-?total|total\b|num[ée]ro|intitul[ée])/i.test(normLine)) {
        continue;
      }

      const first = row.items[0];
      // Real accounting account number at left margin: 3 to 13 digits (excludes 1-digit class subtotals like "2 IMMOBILISATIONS", "6 TOTAL CHARGES")
      if (first.x <= 110 && /^\d{3,13}$/.test(first.str)) {
        rawAccountRows.push({ account: first.str, row });
        for (let i = 1; i < row.items.length; i++) {
          const it = row.items[i];
          if (it.x >= 240 && isAmountToken(it.str)) {
            rightEdges.push(it.r);
          }
        }
      }
    }
  }

  // Also include right-edges from totals rows so empty columns (e.g. if all open_debit=0) still get discovered
  for (const tr of totalsRows) {
    for (const it of tr.row.items) {
      if (it.x >= 240 && isAmountToken(it.str)) {
        rightEdges.push(it.r);
      }
    }
  }

  let anchors = clusterValues(rightEdges, 22);
  let columnsMode: 2 | 4 | 6 = 6;
  if (anchors.length >= 5) {
    // If 5 anchors detected on a 6-column table (e.g. one column completely empty), interpolate missing 6th anchor from spacing
    if (anchors.length === 5) {
      const gaps: number[] = [];
      for (let i = 1; i < anchors.length; i++) gaps.push(anchors[i] - anchors[i - 1]);
      const minGap = Math.min(...gaps);
      const bigIdx = gaps.findIndex((g) => g > minGap * 1.6);
      if (bigIdx >= 0) {
        const missing = Math.round((anchors[bigIdx] + anchors[bigIdx + 1]) / 2);
        anchors = [...anchors, missing].sort((a, b) => a - b);
      }
    }
    columnsMode = 6;
  } else if (anchors.length >= 3) {
    columnsMode = 4;
  } else {
    columnsMode = 2;
  }

  const mapAmountsByAnchors = (items: PdfItem[], labelEndX: number) => {
    const slots = new Array<number>(Math.max(anchors.length, columnsMode)).fill(0);
    for (const it of items) {
      if (it.x < labelEndX || !isAmountToken(it.str)) continue;
      const idx = nearestAnchorIndex(it.r, anchors, 44);
      if (idx >= 0 && idx < slots.length) {
        slots[idx] = Math.abs(parseBalanceAmount(it.str));
      }
    }

    if (columnsMode === 6) {
      return {
        open_debit: slots[0] || 0,
        open_credit: slots[1] || 0,
        mov_debit: slots[2] || 0,
        mov_credit: slots[3] || 0,
        close_debit: slots[4] || 0,
        close_credit: slots[5] || 0,
      };
    }
    if (columnsMode === 4) {
      const hasOpenHeader = /ancien|report|ouverture|au\s*\d{2}\/\d{2}/i.test(headerHintsText) && !/mouvements?\b.*\bsoldes?/i.test(headerHintsText);
      if (hasOpenHeader) {
        return {
          open_debit: slots[0] || 0,
          open_credit: slots[1] || 0,
          mov_debit: 0,
          mov_credit: 0,
          close_debit: slots[2] || 0,
          close_credit: slots[3] || 0,
        };
      }
      return {
        open_debit: 0,
        open_credit: 0,
        mov_debit: slots[0] || 0,
        mov_credit: slots[1] || 0,
        close_debit: slots[2] || 0,
        close_credit: slots[3] || 0,
      };
    }
    return {
      open_debit: 0,
      open_credit: 0,
      mov_debit: 0,
      mov_credit: 0,
      close_debit: slots[0] || 0,
      close_credit: slots[1] || 0,
    };
  };

  // Determine the X boundary where numeric columns begin (to separate account label from amounts)
  const firstNumBoundary = anchors.length ? Math.max(210, anchors[0] - 95) : 240;

  const accounts: BalanceAccountRow[] = [];
  for (const { account, row } of rawAccountRows) {
    const labelParts: string[] = [];
    for (let i = 1; i < row.items.length; i++) {
      const it = row.items[i];
      if (it.x >= firstNumBoundary && isAmountToken(it.str)) continue;
      if (it.x < firstNumBoundary + 20) {
        labelParts.push(it.str);
      }
    }
    const label = cleanStr(labelParts.join(' '));
    // Skip any accidentally captured subtotal label like "TOTAL CLASSE ..."
    if (/^total\b|^sous-?total\b/i.test(label)) continue;

    const vals = mapAmountsByAnchors(row.items.slice(1), firstNumBoundary);
    accounts.push({
      account,
      label: label || `Compte ${account}`,
      class_num: Number(account[0]) || 0,
      ...vals,
      arithmetic_ok: true,
    });
  }

  // Extract stated totals for verification
  const statedTotals: BalanceStatedTotals = {};
  for (const tr of totalsRows) {
    statedTotals[tr.kind] = mapAmountsByAnchors(tr.row.items, firstNumBoundary);
  }

  const periodLabel =
    periodStart && periodEnd
      ? `${periodStart.split('-').reverse().join('/')} au ${periodEnd.split('-').reverse().join('/')}`
      : periodEnd
        ? `Au ${periodEnd.split('-').reverse().join('/')}`
        : '';

  return finalizeBalanceResult({
    dossier_name: dossierName || filename.replace(/\.[^.]+$/, ''),
    period_start: periodStart,
    period_end: periodEnd,
    period_label: periodLabel,
    source_software: sourceSoftware || 'PDF Balance',
    columns_mode: columnsMode,
    pages_count: pages.length || 1,
    is_scanned: false,
    accounts,
    stated_totals: statedTotals,
  });
}

/**
 * Fallback parser for OCR'd PDF text or plain-text balance exports.
 */
export function parseBalancePlainText(
  text: string,
  filename = 'balance.txt',
  pagesCount = 1,
  isScanned = false,
): ParsedBalanceResult {
  const lines = String(text || '').split(/\r?\n/);
  const accounts: BalanceAccountRow[] = [];
  let dossierName = '';
  let periodStart = '';
  let periodEnd = '';
  let maxNums = 0;

  for (const raw of lines) {
    const line = cleanStr(raw);
    if (!line) continue;
    if (!periodStart) {
      const m = line.match(
        /(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})\s*(?:au|à|-)\s*(\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4})/i,
      );
      if (m) {
        periodStart = parseFrDateToIso(m[1]);
        periodEnd = parseFrDateToIso(m[2]);
      }
    }
    if (!dossierName && !/balance|p[ée]riode|sage|num[ée]ro/i.test(line) && !/^\d/.test(line)) {
      dossierName = line.slice(0, 80);
    }

    const acctMatch = raw.match(/^\s*(\d{3,13})[\t ]+(.+)$/);
    if (!acctMatch) continue;
    const account = acctMatch[1];
    const rest = acctMatch[2];
    const parts = rest.split('\t').map((s) => cleanStr(s)).filter(Boolean);
    const label = parts[0] && !isAmountToken(parts[0]) ? parts[0] : '';
    const nums = parts
      .slice(label ? 1 : 0)
      .filter(isAmountToken)
      .map((t) => Math.abs(parseBalanceAmount(t)));
    if (!nums.length) continue;
    maxNums = Math.max(maxNums, nums.length);

    let openD = 0, openC = 0, movD = 0, movC = 0, closeD = 0, closeC = 0;
    if (nums.length >= 6) {
      [openD, openC, movD, movC, closeD, closeC] = nums;
    } else if (nums.length === 4) {
      [movD, movC, closeD, closeC] = nums;
    } else if (nums.length === 2) {
      [closeD, closeC] = nums;
    } else if (nums.length === 1) {
      const cls = Number(account[0]) || 0;
      if (cls === 1 || cls === 7 || account.startsWith('28') || account.startsWith('40')) {
        closeC = nums[0];
      } else {
        closeD = nums[0];
      }
    }
    accounts.push({
      account,
      label: label || `Compte ${account}`,
      class_num: Number(account[0]) || 0,
      open_debit: openD,
      open_credit: openC,
      mov_debit: movD,
      mov_credit: movC,
      close_debit: closeD,
      close_credit: closeC,
      arithmetic_ok: true,
    });
  }

  const columnsMode: 2 | 4 | 6 = maxNums >= 5 ? 6 : maxNums >= 3 ? 4 : 2;
  const periodLabel =
    periodStart && periodEnd
      ? `${periodStart.split('-').reverse().join('/')} au ${periodEnd.split('-').reverse().join('/')}`
      : '';

  return finalizeBalanceResult({
    dossier_name: dossierName || filename.replace(/\.[^.]+$/, ''),
    period_start: periodStart,
    period_end: periodEnd,
    period_label: periodLabel,
    source_software: isScanned ? 'PDF Scanné (OCR)' : 'Texte / CSV',
    columns_mode: columnsMode,
    pages_count: pagesCount,
    is_scanned: isScanned,
    accounts,
    stated_totals: {},
  });
}

/**
 * Parses an Excel (.xlsx/.xls) or CSV/TSV Balance des comptes file.
 */
export function parseBalanceTabularBuffer(
  buffer: Buffer,
  filename = 'balance.xlsx',
): ParsedBalanceResult {
  const ext = filename.toLowerCase().split('.').pop() || '';
  let grid: unknown[][] = [];

  if (ext === 'xlsx' || ext === 'xls') {
    const wb = XLSX.read(buffer, { type: 'buffer' });
    const firstSheet = wb.SheetNames[0];
    if (firstSheet) {
      grid = XLSX.utils.sheet_to_json(wb.Sheets[firstSheet], { header: 1, raw: true }) as unknown[][];
    }
  } else {
    const text = buffer.toString('utf8').replace(/^\uFEFF/, '');
    const firstLine = text.split(/\r?\n/).find((l) => l.trim().length > 0) || '';
    const sep =
      (firstLine.match(/;/g) || []).length >= (firstLine.match(/,/g) || []).length
        ? firstLine.includes('\t') && !firstLine.includes(';')
          ? '\t'
          : ';'
        : ',';
    grid = text
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0)
      .map((l) =>
        l
          .split(sep)
          .map((cell) => cell.trim().replace(/^"(.*)"$/, '$1').replace(/""/g, '"')),
      );
  }

  // Locate header row (first row containing "compte" or first row with a 3+ digit account code)
  let headerIdx = -1;
  for (let i = 0; i < Math.min(25, grid.length); i++) {
    const rowNorm = (grid[i] || []).map((c) => normKey(String(c ?? ''))).join(' ');
    if (/\bcompte\b|\bnumero\b|\bintitule\b|\blibelle\b/.test(rowNorm) && /debit|credit|solde/.test(rowNorm)) {
      headerIdx = i;
      break;
    }
  }

  let colAcct = 0;
  let colLabel = 1;
  let numCols: number[] = [];

  if (headerIdx >= 0) {
    const hdr = (grid[headerIdx] || []).map((c) => normKey(String(c ?? '')));
    const aIdx = hdr.findIndex((h) => /compte|numero|n°/.test(h) && !/intitule|libelle/.test(h));
    const lIdx = hdr.findIndex((h) => /intitule|libelle|designation|nom/.test(h));
    if (aIdx >= 0) colAcct = aIdx;
    if (lIdx >= 0) colLabel = lIdx;
    for (let c = 0; c < hdr.length; c++) {
      if (c === colAcct || c === colLabel) continue;
      if (/debit|credit|solde|mouvement|mvt|an\b|ancien/.test(hdr[c])) {
        numCols.push(c);
      }
    }
  }

  const startRow = headerIdx >= 0 ? headerIdx + 1 : 0;
  if (!numCols.length) {
    // Infer numeric columns from first account row
    for (let i = startRow; i < Math.min(startRow + 20, grid.length); i++) {
      const r = grid[i] || [];
      if (/^\d{3,13}$/.test(cleanStr(r[colAcct]))) {
        for (let c = colLabel + 1; c < r.length; c++) {
          numCols.push(c);
        }
        break;
      }
    }
  }

  const columnsMode: 2 | 4 | 6 = numCols.length >= 6 ? 6 : numCols.length >= 4 ? 4 : 2;
  const accounts: BalanceAccountRow[] = [];

  for (let i = startRow; i < grid.length; i++) {
    const r = grid[i] || [];
    const acct = cleanStr(r[colAcct]).replace(/\s+/g, '');
    if (!/^\d{3,13}$/.test(acct)) continue;
    const label = cleanStr(r[colLabel]);
    if (/^total\b|^sous-?total\b|^report\b/i.test(label)) continue;

    const vals = numCols.map((c) => Math.abs(parseBalanceAmount(r[c])));
    let openD = 0, openC = 0, movD = 0, movC = 0, closeD = 0, closeC = 0;
    if (columnsMode === 6) {
      [openD, openC, movD, movC, closeD, closeC] = vals;
    } else if (columnsMode === 4) {
      [movD, movC, closeD, closeC] = vals;
    } else {
      [closeD, closeC] = vals;
    }
    accounts.push({
      account: acct,
      label: label || `Compte ${acct}`,
      class_num: Number(acct[0]) || 0,
      open_debit: openD || 0,
      open_credit: openC || 0,
      mov_debit: movD || 0,
      mov_credit: movC || 0,
      close_debit: closeD || 0,
      close_credit: closeC || 0,
      arithmetic_ok: true,
    });
  }

  return finalizeBalanceResult({
    dossier_name: filename.replace(/\.[^.]+$/, ''),
    period_start: '',
    period_end: '',
    period_label: '',
    source_software: ext === 'xlsx' || ext === 'xls' ? 'Excel' : 'CSV',
    columns_mode: columnsMode,
    pages_count: 1,
    is_scanned: false,
    accounts,
    stated_totals: {},
  });
}

export async function parseBalanceUploadedFile(
  buffer: Buffer,
  filename: string,
  mimeType = '',
): Promise<ParsedBalanceResult> {
  const lower = (filename || '').toLowerCase();
  const isPdf = lower.endsWith('.pdf') || mimeType.includes('pdf') || buffer.slice(0, 4).toString() === '%PDF';
  if (isPdf) {
    return parseBalancePdfBuffer(buffer, filename);
  }
  return parseBalanceTabularBuffer(buffer, filename);
}

/* ============================================================================
 * EXPORT SAGE 100 COMPTABILITÉ i7 v8.01 (#VER 18 — #MECG)
 * ============================================================================ */
export type BalanceSageMode = 'an' | 'soldes' | 'mouvements';

export type BalanceSageExportOptions = {
  mode?: BalanceSageMode;
  journal?: string;
  entryDate?: string; // ISO YYYY-MM-DD
  accountLength?: number; // 0 = conserver la longueur d'origine de la balance
  resultProfitAccount?: string; // default 131000
  resultLossAccount?: string; // default 139000
  pieceNumber?: string;
};

export function defaultNextYearOpeningDate(periodEndIso: string): string {
  const m = String(periodEndIso || '').match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    const year = Number(m[1]);
    if (m[2] === '12') return `${year + 1}-01-01`;
    return periodEndIso;
  }
  return `${new Date().getFullYear()}-01-01`;
}

export function buildBalanceSageExport(
  balance: {
    dossier_name: string;
    period_end?: string;
    period_label?: string;
    accounts: BalanceAccountRow[];
  },
  opts: BalanceSageExportOptions = {},
): {
  buffer: Buffer;
  filename: string;
  mode: BalanceSageMode;
  journal: string;
  entryDate: string;
  entriesCount: number;
  totalDebit: number;
  totalCredit: number;
  gap: number;
  csvRows: string[][];
} {
  const mode: BalanceSageMode =
    opts.mode === 'soldes' || opts.mode === 'mouvements' ? opts.mode : 'an';

  const defaultJournal = mode === 'an' ? 'AN' : 'OD';
  const journal = toSageText(opts.journal || defaultJournal, 6).replace(/\s+/g, '').toUpperCase() || defaultJournal;

  const entryDateIso =
    opts.entryDate && /^\d{4}-\d{2}-\d{2}$/.test(opts.entryDate)
      ? opts.entryDate
      : mode === 'an'
        ? defaultNextYearOpeningDate(balance.period_end || '')
        : balance.period_end || new Date().toISOString().slice(0, 10);

  const sageDate = toSageDate(entryDateIso) || toSageDate(new Date().toISOString().slice(0, 10));
  const dateFr = entryDateIso.split('-').reverse().join('/');
  const targetLen = Number(opts.accountLength) || 0;
  const fmtAcct = (code: string) =>
    targetLen >= 5 ? padSageAccount(code, targetLen) : String(code || '').replace(/\s+/g, '');

  // Detect natural account length for default result accounts (131 / 139)
  const sampleLen = balance.accounts[0]?.account?.length || 6;
  const effectiveLen = targetLen >= 5 ? targetLen : Math.max(6, sampleLen);
  const profitAcct = fmtAcct(opts.resultProfitAccount || padSageAccount('131', effectiveLen));
  const lossAcct = fmtAcct(opts.resultLossAccount || padSageAccount('139', effectiveLen));

  const pieceNum = toSageText(
    opts.pieceNumber || (mode === 'an' ? 'AN0001' : mode === 'soldes' ? 'BAL001' : 'MVT001'),
    13,
  ).replace(/\s+/g, '');
  const refPrefix = mode === 'an' ? 'A-NOUVEAU' : mode === 'soldes' ? 'REPRISE BAL' : 'MVT BAL';

  const sageEntries: SageMecgEntry[] = [];
  const csvRows: string[][] = [];
  let totalDebit = 0;
  let totalCredit = 0;

  const pushEntry = (acct: string, label: string, debit: number, credit: number) => {
    const d = Math.round(debit || 0);
    const c = Math.round(credit || 0);
    if (d <= 0 && c <= 0) return;
    const isDebit = d > 0;
    const amount = isDebit ? d : c;
    const formattedAcct = fmtAcct(acct);
    const entryLabel = toSageText(`${refPrefix} ${label}`, 35);

    sageEntries.push({
      journal,
      datePiece: sageDate,
      dateSaisie: sageDate,
      numPiece: pieceNum,
      numFacture: pieceNum,
      reference: toSageText(balance.period_label || entryDateIso, 17),
      compteGeneral: formattedAcct,
      compteGeneralContrepartie: '',
      compteTiers: '',
      compteTiersContrepartie: '',
      libelle: entryLabel,
      sens: isDebit ? 0 : 1,
      montant: amount,
      codeTaxe: '',
    });

    csvRows.push([
      journal,
      dateFr,
      pieceNum,
      formattedAcct,
      label.slice(0, 60),
      isDebit ? String(amount) : '0',
      isDebit ? '0' : String(amount),
    ]);

    if (isDebit) totalDebit += amount;
    else totalCredit += amount;
  };

  const rows = Array.isArray(balance.accounts) ? balance.accounts : [];

  if (mode === 'an') {
    // Only balance sheet accounts (classes 1..5) + automatic Result line (131 / 139)
    for (const r of rows) {
      if (r.class_num < 1 || r.class_num > 5) continue;
      if (r.close_debit > 0) pushEntry(r.account, r.label, r.close_debit, 0);
      if (r.close_credit > 0) pushEntry(r.account, r.label, 0, r.close_credit);
    }
    const diff = totalDebit - totalCredit;
    if (diff > 0) {
      // Actif > Passif => Bénéfice (Crédit 131)
      pushEntry(profitAcct, 'RESULTAT NET DE L EXERCICE (BENEFICE)', 0, diff);
    } else if (diff < 0) {
      // Passif > Actif => Perte (Débit 139)
      pushEntry(lossAcct, 'RESULTAT NET DE L EXERCICE (PERTE)', -diff, 0);
    }
  } else if (mode === 'soldes') {
    // Full closing balances across all classes 1..8
    for (const r of rows) {
      if (r.close_debit > 0) pushEntry(r.account, r.label, r.close_debit, 0);
      if (r.close_credit > 0) pushEntry(r.account, r.label, 0, r.close_credit);
    }
    // Safety balance line if source balance itself had an unbalance (should be 0 on balanced PDF)
    const diff = totalDebit - totalCredit;
    if (diff !== 0) {
      const suspenseAcct = fmtAcct(padSageAccount('4719', effectiveLen));
      if (diff > 0) pushEntry(suspenseAcct, 'ECART REPRISE BALANCE A REGULARISER', 0, diff);
      else pushEntry(suspenseAcct, 'ECART REPRISE BALANCE A REGULARISER', -diff, 0);
    }
  } else {
    // Period movements (Débit & Crédit) across all classes
    for (const r of rows) {
      if (r.mov_debit > 0) pushEntry(r.account, r.label, r.mov_debit, 0);
      if (r.mov_credit > 0) pushEntry(r.account, r.label, 0, r.mov_credit);
    }
    const diff = totalDebit - totalCredit;
    if (diff !== 0) {
      const suspenseAcct = fmtAcct(padSageAccount('4719', effectiveLen));
      if (diff > 0) pushEntry(suspenseAcct, 'ECART MOUVEMENTS BALANCE A REGULARISER', 0, diff);
      else pushEntry(suspenseAcct, 'ECART MOUVEMENTS BALANCE A REGULARISER', -diff, 0);
    }
  }

  const safeName = String(balance.dossier_name || 'balance')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9_-]+/g, '_');
  const modeTag = mode === 'an' ? 'AN' : mode === 'soldes' ? 'SOLDES' : 'MOUVEMENTS';

  return {
    buffer: buildSageFormatFile(sageEntries),
    filename: `SAGE100i7_BALANCE_${modeTag}_${safeName}.txt`,
    mode,
    journal,
    entryDate: entryDateIso,
    entriesCount: sageEntries.length,
    totalDebit,
    totalCredit,
    gap: totalDebit - totalCredit,
    csvRows,
  };
}

/* ============================================================================
 * ANALYSE SYSCOHADA & RÉVISION AUTOMATIQUE DE LA BALANCE
 * ============================================================================ */
export type BalanceRevisionAlert = {
  severity: 'high' | 'medium' | 'info';
  code: string;
  account: string;
  label: string;
  amount: number;
  message: string;
};

export type BalanceAnalysisReport = {
  dossier_name: string;
  period_label: string;
  source_software: string;
  accounts_count: number;
  is_balanced: boolean;
  totals: {
    open_debit: number;
    open_credit: number;
    open_gap: number;
    mov_debit: number;
    mov_credit: number;
    mov_gap: number;
    close_debit: number;
    close_credit: number;
    close_gap: number;
  };
  stated_verification: {
    has_stated: boolean;
    mov_matches: boolean;
    open_matches: boolean;
    stated_mov_debit: number;
    stated_mov_credit: number;
  };
  by_class: Array<{
    class_num: number;
    title: string;
    accounts_count: number;
    open_debit: number;
    open_credit: number;
    mov_debit: number;
    mov_credit: number;
    close_debit: number;
    close_credit: number;
    net_balance: number;
  }>;
  sig: {
    chiffre_affaires: number;
    autres_produits: number;
    reprises_provisions: number;
    total_produits: number;
    achats_services: number;
    impots_taxes: number;
    charges_personnel: number;
    autres_charges: number;
    charges_financieres: number;
    dotations_provisions: number;
    total_charges: number;
    valeur_ajoutee: number;
    ebe: number;
    resultat_exploitation: number;
    resultat_net: number;
    marge_nette_pct: number;
    ratio_personnel_ca_pct: number;
  };
  bilan: {
    actif_immobilise_brut: number;
    amortissements: number;
    actif_immobilise_net: number;
    stocks: number;
    creances_tiers: number;
    tresorerie_actif: number;
    total_actif: number;
    capitaux_propres_avant_res: number;
    resultat_net: number;
    capitaux_propres_total: number;
    provisions_dettes_lmt: number;
    dettes_tiers: number;
    tresorerie_passif: number;
    total_passif: number;
    fonds_roulement: number;
    bfr: number;
    tresorerie_nette: number;
  };
  alerts: BalanceRevisionAlert[];
  top_charges: Array<{ account: string; label: string; amount: number; share_pct: number }>;
  top_produits: Array<{ account: string; label: string; amount: number; share_pct: number }>;
};

export function computeBalanceAnalysis(balance: {
  dossier_name: string;
  period_label?: string;
  source_software?: string;
  accounts: BalanceAccountRow[];
  stated_totals?: BalanceStatedTotals;
}): BalanceAnalysisReport {
  const rows = Array.isArray(balance.accounts) ? balance.accounts : [];

  const classMap = new Map<
    number,
    {
      class_num: number;
      title: string;
      accounts_count: number;
      open_debit: number;
      open_credit: number;
      mov_debit: number;
      mov_credit: number;
      close_debit: number;
      close_credit: number;
      net_balance: number;
    }
  >();

  let openD = 0, openC = 0, movD = 0, movC = 0, closeD = 0, closeC = 0;

  // SIG accumulators
  let ca = 0, autresProd = 0, reprises = 0;
  let achatsServ = 0, impots = 0, personnel = 0, autresCharges = 0, financieres = 0, dotations = 0;

  // Bilan accumulators
  let immoBrut = 0, amort = 0, stocks = 0, creances = 0, tresoActif = 0;
  let capPropres = 0, provLmt = 0, dettesTiers = 0, tresoPassif = 0;

  const alerts: BalanceRevisionAlert[] = [];
  const chargeItems: { account: string; label: string; amount: number }[] = [];
  const produitItems: { account: string; label: string; amount: number }[] = [];

  for (const r of rows) {
    const cls = r.class_num || Number(r.account[0]) || 0;
    const od = Number(r.open_debit) || 0;
    const oc = Number(r.open_credit) || 0;
    const md = Number(r.mov_debit) || 0;
    const mc = Number(r.mov_credit) || 0;
    const cd = Number(r.close_debit) || 0;
    const cc = Number(r.close_credit) || 0;

    openD += od; openC += oc; movD += md; movC += mc; closeD += cd; closeC += cc;

    if (!classMap.has(cls)) {
      classMap.set(cls, {
        class_num: cls,
        title: SYSCOHADA_CLASS_LABELS[cls] || `Classe ${cls}`,
        accounts_count: 0,
        open_debit: 0,
        open_credit: 0,
        mov_debit: 0,
        mov_credit: 0,
        close_debit: 0,
        close_credit: 0,
        net_balance: 0,
      });
    }
    const cRec = classMap.get(cls)!;
    cRec.accounts_count += 1;
    cRec.open_debit += od;
    cRec.open_credit += oc;
    cRec.mov_debit += md;
    cRec.mov_credit += mc;
    cRec.close_debit += cd;
    cRec.close_credit += cc;
    cRec.net_balance += cd - cc;

    const netD = cd - cc; // positive = debit
    const netC = cc - cd; // positive = credit
    const p2 = r.account.slice(0, 2);
    const p3 = r.account.slice(0, 3);

    // Bilan classification
    if (cls === 1) {
      if (p2 === '16' || p2 === '17' || p2 === '18' || p2 === '19') {
        provLmt += netC;
      } else {
        capPropres += netC;
      }
    } else if (cls === 2) {
      if (p2 === '28' || p2 === '29') amort += netC;
      else immoBrut += netD;
    } else if (cls === 3) {
      stocks += netD;
    } else if (cls === 4) {
      if (cd > 0) creances += cd;
      if (cc > 0) dettesTiers += cc;
    } else if (cls === 5) {
      if (cd > 0) tresoActif += cd;
      if (cc > 0) tresoPassif += cc;
    } else if (cls === 6) {
      if (p2 === '60' || p2 === '61' || p2 === '62' || p2 === '63') achatsServ += netD;
      else if (p2 === '64') impots += netD;
      else if (p2 === '66') personnel += netD;
      else if (p2 === '67') financieres += netD;
      else if (p2 === '68' || p2 === '69') dotations += netD;
      else autresCharges += netD;

      if (netD > 0) chargeItems.push({ account: r.account, label: r.label, amount: netD });
      if (cc > 0) {
        alerts.push({
          severity: 'medium',
          code: 'CHARGE_CREDIT',
          account: r.account,
          label: r.label,
          amount: cc,
          message: 'Compte de charge (classe 6) présentant un solde créditeur — vérifier un éventuel avoir ou une erreur d’imputation.',
        });
      }
    } else if (cls === 7) {
      if (p2 === '70') ca += netC;
      else if (p2 === '79') reprises += netC;
      else autresProd += netC;

      if (netC > 0) produitItems.push({ account: r.account, label: r.label, amount: netC });
      if (cd > 0) {
        alerts.push({
          severity: 'medium',
          code: 'PRODUIT_DEBIT',
          account: r.account,
          label: r.label,
          amount: cd,
          message: 'Compte de produit (classe 7) présentant un solde débiteur anormal.',
        });
      }
    }

    // Automatic accounting revision alerts
    if (!r.arithmetic_ok) {
      alerts.push({
        severity: 'high',
        code: 'ARITHMETIC_GAP',
        account: r.account,
        label: r.label,
        amount: Math.abs(od + md - (oc + mc) - (cd - cc)),
        message: 'Écart arithmétique entre (Ancien + Mouvements) et Solde cumulé sur cette ligne.',
      });
    }
    if (p3 === '401' && cd > 0) {
      alerts.push({
        severity: 'high',
        code: 'SUPPLIER_DEBIT',
        account: r.account,
        label: r.label,
        amount: cd,
        message: 'Compte fournisseur (401) à solde débiteur — à justifier (avances versées à reclasser en 4091 ou factures manquantes).',
      });
    }
    if (p3 === '411' && cc > 0) {
      alerts.push({
        severity: 'high',
        code: 'CLIENT_CREDIT',
        account: r.account,
        label: r.label,
        amount: cc,
        message: 'Compte client (411) à solde créditeur — à justifier (avances clients à reclasser en 4191 ou facturations non saisies).',
      });
    }
    if ((p3 === '521' || p3 === '571') && cc > 0) {
      alerts.push({
        severity: p3 === '571' ? 'high' : 'medium',
        code: p3 === '571' ? 'CASH_NEGATIVE' : 'BANK_OVERDRAFT',
        account: r.account,
        label: r.label,
        amount: cc,
        message:
          p3 === '571'
            ? 'Caisse créditrice (impossible comptablement) — vérifier la chronologie des encaissements / décaissements.'
            : 'Compte bancaire en solde créditeur (découvert ou rapprochement à vérifier).',
      });
    }
    if ((p3 === '471' || p3 === '585') && (cd > 0 || cc > 0)) {
      alerts.push({
        severity: 'high',
        code: 'SUSPENSE_OPEN',
        account: r.account,
        label: r.label,
        amount: Math.max(cd, cc),
        message: 'Compte d’attente / virement interne non soldé en fin de période — doit être apuré avant clôture.',
      });
    }
  }

  const totalProduits = ca + autresProd + reprises;
  const totalCharges = achatsServ + impots + personnel + autresCharges + financieres + dotations;
  const resultatNet = totalProduits - totalCharges;
  const valeurAjoutee = ca + autresProd - achatsServ;
  const ebe = valeurAjoutee - impots - personnel;
  const resultatExploitation = ebe + reprises - dotations - autresCharges;

  const immoNet = immoBrut - amort;
  const totalActif = immoNet + stocks + creances + tresoActif;
  const capPropresTotal = capPropres + resultatNet;
  const totalPassif = capPropresTotal + provLmt + dettesTiers + tresoPassif;
  const fondsRoulement = capPropresTotal + provLmt - immoNet;
  const bfr = stocks + creances - dettesTiers;
  const tresoNette = tresoActif - tresoPassif;

  const statedBal = balance.stated_totals?.balance;
  const hasStated = Boolean(statedBal && (statedBal.mov_debit > 0 || statedBal.open_debit > 0));
  const movMatches = !hasStated || (Math.abs(movD - (statedBal?.mov_debit || 0)) <= 1 && Math.abs(movC - (statedBal?.mov_credit || 0)) <= 1);
  const openMatches = !hasStated || (Math.abs(openD - (statedBal?.open_debit || 0)) <= 1 && Math.abs(openC - (statedBal?.open_credit || 0)) <= 1);

  chargeItems.sort((a, b) => b.amount - a.amount);
  produitItems.sort((a, b) => b.amount - a.amount);

  return {
    dossier_name: balance.dossier_name || 'Balance',
    period_label: balance.period_label || '',
    source_software: balance.source_software || '',
    accounts_count: rows.length,
    is_balanced: Math.abs(openD - openC) <= 1 && Math.abs(movD - movC) <= 1 && Math.abs(closeD - closeC) <= 1,
    totals: {
      open_debit: openD,
      open_credit: openC,
      open_gap: openD - openC,
      mov_debit: movD,
      mov_credit: movC,
      mov_gap: movD - movC,
      close_debit: closeD,
      close_credit: closeC,
      close_gap: closeD - closeC,
    },
    stated_verification: {
      has_stated: hasStated,
      mov_matches: movMatches,
      open_matches: openMatches,
      stated_mov_debit: statedBal?.mov_debit || 0,
      stated_mov_credit: statedBal?.mov_credit || 0,
    },
    by_class: [...classMap.values()].sort((a, b) => a.class_num - b.class_num),
    sig: {
      chiffre_affaires: ca,
      autres_produits: autresProd,
      reprises_provisions: reprises,
      total_produits: totalProduits,
      achats_services: achatsServ,
      impots_taxes: impots,
      charges_personnel: personnel,
      autres_charges: autresCharges,
      charges_financieres: financieres,
      dotations_provisions: dotations,
      total_charges: totalCharges,
      valeur_ajoutee: valeurAjoutee,
      ebe,
      resultat_exploitation: resultatExploitation,
      resultat_net: resultatNet,
      marge_nette_pct: ca > 0 ? Math.round((resultatNet / ca) * 1000) / 10 : 0,
      ratio_personnel_ca_pct: ca > 0 ? Math.round((personnel / ca) * 1000) / 10 : 0,
    },
    bilan: {
      actif_immobilise_brut: immoBrut,
      amortissements: amort,
      actif_immobilise_net: immoNet,
      stocks,
      creances_tiers: creances,
      tresorerie_actif: tresoActif,
      total_actif: totalActif,
      capitaux_propres_avant_res: capPropres,
      resultat_net: resultatNet,
      capitaux_propres_total: capPropresTotal,
      provisions_dettes_lmt: provLmt,
      dettes_tiers: dettesTiers,
      tresorerie_passif: tresoPassif,
      total_passif: totalPassif,
      fonds_roulement: fondsRoulement,
      bfr,
      tresorerie_nette: tresoNette,
    },
    alerts: alerts.sort((a, b) => {
      const rank = { high: 0, medium: 1, info: 2 };
      return rank[a.severity] - rank[b.severity] || b.amount - a.amount;
    }),
    top_charges: chargeItems.slice(0, 10).map((c) => ({
      ...c,
      share_pct: totalCharges > 0 ? Math.round((c.amount / totalCharges) * 1000) / 10 : 0,
    })),
    top_produits: produitItems.slice(0, 10).map((p) => ({
      ...p,
      share_pct: totalProduits > 0 ? Math.round((p.amount / totalProduits) * 1000) / 10 : 0,
    })),
  };
}

function fmtPdfFcfa(val: number): string {
  const n = Math.round(Number(val) || 0);
  const abs = Math.abs(n).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
  return `${n < 0 ? '-' : ''}${abs} F`;
}

export async function buildBalanceAnalysisPdf(
  analysis: BalanceAnalysisReport,
  cabinetName = 'KoraDesk Cabinet',
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ size: 'A4', margin: 38, bufferPages: true });
    const chunks: Buffer[] = [];
    doc.on('data', (c: Buffer) => chunks.push(c));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    const W = doc.page.width - 76;
    const left = 38;

    // Header banner
    doc.rect(left, 32, W, 56).fill('#0F2942');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(14).text(
      `RAPPORT DE RÉVISION & SYNTHÈSE SYSCOHADA — BALANCE`,
      left + 14,
      43,
      { width: W - 28 },
    );
    doc.fillColor('#BAE6FD').font('Helvetica').fontSize(9.5).text(
      `${analysis.dossier_name}${analysis.period_label ? '  ·  Période : ' + analysis.period_label : ''}  ·  ${cabinetName}`,
      left + 14,
      64,
      { width: W - 28 },
    );

    let y = 102;
    // KPI Strip
    const kpis = [
      { label: 'Comptes analysés', value: String(analysis.accounts_count), sub: analysis.is_balanced ? 'Équilibre 0 FCFA' : 'Déséquilibre détecté' },
      { label: 'Chiffre d’Affaires', value: fmtPdfFcfa(analysis.sig.chiffre_affaires), sub: `Produits : ${fmtPdfFcfa(analysis.sig.total_produits)}` },
      { label: 'Résultat Net', value: fmtPdfFcfa(analysis.sig.resultat_net), sub: `Marge nette : ${analysis.sig.marge_nette_pct}%` },
      { label: 'Trésorerie Nette', value: fmtPdfFcfa(analysis.bilan.tresorerie_nette), sub: `${analysis.alerts.length} alerte(s) révision` },
    ];
    const cardW = (W - 18) / 4;
    kpis.forEach((k, i) => {
      const cx = left + i * (cardW + 6);
      doc.roundedRect(cx, y, cardW, 48, 4).fillAndStroke('#F8FAFC', '#CBD5E1');
      doc.fillColor('#475569').font('Helvetica').fontSize(7.5).text(k.label, cx + 8, y + 7, { width: cardW - 16 });
      doc.fillColor('#0F2942').font('Helvetica-Bold').fontSize(10.5).text(k.value, cx + 8, y + 19, { width: cardW - 16 });
      doc.fillColor('#0369A1').font('Helvetica').fontSize(7.5).text(k.sub, cx + 8, y + 34, { width: cardW - 16 });
    });

    y += 62;
    // Section 1: Synthèse par classe SYSCOHADA
    doc.fillColor('#0F2942').font('Helvetica-Bold').fontSize(10.5).text('1. Synthèse par Classe SYSCOHADA', left, y);
    y += 16;
    doc.rect(left, y, W, 18).fill('#0F2942');
    doc.fillColor('#FFFFFF').font('Helvetica-Bold').fontSize(8);
    doc.text('Classe', left + 6, y + 5, { width: 175 });
    doc.text('Cptes', left + 185, y + 5, { width: 35, align: 'right' });
    doc.text('Mvt Débit', left + 225, y + 5, { width: 72, align: 'right' });
    doc.text('Mvt Crédit', left + 300, y + 5, { width: 72, align: 'right' });
    doc.text('Solde Débit', left + 375, y + 5, { width: 70, align: 'right' });
    doc.text('Solde Crédit', left + 448, y + 5, { width: 68, align: 'right' });
    y += 18;

    for (let idx = 0; idx < analysis.by_class.length; idx++) {
      const c = analysis.by_class[idx];
      if (idx % 2 === 1) doc.rect(left, y, W, 16).fill('#F8FAFC');
      doc.fillColor('#1E293B').font('Helvetica').fontSize(7.8);
      doc.text(`Cl.${c.class_num} — ${c.title.slice(0, 32)}`, left + 6, y + 4, { width: 175 });
      doc.text(String(c.accounts_count), left + 185, y + 4, { width: 35, align: 'right' });
      doc.text(fmtPdfFcfa(c.mov_debit), left + 225, y + 4, { width: 72, align: 'right' });
      doc.text(fmtPdfFcfa(c.mov_credit), left + 300, y + 4, { width: 72, align: 'right' });
      doc.text(fmtPdfFcfa(c.close_debit), left + 375, y + 4, { width: 70, align: 'right' });
      doc.text(fmtPdfFcfa(c.close_credit), left + 448, y + 4, { width: 68, align: 'right' });
      y += 16;
    }

    y += 12;
    // Section 2: SIG & Équilibre Financier (2 columns)
    doc.fillColor('#0F2942').font('Helvetica-Bold').fontSize(10.5).text('2. Soldes Intermédiaires de Gestion (SIG) & Équilibre Financier', left, y);
    y += 16;
    const halfW = (W - 12) / 2;
    const sigLines: [string, number][] = [
      ['Chiffre d’affaires (Cl.70)', analysis.sig.chiffre_affaires],
      ['Achats & Services ext. (Cl.60–63)', -analysis.sig.achats_services],
      ['Valeur Ajoutée (VA)', analysis.sig.valeur_ajoutee],
      ['Charges de personnel (Cl.66)', -analysis.sig.charges_personnel],
      ['Excédent Brut d’Exploitation (EBE)', analysis.sig.ebe],
      ['Résultat d’Exploitation', analysis.sig.resultat_exploitation],
      ['Résultat Net de l’Exercice', analysis.sig.resultat_net],
    ];
    const bilanLines: [string, number][] = [
      ['Actif Immobilisé Net (Cl.2)', analysis.bilan.actif_immobilise_net],
      ['Actif Circulant & Créances', analysis.bilan.stocks + analysis.bilan.creances_tiers],
      ['Trésorerie Actif (52/57 D)', analysis.bilan.tresorerie_actif],
      ['Capitaux Propres (dont Résultat)', analysis.bilan.capitaux_propres_total],
      ['Fonds de Roulement (FR)', analysis.bilan.fonds_roulement],
      ['Besoin en Fonds de Roulement (BFR)', analysis.bilan.bfr],
      ['Trésorerie Nette (FR − BFR)', analysis.bilan.tresorerie_nette],
    ];
    const startY2 = y;
    sigLines.forEach(([lbl, val], i) => {
      const ry = startY2 + i * 16;
      if (i % 2 === 1) doc.rect(left, ry, halfW, 16).fill('#F8FAFC');
      const bold = i === 2 || i === 4 || i === 6;
      doc.fillColor(bold ? '#0F2942' : '#1E293B').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      doc.text(lbl, left + 6, ry + 4, { width: halfW - 88 });
      doc.text(fmtPdfFcfa(val), left + halfW - 82, ry + 4, { width: 76, align: 'right' });
    });
    bilanLines.forEach(([lbl, val], i) => {
      const ry = startY2 + i * 16;
      const rx = left + halfW + 12;
      if (i % 2 === 1) doc.rect(rx, ry, halfW, 16).fill('#F8FAFC');
      const bold = i >= 4;
      doc.fillColor(bold ? '#0F2942' : '#1E293B').font(bold ? 'Helvetica-Bold' : 'Helvetica').fontSize(8);
      doc.text(lbl, rx + 6, ry + 4, { width: halfW - 88 });
      doc.text(fmtPdfFcfa(val), rx + halfW - 82, ry + 4, { width: 76, align: 'right' });
    });

    y = startY2 + sigLines.length * 16 + 16;
    // Section 3: Revision alerts
    doc.fillColor('#0F2942').font('Helvetica-Bold').fontSize(10.5).text(
      `3. Points de Révision & Anomalies Détectées (${analysis.alerts.length})`,
      left,
      y,
    );
    y += 16;
    if (!analysis.alerts.length) {
      doc.fillColor('#15803D').font('Helvetica').fontSize(9).text(
        'Aucune anomalie majeure détectée sur cette balance (équilibre parfait à 0 FCFA).',
        left,
        y,
      );
    } else {
      for (const al of analysis.alerts.slice(0, 18)) {
        if (y > doc.page.height - 64) {
          doc.addPage();
          y = 44;
        }
        const badgeColor = al.severity === 'high' ? '#B91C1C' : '#B45309';
        doc.rect(left, y, 3, 22).fill(badgeColor);
        doc.fillColor('#0F2942').font('Helvetica-Bold').fontSize(8.2).text(
          `${al.account} — ${al.label}   (${fmtPdfFcfa(al.amount)})`,
          left + 8,
          y + 1,
          { width: W - 12 },
        );
        doc.fillColor('#475569').font('Helvetica').fontSize(7.6).text(
          al.message,
          left + 8,
          y + 12,
          { width: W - 12 },
        );
        y += 26;
      }
    }

    doc.end();
  });
}
