/**
 * Alertas de preço e de meta (Premium).
 *
 * Funcionam de verdade no aparelho: os alertas ficam salvos localmente e o
 * app compara cada preço ao vivo (Binance) com o gatilho. Ao cruzar, dispara
 * notificação do navegador (se a pessoa permitiu) + aviso dentro do app e
 * registra no histórico. Cada alerta dispara uma vez e pode ser reativado.
 *
 * Limite honesto: sem servidor de push, o alerta só dispara com o app aberto
 * ou em segundo plano no aparelho. Push com o app fechado exigiria servidor
 * (ex.: Firebase Cloud Messaging) — etapa futura, ver PLANO-ASSINANTES.md.
 */

export type PriceAlertKind = 'above' | 'below' | 'goal';

export interface PriceAlert {
  id: string;
  symbol: string;
  name: string;
  kind: PriceAlertKind;
  /** Preço gatilho em USDT (kinds 'above'/'below'). */
  targetPriceUSD: number;
  /** Meta de quantidade acumulada (kind 'goal'). */
  goalId: string | null;
  targetQty: number;
  note: string;
  active: boolean;
  createdAtISO: string;
  triggeredAtISO: string | null;
  /** Preço/quantidade observados no disparo. */
  triggeredValue: number | null;
  /** Último preço visto antes do cruzamento (para detectar a travessia). */
  lastObservedPriceUSD: number | null;
}

export interface TriggeredAlertRecord {
  id: string;
  alertId: string;
  symbol: string;
  name: string;
  kind: PriceAlertKind;
  targetPriceUSD: number;
  targetQty: number;
  observedValue: number;
  triggeredAtISO: string;
  message: string;
}

export const PRICE_ALERTS_STORAGE_KEY = 'rg-price-alerts-v1';
export const PRICE_ALERTS_HISTORY_KEY = 'rg-price-alerts-history-v1';

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    const parsed = JSON.parse(raw) as T;
    return parsed ?? fallback;
  } catch {
    return fallback;
  }
}

export function loadPriceAlerts(): PriceAlert[] {
  try {
    const list = safeParse<PriceAlert[]>(window.localStorage.getItem(PRICE_ALERTS_STORAGE_KEY), []);
    return Array.isArray(list) ? list.filter((a) => a && a.id && a.symbol) : [];
  } catch {
    return [];
  }
}

export function savePriceAlerts(alerts: PriceAlert[]): void {
  try {
    window.localStorage.setItem(PRICE_ALERTS_STORAGE_KEY, JSON.stringify(alerts));
  } catch {
    // localStorage indisponível: alertas valem só nesta sessão.
  }
}

export function loadTriggeredHistory(): TriggeredAlertRecord[] {
  try {
    const list = safeParse<TriggeredAlertRecord[]>(
      window.localStorage.getItem(PRICE_ALERTS_HISTORY_KEY),
      []
    );
    return Array.isArray(list) ? list : [];
  } catch {
    return [];
  }
}

export function saveTriggeredHistory(history: TriggeredAlertRecord[]): void {
  try {
    window.localStorage.setItem(
      PRICE_ALERTS_HISTORY_KEY,
      JSON.stringify(history.slice(0, 100))
    );
  } catch {
    // idem
  }
}

export function newAlertId(): string {
  return `alerta_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * Decide se um alerta deve disparar agora.
 * - 'above': preço cruzou de baixo para cima do gatilho (ou já nasceu acima,
 *   sem preço anterior conhecido — assim a pessoa consegue testar na hora).
 * - 'below': idem, de cima para baixo.
 * - 'goal': quantidade acumulada atingiu a meta definida.
 */
export function shouldTriggerAlert(
  alert: PriceAlert,
  currentPriceUSD: number | undefined,
  accumulatedQty: number | undefined
): { trigger: boolean; observedValue: number | null } {
  if (!alert.active || alert.triggeredAtISO) return { trigger: false, observedValue: null };

  if (alert.kind === 'goal') {
    if (accumulatedQty === undefined || !(alert.targetQty > 0)) {
      return { trigger: false, observedValue: null };
    }
    return { trigger: accumulatedQty >= alert.targetQty, observedValue: accumulatedQty };
  }

  if (!currentPriceUSD || !(currentPriceUSD > 0) || !(alert.targetPriceUSD > 0)) {
    return { trigger: false, observedValue: null };
  }
  const prev = alert.lastObservedPriceUSD;
  if (alert.kind === 'above') {
    const crossed = prev === null ? currentPriceUSD >= alert.targetPriceUSD
      : prev < alert.targetPriceUSD && currentPriceUSD >= alert.targetPriceUSD;
    return { trigger: crossed, observedValue: currentPriceUSD };
  }
  const crossed = prev === null ? currentPriceUSD <= alert.targetPriceUSD
    : prev > alert.targetPriceUSD && currentPriceUSD <= alert.targetPriceUSD;
  return { trigger: crossed, observedValue: currentPriceUSD };
}

export function describeAlert(alert: PriceAlert): string {
  if (alert.kind === 'goal') {
    return `${alert.symbol} atingir ${alert.targetQty} acumulados`;
  }
  const dir = alert.kind === 'above' ? 'subir para' : 'cair para';
  return `${alert.symbol} ${dir} US$ ${alert.targetPriceUSD}`;
}

/** Pede permissão de notificação do navegador. Retorna o estado final. */
export async function requestNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission !== 'default') return Notification.permission;
  try {
    return await Notification.requestPermission();
  } catch {
    return Notification.permission;
  }
}

export function currentNotificationPermission(): NotificationPermission | 'unsupported' {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  return Notification.permission;
}

/** Dispara a notificação do sistema, se permitido. Nunca lança erro. */
export function fireBrowserNotification(title: string, body: string): boolean {
  try {
    if (!('Notification' in window) || Notification.permission !== 'granted') return false;
    const notification = new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `rg-alerta-${title}`
    });
    notification.onclick = () => {
      window.focus();
      notification.close();
    };
    return true;
  } catch {
    return false;
  }
}

