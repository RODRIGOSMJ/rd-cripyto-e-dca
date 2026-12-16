import React, { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  BellRing,
  CheckCircle2,
  Info,
  Pause,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  X
} from 'lucide-react';
import { AppState } from '../types';
import { SUPPORTED_CRYPTOS } from '../constants';
import { formatCryptoQty, formatUSDT } from '../utils/calculations';
import {
  PriceAlert,
  PriceAlertKind,
  TriggeredAlertRecord,
  currentNotificationPermission,
  describeAlert,
  newAlertId,
  requestNotificationPermission
} from '../utils/priceAlerts';
import { CryptoLogo } from './CryptoLogo';

interface PriceAlertsModalProps {
  isOpen: boolean;
  state: AppState;
  alerts: PriceAlert[];
  history: TriggeredAlertRecord[];
  onClose: () => void;
  onChangeAlerts: (alerts: PriceAlert[]) => void;
  onClearHistory: () => void;
  onNotify: (msg: string, type?: 'success' | 'error' | 'info') => void;
}

function accumulatedQty(state: AppState, goalId: string | null, symbol: string): number {
  const goal =
    state.goals.find((g) => g.id === goalId) ||
    state.goals.find((g) => g.symbol.toUpperCase() === symbol.toUpperCase());
  if (!goal) return 0;
  const bought = goal.monthlyRecords.reduce((sum, r) => sum + (Number(r.boughtQty) || 0), 0);
  return goal.initialBalance + bought;
}

