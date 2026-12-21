import { Component, Input } from '@angular/core';

const PALETTE = [
  '#0284c7',
  '#10b981',
  '#f59e0b',
  '#6366f1',
  '#ef4444',
  '#14b8a6',
  '#f97316',
  '#64748b',
];

@Component({
  selector: 'kora-bank-charts',
  standalone: true,
  template: `
    @if (analysis) {
      <div class="fne-charts-grid">
        <!-- ===============================================================
             GRAPHE 1 : COURBE D'ÉVOLUTION DU SOLDE DE TRÉSORERIE (CASH-FLOW)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>📈 Courbe d’Évolution de la Trésorerie</strong>
              <small class="muted">{{ analysis.bank_name }} · {{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger la courbe de trésorerie en PNG HD"
                (click)="downloadSvg(svgCurve, 'Evolution Solde de Tresorerie', 'courbe_tresorerie')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <div class="fne-chart-legend">
            <span><i style="background: #0284c7;"></i> Solde cumulé</span>
            <span class="muted" style="margin-left: auto; font-size: 11px;">
              Min : {{ formatCompact(analysis.kpis.min_running_balance) }} · Max : {{ formatCompact(analysis.kpis.max_running_balance) }}
            </span>
          </div>

          <svg #svgCurve viewBox="0 0 560 230" class="fne-svg-chart" role="img" aria-label="Courbe de trésorerie">
            @for (tick of curveTicks; track tick.y) {
              <line x1="60" [attr.y1]="tick.y" x2="546" [attr.y2]="tick.y" stroke="#e2e8f0" stroke-width="1" />
              <text x="54" [attr.y]="tick.y + 4" text-anchor="end" fill="#64748b" font-size="10" font-family="sans-serif">
                {{ tick.label }}
              </text>
            }
            @if (curvePoints.length >= 2) {
              <path [attr.d]="curveAreaPath" fill="rgba(14, 165, 233, 0.14)" />
              <path [attr.d]="curveLinePath" fill="none" stroke="#0284c7" stroke-width="2.5" stroke-linejoin="round" stroke-linecap="round" />
            }
            @for (pt of curvePoints; track pt.date + $index) {
              <g>
                <circle [attr.cx]="pt.x" [attr.cy]="pt.y" r="3.5" fill="#0284c7" stroke="#ffffff" stroke-width="1.5">
                  <title>{{ pt.date }} · Solde : {{ formatMoney(pt.balance) }} (Cr : +{{ formatMoney(pt.credit) }} / Db : -{{ formatMoney(pt.debit) }})</title>
                </circle>
                @if (pt.showLabel) {
                  <text
                    [attr.x]="pt.x"
                    y="214"
                    text-anchor="middle"
                    fill="#334155"
                    font-size="9.5"
                    font-weight="600"
                    font-family="sans-serif"
                  >
                    {{ pt.label }}
                  </text>
                }
              </g>
            }
            @if (!curvePoints.length) {
              <text x="280" y="118" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucune opération datée sur cette période
              </text>
            }
          </svg>
        </div>

        <!-- ===============================================================
             GRAPHE 2 : FLUX BANCAIRES (ENCAISSEMENTS VS DÉCAISSEMENTS)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>📊 Encaissements vs Décaissements</strong>
              <small class="muted">{{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <div class="fne-mini-toggle">
                <button
                  type="button"
                  [class.active]="granularity === 'month'"
                  (click)="granularity = 'month'"
                >
                  Mois
                </button>
                <button
                  type="button"
                  [class.active]="granularity === 'year'"
                  (click)="granularity = 'year'"
                >
                  Année
                </button>
              </div>
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce graphique en PNG HD"
                (click)="downloadSvg(svgFlow, 'Flux Bancaires Encaissements vs Decaissements', 'flux_bancaires')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <div class="fne-chart-legend">
            <span><i style="background: #10b981;"></i> Encaissements (Crédits)</span>
            <span><i style="background: #ef4444;"></i> Décaissements (Débits)</span>
          </div>

          <svg #svgFlow viewBox="0 0 560 230" class="fne-svg-chart" role="img" aria-label="Encaissements vs Décaissements">
            @for (tick of flowTicks; track tick.y) {
              <line x1="60" [attr.y1]="tick.y" x2="546" [attr.y2]="tick.y" stroke="#e2e8f0" stroke-width="1" />
              <text x="54" [attr.y]="tick.y + 4" text-anchor="end" fill="#64748b" font-size="10" font-family="sans-serif">
                {{ tick.label }}
              </text>
            }
            @for (b of flowBars; track b.label) {
              <g>
                <rect [attr.x]="b.xA" [attr.y]="b.yA" [attr.width]="b.barW" [attr.height]="b.hA" rx="3" fill="#10b981">
                  <title>{{ b.label }} · Encaissements : {{ formatMoney(b.a) }}</title>
                </rect>
                <rect [attr.x]="b.xB" [attr.y]="b.yB" [attr.width]="b.barW" [attr.height]="b.hB" rx="3" fill="#ef4444">
                  <title>{{ b.label }} · Décaissements : {{ formatMoney(b.b) }}</title>
                </rect>
                <text [attr.x]="b.centerX" y="214" text-anchor="middle" fill="#334155" font-size="10" font-weight="600" font-family="sans-serif">
                  {{ b.shortLabel }}
                </text>
              </g>
            }
            @if (!flowBars.length) {
              <text x="280" y="118" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucune donnée sur la période sélectionnée
              </text>
            }
          </svg>
        </div>

        <!-- ===============================================================
             GRAPHE 3 : DIAGRAMME CIRCULAIRE DES OPÉRATIONS PAR NATURE
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>🍩 Répartition par Nature d’Opération</strong>
              <small class="muted">Volume total (Débits + Crédits)</small>
            </div>
            <div class="fne-chart-actions">
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce diagramme en PNG HD"
                (click)="downloadSvg(svgDonut, 'Repartition des Operations Bancaires', 'repartition_banque')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <svg #svgDonut viewBox="0 0 560 220" class="fne-svg-chart" role="img" aria-label="Répartition par nature">
            @if (donutSlices.length) {
              <g transform="translate(125, 110)">
                @for (s of donutSlices; track s.label) {
                  <path [attr.d]="s.path" [attr.fill]="s.color" stroke="#ffffff" stroke-width="2">
                    <title>{{ s.label }} : {{ formatMoney(s.value) }} ({{ s.pct }}%)</title>
                  </path>
                }
                <circle cx="0" cy="0" r="46" fill="#ffffff" />
                <text x="0" y="-4" text-anchor="middle" fill="#64748b" font-size="9.5" font-weight="600" font-family="sans-serif">
                  VOLUME
                </text>
                <text x="0" y="13" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="800" font-family="sans-serif">
                  {{ formatCompact(donutTotal) }}
                </text>
              </g>
              @for (s of donutSlices.slice(0, 7); track s.label; let i = $index) {
                <g [attr.transform]="'translate(250,' + (26 + i * 26) + ')'">
                  <rect x="0" y="0" width="11" height="11" rx="3" [attr.fill]="s.color" />
                  <text x="18" y="10" fill="#0f172a" font-size="11" font-weight="600" font-family="sans-serif">
                    {{ truncate(s.label, 25) }}
                  </text>
                  <text x="298" y="10" text-anchor="end" fill="#475569" font-size="10.5" font-weight="700" font-family="sans-serif">
                    {{ formatCompact(s.value) }} · {{ s.pct }}%
                  </text>
                </g>
              }
            } @else {
              <text x="280" y="112" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucune opération sur cette période
              </text>
            }
          </svg>
        </div>

        <!-- ===============================================================
             GRAPHE 4 : DÉCOMPOSITION DU COÛT RÉEL DE LA BANQUE
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>🏦 Décomposition du Coût Bancaire</strong>
              <small class="muted">Total : {{ formatMoney(analysis.kpis.total_bank_cost) }} ({{ analysis.kpis.bank_cost_ratio_pct }}% des flux)</small>
            </div>
            <div class="fne-chart-actions">
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce graphique en PNG HD"
                (click)="downloadSvg(svgCost, 'Decomposition du Cout Bancaire', 'cout_bancaire')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <svg #svgCost [attr.viewBox]="'0 0 560 ' + costSvgHeight" class="fne-svg-chart" role="img" aria-label="Coût bancaire">
            @for (row of costBars; track row.label) {
              <g>
                <text x="8" [attr.y]="row.y + 13" fill="#0f172a" font-size="10.5" font-weight="600" font-family="sans-serif">
                  {{ row.shortName }}
                </text>
                <rect x="200" [attr.y]="row.y + 2" width="244" height="16" rx="4" fill="#f1f5f9" />
                <rect x="200" [attr.y]="row.y + 2" [attr.width]="row.barW" height="16" rx="4" [attr.fill]="row.color">
                  <title>{{ row.label }} ({{ row.account }}) : {{ formatMoney(row.amount) }} ({{ row.share }}%)</title>
                </rect>
                <text x="552" [attr.y]="row.y + 14" text-anchor="end" fill="#334155" font-size="10" font-weight="700" font-family="sans-serif">
                  {{ row.amountShort }} ({{ row.share }}%)
                </text>
              </g>
            }
            @if (!costBars.length) {
              <text x="280" y="70" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucun frais bancaire ou TOB détecté sur cette période
              </text>
            }
          </svg>
        </div>
      </div>
    }
  `,
})
export class BankChartsComponent {
  @Input() analysis: any = null;
  granularity: 'month' | 'year' = 'month';

