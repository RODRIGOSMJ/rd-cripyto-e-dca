import React, { useEffect } from 'react';
import { Check, Crown, FlaskConical, Lock, Sparkles, X } from 'lucide-react';
import { PLANS, PlanId, formatPrecoBRL, getPlanDefinition } from '../config/plans';

interface PlansModalProps {
  isOpen: boolean;
  onClose: () => void;
  onNotify?: (message: string) => void;
  /** Plano atual (simulado, sem pagamento ainda). */
  currentPlan: PlanId;
  /** Troca o plano simulado para teste. */
  onSelectTestPlan: (plan: PlanId) => void;
  /** Motivo do bloqueio que abriu o modal (ex.: função premium tentada). */
  lockedReason?: string | null;
}

/**
 * Modal de planos. As travas estão ligadas, mas ainda não há pagamento:
 * os botões de assinar avisam "em breve" e o seletor de teste no rodapé
 * simula cada plano para o Rodrigo experimentar. Ver PLANO-ASSINANTES.md.
 */
export function PlansModal({ isOpen, onClose, onNotify, currentPlan, onSelectTestPlan, lockedReason }: PlansModalProps) {
  useEffect(() => {
    if (!isOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm p-0 sm:p-6"
      role="dialog"
      aria-modal="true"
      aria-label="Planos do RG Crypto"
      onClick={onClose}
    >
      <div
        className="rg-fade-up w-full max-w-4xl max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl border border-red-950/70 bg-[var(--rg-surface)] shadow-2xl shadow-black/60"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="spfc-tricolor-stripe h-1.5 w-full" aria-hidden="true" />
        <div className="p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-xl sm:text-2xl font-extrabold text-white flex items-center gap-2">
                <Crown className="w-6 h-6 text-amber-400" aria-hidden="true" />
                Planos do RG Crypto
              </h2>
              <p className="mt-1 text-sm text-slate-400">
                Escolha o plano ideal para a sua acumulação. Você está no plano{' '}
                <strong className="text-white">{getPlanDefinition(currentPlan).nome}</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Fechar planos"
              className="shrink-0 rounded-xl border border-slate-800 bg-slate-950/60 p-2 text-slate-300 hover:text-white hover:border-red-900/70 transition-colors"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {lockedReason && (
            <div
              role="status"
              className="mt-5 flex items-start gap-2.5 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-200"
            >
              <Lock className="mt-0.5 w-4 h-4 shrink-0" aria-hidden="true" />
              <span>{lockedReason}</span>
            </div>
          )}

          <div className="mt-6 grid gap-4 md:grid-cols-3">
            {PLANS.map((plan) => (
              <section
                key={plan.id}
                aria-label={`Plano ${plan.nome}`}
                className={`relative flex flex-col rounded-2xl border p-5 transition-transform duration-200 hover:-translate-y-0.5 ${
                  plan.destaque
                    ? 'border-red-600/70 bg-gradient-to-b from-[var(--rg-surface-2)] to-[var(--rg-surface)] shadow-lg shadow-red-950/50'
                    : 'border-slate-800/90 bg-[var(--rg-surface)]'
                }`}
              >
                {plan.destaque && (
                  <span className="absolute -top-3 left-1/2 -translate-x-1/2 inline-flex items-center gap-1 rounded-full bg-red-600 px-3 py-1 text-[11px] font-extrabold uppercase tracking-wide text-white shadow">
                    <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                    Mais popular
                  </span>
                )}
                <h3 className="text-base font-extrabold text-white">{plan.nome}</h3>
                <p className="mt-1 min-h-10 text-xs leading-relaxed text-slate-400">{plan.descricao}</p>
                <p className="mt-3 flex items-baseline gap-1">
                  <span className="text-3xl font-extrabold text-white tabular-nums">
                    {formatPrecoBRL(plan.precoMensalBRL)}
                  </span>
                  <span className="text-xs font-semibold text-slate-400">/mês</span>
                </p>
                <ul className="mt-4 flex-1 space-y-2">
                  {plan.recursos.map((recurso) => (
                    <li key={recurso} className="flex items-start gap-2 text-[13px] leading-snug text-slate-200">
                      <Check className="mt-0.5 w-4 h-4 shrink-0 text-emerald-400" aria-hidden="true" />
                      <span>{recurso}</span>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  disabled={plan.id === currentPlan}
                  onClick={() =>
                    onNotify?.(
                      `Assinatura do plano ${plan.nome} em breve: o pagamento ainda não está conectado. Use o modo de teste abaixo para experimentar.`
                    )
                  }
                  className={`mt-5 w-full rounded-xl px-4 py-2.5 text-sm font-extrabold transition-all ${
                    plan.id === currentPlan
                      ? 'cursor-default border border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      : plan.destaque
                        ? 'spfc-gradient-btn text-white shadow-md shadow-red-950/50 hover:brightness-110 active:scale-[0.99]'
                        : 'border border-red-900/60 bg-[var(--rg-surface-2)] text-white hover:border-red-600/70 active:scale-[0.99]'
                  }`}
                >
                  {plan.id === currentPlan ? 'Seu plano atual' : 'Quero assinar (em breve)'}
                </button>
              </section>
            ))}
          </div>

          <div className="mt-6 rounded-2xl border border-dashed border-slate-700 bg-slate-950/50 px-4 py-3.5">
            <p className="flex items-center gap-2 text-xs font-extrabold text-slate-200">
              <FlaskConical className="w-4 h-4 text-amber-400" aria-hidden="true" />
              Modo de teste (sem pagamento)
            </p>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-400">
              Como o pagamento ainda não está conectado, use estes botões para simular cada plano
              neste aparelho e ver o que libera e o que bloqueia. Ninguém é cobrado.
            </p>
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Simular plano para teste">
              {PLANS.map((plan) => (
                <button
                  key={plan.id}
                  type="button"
                  aria-pressed={plan.id === currentPlan}
                  onClick={() => onSelectTestPlan(plan.id)}
                  className={`rounded-xl px-3.5 py-2 text-xs font-extrabold transition-all ${
                    plan.id === currentPlan
                      ? 'spfc-gradient-btn text-white shadow-md shadow-red-950/50'
                      : 'border border-slate-700 bg-slate-900 text-slate-200 hover:border-red-600/70 hover:text-white'
                  }`}
                >
                  Testar {plan.nome}
                </button>
              ))}
            </div>
          </div>

          <p className="mt-5 text-center text-[11px] leading-relaxed text-slate-500">
            Ferramenta de organização e simulação. Não é recomendação de investimento.
            Criptomoedas são voláteis: invista só o que você pode manter no longo prazo.
          </p>
        </div>
      </div>
    </div>
  );
}

