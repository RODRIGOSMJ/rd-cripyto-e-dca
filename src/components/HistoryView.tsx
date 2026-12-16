import React, { useMemo } from 'react';
import { CalendarRange, Coins, PiggyBank, TrendingUp, Wallet } from 'lucide-react';
import { AppState } from '../types';
import {
  formatBRL,
  formatCryptoQty,
  formatUSDT,
  getEffectiveUsdtBrlRate,
  getNormalizedMonthEntries,
  summarizeMonthlyEntries
} from '../utils/calculations';
import { CryptoLogo } from './CryptoLogo';

interface MonthContribution {
  symbol: string;
  name: string;
  color: string;
  qty: number;
  costUSD: number;
  costBRL: number;
}

interface MonthHistory {
  index: number;
  label: string;
  contributions: MonthContribution[];
  totalUSD: number;
  totalBRL: number;
  cumulativeInvestedUSD: number;
  cumulativeInvestedBRL: number;
  /** Valor, aos preços de hoje, de todas as moedas acumuladas até este mês (saldo inicial + compras). */
  accumulatedValueUSD: number;
}

/**
 * Histórico de aportes e evolução do patrimônio.
 * Tudo é calculado a partir das compras mensais já registradas nas metas —
 * nenhum dado novo é gravado.
 */