  formatMoney(n: number): string {
    return (
      Math.round(Number(n) || 0)
        .toString()
        .replace(/\B(?=(\d{3})+(?!\d))/g, ' ') + ' FCFA'
    );
  }

  formatCompact(n: number): string {
    const abs = Math.abs(Number(n) || 0);
    if (abs >= 1_000_000_000) return `${(n / 1_000_000_000).toFixed(1)} Md`;
    if (abs >= 1_000_000) return `${(n / 1_000_000).toFixed(1)} M`;
    if (abs >= 1_000) return `${Math.round(n / 1_000)} k`;
    return String(Math.round(n || 0));
  }

  truncate(s: string, max: number): string {
    const clean = String(s || '').trim();
    return clean.length > max ? clean.slice(0, max - 1) + '…' : clean;
  }

  /* --- 1. Cashflow curve --- */
  private get curveData() {
    const pts: any[] = Array.isArray(this.analysis?.cashflow_curve)
      ? this.analysis.cashflow_curve
      : [];
    const top = 16;
    const bottom = 192;
    const chartH = bottom - top;
    const left = 66;
    const right = 540;
    const plotW = right - left;

    if (!pts.length) {
      return { ticks: [], points: [], linePath: '', areaPath: '' };
    }

    const vals = pts.map((p) => Number(p.balance) || 0);
    let minV = Math.min(...vals);
    let maxV = Math.max(...vals);
    if (minV === maxV) {
      minV -= 10000;
      maxV += 10000;
    }
    const span = maxV - minV;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      y: Math.round(bottom - r * chartH),
      label: this.formatCompact(minV + span * r),
    }));

    const labelStep = Math.max(1, Math.ceil(pts.length / 8));
    const points = pts.map((p, idx) => {
      const x =
        pts.length === 1
          ? Math.round((left + right) / 2)
          : Math.round(left + (idx / (pts.length - 1)) * plotW);
      const y = Math.round(bottom - ((Number(p.balance) - minV) / span) * chartH);
      return {
        ...p,
        x,
        y,
        showLabel: idx === 0 || idx === pts.length - 1 || idx % labelStep === 0,
      };
    });

    const linePath = points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${pt.x} ${pt.y}`)
      .join(' ');
    const areaPath =
      linePath + ` L ${points[points.length - 1].x} ${bottom} L ${points[0].x} ${bottom} Z`;

    return { ticks, points, linePath, areaPath };
  }
  get curveTicks() {
    return this.curveData.ticks;
  }
  get curvePoints() {
    return this.curveData.points;
  }
  get curveLinePath() {
    return this.curveData.linePath;
  }
  get curveAreaPath() {
    return this.curveData.areaPath;
  }

  /* --- 2. Credits vs Debits --- */
  private get flowData() {
    const list: any[] =
      this.granularity === 'year'
        ? (this.analysis?.yearly || []).slice(-12)
        : (this.analysis?.monthly || []).slice(-12);
    const top = 16;
    const bottom = 192;
    const chartH = bottom - top;
    const maxVal = Math.max(
      1,
      ...list.flatMap((x) => [Math.max(0, Number(x.credits) || 0), Math.max(0, Number(x.debits) || 0)]),
    );
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      y: Math.round(bottom - r * chartH),
      label: this.formatCompact(maxVal * r),
    }));
    const left = 66;
    const plotW = 476;
    const count = Math.max(1, list.length);
    const slotW = plotW / count;
    const barW = Math.max(8, Math.min(24, Math.floor((slotW - 14) / 2)));

    const bars = list.map((it, idx) => {
      const a = Number(it.credits) || 0;
      const b = Number(it.debits) || 0;
      const centerX = Math.round(left + slotW * idx + slotW / 2);
      const hA = a > 0 ? Math.max(3, Math.round((a / maxVal) * chartH)) : 0;
      const hB = b > 0 ? Math.max(3, Math.round((b / maxVal) * chartH)) : 0;
      const lbl = String(it.month || it.year || '—');
      return {
        label: lbl,
        shortLabel: lbl.length > 7 ? lbl.slice(2) : lbl,
        a,
        b,
        barW,
        xA: centerX - barW - 2,
        yA: bottom - hA,
        hA,
        xB: centerX + 2,
        yB: bottom - hB,
        hB,
        centerX,
      };
    });
    return { ticks, bars };
  }
  get flowTicks() {
    return this.flowData.ticks;
  }
  get flowBars() {
    return this.flowData.bars;
  }

  /* --- 3. Donut by operation nature --- */
  private get donutRaw() {
    return (this.analysis?.categories || [])
      .map((c: any) => ({ label: c.label, value: Number(c.volume) || 0 }))
      .filter((x: any) => x.value > 0);
  }
  get donutTotal(): number {
    return this.donutRaw.reduce((s: number, x: any) => s + x.value, 0);
  }
  get donutSlices() {
    const items = this.donutRaw;
    const total = this.donutTotal;
    if (!total) return [];
    const r = 82;
    let angle = -Math.PI / 2;
    return items.map((it: any, idx: number) => {
      const ratio = it.value / total;
      const pct = Math.round(ratio * 1000) / 10;
      const sweep = ratio >= 0.9999 ? Math.PI * 1.999 : ratio * Math.PI * 2;
      const start = angle;
      const end = angle + sweep;
      angle = end;
      const x1 = Math.cos(start) * r;
      const y1 = Math.sin(start) * r;
      const x2 = Math.cos(end) * r;
      const y2 = Math.sin(end) * r;
      const largeArc = sweep > Math.PI ? 1 : 0;
      return {
        label: it.label,
        value: it.value,
        pct,
        color: PALETTE[idx % PALETTE.length],
        path: `M 0 0 L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`,
      };
    });
  }

  /* --- 4. Bank cost breakdown --- */
  get costBars() {
    const list: any[] = this.analysis?.cost_breakdown || [];
    const maxVal = Math.max(1, ...list.map((c) => Number(c.amount) || 0));
    return list.map((c, idx) => ({
      label: c.label,
      shortName: this.truncate(c.label, 27),
      account: c.account,
      amount: Number(c.amount) || 0,
      amountShort: this.formatCompact(Number(c.amount) || 0),
      share: c.share_pct ?? 0,
      barW: Math.max(4, Math.round(((Number(c.amount) || 0) / maxVal) * 244)),
      y: 12 + idx * 30,
      color: PALETTE[(idx + 2) % PALETTE.length],
    }));
  }
  get costSvgHeight(): number {
    return Math.max(130, 20 + this.costBars.length * 30);
  }

  downloadSvg(svgEl: SVGSVGElement, chartTitle: string, slug: string) {
    if (!svgEl || !this.analysis) return;
    const clone = svgEl.cloneNode(true) as SVGSVGElement;
    const vb = (svgEl.getAttribute('viewBox') || '0 0 560 230').split(/\s+/).map(Number);
    const svgW = vb[2] || 560;
    const svgH = vb[3] || 230;
    clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    clone.setAttribute('width', String(svgW));
    clone.setAttribute('height', String(svgH));

    const xml = new XMLSerializer().serializeToString(clone);
    const svgBlob = new Blob([xml], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(svgBlob);

    const img = new Image();
    img.onload = () => {
      const scale = 2;
      const padX = 28;
      const headerH = 58;
      const footerH = 26;
      const canvas = document.createElement('canvas');
      canvas.width = (svgW + padX * 2) * scale;
      canvas.height = (svgH + headerH + footerH) * scale;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.scale(scale, scale);
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, svgW + padX * 2, svgH + headerH + footerH);

        ctx.fillStyle = '#0f2942';
        ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(chartTitle, padX, 28);

        ctx.fillStyle = '#475569';
        ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
        const sub = `${this.analysis.dossier_name} (${this.analysis.bank_name})  ·  Période : ${this.analysis.period_label}`;
        ctx.fillText(sub, padX, 46);

        ctx.drawImage(img, padX, headerH, svgW, svgH);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(
          `KoraDesk Cabinet · Audit Bancaire · Généré le ${new Date().toLocaleDateString('fr-FR')}`,
          padX,
          svgH + headerH + 16,
        );

        const pngUrl = canvas.toDataURL('image/png');
        const safeDossier = String(this.analysis.dossier_name || 'banque').replace(
          /[^a-zA-Z0-9_-]+/g,
          '_',
        );
        const a = document.createElement('a');
        a.href = pngUrl;
        a.download = `Graphique_${slug}_${safeDossier}.png`;
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      URL.revokeObjectURL(url);
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  }
}
