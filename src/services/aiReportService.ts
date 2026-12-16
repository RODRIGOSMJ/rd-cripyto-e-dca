import { AppState } from '../types';
import {
  calculateConverterResults,
  calculateGoalMetrics,
  calculateMonthlyPortfolioBudget,
  getEffectiveUsdtBrlRate,
  getNextActiveMonthIndex
} from '../utils/calculations';

export interface AiAssetInsight {
  symbol: string;
  name: string;
  status: string;
  commentary: string;
}

export interface AiPortfolioReport {
  headline: string;
  healthScore: number;
  healthLabel: string;
  executiveSummary: string;
  cashflowAndFxAnalysis: string;
  retirementAnalysis: string;
  strengths: string[];
  risks: string[];
  assetInsights: AiAssetInsight[];
  actionPlan: string[];
  disclaimer: string;
}

export interface SnapshotMonthlyRow {
  month: number;
  label: string;
  plannedQty: number;
  boughtQty: number;
  pricePaidUSD: number;
  monthCostUSD: number;
  monthCostBRL: number;
  estimatedCostUSD: number;
}

export interface SnapshotGoalSummary {
  symbol: string;
  name: string;
  color: string;
  allocationPct: number;
  monthsPartial: number;
  dynamicMonthlyQty: number;
  estimatedDynamicMonthlyCostUSD: number;
  currentPriceUSD: number;
  initialBalance: number;
  totalBoughtDCA: number;
  totalAccumulatedCoins: number;
  targetAmount: number;
  remainingCoinsToBuy: number;
  progressPct: number;
  monthsCount: number;
  monthsCompleted: number;
  remainingMonths: number;
  baseMonthlyTargetQty: number;
  estimatedMonthlyCostUSD: number;
  estimatedRemainingTotalCostUSD: number;
  avgBuyPriceUSD: number;
  totalInvestedUSD: number;
  totalInvestedBRL: number;
  totalPositionValueUSD: number;
  pnlUSD: number;
  pnlPct: number;
  retirementTargetPriceUSD: number;
  ownedAtRetirementPriceUSD: number;
  projectedRetirementTotalUSD: number;
  schedule: SnapshotMonthlyRow[];
}

export interface PortfolioReportSnapshot {
  generatedAtISO: string;
  currencyMode: string;
  usdtBrlRate: number;
  manualFxOverride: boolean;
  priceSource: string;
  cycleMultiplier: number;
  retirementGoalUSD: number;
  totals: {
    goalsCount: number;
    totalPortfolioUSD: number;
    totalPortfolioBRL: number;
    totalInvestedUSD: number;
    totalInvestedBRL: number;
    totalRemainingToInvestUSD: number;
    totalPnlUSD: number;
    totalPnlPct: number;
    totalOwnedAtTargetUSD: number;
    totalPlannedAtTargetUSD: number;
    missingFromOwnedUSD: number;
    missingFromPlannedUSD: number;
    ownedCoveragePct: number;
    plannedCoveragePct: number;
  };
  nextMonthBudget: {
    monthNumber: number;
    monthLabel: string;
    totalPlannedUSD: number;
    totalPlannedBRL: number;
    totalRemainingToBuyUSD: number;
    completedGoalsCount: number;
    activeGoalsCount: number;
    items: Array<{
      symbol: string;
      name: string;
      color: string;
      plannedQty: number;
      boughtQty: number;
      remainingQty: number;
      plannedCostUSD: number;
      remainingCostUSD: number;
      spentUSD: number;
      isCompleted: boolean;
    }>;
  };
  converter: {
    direction: string;
    grossBRL: number;
    netUSDT: number;
    exchangeFeePct: number;
    pixSpreadPct: number;
    networkFeeUSDT: number;
    effectiveFxRate: number;
    targetSymbol: string;
    purchasableCryptoQty: number;
  };
  goals: SnapshotGoalSummary[];
}

