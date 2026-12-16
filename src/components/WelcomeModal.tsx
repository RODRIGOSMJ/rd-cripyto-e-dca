import React, { useEffect, useMemo, useState } from 'react';
import { Check, Crown, Rocket, Sparkles, Target, X } from 'lucide-react';
import { SUPPORTED_CRYPTOS } from '../constants';
import { formatBRL, formatUSDT } from '../utils/calculations';
import { PlanId, getPlanDefinition } from '../config/plans';
import { CryptoLogo } from './CryptoLogo';

export interface WelcomeSelection {
  symbol: string;
  targetAmount: number;
  monthsCount: number;
}

/** Metas sugeridas para começar rápido (tudo editável depois no Planejador). */
const SUGGESTED_TARGETS: Record<string, number> = {
  BTC: 0.01,
  ETH: 1,
  SOL: 10,
  BNB: 1,
  XRP: 1000,
  POL: 10000,
  DOGE: 10000,
  ALGO: 1000
};

const TEMPLATES: Array<{ id: string; nome: string; descricao: string; symbols: string[] }> = [
  {
    id: 'essencial',
    nome: 'Essencial',
    descricao: 'Bitcoin, Solana e XRP para começar simples.',
    symbols: ['BTC', 'SOL', 'XRP']
  },
  {
    id: 'crescimento',
    nome: 'Crescimento',
    descricao: 'Solana, BNB e Polygon, foco em acumular quantidade.',
    symbols: ['SOL', 'BNB', 'POL']
  },
  {
    id: 'completa',
    nome: 'Carteira completa',
    descricao: 'As seis moedas clássicas do RG Crypto.',
    symbols: ['BTC', 'BNB', 'SOL', 'XRP', 'POL', 'DOGE']
  }
];

const MONTH_OPTIONS = [6, 12, 13, 18, 24];

interface WelcomeModalProps {
  isOpen: boolean;
  /** true quando é a primeira abertura (metas de exemplo ainda intactas). */
  isFirstRun: boolean;
  existingSymbols: string[];
  existingGoalsCount: number;
  currentPlan: PlanId;
  pricesUSD: Record<string, number>;
  fxRate: number;
  onSkip: () => void;
  onComplete: (selections: WelcomeSelection[]) => void;
  onOpenPlans: () => void;
}

/**
 * Tela de boas-vindas: monta as primeiras metas em ~1 minuto.
 * Quem já tem metas não perde nada — ao rever a tela, só moedas novas
 * são adicionadas, respeitando o limite do plano.
 */
