/**
 * Estrutura de planos / assinantes do RG Crypto DCA.
 *
 * As TRAVAS estão LIGADAS (PAYWALL_ENABLED = true, desde 2026-12-16):
 * o plano Grátis tem limite de metas e as funções premium ficam bloqueadas,
 * abrindo o modal de planos ao tentar usar.
 *
 * Ainda NÃO há pagamento conectado: o plano atual vem de um campo local
 * simulado (localStorage 'rg-plan', padrão 'free'), com seletor de teste
 * dentro do modal de planos para o Rodrigo experimentar os três planos.
 * Quando o pagamento entrar (Pix/Asaas/Stripe — ver PLANO-ASSINANTES.md),
 * o plano passa a vir do Firebase (campo `plan` no documento do usuário,
 * gravado pelo webhook) e o seletor de teste é removido.
 */

export type PlanId = 'free' | 'basico' | 'premium';

export type PremiumFeature =
  | 'metas-ilimitadas'
  | 'relatorio-pdf'
  | 'relatorio-ia'
  | 'sincronizacao-nuvem'
  | 'alertas-preco';

export interface PlanDefinition {
  id: PlanId;
  nome: string;
  precoMensalBRL: number;
  descricao: string;
  destaque?: boolean;
  recursos: string[];
  /** Funções premium incluídas neste plano (usado quando o paywall ligar). */
  features: PremiumFeature[];
  /** Limite de metas simultâneas (null = ilimitado). */
  limiteMetas: number | null;
}

export const PAYWALL_ENABLED = true;

export const PLANS: PlanDefinition[] = [
  {
    id: 'free',
    nome: 'Grátis',
    precoMensalBRL: 0,
    descricao: 'Para começar a organizar seu DCA.',
    recursos: [
      'Até 3 metas de cripto',
      'Planejador DCA mês a mês',
      'Preços ao vivo (Binance)',
      'Conversor USDT ↔ BRL',
      'Termômetro de medo e ganância',
      'Simulador de ciclo e aposentadoria',
      'Exportação CSV e backup JSON',
      'Dados salvos no seu aparelho'
    ],
    features: [],
    limiteMetas: 3
  },
  {
    id: 'basico',
    nome: 'Básico',
    precoMensalBRL: 29,
    descricao: 'Para quem acumula todo mês e quer tudo sincronizado.',
    destaque: true,
    recursos: [
      'Tudo do plano Grátis',
      'Metas ilimitadas',
      'Sincronização na nuvem (login Google)',
      'Suporte por e-mail'
    ],
    features: ['metas-ilimitadas', 'sincronizacao-nuvem'],
    limiteMetas: null
  },
  {
    id: 'premium',
    nome: 'Premium',
    precoMensalBRL: 49,
    descricao: 'Relatórios e alertas para acompanhar sem esforço.',
    recursos: [
      'Tudo do plano Básico',
      'Relatório completo em PDF',
      'Relatório de análise com IA',
      'Alertas de preço e de meta do mês',
      'Prioridade nas novidades'
    ],
    features: [
      'metas-ilimitadas',
      'sincronizacao-nuvem',
      'relatorio-pdf',
      'relatorio-ia',
      'alertas-preco'
    ],
    limiteMetas: null
  }
];

/**
 * Diz se uma função premium está liberada para o plano informado.
 * Com o paywall ligado, só libera se o plano inclui a função.
 */
export function isFeatureUnlocked(feature: PremiumFeature, plan: PlanId = 'free'): boolean {
  if (!PAYWALL_ENABLED) return true;
  const definition = PLANS.find((p) => p.id === plan);
  return definition ? definition.features.includes(feature) : false;
}

export function formatPrecoBRL(value: number): string {
  return value.toLocaleString('pt-BR', {
    style: 'currency',
    currency: 'BRL',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0
  });
}

/** Nome amigável de cada função travada (para mensagens e modal de planos). */
export const FEATURE_LABELS: Record<PremiumFeature, string> = {
  'metas-ilimitadas': 'Metas ilimitadas',
  'relatorio-pdf': 'Relatório completo em PDF',
  'relatorio-ia': 'Relatório de análise com IA',
  'sincronizacao-nuvem': 'Sincronização na nuvem',
  'alertas-preco': 'Alertas de preço e de meta do mês'
};

/** Plano mais barato que inclui a função (para dizer "disponível no plano X"). */
export function requiredPlanForFeature(feature: PremiumFeature): PlanDefinition {
  return PLANS.find((p) => p.features.includes(feature)) ?? PLANS[PLANS.length - 1];
}

export function getPlanDefinition(plan: PlanId): PlanDefinition {
  return PLANS.find((p) => p.id === plan) ?? PLANS[0];
}

/** Pode criar mais uma meta? (Grátis: até o limite; pagos: ilimitado.) */
export function canCreateGoal(plan: PlanId, currentGoalsCount: number): boolean {
  if (!PAYWALL_ENABLED) return true;
  const limite = getPlanDefinition(plan).limiteMetas;
  return limite === null || currentGoalsCount < limite;
}

/**
 * Plano atual SIMULADO (sem pagamento ainda): localStorage 'rg-plan'.
 * Padrão 'free'. O seletor de teste no modal de planos grava aqui.
 * No futuro, trocar pela leitura do campo `plan` do Firestore.
 */
export const PLAN_STORAGE_KEY = 'rg-plan';

export function loadCurrentPlan(): PlanId {
  try {
    const saved = window.localStorage.getItem(PLAN_STORAGE_KEY);
    return saved === 'basico' || saved === 'premium' ? saved : 'free';
  } catch {
    return 'free';
  }
}

export function saveCurrentPlan(plan: PlanId): void {
  try {
    window.localStorage.setItem(PLAN_STORAGE_KEY, plan);
  } catch {
    // localStorage indisponível: o plano simulado vale só nesta sessão.
  }
}