export function buildPortfolioReportSnapshot(state: AppState): PortfolioReportSnapshot {
  const fxRate = getEffectiveUsdtBrlRate(state);
  const multCycle = Math.max(1, Number(state.cycleMultiplier) || 1);
  const retirementGoalUSD = Math.max(0, Number(state.retirementGoalUSD) || 0);

  let totalPortfolioUSD = 0;
  let totalInvestedUSD = 0;
  let totalInvestedBRL = 0;
  let totalRemainingToInvestUSD = 0;
  let totalDcaValueUSD = 0;
  let totalOwnedAtTargetUSD = 0;
  let totalPlannedAtTargetUSD = 0;

  const goals: SnapshotGoalSummary[] = state.goals.map((g) => {
    const m = calculateGoalMetrics(g, state.pricesUSD, fxRate);
    totalPortfolioUSD += m.totalPositionValueUSD;
    totalInvestedUSD += m.totalInvestedUSD;
    totalInvestedBRL += m.totalInvestedHistoricalBRL;
    totalRemainingToInvestUSD += m.estimatedRemainingTotalCostUSD;
    totalDcaValueUSD += m.dcaCurrentValueUSD;
    totalOwnedAtTargetUSD += m.ownedAtRetirementPriceUSD * multCycle;
    totalPlannedAtTargetUSD += m.projectedRetirementTotalUSD * multCycle;

    const goalPnlUSD = m.dcaCurrentValueUSD - m.totalInvestedUSD;
    const goalPnlPct = m.totalInvestedUSD > 0 ? (goalPnlUSD / m.totalInvestedUSD) * 100 : 0;

    return {
      symbol: g.symbol,
      name: g.name,
      color: g.color || '#10b981',
      allocationPct: 0,
      monthsPartial: m.monthsPartial,
      dynamicMonthlyQty: Number(m.dynamicMonthlyQty.toFixed(6)),
      estimatedDynamicMonthlyCostUSD: Number(m.estimatedDynamicMonthlyCostUSD.toFixed(2)),
      currentPriceUSD: Number(m.currentPriceUSD.toFixed(6)),
      initialBalance: g.initialBalance,
      totalBoughtDCA: Number(m.totalBoughtDCA.toFixed(6)),
      totalAccumulatedCoins: Number(m.totalAccumulatedCoins.toFixed(6)),
      targetAmount: g.targetAmount,
      remainingCoinsToBuy: Number(m.remainingCoinsToBuy.toFixed(6)),
      progressPct: Number(m.progressPct.toFixed(2)),
      monthsCount: g.monthsCount,
      monthsCompleted: m.monthsCompleted,
      remainingMonths: m.remainingMonths,
      baseMonthlyTargetQty: Number(m.baseMonthlyTargetQty.toFixed(4)),
      estimatedMonthlyCostUSD: Number(m.estimatedMonthlyCostUSD.toFixed(2)),
      estimatedRemainingTotalCostUSD: Number(m.estimatedRemainingTotalCostUSD.toFixed(2)),
      avgBuyPriceUSD: Number(m.avgBuyPriceUSD.toFixed(6)),
      totalInvestedUSD: Number(m.totalInvestedUSD.toFixed(2)),
      totalInvestedBRL: Number(m.totalInvestedHistoricalBRL.toFixed(2)),
      totalPositionValueUSD: Number(m.totalPositionValueUSD.toFixed(2)),
      pnlUSD: Number(goalPnlUSD.toFixed(2)),
      pnlPct: Number(goalPnlPct.toFixed(2)),
      retirementTargetPriceUSD: Number(g.retirementTargetPriceUSD.toFixed(4)),
      ownedAtRetirementPriceUSD: Number((m.ownedAtRetirementPriceUSD * multCycle).toFixed(2)),
      projectedRetirementTotalUSD: Number((m.projectedRetirementTotalUSD * multCycle).toFixed(2)),
      schedule: m.schedule.map((row) => ({
        month: row.month,
        label: row.label,
        plannedQty: Number(row.plannedQty.toFixed(4)),
        boughtQty: Number(row.boughtQty.toFixed(4)),
        pricePaidUSD: Number(row.pricePaidUSD.toFixed(6)),
        monthCostUSD: Number(row.monthCostUSD.toFixed(2)),
        monthCostBRL: Number(row.monthCostBRL.toFixed(2)),
        estimatedCostUSD: Number(row.estimatedMonthCostAtLivePriceUSD.toFixed(2))
      }))
    };
  });

  for (const g of goals) {
    g.allocationPct =
      totalPortfolioUSD > 0
        ? Number(((g.totalPositionValueUSD / totalPortfolioUSD) * 100).toFixed(2))
        : 0;
  }

  const totalPnlUSD = totalDcaValueUSD - totalInvestedUSD;
  const totalPnlPct = totalInvestedUSD > 0 ? (totalPnlUSD / totalInvestedUSD) * 100 : 0;

  const nextMonthIdx = getNextActiveMonthIndex(state.goals, state.pricesUSD, fxRate);
  const budget = calculateMonthlyPortfolioBudget(state.goals, state.pricesUSD, fxRate, nextMonthIdx);
  const convRes = calculateConverterResults(state.converter, fxRate, state.pricesUSD);

  const missingFromOwnedUSD = Math.max(0, retirementGoalUSD - totalOwnedAtTargetUSD);
  const missingFromPlannedUSD = Math.max(0, retirementGoalUSD - totalPlannedAtTargetUSD);

  return {
    generatedAtISO: new Date().toISOString(),
    currencyMode: state.currency,
    usdtBrlRate: Number(fxRate.toFixed(4)),
    manualFxOverride: state.manualFxOverride,
    priceSource: state.priceSource,
    cycleMultiplier: multCycle,
    retirementGoalUSD: Number(retirementGoalUSD.toFixed(2)),
    totals: {
      goalsCount: state.goals.length,
      totalPortfolioUSD: Number(totalPortfolioUSD.toFixed(2)),
      totalPortfolioBRL: Number((totalPortfolioUSD * fxRate).toFixed(2)),
      totalInvestedUSD: Number(totalInvestedUSD.toFixed(2)),
      totalInvestedBRL: Number(totalInvestedBRL.toFixed(2)),
      totalRemainingToInvestUSD: Number(totalRemainingToInvestUSD.toFixed(2)),
      totalPnlUSD: Number(totalPnlUSD.toFixed(2)),
      totalPnlPct: Number(totalPnlPct.toFixed(2)),
      totalOwnedAtTargetUSD: Number(totalOwnedAtTargetUSD.toFixed(2)),
      totalPlannedAtTargetUSD: Number(totalPlannedAtTargetUSD.toFixed(2)),
      missingFromOwnedUSD: Number(missingFromOwnedUSD.toFixed(2)),
      missingFromPlannedUSD: Number(missingFromPlannedUSD.toFixed(2)),
      ownedCoveragePct:
        retirementGoalUSD > 0 ? Number(((totalOwnedAtTargetUSD / retirementGoalUSD) * 100).toFixed(2)) : 0,
      plannedCoveragePct:
        retirementGoalUSD > 0 ? Number(((totalPlannedAtTargetUSD / retirementGoalUSD) * 100).toFixed(2)) : 0
    },
    nextMonthBudget: {
      monthNumber: budget.monthNumber,
      monthLabel: budget.monthLabel,
      totalPlannedUSD: Number(budget.totalPlannedUSD.toFixed(2)),
      totalPlannedBRL: Number((budget.totalPlannedUSD * fxRate).toFixed(2)),
      totalRemainingToBuyUSD: Number(budget.totalRemainingToBuyUSD.toFixed(2)),
      completedGoalsCount: budget.completedGoalsCount,
      activeGoalsCount: budget.activeGoalsCount,
      items: budget.items.map((i) => ({
        symbol: i.symbol,
        name: i.name,
        color: i.color,
        plannedQty: Number(i.plannedQty.toFixed(6)),
        boughtQty: Number(i.boughtQty.toFixed(6)),
        remainingQty: Number(i.remainingQty.toFixed(6)),
        plannedCostUSD: Number(i.plannedCostUSD.toFixed(2)),
        remainingCostUSD: Number(i.remainingCostUSD.toFixed(2)),
        spentUSD: Number(i.spentUSD.toFixed(2)),
        isCompleted: i.isCompleted
      }))
    },
    converter: {
      direction: state.converter.direction,
      grossBRL: Number(convRes.grossBRL.toFixed(2)),
      netUSDT: Number(convRes.netUSDT.toFixed(2)),
      exchangeFeePct: state.converter.exchangeFeePct,
      pixSpreadPct: state.converter.pixSpreadPct,
      networkFeeUSDT: state.converter.networkFeeUSDT,
      effectiveFxRate: Number(convRes.effectiveFxRate.toFixed(4)),
      targetSymbol: state.converter.targetSymbol,
      purchasableCryptoQty: Number(convRes.purchasableCryptoQty.toFixed(4))
    },
    goals
  };
}