export function WelcomeModal({
  isOpen,
  isFirstRun,
  existingSymbols,
  existingGoalsCount,
  currentPlan,
  pricesUSD,
  fxRate,
  onSkip,
  onComplete,
  onOpenPlans
}: WelcomeModalProps) {
  const [selected, setSelected] = useState<Record<string, boolean>>({
    BTC: true,
    SOL: true,
    XRP: true
  });
  const [targets, setTargets] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(SUGGESTED_TARGETS).map(([symbol, value]) => [symbol, String(value)])
    )
  );
  const [monthsCount, setMonthsCount] = useState(13);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onSkip();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onSkip]);

  const plan = getPlanDefinition(currentPlan);
  const limite = plan.limiteMetas;

  const selections = useMemo<WelcomeSelection[]>(() => {
    return SUPPORTED_CRYPTOS.filter(
      (crypto) => selected[crypto.symbol] && !existingSymbols.includes(crypto.symbol)
    ).map((crypto) => ({
      symbol: crypto.symbol,
      targetAmount: Math.max(0, Number(String(targets[crypto.symbol]).replace(',', '.')) || 0),
      monthsCount
    }));
  }, [selected, targets, monthsCount, existingSymbols]);

  const validSelections = selections.filter((selection) => selection.targetAmount > 0);
  const goalsAfter = (isFirstRun ? 0 : existingGoalsCount) + validSelections.length;
  const overLimit = limite !== null && goalsAfter > limite;

  const estimatedMonthlyUSD = validSelections.reduce((sum, selection) => {
    const price = Number(pricesUSD[selection.symbol]) || 0;
    return sum + (selection.targetAmount * price) / Math.max(1, monthsCount);
  }, 0);

  if (!isOpen) return null;

  const applyTemplate = (symbols: string[]) => {
    const next: Record<string, boolean> = {};
    for (const crypto of SUPPORTED_CRYPTOS) {
      next[crypto.symbol] = symbols.includes(crypto.symbol);
    }
    setSelected(next);
  };

  const activeTemplate = TEMPLATES.find((template) =>
    SUPPORTED_CRYPTOS.every(
      (crypto) => Boolean(selected[crypto.symbol]) === template.symbols.includes(crypto.symbol)
    )
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Boas-vindas ao RG Crypto"
    >
      <div className="rg-fade-up w-full max-w-3xl max-h-[94vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-red-950/70 bg-[var(--rg-surface)] shadow-2xl shadow-black/60">
        <div className="spfc-tricolor-stripe h-1.5 w-full" aria-hidden="true" />
        <div className="p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <p className="inline-flex items-center gap-1.5 rounded-full border border-red-600/40 bg-red-600/10 px-2.5 py-1 text-[11px] font-extrabold uppercase tracking-wide text-red-300">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                Bem-vindo ao RG Crypto
              </p>
              <h2 className="mt-3 text-2xl font-extrabold leading-tight text-white sm:text-3xl">
                Monte suas metas de cripto em 1 minuto
              </h2>
              <p className="mt-2 max-w-xl text-sm leading-relaxed text-slate-400">
                O RG Crypto é seu planejador de DCA e aposentadoria em cripto: escolha as moedas,
                a quantidade que quer acumular e em quantos meses. O app divide em aportes mensais,
                acompanha preço médio, evolução do patrimônio e projeta o ciclo de alta.
              </p>
              {!isFirstRun && (
                <p className="mt-2 rounded-xl border border-sky-500/30 bg-sky-500/10 px-3 py-2 text-xs text-sky-200">
                  Você já tem {existingGoalsCount}{' '}
                  {existingGoalsCount === 1 ? 'meta' : 'metas'} — nada será apagado. Aqui você só
                  adiciona moedas novas.
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={onSkip}
              aria-label="Fechar boas-vindas"
              className="shrink-0 rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-400 transition-colors hover:text-white"
            >
              <X className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="mt-5 grid gap-2.5 sm:grid-cols-3">
            {TEMPLATES.map((template) => {
              const active = activeTemplate?.id === template.id;
              return (
                <button
                  key={template.id}
                  type="button"
                  onClick={() => applyTemplate(template.symbols)}
                  aria-pressed={active}
                  className={`rounded-2xl border p-3.5 text-left transition-all ${
                    active
                      ? 'border-red-500/70 bg-red-600/15 shadow-sm shadow-red-950/50'
                      : 'border-slate-800 bg-slate-950/40 hover:border-slate-600'
                  }`}
                >
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-sm font-extrabold text-white">{template.nome}</span>
                    {active && <Check className="h-4 w-4 text-red-300" aria-hidden="true" />}
                  </span>
                  <span className="mt-1 block text-[11px] leading-relaxed text-slate-400">
                    {template.descricao}
                  </span>
                  <span className="mt-2 flex gap-1" aria-hidden="true">
                    {template.symbols.map((symbol) => {
                      const meta = SUPPORTED_CRYPTOS.find((crypto) => crypto.symbol === symbol);
                      return (
                        <CryptoLogo
                          key={symbol}
                          symbol={symbol}
                          color={meta?.color}
                          size={18}
                        />
                      );
                    })}
                  </span>
                </button>
              );
            })}
          </div>

          <h3 className="mt-6 flex items-center gap-2 text-sm font-extrabold text-white">
            <Target className="h-4 w-4 text-red-400" aria-hidden="true" />
            Moedas e quantidade-alvo
          </h3>
          <ul className="mt-2.5 grid gap-2 sm:grid-cols-2">
            {SUPPORTED_CRYPTOS.map((crypto) => {
              const alreadyHas = existingSymbols.includes(crypto.symbol);
              const isSelected = Boolean(selected[crypto.symbol]) && !alreadyHas;
              const price = Number(pricesUSD[crypto.symbol]) || 0;
              return (
                <li
                  key={crypto.symbol}
                  className={`flex items-center gap-3 rounded-xl border p-3 transition-colors ${
                    alreadyHas
                      ? 'border-slate-800/60 bg-slate-950/20 opacity-60'
                      : isSelected
                        ? 'border-red-500/50 bg-red-600/10'
                        : 'border-slate-800 bg-slate-950/40'
                  }`}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5">
                    <input
                      type="checkbox"
                      checked={isSelected}
                      disabled={alreadyHas}
                      onChange={(event) =>
                        setSelected((prev) => ({ ...prev, [crypto.symbol]: event.target.checked }))
                      }
                      className="h-4 w-4 shrink-0 accent-red-500"
                      aria-label={`Incluir ${crypto.name}`}
                    />
                    <CryptoLogo symbol={crypto.symbol} color={crypto.color} size={24} />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-bold text-white">
                        {crypto.name}
                      </span>
                      <span className="block text-[11px] text-slate-500">
                        {alreadyHas
                          ? 'Você já tem esta meta'
                          : price > 0
                            ? `Hoje: ${formatUSDT(price)}`
                            : 'Preço ao vivo em instantes'}
                      </span>
                    </span>
                  </label>
                  <label className="shrink-0 text-right">
                    <span className="block text-[10px] font-bold uppercase tracking-wide text-slate-500">
                      Meta ({crypto.symbol})
                    </span>
                    <input
                      type="text"
                      inputMode="decimal"
                      value={targets[crypto.symbol] ?? ''}
                      disabled={!isSelected}
                      onChange={(event) =>
                        setTargets((prev) => ({ ...prev, [crypto.symbol]: event.target.value }))
                      }
                      aria-label={`Quantidade-alvo de ${crypto.symbol}`}
                      className="mt-0.5 w-24 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-right text-sm font-bold text-white tabular-nums outline-none focus:border-red-500 disabled:opacity-40"
                    />
                  </label>
                </li>
              );
            })}
          </ul>

          <div className="mt-5 flex flex-wrap items-end justify-between gap-4">
            <label className="text-sm">
              <span className="block text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Prazo para acumular
              </span>
              <select
                value={monthsCount}
                onChange={(event) => setMonthsCount(Number(event.target.value))}
                className="mt-1 rounded-lg border border-slate-700 bg-slate-950 px-3 py-2 text-sm font-bold text-white outline-none focus:border-red-500"
                aria-label="Prazo em meses"
              >
                {MONTH_OPTIONS.map((option) => (
                  <option key={option} value={option}>
                    {option} meses
                  </option>
                ))}
              </select>
            </label>

            <div className="rounded-xl border border-slate-800 bg-slate-950/50 px-4 py-3 text-right">
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                Aporte mensal estimado
              </p>
              <p className="text-lg font-extrabold text-white tabular-nums">
                {formatUSDT(estimatedMonthlyUSD)}
                <span className="ml-1.5 text-xs font-semibold text-slate-400">
                  ≈ {formatBRL(estimatedMonthlyUSD * fxRate)}/mês
                </span>
              </p>
              <p className="text-[11px] text-slate-500">
                {validSelections.length}{' '}
                {validSelections.length === 1 ? 'meta' : 'metas'} · preços de hoje, tudo editável
                depois
              </p>
            </div>
          </div>

          {overLimit && (
            <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3">
              <p className="text-xs leading-relaxed text-amber-200">
                O plano {plan.nome} permite até {limite} metas e você selecionou{' '}
                {validSelections.length}
                {!isFirstRun && existingGoalsCount > 0
                  ? ` (somando às ${existingGoalsCount} que já tem)`
                  : ''}
                . Desmarque algumas ou conheça os planos com metas ilimitadas.
              </p>
              <button
                type="button"
                onClick={onOpenPlans}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-amber-500/50 bg-amber-500/15 px-3 py-1.5 text-xs font-bold text-amber-200 hover:bg-amber-500/25"
              >
                <Crown className="h-3.5 w-3.5" aria-hidden="true" />
                Ver planos
              </button>
            </div>
          )}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3">
            <button
              type="button"
              onClick={onSkip}
              className="rounded-xl px-4 py-2.5 text-sm font-bold text-slate-400 transition-colors hover:bg-slate-800 hover:text-white"
            >
              {isFirstRun ? 'Pular por enquanto' : 'Agora não'}
            </button>
            <button
              type="button"
              disabled={validSelections.length === 0 || overLimit}
              onClick={() => onComplete(validSelections)}
              className="spfc-gradient-btn inline-flex items-center gap-2 rounded-xl border border-white/10 px-6 py-3 text-sm font-extrabold text-white shadow-md shadow-red-950/50 transition-all disabled:cursor-not-allowed disabled:opacity-40"
            >
              <Rocket className="h-4 w-4" aria-hidden="true" />
              Começar com {validSelections.length}{' '}
              {validSelections.length === 1 ? 'meta' : 'metas'}
            </button>
          </div>

          <p className="mt-4 text-center text-[11px] leading-relaxed text-slate-500">
            Ferramenta de organização e simulação — não é recomendação de investimento.
            Você pode rever esta tela depois em Dados → Boas-vindas.
          </p>
        </div>
      </div>
    </div>
  );
}

