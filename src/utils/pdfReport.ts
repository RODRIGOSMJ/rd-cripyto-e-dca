import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { AiPortfolioReport, PortfolioReportSnapshot } from '../services/aiReportService';
import { FearGreedForReport } from '../services/localAnalysis';
import { formatBRL, formatCryptoQty, formatUSDT } from './calculations';

type JsPdfWithAutoTable = jsPDF & { lastAutoTable?: { finalY?: number } };
type RGB = [number, number, number];

const CRIMSON: RGB = [200, 16, 46];
const DARK: RGB = [20, 11, 14];
const TEXT: RGB = [24, 24, 27];
const MUTED: RGB = [100, 116, 139];
const BORDER: RGB = [226, 232, 240];
const EMERALD: RGB = [5, 150, 105];
const ROSE: RGB = [225, 29, 72];
const LIGHT: RGB = [248, 250, 252];

function hexToRgb(hex: string): RGB {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex || '');
  if (!m) return CRIMSON;
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function sanitizeText(text: string): string {
  return String(text || '')
    .replace(/→/g, '->')
    .replace(/↔/g, '<->')
    .replace(/≈/g, '~')
    .replace(/≥/g, '>=')
    .replace(/≤/g, '<=')
    .replace(/[\u{1F000}-\u{1FFFF}]/gu, '')
    .trim();
}

export interface PdfReportExtras {
  fearGreed?: FearGreedForReport | null;
  reportSource?: 'ai' | 'local';
}

/**
 * PDF completo da carteira (Premium): capa, KPIs, gráficos de distribuição,
 * progresso das metas, curva de acumulação DCA, projeção de aposentadoria,
 * termômetro de medo/ganância, análise escrita, raio-X por moeda, detalhe de
 * cada meta e cronograma mês a mês. Gráficos desenhados vetorialmente.
 */
