import {
  AiAssetInsight,
  AiPortfolioReport,
  PortfolioReportSnapshot
} from './aiReportService';
import { formatBRL, formatCryptoQty, formatUSDT } from '../utils/calculations';

export interface FearGreedForReport {
  score: number;
  label: string;
  yesterdayScore: number | null;
  weekAgoScore: number | null;
}

function pct(value: number, decimals = 1): string {
  return `${value.toFixed(decimals).replace('.', ',')}%`;
}

function signedUSDT(value: number): string {
  return `${value >= 0 ? '+' : '-'}${formatUSDT(Math.abs(value), 2)}`;
}

/**
 * Análise escrita gerada LOCALMENTE a partir dos dados reais da carteira.
 * Funciona sem servidor (deploy estático da Vercel): lê patrimônio, metas,
 * preço médio, progresso do DCA, concentração, orçamento do mês e projeções
 * de aposentadoria e escreve o diagnóstico completo. Se o endpoint de IA
 * (/api/ai-report) responder, ele enriquece/substitui esta análise.
 */
export function generateLocalPortfolioReport(
  snapshot: PortfolioReportSnapshot,
  fearGreed: FearGreedForReport | null
): AiPortfolioReport {
  const { totals, goals } = snapshot;
  const fx = snapshot.usdtBrlRate;

  const sortedByValue = [...goals].sort((a, b) => b.totalPositionValueUSD - a.totalPositionValueUSD);
  const sortedByProgress = [...goals].sort((a, b) => b.progressPct - a.progressPct);
  const biggest = sortedByValue[0];
  const mostAdvanced = sortedByProgress[0];
  const leastAdvanced = sortedByProgress[sortedByProgress.length - 1];
  const biggestShare =
    biggest && totals.totalPortfolioUSD > 0
      ? (biggest.totalPositionValueUSD / totals.totalPortfolioUSD) * 100
      : 0;

  const avgProgress = goals.length
    ? goals.reduce((sum, g) => sum + g.progressPct, 0) / goals.length
    : 0;
  const monthsDone = goals.reduce((sum, g) => sum + g.monthsCompleted, 0);
  const monthsTotal = goals.reduce((sum, g) => sum + g.monthsCount, 0);
  const adherence = monthsTotal > 0 ? (monthsDone / monthsTotal) * 100 : 0;

  // Score de saúde: progresso das metas, disciplina de meses, diversificação e resultado.
  let score = 35;
  score += Math.min(25, avgProgress * 0.25);
  score += Math.min(20, adherence * 0.2);
  score += goals.length >= 4 ? 10 : goals.length >= 2 ? 6 : 2;
  if (biggestShare > 70) score -= 12;
  else if (biggestShare > 55) score -= 6;
  else if (biggestShare > 0) score += 5;
  if (totals.totalPnlPct > 10) score += 8;
  else if (totals.totalPnlPct > 0) score += 5;
  else if (totals.totalPnlPct < -25) score -= 8;
  else if (totals.totalPnlPct < 0) score -= 3;
  score = Math.max(5, Math.min(98, Math.round(score)));

  const healthLabel =
    score >= 80 ? 'Excelente' : score >= 65 ? 'Saudável' : score >= 50 ? 'Em construção' : 'Atenção';

  const headline =
    avgProgress >= 70
      ? `Carteira madura: ${pct(avgProgress, 0)} das metas já acumuladas e patrimônio de ${formatUSDT(totals.totalPortfolioUSD, 0)}`
      : avgProgress >= 35
        ? `Acumulação em ritmo firme: ${pct(avgProgress, 0)} das metas e ${formatUSDT(totals.totalPortfolioUSD, 0)} de patrimônio`
        : `Fase de construção: ${pct(avgProgress, 0)} das metas acumuladas, patrimônio de ${formatUSDT(totals.totalPortfolioUSD, 0)}`;

  const executiveSummary =
    `Sua carteira soma ${formatUSDT(totals.totalPortfolioUSD, 2)} (${formatBRL(totals.totalPortfolioBRL, 2)} ` +
    `ao câmbio de R$ ${fx.toFixed(4).replace('.', ',')}), distribuídos em ${totals.goalsCount} metas. ` +
    `Você já investiu ${formatUSDT(totals.totalInvestedUSD, 2)} em compras DCA e o resultado dessas compras ` +
    `está em ${signedUSDT(totals.totalPnlUSD)} (${pct(totals.totalPnlPct, 2)}), o que é esperado na fase de ` +
    `acumulação: o objetivo do DCA é baixar o preço médio mês a mês, não lucrar no curto prazo. ` +
    `O progresso médio das metas é de ${pct(avgProgress)}` +
    (mostAdvanced
      ? `, com ${mostAdvanced.name} (${mostAdvanced.symbol}) mais adiantada, em ${pct(mostAdvanced.progressPct)} ` +
        `(${formatCryptoQty(mostAdvanced.totalAccumulatedCoins)} de ${formatCryptoQty(mostAdvanced.targetAmount)} ${mostAdvanced.symbol})`
      : '') +
    (leastAdvanced && leastAdvanced !== mostAdvanced
      ? `, e ${leastAdvanced.name} (${leastAdvanced.symbol}) mais atrás, em ${pct(leastAdvanced.progressPct)}`
      : '') +
    `. Ainda faltam aproximadamente ${formatUSDT(totals.totalRemainingToInvestUSD, 2)} ` +
    `(${formatBRL(totals.totalRemainingToInvestUSD * fx, 2)}) em aportes, aos preços de hoje, para completar todas as metas.` +
    (fearGreed
      ? ` O termômetro de medo e ganância está em ${fearGreed.score}/100 (${fearGreed.label})` +
        (fearGreed.score <= 44
          ? ': sentimento defensivo, historicamente uma zona em que manter os aportes programados costuma comprar mais barato.'
          : fearGreed.score >= 56
            ? ': apetite por risco elevado; vale redobrar a disciplina e não comprar acima do planejado por impulso.'
            : ': mercado equilibrado; siga o cronograma padrão do mês.')
      : '');

  const budgetItems = snapshot.nextMonthBudget.items || [];
  const budgetLines = budgetItems
    .filter((i) => !i.isCompleted && i.remainingCostUSD > 0)
    .map(
      (i) =>
        `${i.symbol}: faltam ${formatCryptoQty(i.remainingQty)} (~${formatUSDT(i.remainingCostUSD, 2)})`
    )
    .join('; ');

  const cashflowAndFxAnalysis =
    `O orçamento consolidado do próximo mês ativo (Mês ${snapshot.nextMonthBudget.monthNumber} — ` +
    `${snapshot.nextMonthBudget.monthLabel}) é de ${formatUSDT(snapshot.nextMonthBudget.totalPlannedUSD, 2)} ` +
    `(${formatBRL(snapshot.nextMonthBudget.totalPlannedBRL, 2)}), dos quais ainda faltam comprar ` +
    `${formatUSDT(snapshot.nextMonthBudget.totalRemainingToBuyUSD, 2)} aos preços atuais. ` +
    (budgetLines ? `Detalhe do que falta: ${budgetLines}. ` : '') +
    `Com o câmbio USDT/BRL em R$ ${fx.toFixed(4).replace('.', ',')}, cada aporte mensal deve ser convertido ` +
    `considerando taxa da corretora e spread do Pix — o conversor do app simula o valor líquido exato. ` +
    `Manter o aporte fixo em dólar (e não em real) protege o plano: se o real desvalorizar, você compra a ` +
    `mesma quantidade de moedas; se valorizar, o aporte em reais fica mais barato. ` +
    `Você já concluiu ${monthsDone} de ${monthsTotal} meses programados somando todas as metas ` +
    `(${pct(adherence)} do cronograma), e é essa constância, mais do que acertar o fundo, que faz o preço médio cair.`;

  const retirementAnalysis =
    `Seu alvo de aposentadoria é ${formatUSDT(snapshot.retirementGoalUSD, 0)} ` +
    `(${formatBRL(snapshot.retirementGoalUSD * fx, 0)}). No cenário do simulador ` +
    `(${snapshot.cycleMultiplier.toFixed(1)}x sobre os preços-alvo de venda de cada moeda), as moedas que você ` +
    `JÁ possui valeriam ${formatUSDT(totals.totalOwnedAtTargetUSD, 0)}, cobrindo ${pct(totals.ownedCoveragePct)} do alvo. ` +
    `Completando todas as metas de DCA, a projeção sobe para ${formatUSDT(totals.totalPlannedAtTargetUSD, 0)}, ` +
    `ou ${pct(totals.plannedCoveragePct)} do alvo` +
    (totals.missingFromPlannedUSD > 0
      ? `, ainda faltando ${formatUSDT(totals.missingFromPlannedUSD, 0)} nesse cenário — o que pode ser fechado ` +
        `aumentando metas, estendendo o prazo de acumulação ou com um ciclo mais forte que o simulado.`
      : `, acima do alvo definido nesse cenário.`) +
    ` Lembre que multiplicador de ciclo é simulação, não promessa: o plano funciona porque você acumula ` +
    `quantidade de moedas todo mês, e é a quantidade acumulada que multiplica quando o ciclo de alta vem.`;

  const strengths: string[] = [];
  if (goals.length >= 3) {
    strengths.push(
      `Diversificação em ${goals.length} ativos com metas próprias, em vez de apostar tudo numa moeda só.`
    );
  }
  if (mostAdvanced && mostAdvanced.progressPct >= 50) {
    strengths.push(
      `${mostAdvanced.symbol} já passou da metade da meta (${pct(mostAdvanced.progressPct)}): a maior parte do caminho dessa posição já foi construída.`
    );
  }
  if (adherence > 0) {
    strengths.push(
      `Disciplina de DCA registrada: ${monthsDone} ${monthsDone === 1 ? 'mês' : 'meses'} de compras concluídos no cronograma.`
    );
  }
  const belowAvg = goals.filter(
    (g) => g.avgBuyPriceUSD > 0 && g.currentPriceUSD < g.avgBuyPriceUSD
  );
  if (belowAvg.length > 0) {
    strengths.push(
      `Preço atual abaixo do seu preço médio em ${belowAvg.map((g) => g.symbol).join(', ')}: os próximos aportes compram mais moedas e puxam a média para baixo.`
    );
  }
  if (totals.totalPnlUSD > 0) {
    strengths.push(
      `Compras DCA já no positivo em ${signedUSDT(totals.totalPnlUSD)} (${pct(totals.totalPnlPct, 2)}), mesmo na fase de acumulação.`
    );
  }
  if (strengths.length === 0) {
    strengths.push('Plano de acumulação definido com metas e cronograma mês a mês.');
  }

  const risks: string[] = [];
  if (biggest && biggestShare > 55) {
    risks.push(
      `Concentração: ${biggest.symbol} representa ${pct(biggestShare)} do patrimônio. Se ela cair forte, a carteira inteira sente; os aportes nas outras metas ajudam a equilibrar com o tempo.`
    );
  }
  if (leastAdvanced && leastAdvanced.progressPct < 20 && goals.length > 1) {
    risks.push(
      `${leastAdvanced.symbol} está só em ${pct(leastAdvanced.progressPct)} da meta: sem aportes constantes nela, o prazo final estica.`
    );
  }
  if (totals.totalPnlPct < -15) {
    risks.push(
      `Resultado das compras em ${pct(totals.totalPnlPct, 2)}: normal em baixa de ciclo, mas é o momento em que muita gente desiste. O plano foi desenhado para atravessar esse período comprando.`
    );
  }
  risks.push(
    'Projeções de aposentadoria usam preços-alvo e multiplicador de ciclo definidos por você: são cenários para planejar, não garantia de retorno.'
  );
  risks.push(
    'Guarde as moedas acumuladas em carteira própria (hardware wallet) e nunca compartilhe frase de recuperação ou chaves.'
  );

  const assetInsights: AiAssetInsight[] = goals.map((g) => {
    const share =
      totals.totalPortfolioUSD > 0
        ? (g.totalPositionValueUSD / totals.totalPortfolioUSD) * 100
        : 0;
    const vsAvg =
      g.avgBuyPriceUSD > 0
        ? ((g.currentPriceUSD - g.avgBuyPriceUSD) / g.avgBuyPriceUSD) * 100
        : null;
    const status =
      g.progressPct >= 90
        ? 'Meta quase batida'
        : g.progressPct >= 50
          ? 'Adiantada'
          : g.progressPct >= 25
            ? 'Em ritmo'
            : 'Início da acumulação';
    const commentary =
      `Acumulado ${formatCryptoQty(g.totalAccumulatedCoins)} de ${formatCryptoQty(g.targetAmount)} ${g.symbol} ` +
      `(${pct(g.progressPct)} da meta), valendo ${formatUSDT(g.totalPositionValueUSD, 2)} (${pct(share)} da carteira). ` +
      (g.avgBuyPriceUSD > 0
        ? `Preço médio pago ${formatUSDT(g.avgBuyPriceUSD)} contra ${formatUSDT(g.currentPriceUSD)} agora` +
          (vsAvg !== null
            ? ` (${vsAvg >= 0 ? '+' : ''}${pct(vsAvg, 2)}): ` +
              (vsAvg < 0
                ? 'comprar agora baixa ainda mais a sua média.'
                : 'posição acima do custo médio das compras.')
            : '.')
        : `Preço atual ${formatUSDT(g.currentPriceUSD)}, ainda sem compras DCA registradas.`) +
      ` Faltam ${formatCryptoQty(g.remainingCoinsToBuy)} ${g.symbol} em ${g.remainingMonths} meses, ` +
      `cerca de ${formatUSDT(g.estimatedMonthlyCostUSD, 2)} por mês aos preços de hoje. ` +
      `No preço-alvo de venda de ${formatUSDT(g.retirementTargetPriceUSD)} ` +
      `(${snapshot.cycleMultiplier.toFixed(1)}x no simulador), a meta completa projetaria ` +
      `${formatUSDT(g.projectedRetirementTotalUSD, 0)}.`;
    return { symbol: g.symbol, name: g.name, status, commentary };
  });

  const actionPlan: string[] = [];
  if (budgetLines) {
    actionPlan.push(
      `Completar o aporte do Mês ${snapshot.nextMonthBudget.monthNumber} (${snapshot.nextMonthBudget.monthLabel}): ${budgetLines}.`
    );
  } else {
    actionPlan.push('Manter o aporte mensal programado de todas as metas, sem pular mês.');
  }
  if (leastAdvanced && goals.length > 1 && leastAdvanced.progressPct < avgProgress - 15) {
    actionPlan.push(
      `Priorizar ${leastAdvanced.symbol} nos próximos aportes: é a meta mais atrás (${pct(leastAdvanced.progressPct)}).`
    );
  }
  if (biggest && biggestShare > 60) {
    actionPlan.push(
      `Evitar aumentar ainda mais a concentração em ${biggest.symbol} (${pct(biggestShare)} da carteira) até as outras metas equilibrarem.`
    );
  }
  actionPlan.push(
    'Criar alertas de preço (Premium) nas moedas principais para aproveitar quedas e não perder o ponto de compra do mês.'
  );
  actionPlan.push(
    'Revisar este relatório uma vez por mês, depois do aporte, e ajustar metas só se a renda ou o prazo mudarem — não por causa do preço do dia.'
  );

  return {
    headline,
    healthScore: score,
    healthLabel,
    executiveSummary,
    cashflowAndFxAnalysis,
    retirementAnalysis,
    strengths,
    risks,
    assetInsights,
    actionPlan,
    disclaimer:
      'Análise gerada automaticamente a partir dos dados cadastrados no RG Crypto DCA e dos preços no momento da emissão. ' +
      'É uma ferramenta de organização e planejamento, não recomendação de investimento. Criptomoedas são voláteis e ' +
      'podem perder valor; projeções de ciclo não garantem retorno futuro.'
  };
}