export interface GenerateAiReportResult {
  generatedAt: string;
  snapshot: PortfolioReportSnapshot;
  report: AiPortfolioReport;
  /** 'ai' = veio do servidor Gemini; 'local' = análise gerada no aparelho. */
  reportSource: 'ai' | 'local';
}

export async function fetchAiPortfolioReport(
  state: AppState,
  fearGreed: { score: number; label: string; yesterdayScore: number | null; weekAgoScore: number | null } | null = null
): Promise<GenerateAiReportResult> {
  const snapshot = buildPortfolioReportSnapshot(state);
  const { generateLocalPortfolioReport } = await import('./localAnalysis');

  // Tenta enriquecer com a IA do servidor (/api/ai-report, Gemini). No deploy
  // estático da Vercel esse endpoint não existe: qualquer falha cai para a
  // análise local completa, sem quebrar o botão e sem chave no cliente.
  try {
    const compactForAi = {
      ...snapshot,
      goals: snapshot.goals.map((g) => ({
        ...g,
        completedMonthsSummary: g.schedule
          .filter((r) => r.boughtQty > 0)
          .map((r) => ({
            month: r.month,
            label: r.label,
            boughtQty: r.boughtQty,
            pricePaidUSD: r.pricePaidUSD,
            costUSD: r.monthCostUSD
          })),
        schedule: undefined
      }))
    };

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 15000);
    let response: Response;
    try {
      response = await fetch('/api/ai-report', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        cache: 'no-store',
        body: JSON.stringify({ snapshot: compactForAi }),
        signal: controller.signal
      });
    } finally {
      clearTimeout(timeoutId);
    }

    const rawText = await response.text();
    let data: { generatedAt?: string; report?: AiPortfolioReport; error?: string } = {};
    try {
      data = JSON.parse(rawText);
    } catch {
      // Resposta não-JSON (deploy estático devolve o index.html): usa análise local.
    }

    if (response.ok && data.report && data.report.headline) {
      return {
        generatedAt: data.generatedAt || new Date().toISOString(),
        snapshot,
        report: data.report,
        reportSource: 'ai'
      };
    }
    throw new Error(data.error || `Servidor de IA indisponível (HTTP ${response.status}).`);
  } catch {
    return {
      generatedAt: new Date().toISOString(),
      snapshot,
      report: generateLocalPortfolioReport(snapshot, fearGreed),
      reportSource: 'local'
    };
  }
}