export function downloadAiPortfolioPDF(
  snapshot: PortfolioReportSnapshot,
  report: AiPortfolioReport | null,
  generatedAtISO: string,
  extras: PdfReportExtras = {}
): boolean {
  try {
    const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' }) as JsPdfWithAutoTable;
    const pageW = doc.internal.pageSize.getWidth();
    const pageH = doc.internal.pageSize.getHeight();
    const margin = 14;
    const contentW = pageW - margin * 2;
    const fx = snapshot.usdtBrlRate;
    const dateFormatted = new Date(generatedAtISO).toLocaleString('pt-BR', {
      day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit'
    });
    let sectionNo = 0;

    const ensureSpace = (neededMm: number, currentY: number): number => {
      if (currentY + neededMm > pageH - 16) {
        doc.addPage();
        return 18;
      }
      return currentY;
    };

    const sectionHeader = (title: string, y: number): number => {
      sectionNo += 1;
      const safeY = ensureSpace(16, y);
      doc.setFillColor(...CRIMSON);
      doc.rect(margin, safeY, 2.5, 6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(11);
      doc.setTextColor(...TEXT);
      doc.text(sanitizeText(`${sectionNo}. ${title}`), margin + 5, safeY + 4.7);
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.3);
      doc.line(margin, safeY + 7.5, pageW - margin, safeY + 7.5);
      return safeY + 11;
    };

    const paragraph = (text: string, y: number, fontSize = 9.2): number => {
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(fontSize);
      doc.setTextColor(45, 55, 72);
      const lines = doc.splitTextToSize(sanitizeText(text), contentW) as string[];
      let curY = y;
      for (const line of lines) {
        curY = ensureSpace(5.5, curY);
        doc.text(line, margin, curY);
        curY += 4.6;
      }
      return curY + 2;
    };

    const bulletList = (items: string[], y: number, color: RGB): number => {
      let curY = y;
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(9);
      for (const item of items) {
        const lines = doc.splitTextToSize(sanitizeText(item), contentW - 6) as string[];
        curY = ensureSpace(lines.length * 4.5 + 3, curY);
        doc.setFillColor(...color);
        doc.circle(margin + 2, curY - 1.2, 1.1, 'F');
        doc.setTextColor(40, 48, 64);
        lines.forEach((line, i) => doc.text(line, margin + 6, curY + i * 4.4));
        curY += lines.length * 4.4 + 2;
      }
      return curY + 1;
    };

    // ---------- gráficos vetoriais ----------
    const drawDonut = (
      cx: number, cy: number, radius: number,
      slices: Array<{ pct: number; color: RGB }>
    ) => {
      let angle = -Math.PI / 2;
      const total = slices.reduce((s, x) => s + Math.max(0, x.pct), 0) || 1;
      for (const slice of slices) {
        const sweep = (Math.max(0, slice.pct) / total) * Math.PI * 2;
        if (sweep <= 0) continue;
        const steps = Math.max(2, Math.ceil(sweep / 0.02));
        doc.setFillColor(...slice.color);
        for (let i = 0; i < steps; i++) {
          const a1 = angle + (sweep * i) / steps;
          const a2 = angle + (sweep * (i + 1)) / steps;
          doc.triangle(
            cx, cy,
            cx + radius * Math.cos(a1), cy + radius * Math.sin(a1),
            cx + radius * Math.cos(a2), cy + radius * Math.sin(a2),
            'F'
          );
        }
        angle += sweep;
      }
      doc.setFillColor(255, 255, 255);
      doc.circle(cx, cy, radius * 0.58, 'F');
    };

    const drawBarRow = (
      x: number, y: number, w: number, pctValue: number, color: RGB, height = 4.2
    ) => {
      doc.setFillColor(226, 232, 240);
      doc.roundedRect(x, y, w, height, 1.2, 1.2, 'F');
      const filled = Math.max(0, Math.min(100, pctValue)) / 100;
      if (filled > 0) {
        doc.setFillColor(...color);
        doc.roundedRect(x, y, Math.max(2.4, w * filled), height, 1.2, 1.2, 'F');
      }
    };

    const drawLineChart = (
      x: number, y: number, w: number, h: number,
      series: Array<{ label: string; color: RGB; values: number[] }>,
      xLabels: string[]
    ) => {
      const maxVal = Math.max(1, ...series.flatMap((s) => s.values));
      const niceMax = maxVal * 1.12;
      // grade horizontal
      doc.setDrawColor(...BORDER);
      doc.setLineWidth(0.25);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      for (let i = 0; i <= 4; i++) {
        const gy = y + h - (h * i) / 4;
        doc.line(x, gy, x + w, gy);
        doc.text(formatUSDT((niceMax * i) / 4, 0).replace(' USDT', ''), x - 1.5, gy + 1, { align: 'right' });
      }
      const points = Math.max(...series.map((s) => s.values.length), 2);
      for (const s of series) {
        doc.setDrawColor(...s.color);
        doc.setFillColor(...s.color);
        doc.setLineWidth(0.7);
        let prevX: number | null = null;
        let prevY: number | null = null;
        s.values.forEach((v, i) => {
          const px = x + (w * i) / (points - 1);
          const py = y + h - (h * Math.max(0, v)) / niceMax;
          if (prevX !== null && prevY !== null) doc.line(prevX, prevY, px, py);
          doc.circle(px, py, 0.9, 'F');
          prevX = px;
          prevY = py;
        });
      }
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      xLabels.forEach((label, i) => {
        if (points > 8 && i % 2 === 1 && i !== points - 1) return;
        const px = x + (w * i) / (points - 1);
        doc.text(sanitizeText(label), px, y + h + 4, { align: 'center' });
      });
      // legenda
      let lx = x;
      doc.setFontSize(7.5);
      for (const s of series) {
        doc.setFillColor(...s.color);
        doc.rect(lx, y - 6, 4, 2.2, 'F');
        doc.setTextColor(...TEXT);
        doc.text(sanitizeText(s.label), lx + 5.5, y - 4);
        lx += 5.5 + doc.getTextWidth(sanitizeText(s.label)) + 8;
      }
    };

    // ==================== CAPA ====================
    doc.setFillColor(...DARK);
    doc.rect(0, 0, pageW, 36, 'F');
    doc.setFillColor(...CRIMSON);
    doc.rect(0, 0, pageW * 0.4, 2.2, 'F');
    doc.setFillColor(255, 255, 255);
    doc.rect(pageW * 0.4, 0, pageW * 0.08, 2.2, 'F');
    doc.setFillColor(17, 17, 21);
    doc.rect(pageW * 0.48, 0, pageW * 0.08, 2.2, 'F');
    doc.setFillColor(255, 255, 255);
    doc.rect(pageW * 0.56, 0, pageW * 0.08, 2.2, 'F');
    doc.setFillColor(...CRIMSON);
    doc.rect(pageW * 0.64, 0, pageW * 0.36, 2.2, 'F');

    doc.setFillColor(...CRIMSON);
    doc.roundedRect(margin, 8, 12, 12, 2.5, 2.5, 'F');
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    doc.setTextColor(255, 255, 255);
    doc.text('RG', margin + 6, 15.8, { align: 'center' });
    doc.setFontSize(14);
    doc.text('RG Crypto DCA & Aposentadoria', margin + 15.5, 13.5);
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(8.5);
    doc.setTextColor(226, 232, 240);
    doc.text(
      extras.reportSource === 'ai'
        ? 'Análise Completa da Carteira com Inteligência Artificial'
        : 'Análise Completa da Carteira — gráficos, valores e projetos',
      margin + 15.5, 19
    );
    doc.setFontSize(8);
    doc.setTextColor(203, 213, 225);
    doc.text(`Emitido em: ${dateFormatted}`, pageW - margin, 12, { align: 'right' });
    doc.text(
      `Dólar (USDT/BRL): R$ ${fx.toFixed(4).replace('.', ',')} (${sanitizeText(snapshot.priceSource)})`,
      pageW - margin, 17.5, { align: 'right' }
    );
    doc.text(
      `Ativos: ${snapshot.totals.goalsCount} | Simulador: ${snapshot.cycleMultiplier.toFixed(1)}x`,
      pageW - margin, 23, { align: 'right' }
    );

    let y = 43;

    if (report) {
      doc.setFillColor(...LIGHT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(margin, y, contentW, 20, 3, 3, 'FD');
      doc.setFillColor(...CRIMSON);
      doc.roundedRect(margin + 3.5, y + 3.5, 28, 13, 2.5, 2.5, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(13);
      doc.setTextColor(255, 255, 255);
      doc.text(`${Math.max(0, Math.min(100, report.healthScore))}/100`, margin + 17.5, y + 10.5, { align: 'center' });
      doc.setFontSize(6.5);
      doc.text(sanitizeText(report.healthLabel.toUpperCase()), margin + 17.5, y + 14.8, { align: 'center' });
      doc.setFontSize(10.5);
      doc.setTextColor(...TEXT);
      const headlineLines = doc.splitTextToSize(sanitizeText(report.headline), contentW - 38) as string[];
      doc.text(headlineLines.slice(0, 2), margin + 35, y + 8.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.8);
      doc.setTextColor(...MUTED);
      doc.text('Saúde da carteira: progresso das metas, disciplina, diversificação e resultado.', margin + 35, y + 17);
      y += 26;
    }

    // KPIs em cartões
    const avgProgress = snapshot.goals.length
      ? snapshot.goals.reduce((s, g) => s + g.progressPct, 0) / snapshot.goals.length
      : 0;
    const kpis: Array<{ label: string; value: string; sub: string; color: RGB }> = [
      {
        label: 'Patrimônio atual',
        value: formatUSDT(snapshot.totals.totalPortfolioUSD, 2),
        sub: formatBRL(snapshot.totals.totalPortfolioBRL, 2),
        color: CRIMSON
      },
      {
        label: 'Investido em DCA',
        value: formatUSDT(snapshot.totals.totalInvestedUSD, 2),
        sub: formatBRL(snapshot.totals.totalInvestedBRL, 2),
        color: [37, 99, 235]
      },
      {
        label: 'Resultado das compras',
        value: `${snapshot.totals.totalPnlUSD >= 0 ? '+' : '-'}${formatUSDT(Math.abs(snapshot.totals.totalPnlUSD), 2)}`,
        sub: `${snapshot.totals.totalPnlPct.toFixed(2).replace('.', ',')}% sobre o investido`,
        color: snapshot.totals.totalPnlUSD >= 0 ? EMERALD : ROSE
      },
      {
        label: 'Progresso médio das metas',
        value: `${avgProgress.toFixed(1).replace('.', ',')}%`,
        sub: `Faltam ~${formatUSDT(snapshot.totals.totalRemainingToInvestUSD, 0)} de aportes`,
        color: [217, 119, 6]
      }
    ];
    y = ensureSpace(26, y);
    const cardW = (contentW - 9) / 4;
    kpis.forEach((kpi, i) => {
      const x = margin + i * (cardW + 3);
      doc.setFillColor(...LIGHT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(x, y, cardW, 22, 2.5, 2.5, 'FD');
      doc.setFillColor(...kpi.color);
      doc.rect(x, y, cardW, 1.6, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(6.8);
      doc.setTextColor(...MUTED);
      doc.text(sanitizeText(kpi.label.toUpperCase()), x + 3, y + 6.5);
      doc.setFontSize(10.5);
      doc.setTextColor(...TEXT);
      doc.text(sanitizeText(kpi.value), x + 3, y + 12.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.2);
      doc.setTextColor(...MUTED);
      const subLines = doc.splitTextToSize(sanitizeText(kpi.sub), cardW - 6) as string[];
      doc.text(subLines.slice(0, 2), x + 3, y + 17);
    });
    y += 28;

    // ==================== PANORAMA ====================
    y = sectionHeader('Panorama Financeiro Global', y);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'grid',
      headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 8.5 },
      bodyStyles: { fontSize: 8.5, textColor: TEXT },
      columnStyles: { 0: { fontStyle: 'bold', cellWidth: 62 }, 1: { halign: 'right' }, 2: { halign: 'right' } },
      head: [['Indicador Global', 'Valor em USDT', 'Equivalente em BRL']],
      body: [
        ['Patrimônio Acumulado Atual', formatUSDT(snapshot.totals.totalPortfolioUSD, 2), formatBRL(snapshot.totals.totalPortfolioBRL, 2)],
        ['Total Investido em Compras DCA', formatUSDT(snapshot.totals.totalInvestedUSD, 2), formatBRL(snapshot.totals.totalInvestedBRL, 2)],
        [
          'Resultado das Compras (P&L)',
          `${snapshot.totals.totalPnlUSD >= 0 ? '+' : ''}${formatUSDT(snapshot.totals.totalPnlUSD, 2)} (${snapshot.totals.totalPnlPct.toFixed(2)}%)`,
          formatBRL(snapshot.totals.totalPnlUSD * fx, 2)
        ],
        [
          `Orçamento do Mês ${snapshot.nextMonthBudget.monthNumber} (${sanitizeText(snapshot.nextMonthBudget.monthLabel)})`,
          formatUSDT(snapshot.nextMonthBudget.totalPlannedUSD, 2),
          formatBRL(snapshot.nextMonthBudget.totalPlannedBRL, 2)
        ],
        ['Falta Investir (Todas as Metas)', formatUSDT(snapshot.totals.totalRemainingToInvestUSD, 2), formatBRL(snapshot.totals.totalRemainingToInvestUSD * fx, 2)],
        ['Alvo de Aposentadoria', formatUSDT(snapshot.retirementGoalUSD, 2), formatBRL(snapshot.retirementGoalUSD * fx, 2)],
        [
          `Moedas já compradas no alvo (${snapshot.cycleMultiplier.toFixed(1)}x)`,
          `${formatUSDT(snapshot.totals.totalOwnedAtTargetUSD, 2)} (${snapshot.totals.ownedCoveragePct.toFixed(1)}%)`,
          formatBRL(snapshot.totals.totalOwnedAtTargetUSD * fx, 2)
        ],
        [
          `Metas completas no alvo (${snapshot.cycleMultiplier.toFixed(1)}x)`,
          `${formatUSDT(snapshot.totals.totalPlannedAtTargetUSD, 2)} (${snapshot.totals.plannedCoveragePct.toFixed(1)}%)`,
          formatBRL(snapshot.totals.totalPlannedAtTargetUSD * fx, 2)
        ]
      ]
    });
    y = (doc.lastAutoTable?.finalY ?? y + 55) + 8;

    // ==================== DISTRIBUIÇÃO (GRÁFICO) ====================
    y = ensureSpace(80, y);
    y = sectionHeader('Distribuição da Carteira', y);
    const chartH = 62;
    y = ensureSpace(chartH + 4, y);
    const sortedGoals = [...snapshot.goals].sort((a, b) => b.totalPositionValueUSD - a.totalPositionValueUSD);
    drawDonut(margin + 34, y + 30, 27, sortedGoals.map((g) => ({
      pct: g.allocationPct, color: hexToRgb(g.color)
    })));
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10);
    doc.setTextColor(...TEXT);
    doc.text(formatUSDT(snapshot.totals.totalPortfolioUSD, 0), margin + 34, y + 29, { align: 'center' });
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7);
    doc.setTextColor(...MUTED);
    doc.text('patrimônio total', margin + 34, y + 33.5, { align: 'center' });
    let legendY = y + 4;
    for (const g of sortedGoals) {
      if (legendY > y + chartH - 4) break;
      doc.setFillColor(...hexToRgb(g.color));
      doc.roundedRect(margin + 70, legendY - 3, 4, 4, 0.8, 0.8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.5);
      doc.setTextColor(...TEXT);
      doc.text(`${sanitizeText(g.name)} (${g.symbol})`, margin + 76.5, legendY);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(
        `${g.allocationPct.toFixed(1).replace('.', ',')}% · ${formatUSDT(g.totalPositionValueUSD, 2)} (${formatBRL(g.totalPositionValueUSD * fx, 0)})`,
        pageW - margin, legendY, { align: 'right' }
      );
      legendY += 6.2;
    }
    y += chartH + 4;

    // ==================== PROGRESSO DAS METAS (GRÁFICO) ====================
    y = sectionHeader('Progresso de Cada Meta', y);
    for (const g of [...snapshot.goals].sort((a, b) => b.progressPct - a.progressPct)) {
      y = ensureSpace(13, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...TEXT);
      doc.text(`${sanitizeText(g.name)} (${g.symbol})`, margin, y + 3);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(
        `${formatCryptoQty(g.totalAccumulatedCoins)} de ${formatCryptoQty(g.targetAmount)} ${g.symbol} · ${g.progressPct.toFixed(1).replace('.', ',')}% · faltam ${formatCryptoQty(g.remainingCoinsToBuy)}`,
        pageW - margin, y + 3, { align: 'right' }
      );
      drawBarRow(margin, y + 4.6, contentW, g.progressPct, hexToRgb(g.color));
      y += 12.5;
    }
    y += 2;

    // ==================== CURVA DCA (GRÁFICO) ====================
    y = ensureSpace(88, y);
    y = sectionHeader('Evolução do DCA Mês a Mês', y);
    const maxMonths = Math.max(1, ...snapshot.goals.map((g) => g.schedule.length));
    const cumInvested: number[] = [];
    const cumPlanned: number[] = [];
    const monthLabels: string[] = [];
    let runningInvested = 0;
    let runningPlanned = 0;
    for (let i = 0; i < maxMonths; i++) {
      let monthPaid = 0;
      let monthPlanned = 0;
      let label = `M${i + 1}`;
      for (const g of snapshot.goals) {
        const row = g.schedule[i];
        if (!row) continue;
        label = row.label || label;
        monthPaid += row.monthCostUSD;
        monthPlanned += row.monthCostUSD > 0 ? row.monthCostUSD : row.estimatedCostUSD;
      }
      runningInvested += monthPaid;
      runningPlanned += monthPlanned;
      cumInvested.push(Number(runningInvested.toFixed(2)));
      cumPlanned.push(Number(runningPlanned.toFixed(2)));
      monthLabels.push(label);
    }
    y = ensureSpace(72, y);
    drawLineChart(margin + 16, y + 8, contentW - 20, 52, [
      { label: 'Investido acumulado (pago)', color: EMERALD, values: cumInvested },
      { label: 'Planejado acumulado (pago + estimado)', color: CRIMSON, values: cumPlanned }
    ], monthLabels);
    y += 70;
    y = paragraph(
      `Até aqui você investiu ${formatUSDT(runningInvested, 2)} em compras DCA. Mantendo o cronograma ` +
      `até o fim (${maxMonths} meses), o total planejado soma cerca de ${formatUSDT(runningPlanned, 2)} ` +
      `aos preços de hoje — o valor real muda conforme o preço de cada compra, e é justamente essa ` +
      `variação que o DCA usa a seu favor para baixar o preço médio.`,
      y, 8.8
    );

    // ==================== APOSENTADORIA (GRÁFICO) ====================
    y = sectionHeader(`Projeto de Aposentadoria e Ciclo (${snapshot.cycleMultiplier.toFixed(1)}x)`, y);
    const retireBars = [
      { label: 'Moedas já compradas no preço-alvo', value: snapshot.totals.totalOwnedAtTargetUSD, color: [37, 99, 235] as RGB },
      { label: 'Todas as metas completas no preço-alvo', value: snapshot.totals.totalPlannedAtTargetUSD, color: EMERALD },
      { label: 'Alvo de aposentadoria definido', value: snapshot.retirementGoalUSD, color: [217, 119, 6] as RGB }
    ];
    const retireMax = Math.max(1, ...retireBars.map((b) => b.value));
    for (const bar of retireBars) {
      y = ensureSpace(14, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(8.8);
      doc.setTextColor(...TEXT);
      doc.text(sanitizeText(bar.label), margin, y + 3);
      doc.setFont('helvetica', 'normal');
      doc.setTextColor(...MUTED);
      doc.text(
        `${formatUSDT(bar.value, 0)} (${formatBRL(bar.value * fx, 0)})`,
        pageW - margin, y + 3, { align: 'right' }
      );
      drawBarRow(margin, y + 4.6, contentW, (bar.value / retireMax) * 100, bar.color, 5);
      y += 13.5;
    }
    y = paragraph(
      `Cobertura do alvo: moedas já compradas ${snapshot.totals.ownedCoveragePct.toFixed(1).replace('.', ',')}% · ` +
      `metas completas ${snapshot.totals.plannedCoveragePct.toFixed(1).replace('.', ',')}%. ` +
      (snapshot.totals.missingFromPlannedUSD > 0
        ? `Nesse cenário ainda faltariam ${formatUSDT(snapshot.totals.missingFromPlannedUSD, 0)} para o alvo.`
        : 'Nesse cenário o alvo é atingido com as metas completas.') +
      ' Simulação com preços-alvo definidos por você; não é garantia de retorno.',
      y, 8.8
    );

    // ==================== MEDO E GANÂNCIA ====================
    if (extras.fearGreed) {
      const fg = extras.fearGreed;
      y = ensureSpace(58, y);
      y = sectionHeader('Termômetro de Medo e Ganância', y);
      y = ensureSpace(30, y);
      const gaugeW = contentW;
      const segments: RGB[] = [[225, 29, 46], [249, 115, 22], [234, 179, 8], [132, 204, 22], [5, 150, 105]];
      const segW = gaugeW / segments.length;
      segments.forEach((color, i) => {
        doc.setFillColor(...color);
        doc.rect(margin + i * segW, y + 8, segW - 0.6, 5, 'F');
      });
      const markerX = margin + (gaugeW * Math.max(0, Math.min(100, fg.score))) / 100;
      doc.setFillColor(...TEXT);
      doc.triangle(markerX - 2, y + 5.2, markerX + 2, y + 5.2, markerX, y + 8, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...TEXT);
      doc.text(`${fg.score}/100 — ${sanitizeText(fg.label)}`, margin, y + 3.5);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      const fgSub = [
        fg.yesterdayScore !== null ? `Ontem: ${fg.yesterdayScore}` : '',
        fg.weekAgoScore !== null ? `Semana passada: ${fg.weekAgoScore}` : ''
      ].filter(Boolean).join(' · ');
      if (fgSub) doc.text(fgSub, pageW - margin, y + 3.5, { align: 'right' });
      doc.setFontSize(7);
      ['Medo extremo', 'Medo', 'Neutro', 'Ganância', 'Ganância extrema'].forEach((label, i) => {
        doc.text(label, margin + i * segW + segW / 2, y + 17.5, { align: 'center' });
      });
      y += 22;
      y = paragraph(
        fg.score <= 44
          ? 'Sentimento defensivo: historicamente, manter os aportes programados em zonas de medo compra mais moedas pelo mesmo dinheiro. Disciplina vence timing.'
          : fg.score >= 56
            ? 'Apetite por risco elevado: evite compras por impulso acima do planejado e respeite o orçamento mensal do DCA.'
            : 'Mercado equilibrado: siga o cronograma padrão do mês, sem antecipar nem atrasar aportes.',
        y, 8.8
      );
    }

    // ==================== ANÁLISE ESCRITA ====================
    if (report) {
      y = sectionHeader(
        extras.reportSource === 'ai' ? 'Resumo Executivo da Inteligência Artificial' : 'Análise Completa da Carteira',
        y
      );
      y = paragraph(report.executiveSummary, y);
      y = sectionHeader('Fluxo Mensal de Aportes e Câmbio USDT/BRL', y);
      y = paragraph(report.cashflowAndFxAnalysis, y);
      y = sectionHeader('Diagnóstico de Aposentadoria e Ciclos', y);
      y = paragraph(report.retirementAnalysis, y);
      y = sectionHeader('Pontos Fortes da Carteira', y);
      y = bulletList(report.strengths, y, EMERALD);
      y = sectionHeader('Alertas, Riscos e Pontos de Atenção', y);
      y = bulletList(report.risks, y, CRIMSON);
    }

    // ==================== RAIO-X ====================
    doc.addPage();
    y = 18;
    y = sectionHeader('Raio-X Completo de Todas as Criptomoedas', y);
    autoTable(doc, {
      startY: y,
      margin: { left: margin, right: margin },
      theme: 'striped',
      headStyles: { fillColor: CRIMSON, textColor: [255, 255, 255], fontSize: 7.5 },
      bodyStyles: { fontSize: 7.5, textColor: TEXT },
      head: [['Ativo', 'Preço Atual', 'Acumulado / Meta', 'Progresso', 'Preço Médio', 'Resultado', 'Custo/Mês', 'Venda Alvo', `Projeção (${snapshot.cycleMultiplier.toFixed(1)}x)`]],
      body: snapshot.goals.map((g) => [
        `${sanitizeText(g.name)} (${g.symbol})`,
        formatUSDT(g.currentPriceUSD),
        `${formatCryptoQty(g.totalAccumulatedCoins)} / ${formatCryptoQty(g.targetAmount)}`,
        `${g.progressPct.toFixed(1)}%`,
        g.avgBuyPriceUSD > 0 ? formatUSDT(g.avgBuyPriceUSD) : '--',
        `${g.pnlUSD >= 0 ? '+' : ''}${formatUSDT(g.pnlUSD, 2)} (${g.pnlPct.toFixed(1)}%)`,
        formatUSDT(g.estimatedMonthlyCostUSD, 2),
        formatUSDT(g.retirementTargetPriceUSD),
        formatUSDT(g.projectedRetirementTotalUSD, 0)
      ])
    });
    y = (doc.lastAutoTable?.finalY ?? y + 40) + 8;

    if (report && report.assetInsights.length > 0) {
      y = sectionHeader('Análise Estratégica Individual por Cripto', y);
      for (const item of report.assetInsights) {
        y = ensureSpace(18, y);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.3);
        doc.setTextColor(...CRIMSON);
        doc.text(`${sanitizeText(item.name)} (${sanitizeText(item.symbol)}) — ${sanitizeText(item.status)}`, margin, y);
        y += 4.5;
        y = paragraph(item.commentary, y, 8.8);
      }
    }

    if (report && report.actionPlan.length > 0) {
      y = sectionHeader('Plano de Ação Priorizado', y);
      report.actionPlan.forEach((step, idx) => {
        y = paragraph(`${idx + 1}. ${step}`, y, 9);
      });
    }

    // ==================== DETALHE POR META ====================
    y = sectionHeader('Detalhe de Cada Projeto (Meta)', y);
    for (const g of snapshot.goals) {
      y = ensureSpace(34, y);
      doc.setFillColor(...LIGHT);
      doc.setDrawColor(...BORDER);
      doc.roundedRect(margin, y, contentW, 30, 2.5, 2.5, 'FD');
      doc.setFillColor(...hexToRgb(g.color));
      doc.rect(margin, y, 2.2, 30, 'F');
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(10);
      doc.setTextColor(...TEXT);
      doc.text(`${sanitizeText(g.name)} (${g.symbol})`, margin + 5, y + 6);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(8);
      doc.setTextColor(...MUTED);
      doc.text(
        `${g.allocationPct.toFixed(1).replace('.', ',')}% da carteira · ${g.monthsCompleted}/${g.monthsCount} meses concluídos`,
        pageW - margin - 3, y + 6, { align: 'right' }
      );
      drawBarRow(margin + 5, y + 8.5, contentW - 10, g.progressPct, hexToRgb(g.color), 3.6);
      doc.setFontSize(8.2);
      doc.setTextColor(45, 55, 72);
      const colW = (contentW - 10) / 3;
      const lines: string[][] = [
        [
          `Acumulado: ${formatCryptoQty(g.totalAccumulatedCoins)} / ${formatCryptoQty(g.targetAmount)} ${g.symbol} (${g.progressPct.toFixed(1)}%)`,
          `Saldo inicial: ${formatCryptoQty(g.initialBalance)} · Comprado DCA: ${formatCryptoQty(g.totalBoughtDCA)}`
        ],
        [
          `Preço atual: ${formatUSDT(g.currentPriceUSD)} · Médio pago: ${g.avgBuyPriceUSD > 0 ? formatUSDT(g.avgBuyPriceUSD) : '--'}`,
          `Posição: ${formatUSDT(g.totalPositionValueUSD, 2)} · Investido: ${formatUSDT(g.totalInvestedUSD, 2)}`
        ],
        [
          `Resultado: ${g.pnlUSD >= 0 ? '+' : ''}${formatUSDT(g.pnlUSD, 2)} (${g.pnlPct.toFixed(2)}%)`,
          `Faltam: ${formatCryptoQty(g.remainingCoinsToBuy)} ${g.symbol} (~${formatUSDT(g.estimatedRemainingTotalCostUSD, 2)})`
        ]
      ];
      lines.forEach((cols, rowIdx) => {
        cols.forEach((text, colIdx) => {
          const wrapped = doc.splitTextToSize(sanitizeText(text), colW - 3) as string[];
          doc.text(wrapped.slice(0, 2), margin + 5 + colIdx * colW, y + 16.5 + rowIdx * 5.2);
        });
      });
      doc.setFontSize(7.8);
      doc.setTextColor(...MUTED);
      doc.text(
        `Aporte mensal estimado: ${formatUSDT(g.estimatedMonthlyCostUSD, 2)} (${formatCryptoQty(g.baseMonthlyTargetQty)} ${g.symbol}) · ` +
        `Venda alvo: ${formatUSDT(g.retirementTargetPriceUSD)} · Projeção meta completa: ${formatUSDT(g.projectedRetirementTotalUSD, 0)}`,
        margin + 5, y + 27.5
      );
      y += 35;
    }

    // ==================== CRONOGRAMA ====================
    doc.addPage();
    y = 18;
    y = sectionHeader('Cronograma Mensal Detalhado (Todas as Criptos)', y);
    for (const g of snapshot.goals) {
      y = ensureSpace(28, y);
      doc.setFont('helvetica', 'bold');
      doc.setFontSize(9.5);
      doc.setTextColor(...TEXT);
      doc.text(
        `${sanitizeText(g.name)} (${g.symbol}) | Saldo Inicial: ${formatCryptoQty(g.initialBalance)} | Meta: ${formatCryptoQty(g.targetAmount)} | Meses feitos: ${g.monthsCompleted}/${g.monthsCount}`,
        margin, y
      );
      y += 3;
      autoTable(doc, {
        startY: y,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: { fillColor: DARK, textColor: [255, 255, 255], fontSize: 7.5 },
        bodyStyles: { fontSize: 7.5, textColor: TEXT },
        head: [['Mês', 'Período', `Meta (${g.symbol})`, 'Comprado', 'Preço Pago (USDT)', 'Custo Real / Estimado (USDT)']],
        body: g.schedule.map((row) => [
          `M${row.month}`,
          sanitizeText(row.label),
          formatCryptoQty(row.plannedQty),
          row.boughtQty > 0 ? formatCryptoQty(row.boughtQty) : '--',
          row.pricePaidUSD > 0 ? formatUSDT(row.pricePaidUSD) : '--',
          row.monthCostUSD > 0
            ? `${formatUSDT(row.monthCostUSD, 2)} (Pago)`
            : `~${formatUSDT(row.estimatedCostUSD, 2)} (Est.)`
        ])
      });
      y = (doc.lastAutoTable?.finalY ?? y + 30) + 7;
    }

    // ==================== CONVERSOR & LEGAL ====================
    y = ensureSpace(32, y);
    y = sectionHeader('Conversor USDT/BRL e Nota Legal', y);
    y = paragraph(
      `Simulação atual do conversor: ${formatBRL(snapshot.converter.grossBRL, 2)} -> ${formatUSDT(snapshot.converter.netUSDT, 2)} líquidos ` +
      `(taxa da corretora: ${snapshot.converter.exchangeFeePct}% · spread Pix: ${snapshot.converter.pixSpreadPct}% · ` +
      `taxa de rede: ${snapshot.converter.networkFeeUSDT} USDT · câmbio efetivo: R$ ${snapshot.converter.effectiveFxRate.toFixed(4).replace('.', ',')}).`,
      y, 8.5
    );
    if (report?.disclaimer) {
      y = paragraph(report.disclaimer, y, 8);
    }

    const totalPages = doc.getNumberOfPages();
    for (let i = 1; i <= totalPages; i++) {
      doc.setPage(i);
      doc.setFont('helvetica', 'normal');
      doc.setFontSize(7.5);
      doc.setTextColor(...MUTED);
      doc.text(`RG Crypto DCA & Aposentadoria — Análise Completa | Gerado em ${dateFormatted}`, margin, pageH - 8);
      doc.text(`Página ${i} de ${totalPages}`, pageW - margin, pageH - 8, { align: 'right' });
    }

    const fileDate = new Date().toISOString().slice(0, 10);
    doc.save(`RG_Crypto_DCA_Analise_Completa_${fileDate}.pdf`);
    return true;
  } catch (err) {
    console.error('[pdfReport] Failed to generate PDF:', err);
    return false;
  }
}

