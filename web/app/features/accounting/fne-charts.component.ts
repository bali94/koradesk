import { Component, Input } from '@angular/core';

type BarSeriesItem = {
  label: string;
  a: number;
  b: number;
};

type DonutSlice = {
  label: string;
  value: number;
  pct: number;
  color: string;
  path: string;
};

const PALETTE = [
  '#0284c7',
  '#10b981',
  '#f59e0b',
  '#6366f1',
  '#ec4899',
  '#14b8a6',
  '#f97316',
  '#64748b',
];

@Component({
  selector: 'kora-fne-charts',
  standalone: true,
  template: `
    @if (analysis) {
      <div class="fne-charts-grid">
        <!-- ===============================================================
             GRAPHE 1 : ÉVOLUTION ACHATS VS VENTES HT (PAR MOIS OU PAR ANNÉE)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>📊 Évolution Achats vs Ventes (HT)</strong>
              <small class="muted">{{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <div class="fne-mini-toggle">
                <button
                  type="button"
                  [class.active]="timeGranularity === 'month'"
                  (click)="timeGranularity = 'month'"
                >
                  Mois
                </button>
                <button
                  type="button"
                  [class.active]="timeGranularity === 'year'"
                  (click)="timeGranularity = 'year'"
                >
                  Année
                </button>
              </div>
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce graphique en image PNG HD"
                (click)="downloadSvg(svgFlow, 'Evolution Achats vs Ventes HT', 'evolution_ht')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <div class="fne-chart-legend">
            <span><i style="background: #0284c7;"></i> Ventes HT</span>
            <span><i style="background: #f59e0b;"></i> Achats HT</span>
          </div>

          <svg #svgFlow viewBox="0 0 560 230" class="fne-svg-chart" role="img" aria-label="Évolution Achats vs Ventes HT">
            @for (tick of flowTicks; track tick.y) {
              <line x1="58" [attr.y1]="tick.y" x2="546" [attr.y2]="tick.y" stroke="#e2e8f0" stroke-width="1" />
              <text x="52" [attr.y]="tick.y + 4" text-anchor="end" fill="#64748b" font-size="10" font-family="sans-serif">
                {{ tick.label }}
              </text>
            }
            @for (item of flowBars; track item.label; let i = $index) {
              <g>
                <rect
                  [attr.x]="item.xA"
                  [attr.y]="item.yA"
                  [attr.width]="item.barW"
                  [attr.height]="item.hA"
                  rx="3"
                  fill="#0284c7"
                >
                  <title>{{ item.label }} · Ventes HT : {{ formatMoney(item.a) }}</title>
                </rect>
                <rect
                  [attr.x]="item.xB"
                  [attr.y]="item.yB"
                  [attr.width]="item.barW"
                  [attr.height]="item.hB"
                  rx="3"
                  fill="#f59e0b"
                >
                  <title>{{ item.label }} · Achats HT : {{ formatMoney(item.b) }}</title>
                </rect>
                <text
                  [attr.x]="item.centerX"
                  y="214"
                  text-anchor="middle"
                  fill="#334155"
                  font-size="10"
                  font-weight="600"
                  font-family="sans-serif"
                >
                  {{ item.shortLabel }}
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
             GRAPHE 2 : POSITION TVA DGI (COLLECTÉE VS DÉDUCTIBLE)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>🧾 Position TVA DGI (Collectée vs Déductible)</strong>
              <small class="muted">{{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce graphique en image PNG HD"
                (click)="downloadSvg(svgTva, 'Position TVA DGI Collectee vs Deductible', 'position_tva')"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <div class="fne-chart-legend">
            <span><i style="background: #0ea5e9;"></i> TVA Collectée</span>
            <span><i style="background: #10b981;"></i> TVA Déductible</span>
          </div>

          <svg #svgTva viewBox="0 0 560 230" class="fne-svg-chart" role="img" aria-label="Position TVA DGI">
            @for (tick of tvaTicks; track tick.y) {
              <line x1="58" [attr.y1]="tick.y" x2="546" [attr.y2]="tick.y" stroke="#e2e8f0" stroke-width="1" />
              <text x="52" [attr.y]="tick.y + 4" text-anchor="end" fill="#64748b" font-size="10" font-family="sans-serif">
                {{ tick.label }}
              </text>
            }
            @for (item of tvaBars; track item.label) {
              <g>
                <rect
                  [attr.x]="item.xA"
                  [attr.y]="item.yA"
                  [attr.width]="item.barW"
                  [attr.height]="item.hA"
                  rx="3"
                  fill="#0ea5e9"
                >
                  <title>{{ item.label }} · TVA Collectée : {{ formatMoney(item.a) }}</title>
                </rect>
                <rect
                  [attr.x]="item.xB"
                  [attr.y]="item.yB"
                  [attr.width]="item.barW"
                  [attr.height]="item.hB"
                  rx="3"
                  fill="#10b981"
                >
                  <title>{{ item.label }} · TVA Déductible : {{ formatMoney(item.b) }}</title>
                </rect>
                <text
                  [attr.x]="item.centerX"
                  y="214"
                  text-anchor="middle"
                  fill="#334155"
                  font-size="10"
                  font-weight="600"
                  font-family="sans-serif"
                >
                  {{ item.shortLabel }}
                </text>
              </g>
            }
            @if (!tvaBars.length) {
              <text x="280" y="118" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucune donnée TVA sur la période sélectionnée
              </text>
            }
          </svg>
        </div>

        <!-- ===============================================================
             GRAPHE 3 : TOP TIERS (BARRES HORIZONTALES PAR NCC)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>🏢 Top {{ tierMode === 'suppliers' ? 'Fournisseurs' : 'Clients' }} (TTC par NCC)</strong>
              <small class="muted">{{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <div class="fne-mini-toggle">
                <button
                  type="button"
                  [class.active]="tierMode === 'suppliers'"
                  (click)="tierMode = 'suppliers'"
                >
                  Fournisseurs
                </button>
                <button
                  type="button"
                  [class.active]="tierMode === 'clients'"
                  (click)="tierMode = 'clients'"
                >
                  Clients
                </button>
              </div>
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce graphique en image PNG HD"
                (click)="downloadSvg(svgTiers, tierMode === 'suppliers' ? 'Top Fournisseurs TTC' : 'Top Clients TTC', 'top_' + tierMode)"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <svg #svgTiers [attr.viewBox]="'0 0 560 ' + tiersSvgHeight" class="fne-svg-chart" role="img" aria-label="Top Tiers">
            @for (row of tierBars; track row.label + $index; let i = $index) {
              <g>
                <text x="8" [attr.y]="row.y + 13" fill="#0f172a" font-size="10.5" font-weight="600" font-family="sans-serif">
                  {{ row.shortName }}
                </text>
                <rect x="176" [attr.y]="row.y + 2" width="268" height="16" rx="4" fill="#f1f5f9" />
                <rect
                  x="176"
                  [attr.y]="row.y + 2"
                  [attr.width]="row.barW"
                  height="16"
                  rx="4"
                  [attr.fill]="row.color"
                >
                  <title>{{ row.label }} : {{ formatMoney(row.amount) }} ({{ row.share }}%)</title>
                </rect>
                <text x="552" [attr.y]="row.y + 14" text-anchor="end" fill="#334155" font-size="10" font-weight="700" font-family="sans-serif">
                  {{ row.amountShort }} ({{ row.share }}%)
                </text>
              </g>
            }
            @if (!tierBars.length) {
              <text x="280" y="70" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucun {{ tierMode === 'suppliers' ? 'fournisseur' : 'client' }} sur cette période
              </text>
            }
          </svg>
        </div>

        <!-- ===============================================================
             GRAPHE 4 : DIAGRAMME CIRCULAIRE (MODES DE PAIEMENT / RÉGIMES TVA)
             =============================================================== -->
        <div class="fne-chart-card">
          <div class="fne-chart-head">
            <div>
              <strong>🍩 Répartition {{ donutMode === 'payments' ? 'Modes de Paiement' : 'Régimes TVA' }}</strong>
              <small class="muted">{{ analysis.period_label }}</small>
            </div>
            <div class="fne-chart-actions">
              <div class="fne-mini-toggle">
                <button
                  type="button"
                  [class.active]="donutMode === 'payments'"
                  (click)="donutMode = 'payments'"
                >
                  Paiements
                </button>
                <button
                  type="button"
                  [class.active]="donutMode === 'tva'"
                  (click)="donutMode = 'tva'"
                >
                  TVA
                </button>
              </div>
              <button
                type="button"
                class="admin-btn-action"
                title="Télécharger ce diagramme en image PNG HD"
                (click)="downloadSvg(svgDonut, donutMode === 'payments' ? 'Repartition Modes de Paiement' : 'Repartition Regimes TVA', 'diagramme_' + donutMode)"
              >
                📥 PNG
              </button>
            </div>
          </div>

          <svg #svgDonut viewBox="0 0 560 220" class="fne-svg-chart" role="img" aria-label="Diagramme circulaire">
            @if (donutSlices.length) {
              <g transform="translate(125, 110)">
                @for (s of donutSlices; track s.label) {
                  <path [attr.d]="s.path" [attr.fill]="s.color" stroke="#ffffff" stroke-width="2">
                    <title>{{ s.label }} : {{ formatMoney(s.value) }} ({{ s.pct }}%)</title>
                  </path>
                }
                <circle cx="0" cy="0" r="46" fill="#ffffff" />
                <text x="0" y="-4" text-anchor="middle" fill="#64748b" font-size="9.5" font-weight="600" font-family="sans-serif">
                  TOTAL TTC
                </text>
                <text x="0" y="13" text-anchor="middle" fill="#0f172a" font-size="12" font-weight="800" font-family="sans-serif">
                  {{ formatCompact(donutTotal) }}
                </text>
              </g>
              @for (s of donutSlices.slice(0, 7); track s.label; let i = $index) {
                <g [attr.transform]="'translate(250,' + (26 + i * 26) + ')'">
                  <rect x="0" y="0" width="11" height="11" rx="3" [attr.fill]="s.color" />
                  <text x="18" y="10" fill="#0f172a" font-size="11" font-weight="600" font-family="sans-serif">
                    {{ truncate(s.label, 24) }}
                  </text>
                  <text x="298" y="10" text-anchor="end" fill="#475569" font-size="10.5" font-weight="700" font-family="sans-serif">
                    {{ formatCompact(s.value) }} · {{ s.pct }}%
                  </text>
                </g>
              }
            } @else {
              <text x="280" y="112" text-anchor="middle" fill="#94a3b8" font-size="12" font-family="sans-serif">
                Aucune donnée sur la période sélectionnée
              </text>
            }
          </svg>
        </div>
      </div>
    }
  `,
})
export class FneChartsComponent {
  @Input() analysis: any = null;