export const PriceAlertsModal: React.FC<PriceAlertsModalProps> = ({
  isOpen,
  state,
  alerts,
  history,
  onClose,
  onChangeAlerts,
  onClearHistory,
  onNotify
}) => {
  const symbols = useMemo(() => {
    const map = new Map<string, { symbol: string; name: string }>();
    for (const g of state.goals) map.set(g.symbol.toUpperCase(), { symbol: g.symbol, name: g.name });
    for (const c of SUPPORTED_CRYPTOS) {
      if (!map.has(c.symbol)) map.set(c.symbol, { symbol: c.symbol, name: c.name });
    }
    return Array.from(map.values());
  }, [state.goals]);

  const [symbol, setSymbol] = useState('SOL');
  const [kind, setKind] = useState<PriceAlertKind>('above');
  const [targetPrice, setTargetPrice] = useState('');
  const [targetQty, setTargetQty] = useState('');
  const [note, setNote] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [permission, setPermission] = useState(currentNotificationPermission());

  const currentPrice = state.pricesUSD[symbol] || 0;
  const selectedGoal = state.goals.find((g) => g.symbol.toUpperCase() === symbol.toUpperCase());
  const currentQty = accumulatedQty(state, selectedGoal?.id ?? null, symbol);

  useEffect(() => {
    if (isOpen) setPermission(currentNotificationPermission());
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen || editingId) return;
    if (currentPrice > 0) setTargetPrice(String(Number(currentPrice.toPrecision(6))));
    if (selectedGoal) setTargetQty(String(selectedGoal.targetAmount));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [symbol, isOpen]);

  if (!isOpen) return null;

  const resetForm = () => {
    setEditingId(null);
    setNote('');
    if (currentPrice > 0) setTargetPrice(String(Number(currentPrice.toPrecision(6))));
    if (selectedGoal) setTargetQty(String(selectedGoal.targetAmount));
  };

  const handleAskPermission = async () => {
    const result = await requestNotificationPermission();
    setPermission(result);
    if (result === 'granted') {
      onNotify('Notificações ativadas! Você será avisado quando um alerta disparar.', 'success');
    } else if (result === 'denied') {
      onNotify('Notificações bloqueadas no navegador. Os alertas ainda aparecem dentro do app.', 'error');
    } else if (result === 'unsupported') {
      onNotify('Este navegador não suporta notificações. Os alertas aparecem dentro do app.', 'info');
    }
  };

  const handleSave = () => {
    const name = symbols.find((s) => s.symbol === symbol)?.name || symbol;
    const price = Number(String(targetPrice).replace(',', '.'));
    const qty = Number(String(targetQty).replace(',', '.'));

    if (kind !== 'goal' && !(price > 0)) {
      onNotify('Informe um preço gatilho válido em USDT.', 'error');
      return;
    }
    if (kind === 'goal' && !(qty > 0)) {
      onNotify('Informe a quantidade da meta para o alerta.', 'error');
      return;
    }
    if (kind === 'goal' && !selectedGoal) {
      onNotify(`Crie primeiro uma meta de ${symbol} para usar alerta de meta.`, 'error');
      return;
    }

    const base: PriceAlert = {
      id: editingId || newAlertId(),
      symbol,
      name,
      kind,
      targetPriceUSD: kind === 'goal' ? 0 : price,
      goalId: kind === 'goal' ? selectedGoal!.id : null,
      targetQty: kind === 'goal' ? qty : 0,
      note: note.trim(),
      active: true,
      createdAtISO: editingId
        ? alerts.find((a) => a.id === editingId)?.createdAtISO || new Date().toISOString()
        : new Date().toISOString(),
      triggeredAtISO: null,
      triggeredValue: null,
      // Sem preço anterior: se o gatilho já estiver cruzado, dispara no próximo
      // preço ao vivo — assim dá para testar o alerta na hora.
      lastObservedPriceUSD: null
    };

    const next = editingId
      ? alerts.map((a) => (a.id === editingId ? base : a))
      : [base, ...alerts];
    onChangeAlerts(next);

    const alreadyCrossed =
      (kind === 'above' && currentPrice >= price) ||
      (kind === 'below' && currentPrice > 0 && currentPrice <= price) ||
      (kind === 'goal' && currentQty >= qty);
    onNotify(
      alreadyCrossed
        ? `Alerta criado: ${describeAlert(base)}. O gatilho já foi atingido, ele dispara já já.`
        : `Alerta criado: ${describeAlert(base)}. Avisaremos quando cruzar.`,
      'success'
    );
    if (permission === 'default') void handleAskPermission();
    resetForm();
  };

  const handleEdit = (alert: PriceAlert) => {
    setEditingId(alert.id);
    setSymbol(alert.symbol);
    setKind(alert.kind);
    setTargetPrice(alert.targetPriceUSD ? String(alert.targetPriceUSD) : '');
    setTargetQty(alert.targetQty ? String(alert.targetQty) : '');
    setNote(alert.note || '');
  };

  const handleToggleActive = (alert: PriceAlert) => {
    onChangeAlerts(
      alerts.map((a) =>
        a.id === alert.id
          ? { ...a, active: !a.active, lastObservedPriceUSD: null }
          : a
      )
    );
  };

  const handleReactivate = (alert: PriceAlert) => {
    onChangeAlerts(
      alerts.map((a) =>
        a.id === alert.id
          ? {
              ...a,
              active: true,
              triggeredAtISO: null,
              triggeredValue: null,
              lastObservedPriceUSD: state.pricesUSD[a.symbol] || null
            }
          : a
      )
    );
    onNotify(`Alerta reativado: ${describeAlert(alert)}.`, 'success');
  };

  const handleDelete = (alert: PriceAlert) => {
    onChangeAlerts(alerts.filter((a) => a.id !== alert.id));
    if (editingId === alert.id) resetForm();
  };

  const quickPct = (pct: number) => {
    if (currentPrice > 0) {
      setTargetPrice(String(Number((currentPrice * (1 + pct / 100)).toPrecision(6))));
      setKind(pct >= 0 ? 'above' : 'below');
    }
  };

  const inputClass =
    'w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2 text-sm text-white outline-none focus:border-red-500';
  const labelClass = 'block text-[11px] font-bold uppercase tracking-wider text-slate-400 mb-1';

  return (
    <div
      className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="price-alerts-title"
    >
      <div className="bg-[var(--rg-surface)] border border-red-950/80 rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        <div className="h-[3px] w-full spfc-tricolor-stripe shrink-0" aria-hidden="true" />
        <div className="px-5 py-3.5 border-b border-red-950/60 flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-2.5">
            <span className="w-9 h-9 rounded-xl spfc-gradient-btn flex items-center justify-center text-white shrink-0">
              <BellRing className="w-4 h-4" />
            </span>
            <div>
              <h2 id="price-alerts-title" className="text-sm sm:text-base font-extrabold text-white">
                Alertas de Preço e de Meta
              </h2>
              <p className="text-[11px] text-slate-400">
                Premium · Monitora os preços ao vivo e avisa quando o gatilho cruzar
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Fechar alertas"
            className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800/80"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          <div className="flex items-start gap-2 rounded-xl border border-sky-500/30 bg-sky-950/30 p-3 text-xs leading-relaxed text-sky-100">
            <Info className="w-4 h-4 shrink-0 mt-0.5 text-sky-300" />
            <p>
              Os alertas disparam com o app <strong>aberto ou em segundo plano</strong> neste
              aparelho, com notificação do navegador (se você permitir) e aviso na tela. Com o app
              totalmente fechado, o aviso chega na próxima vez que você abrir — notificação com o
              app fechado exige servidor de push e é uma etapa futura.
            </p>
          </div>

          {permission !== 'granted' && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3">
              <p className="text-xs text-amber-100">
                {permission === 'denied'
                  ? 'Notificações bloqueadas neste navegador: libere nas configurações do site para receber o aviso fora do app.'
                  : 'Ative as notificações para ser avisado mesmo com o app em segundo plano.'}
              </p>
              {permission !== 'denied' && permission !== 'unsupported' && (
                <button
                  type="button"
                  onClick={() => void handleAskPermission()}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-extrabold text-black hover:bg-amber-400"
                >
                  <Bell className="w-3.5 h-3.5" /> Ativar notificações
                </button>
              )}
            </div>
          )}
          {permission === 'granted' && (
            <p className="flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
              <CheckCircle2 className="w-4 h-4" /> Notificações do navegador ativadas.
            </p>
          )}

          {/* Formulário */}
          <section className="rounded-xl border border-slate-800 bg-slate-950/80 p-4 space-y-3">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
              {editingId ? 'Editar alerta' : 'Novo alerta'}
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className={labelClass} htmlFor="alert-symbol">Moeda</label>
                <select
                  id="alert-symbol"
                  className={inputClass}
                  value={symbol}
                  onChange={(e) => setSymbol(e.target.value)}
                >
                  {symbols.map((s) => (
                    <option key={s.symbol} value={s.symbol}>
                      {s.name} ({s.symbol})
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] font-mono text-slate-400">
                  Agora: {currentPrice > 0 ? formatUSDT(currentPrice) : '—'}
                  {selectedGoal && (
                    <> · Acumulado: {formatCryptoQty(currentQty, symbol)}</>
                  )}
                </p>
              </div>
              <div>
                <label className={labelClass} htmlFor="alert-kind">Condição</label>
                <select
                  id="alert-kind"
                  className={inputClass}
                  value={kind}
                  onChange={(e) => setKind(e.target.value as PriceAlertKind)}
                >
                  <option value="above">Preço subir para (acima de)</option>
                  <option value="below">Preço cair para (abaixo de)</option>
                  <option value="goal">Meta acumulada atingida</option>
                </select>
              </div>
              {kind === 'goal' ? (
                <div>
                  <label className={labelClass} htmlFor="alert-qty">Quantidade da meta ({symbol})</label>
                  <input
                    id="alert-qty"
                    className={inputClass}
                    inputMode="decimal"
                    value={targetQty}
                    onChange={(e) => setTargetQty(e.target.value)}
                    placeholder={selectedGoal ? String(selectedGoal.targetAmount) : 'Ex.: 10'}
                  />
                </div>
              ) : (
                <div>
                  <label className={labelClass} htmlFor="alert-price">Preço gatilho (USDT)</label>
                  <input
                    id="alert-price"
                    className={inputClass}
                    inputMode="decimal"
                    value={targetPrice}
                    onChange={(e) => setTargetPrice(e.target.value)}
                    placeholder="Ex.: 60"
                  />
                  <div className="mt-1.5 flex gap-1.5">
                    {[-10, -5, 5, 10].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => quickPct(pct)}
                        className="rounded-md border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-bold text-slate-300 hover:text-white"
                      >
                        {pct > 0 ? `+${pct}%` : `${pct}%`}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
            <div>
              <label className={labelClass} htmlFor="alert-note">Observação (opcional)</label>
              <input
                id="alert-note"
                className={inputClass}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder="Ex.: hora de comprar o aporte do mês"
              />
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleSave}
                className="inline-flex items-center gap-1.5 rounded-xl spfc-gradient-btn px-4 py-2 text-xs font-extrabold text-white"
              >
                <Plus className="w-4 h-4" />
                {editingId ? 'Salvar alterações' : 'Criar alerta'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  className="rounded-xl border border-slate-700 bg-slate-900 px-4 py-2 text-xs font-bold text-slate-200"
                >
                  Cancelar edição
                </button>
              )}
            </div>
          </section>

          {/* Lista */}
          <section className="space-y-2.5">
            <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
              Meus alertas ({alerts.length})
            </h3>
            {alerts.length === 0 && (
              <p className="rounded-xl border border-dashed border-slate-700 p-4 text-center text-xs text-slate-400">
                Nenhum alerta ainda. Crie o primeiro acima — por exemplo, avisar quando a SOL cair
                10% para você aproveitar o aporte do mês.
              </p>
            )}
            {alerts.map((alert) => {
              const price = state.pricesUSD[alert.symbol] || 0;
              const qty = accumulatedQty(state, alert.goalId, alert.symbol);
              const distancePct =
                alert.kind !== 'goal' && price > 0 && alert.targetPriceUSD > 0
                  ? ((alert.targetPriceUSD - price) / price) * 100
                  : null;
              const status = alert.triggeredAtISO
                ? 'Disparado'
                : alert.active
                  ? 'Monitorando'
                  : 'Pausado';
              return (
                <div
                  key={alert.id}
                  className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-800 bg-slate-950/80 p-3.5"
                >
                  <CryptoLogo symbol={alert.symbol} size={28} />
                  <div className="min-w-[180px] flex-1">
                    <p className="text-sm font-extrabold text-white">
                      {alert.kind === 'goal'
                        ? `${alert.symbol} atingir ${formatCryptoQty(alert.targetQty, alert.symbol)}`
                        : `${alert.symbol} ${alert.kind === 'above' ? '≥' : '≤'} ${formatUSDT(alert.targetPriceUSD)}`}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {alert.kind === 'goal'
                        ? `Acumulado agora: ${formatCryptoQty(qty, alert.symbol)}`
                        : `Agora: ${price > 0 ? formatUSDT(price) : '—'}${
                            distancePct !== null
                              ? ` · falta ${distancePct >= 0 ? '+' : ''}${distancePct.toFixed(2)}%`
                              : ''
                          }`}
                      {alert.note ? ` · ${alert.note}` : ''}
                    </p>
                    {alert.triggeredAtISO && (
                      <p className="text-[11px] font-semibold text-emerald-300">
                        Disparou em {new Date(alert.triggeredAtISO).toLocaleString('pt-BR')}
                        {alert.triggeredValue !== null &&
                          (alert.kind === 'goal'
                            ? ` com ${formatCryptoQty(alert.triggeredValue, alert.symbol)}`
                            : ` a ${formatUSDT(alert.triggeredValue)}`)}
                      </p>
                    )}
                  </div>
                  <span
                    className={`rounded-full px-2.5 py-1 text-[10px] font-extrabold uppercase tracking-wide ${
                      status === 'Disparado'
                        ? 'bg-emerald-500/15 text-emerald-300 border border-emerald-500/40'
                        : status === 'Monitorando'
                          ? 'bg-sky-500/15 text-sky-300 border border-sky-500/40'
                          : 'bg-slate-800 text-slate-400 border border-slate-700'
                    }`}
                  >
                    {status}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {alert.triggeredAtISO ? (
                      <button
                        type="button"
                        title="Reativar alerta"
                        onClick={() => handleReactivate(alert)}
                        className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 p-2 text-emerald-300 hover:bg-emerald-500/20"
                      >
                        <RotateCcw className="w-4 h-4" />
                      </button>
                    ) : (
                      <button
                        type="button"
                        title={alert.active ? 'Pausar alerta' : 'Retomar alerta'}
                        onClick={() => handleToggleActive(alert)}
                        className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-200 hover:bg-slate-800"
                      >
                        {alert.active ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
                      </button>
                    )}
                    <button
                      type="button"
                      title="Editar alerta"
                      onClick={() => handleEdit(alert)}
                      className="rounded-lg border border-slate-700 bg-slate-900 p-2 text-slate-200 hover:bg-slate-800"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      title="Excluir alerta"
                      onClick={() => handleDelete(alert)}
                      className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-2 text-rose-300 hover:bg-rose-500/20"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              );
            })}
          </section>

          {/* Histórico */}
          {history.length > 0 && (
            <section className="space-y-2.5">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-extrabold uppercase tracking-wider text-slate-200">
                  Alertas disparados
                </h3>
                <button
                  type="button"
                  onClick={onClearHistory}
                  className="text-[11px] font-bold text-slate-400 hover:text-white underline-offset-4 hover:underline"
                >
                  Limpar histórico
                </button>
              </div>
              <ul className="space-y-1.5">
                {history.slice(0, 20).map((record) => (
                  <li
                    key={record.id}
                    className="flex items-start gap-2 rounded-lg border border-slate-800 bg-slate-950/60 px-3 py-2 text-xs text-slate-300"
                  >
                    <BellRing className="w-3.5 h-3.5 mt-0.5 shrink-0 text-emerald-300" />
                    <span>
                      <strong className="text-white">{record.message}</strong>{' '}
                      <span className="text-slate-500">
                        · {new Date(record.triggeredAtISO).toLocaleString('pt-BR')}
                      </span>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      </div>
    </div>
  );
};