export function HistoryView({ state }: { state: AppState }) {
  const fxRate = getEffectiveUsdtBrlRate(state);

  const months = useMemo<MonthHistory[]>(() => {
    const maxMonths = state.goals.reduce(
      (max, goal) => Math.max(max, goal.monthlyRecords.length),
      0
    );

    // Quantidade acumulada por moeda (começa pelo saldo inicial de cada meta).
    const accumulatedQty = new Map<string, number>();
    for (const goal of state.goals) {
      accumulatedQty.set(goal.id, Math.max(0, Number(goal.initialBalance) || 0));
    }

    let cumulativeUSD = 0;
    let cumulativeBRL = 0;
    const result: MonthHistory[] = [];

    for (let index = 0; index < maxMonths; index += 1) {
      const contributions: MonthContribution[] = [];
      let label = '';

      for (const goal of state.goals) {
        const record = goal.monthlyRecords[index];
        if (!record) continue;
        if (!label && record.label) label = record.label;

        const entries = getNormalizedMonthEntries(record, fxRate);
        if (entries.length === 0) continue;
        const summary = summarizeMonthlyEntries(entries, fxRate);
        if (summary.boughtQty <= 0) continue;

        contributions.push({
          symbol: goal.symbol,
          name: goal.name,
          color: goal.color,
          qty: summary.boughtQty,
          costUSD: summary.monthCostUSD,
          costBRL: summary.monthCostBRL
        });
        accumulatedQty.set(goal.id, (accumulatedQty.get(goal.id) || 0) + summary.boughtQty);
      }

      const totalUSD = contributions.reduce((sum, item) => sum + item.costUSD, 0);
      const totalBRL = contributions.reduce((sum, item) => sum + item.costBRL, 0);
      cumulativeUSD += totalUSD;
      cumulativeBRL += totalBRL;

      let accumulatedValueUSD = 0;
      for (const goal of state.goals) {
        const price = Number(state.pricesUSD[goal.symbol]) || 0;
        accumulatedValueUSD += (accumulatedQty.get(goal.id) || 0) * price;
      }

      result.push({
        index,
        label: label || `Mês ${index + 1}`,
        contributions,
        totalUSD,
        totalBRL,
        cumulativeInvestedUSD: cumulativeUSD,
        cumulativeInvestedBRL: cumulativeBRL,
        accumulatedValueUSD
      });
    }

    return result;
  }, [state.goals, state.pricesUSD, fxRate]);

  const monthsWithContributions = months.filter((month) => month.totalUSD > 0);
  const lastMonth = months[months.length - 1];
  const totalInvestedUSD = lastMonth?.cumulativeInvestedUSD || 0;
  const totalInvestedBRL = lastMonth?.cumulativeInvestedBRL || 0;
  const currentValueUSD = lastMonth?.accumulatedValueUSD || 0;
  const averageMonthlyUSD =
    monthsWithContributions.length > 0 ? totalInvestedUSD / monthsWithContributions.length : 0;
  const resultUSD = currentValueUSD - totalInvestedUSD;

  // Mostra no gráfico até o último mês com aporte (não polui com meses futuros vazios).
  const lastContributionIndex =
    monthsWithContributions.length > 0
      ? monthsWithContributions[monthsWithContributions.length - 1].index
      : -1;
  const chartMonths = months.slice(0, lastContributionIndex + 1);

  return (
    <div className="space-y-5">
      <section className="rounded-2xl border border-red-950/60 bg-[var(--rg-surface)]/90 p-5">
        <h2 className="flex items-center gap-2 text-lg font-extrabold text-white">
          <TrendingUp className="h-5 w-5 text-red-400" aria-hidden="true" />
          Histórico de aportes &amp; evolução do patrimônio
        </h2>
        <p className="mt-1 text-sm text-slate-400">
          Quanto você aportou em cada mês, quanto já acumulou e quanto essas moedas valem hoje.
          Tudo calculado das compras registradas nas suas metas.
        </p>

        <div className="mt-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
          <KpiCard
            icon={<PiggyBank className="h-4 w-4 text-emerald-400" aria-hidden="true" />}
            label="Total aportado"
            value={formatUSDT(totalInvestedUSD)}
            detail={formatBRL(totalInvestedBRL)}
          />
          <KpiCard
            icon={<Wallet className="h-4 w-4 text-sky-400" aria-hidden="true" />}
            label="Patrimônio hoje"
            value={formatUSDT(currentValueUSD)}
            detail={formatBRL(currentValueUSD * fxRate)}
          />
          <KpiCard
            icon={<TrendingUp className="h-4 w-4 text-amber-400" aria-hidden="true" />}
            label="Resultado sobre aportes"
            value={`${resultUSD >= 0 ? '+' : '−'}${formatUSDT(Math.abs(resultUSD))}`}
            detail={
              totalInvestedUSD > 0
                ? `${resultUSD >= 0 ? '+' : '−'}${Math.abs((resultUSD / totalInvestedUSD) * 100).toFixed(1)}% sobre o aportado`
                : 'Sem aportes ainda'
            }
            valueClassName={resultUSD >= 0 ? 'text-emerald-300' : 'text-rose-300'}
          />
          <KpiCard
            icon={<CalendarRange className="h-4 w-4 text-violet-400" aria-hidden="true" />}
            label="Média por mês com aporte"
            value={formatUSDT(averageMonthlyUSD)}
            detail={`${monthsWithContributions.length} ${monthsWithContributions.length === 1 ? 'mês' : 'meses'} com aporte`}
          />
        </div>

        {chartMonths.length > 0 ? (
          <EvolutionChart months={chartMonths} fxRate={fxRate} />
        ) : (
          <div className="mt-5 rounded-xl border border-dashed border-slate-700 bg-slate-950/40 p-6 text-center">
            <Coins className="mx-auto h-8 w-8 text-slate-500" aria-hidden="true" />
            <p className="mt-2 text-sm font-bold text-slate-200">Nenhum aporte registrado ainda</p>
            <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-slate-400">
              Quando você registrar compras no Planejador DCA, este gráfico mostra mês a mês
              quanto aportou e como o patrimônio foi crescendo.
            </p>
          </div>
        )}
      </section>

      {monthsWithContributions.length > 0 && (
        <section className="rounded-2xl border border-red-950/60 bg-[var(--rg-surface)]/90 p-5">
          <h3 className="text-base font-extrabold text-white">Aportes mês a mês</h3>
          <div className="mt-3 space-y-3">
            {[...monthsWithContributions].reverse().map((month) => (
              <article
                key={month.index}
                className="rounded-xl border border-slate-800 bg-slate-950/40 p-4"
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h4 className="text-sm font-extrabold text-white">{month.label}</h4>
                  <p className="text-sm font-bold text-emerald-300">
                    {formatUSDT(month.totalUSD)}{' '}
                    <span className="text-xs font-semibold text-slate-400">
                      ({formatBRL(month.totalBRL)})
                    </span>
                  </p>
                </div>
                <ul className="mt-2.5 flex flex-wrap gap-2">
                  {month.contributions.map((item) => (
                    <li
                      key={`${month.index}-${item.symbol}`}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-[var(--rg-surface-2)] px-2.5 py-1.5 text-[11px] text-slate-300"
                    >
                      <CryptoLogo symbol={item.symbol} color={item.color} size={16} />
                      <span className="font-bold text-white">{item.symbol}</span>
                      <span>{formatCryptoQty(item.qty, item.symbol)}</span>
                      <span className="text-slate-500">·</span>
                      <span>{formatUSDT(item.costUSD)}</span>
                      <span className="text-slate-500">({formatBRL(item.costBRL)})</span>
                    </li>
                  ))}
                </ul>
                <p className="mt-2.5 text-[11px] text-slate-500">
                  Acumulado até aqui: {formatUSDT(month.cumulativeInvestedUSD)} aportados ·{' '}
                  {formatUSDT(month.accumulatedValueUSD)} em moedas a preço de hoje
                </p>
              </article>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function KpiCard({
  icon,
  label,
  value,
  detail,
  valueClassName = 'text-white'
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  detail: string;
  valueClassName?: string;
}) {
  return (
    <div className="rounded-xl border border-slate-800 bg-slate-950/40 p-3.5">
      <p className="flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wide text-slate-400">
        {icon}
        {label}
      </p>
      <p className={`mt-1.5 text-lg font-extrabold tabular-nums ${valueClassName}`}>{value}</p>
      <p className="text-[11px] text-slate-500">{detail}</p>
    </div>
  );
}

function EvolutionChart({ months, fxRate }: { months: MonthHistory[]; fxRate: number }) {
  const width = 860;
  const height = 300;
  const padding = { top: 18, right: 16, bottom: 34, left: 64 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const maxValue = Math.max(
    1,
    ...months.map((month) =>
      Math.max(month.totalUSD, month.cumulativeInvestedUSD, month.accumulatedValueUSD)
    )
  );
  const yMax = maxValue * 1.12;

  const xFor = (index: number) =>
    months.length === 1
      ? padding.left + plotWidth / 2
      : padding.left + (index / (months.length - 1)) * plotWidth;
  const yFor = (value: number) => padding.top + plotHeight - (value / yMax) * plotHeight;

  const investedLine = months
    .map((month, index) => `${xFor(index)},${yFor(month.cumulativeInvestedUSD)}`)
    .join(' ');
  const valueLine = months
    .map((month, index) => `${xFor(index)},${yFor(month.accumulatedValueUSD)}`)
    .join(' ');

  const barWidth = Math.min(34, Math.max(8, (plotWidth / Math.max(months.length, 1)) * 0.45));
  const gridValues = [0, 0.25, 0.5, 0.75, 1].map((fraction) => yMax * fraction);
  const labelStep = months.length > 14 ? 2 : 1;

  return (
    <figure className="mt-5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-semibold text-slate-300">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-emerald-500/70" aria-hidden="true" />
          Aporte do mês
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-amber-400" aria-hidden="true" />
          Total aportado acumulado
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-4 bg-sky-400" aria-hidden="true" />
          Valor das moedas acumuladas (preço de hoje)
        </span>
      </div>

      <div className="mt-2 overflow-x-auto">
        <svg
          viewBox={`0 0 ${width} ${height}`}
          className="min-w-[560px] w-full"
          role="img"
          aria-label="Gráfico da evolução do patrimônio mês a mês"
        >
          {gridValues.map((value) => (
            <g key={value}>
              <line
                x1={padding.left}
                x2={width - padding.right}
                y1={yFor(value)}
                y2={yFor(value)}
                stroke="#334155"
                strokeOpacity="0.45"
                strokeDasharray="3 4"
              />
              <text
                x={padding.left - 8}
                y={yFor(value) + 3}
                textAnchor="end"
                fontSize="10"
                fill="#94a3b8"
              >
                {formatUSDT(value, 0)}
              </text>
            </g>
          ))}

          {months.map((month, index) => (
            <rect
              key={`bar-${month.index}`}
              x={xFor(index) - barWidth / 2}
              y={yFor(month.totalUSD)}
              width={barWidth}
              height={Math.max(0, padding.top + plotHeight - yFor(month.totalUSD))}
              rx="3"
              fill="#10b981"
              fillOpacity="0.55"
            >
              <title>
                {month.label}: aporte de {formatUSDT(month.totalUSD)} (
                {formatBRL(month.totalBRL)})
              </title>
            </rect>
          ))}

          <polyline
            points={investedLine}
            fill="none"
            stroke="#fbbf24"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />
          <polyline
            points={valueLine}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.5"
            strokeLinejoin="round"
            strokeLinecap="round"
          />

          {months.map((month, index) => (
            <g key={`points-${month.index}`}>
              <circle cx={xFor(index)} cy={yFor(month.cumulativeInvestedUSD)} r="3" fill="#fbbf24">
                <title>
                  {month.label}: {formatUSDT(month.cumulativeInvestedUSD)} aportados no total
                </title>
              </circle>
              <circle cx={xFor(index)} cy={yFor(month.accumulatedValueUSD)} r="3" fill="#38bdf8">
                <title>
                  {month.label}: moedas acumuladas valem {formatUSDT(month.accumulatedValueUSD)}{' '}
                  hoje ({formatBRL(month.accumulatedValueUSD * fxRate)})
                </title>
              </circle>
              {index % labelStep === 0 && (
                <text
                  x={xFor(index)}
                  y={height - 12}
                  textAnchor="middle"
                  fontSize="10"
                  fill="#94a3b8"
                >
                  {month.label}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>
      <figcaption className="mt-1 text-[11px] text-slate-500">
        As barras mostram o aporte de cada mês; a linha amarela, o total já aportado; a azul,
        quanto valem hoje todas as moedas acumuladas até aquele mês (incluindo saldo inicial).
      </figcaption>
    </figure>
  );
}