  timeGranularity: 'month' | 'year' = 'month';
  tierMode: 'suppliers' | 'clients' = 'suppliers';
  donutMode: 'payments' | 'tva' = 'payments';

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

  private get timeSeries(): any[] {
    if (!this.analysis) return [];
    const list =
      this.timeGranularity === 'year'
        ? this.analysis.yearly || []
        : this.analysis.monthly || [];
    return list.slice(-12);
  }

  private buildGroupedBars(items: BarSeriesItem[]) {
    const top = 16;
    const bottom = 192;
    const chartH = bottom - top;
    const maxVal = Math.max(
      1,
      ...items.flatMap((x) => [Math.max(0, x.a), Math.max(0, x.b)]),
    );
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((r) => ({
      y: Math.round(bottom - r * chartH),
      label: this.formatCompact(maxVal * r),
    }));

    const left = 64;
    const plotW = 478;
    const count = Math.max(1, items.length);
    const slotW = plotW / count;
    const barW = Math.max(8, Math.min(24, Math.floor((slotW - 14) / 2)));

    const bars = items.map((it, idx) => {
      const centerX = Math.round(left + slotW * idx + slotW / 2);
      const hA = it.a > 0 ? Math.max(3, Math.round((it.a / maxVal) * chartH)) : 0;
      const hB = it.b > 0 ? Math.max(3, Math.round((it.b / maxVal) * chartH)) : 0;
      return {
        label: it.label,
        shortLabel: it.label.length > 7 ? it.label.slice(2) : it.label,
        a: it.a,
        b: it.b,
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

  get flowData() {
    const items: BarSeriesItem[] = this.timeSeries.map((r) => ({
      label: r.month || r.year || '—',
      a: Number(r.sales_ht) || 0,
      b: Number(r.purchases_ht) || 0,
    }));
    return this.buildGroupedBars(items);
  }
  get flowTicks() {
    return this.flowData.ticks;
  }
  get flowBars() {
    return this.flowData.bars;
  }

  get tvaData() {
    const items: BarSeriesItem[] = this.timeSeries.map((r) => ({
      label: r.month || r.year || '—',
      a: Number(r.tva_collected) || 0,
      b: Number(r.tva_deductible) || 0,
    }));
    return this.buildGroupedBars(items);
  }
  get tvaTicks() {
    return this.tvaData.ticks;
  }
  get tvaBars() {
    return this.tvaData.bars;
  }

  get tierBars() {
    if (!this.analysis) return [];
    const list =
      this.tierMode === 'clients'
        ? this.analysis.top_clients || []
        : this.analysis.top_suppliers || [];
    const top = list.slice(0, 7);
    const maxVal = Math.max(1, ...top.map((x: any) => Number(x.total_ttc) || 0));
    return top.map((t: any, idx: number) => ({
      label: t.name,
      shortName: this.truncate(t.name, 22),
      amount: Number(t.total_ttc) || 0,
      amountShort: this.formatCompact(Number(t.total_ttc) || 0),
      share: t.share_pct ?? 0,
      barW: Math.max(4, Math.round(((Number(t.total_ttc) || 0) / maxVal) * 268)),
      y: 12 + idx * 28,
      color: PALETTE[idx % PALETTE.length],
    }));
  }

  get tiersSvgHeight(): number {
    return Math.max(130, 20 + this.tierBars.length * 28);
  }

  get donutTotal(): number {
    return this.donutRawItems.reduce((s, x) => s + x.value, 0);
  }

  private get donutRawItems(): Array<{ label: string; value: number }> {
    if (!this.analysis) return [];
    if (this.donutMode === 'tva') {
      return (this.analysis.tva_breakdown || [])
        .map((r: any) => ({
          label: `${r.direction === 'sale' ? 'Vente' : 'Achat'} · ${r.category}`,
          value: Number(r.total_ttc) || 0,
        }))
        .filter((x: any) => x.value > 0);
    }
    return (this.analysis.payment_modes || [])
      .map((p: any) => ({
        label: p.mode || 'Non précisé',
        value: Number(p.total_ttc) || 0,
      }))
      .filter((x: any) => x.value > 0);
  }

  get donutSlices(): DonutSlice[] {
    const items = this.donutRawItems;
    const total = items.reduce((s, x) => s + x.value, 0);
    if (!total) return [];
    const r = 82;
    let angle = -Math.PI / 2;

    return items.map((it, idx) => {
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
      const path = `M 0 0 L ${x1.toFixed(2)} ${y1.toFixed(2)} A ${r} ${r} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)} Z`;

      return {
        label: it.label,
        value: it.value,
        pct,
        color: PALETTE[idx % PALETTE.length],
        path,
      };
    });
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

        // Header title & period metadata
        ctx.fillStyle = '#0f2942';
        ctx.font = 'bold 16px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(chartTitle, padX, 28);

        ctx.fillStyle = '#475569';
        ctx.font = '12px -apple-system, BlinkMacSystemFont, sans-serif';
        const sub = `${this.analysis.dossier_name}${this.analysis.dossier_ncc ? ' (NCC : ' + this.analysis.dossier_ncc + ')' : ''}  ·  Période : ${this.analysis.period_label}`;
        ctx.fillText(sub, padX, 46);

        ctx.drawImage(img, padX, headerH, svgW, svgH);

        ctx.fillStyle = '#94a3b8';
        ctx.font = '10px -apple-system, BlinkMacSystemFont, sans-serif';
        ctx.fillText(
          `KoraDesk Cabinet · Généré le ${new Date().toLocaleDateString('fr-FR')}`,
          padX,
          svgH + headerH + 16,
        );

        const pngUrl = canvas.toDataURL('image/png');
        const safeDossier = String(this.analysis.dossier_name || 'client').replace(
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
