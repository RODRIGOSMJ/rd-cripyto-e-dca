import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ClipboardList, ArrowRightLeft, Crown, History, PieChart, Plus, TrendingUp } from 'lucide-react';
import { onAuthStateChanged, signInWithPopup, signOut, User } from 'firebase/auth';
import { auth, googleProvider } from './firebase';
import {
  AppState,
  ConverterState,
  CryptoGoal,
  CurrencyMode,
  MainTab,
  MonthlyPurchaseEntry,
  ToastMessage
} from './types';
import {
  CUSTOM_PALETTE,
  SUPPORTED_CRYPTOS,
  getDefaultGoals,
  getFutureMonthLabel,
  migrateGoalStartToDecember
} from './constants';
import { SafeStorage, loadState, normalizeLoadedState, saveState } from './utils/storage';
import {
  calculateConverterResults,
  calculateGoalMetrics,
  convertToUSD,
  formatCryptoQty,
  formatUSDT,
  getEffectiveUsdtBrlRate,
  getNormalizedMonthEntries,
  summarizeMonthlyEntries
} from './utils/calculations';
import { subscribeLiveBinanceStream, syncLivePrices } from './utils/priceService';
import {
  FearGreedApiPayload,
  Ticker24hStats,
  computeRealtimeSentimentSummary,
  fetchFearGreedIndex,
  fetchMarket24hStats
} from './utils/fearGreedService';
import { downloadCSVReport, downloadJSONBackup } from './utils/exportUtils';
import {
  CloudGoalsSnapshotResult,
  CloudUserSettingsData,
  subscribeToUserCloudData,
  uploadFullStateToCloud
} from './utils/cloudSync';
import { CloudSyncStatus, Header } from './components/Header';
import { GlobalKPIs } from './components/GlobalKPIs';
import { FearGreedThermometer } from './components/FearGreedThermometer';
import { PortfolioAllocationView } from './components/PortfolioAllocationView';
import { DcaPlannerView } from './components/DcaPlannerView';
import { ConverterView } from './components/ConverterView';
import { ChartsRetirementView } from './components/ChartsRetirementView';
import { GoalFormPayload, GoalModal } from './components/GoalModal';
import { ConfirmModal } from './components/ConfirmModal';
import { ToastContainer } from './components/ToastContainer';
import { OfflineIndicator } from './components/OfflineIndicator';
import { AiReportModal } from './components/AiReportModal';
import { PlansModal } from './components/PlansModal';
import { PriceAlertsModal } from './components/PriceAlertsModal';
import { HistoryView } from './components/HistoryView';
import { WelcomeModal, WelcomeSelection } from './components/WelcomeModal';
import {
  PriceAlert,
  TriggeredAlertRecord,
  fireBrowserNotification,
  loadPriceAlerts,
  loadTriggeredHistory,
  savePriceAlerts,
  saveTriggeredHistory,
  shouldTriggerAlert
} from './utils/priceAlerts';
import {
  FEATURE_LABELS,
  PlanId,
  PremiumFeature,
  canCreateGoal,
  getPlanDefinition,
  isFeatureUnlocked,
  loadCurrentPlan,
  requiredPlanForFeature,
  saveCurrentPlan
} from './config/plans';
import { ThemeId, loadTheme, saveTheme } from './config/themes';

const WELCOME_SEEN_KEY = 'rg-welcome-v1';

/** Preços-alvo de aposentadoria sugeridos ao criar metas pelas boas-vindas (editáveis depois). */
const WELCOME_RETIREMENT_PRICES: Record<string, number> = {
  BTC: 140000,
  ETH: 7000,
  SOL: 260,
  BNB: 1678.86,
  XRP: 3,
  POL: 0.3,
  DOGE: 0.3,
  ALGO: 1
};

/**
 * Usuário novo = metas de exemplo ainda intactas (POL/BNB padrão, sem compras).
 * Quem já tem metas próprias/compras nunca é bloqueado pelas boas-vindas.
 */
function isPristineDefaultGoals(goals: CryptoGoal[]): boolean {
  if (goals.length === 0) return true;
  const defaults = getDefaultGoals();
  return goals.every((goal) => {
    const standard = defaults.find((item) => item.symbol === goal.symbol);
    if (!standard) return false;
    if (goal.initialBalance !== standard.initialBalance) return false;
    if (goal.targetAmount !== standard.targetAmount) return false;
    return goal.monthlyRecords.every(
      (record) =>
        !(Number(record.boughtQty) > 0) &&
        !(Array.isArray(record.entries) && record.entries.some((entry) => Number(entry.qty) > 0))
    );
  });
}

export default function App() {
  const [state, setState] = useState<AppState>(() => loadState());
  const stateRef = useRef<AppState>(state);
  stateRef.current = state;

  const [isSyncing, setIsSyncing] = useState(false);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Estado Firebase Auth & Firestore Sync
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [cloudStatus, setCloudStatus] = useState<CloudSyncStatus>('offline');

  const userRef = useRef<User | null>(null);
  const cloudReadyRef = useRef(false);
  const userDocExistsRef = useRef(false);
  const cloudGoalIdsRef = useRef<Set<string>>(new Set());
  const isWritingCloudRef = useRef(false);
  const dirtyRef = useRef(false);
  const mutationVersionRef = useRef(0);
  const syncTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const wsConnectedRef = useRef(false);

  // Modal Criar/Editar Meta & Relatório IA
  const [goalModalOpen, setGoalModalOpen] = useState(false);
  const [editingGoalId, setEditingGoalId] = useState<string | null>(null);
  const [preselectSymbol, setPreselectSymbol] = useState<string | null>(null);
  const [aiReportOpen, setAiReportOpen] = useState(false);
  const [alertsOpen, setAlertsOpen] = useState(false);
  const [priceAlerts, setPriceAlerts] = useState<PriceAlert[]>(() => loadPriceAlerts());
  const [alertsHistory, setAlertsHistory] = useState<TriggeredAlertRecord[]>(() =>
    loadTriggeredHistory()
  );
  const priceAlertsRef = useRef<PriceAlert[]>(priceAlerts);
  priceAlertsRef.current = priceAlerts;
  const [plansOpen, setPlansOpen] = useState(false);
  const [plansLockedReason, setPlansLockedReason] = useState<string | null>(null);

  // Boas-vindas: só abre sozinha para usuário novo (metas de exemplo intactas)
  // que ainda não viu a tela. Quem já tem metas entra direto.
  const [welcomeOpen, setWelcomeOpen] = useState<boolean>(
    () =>
      SafeStorage.getItem(WELCOME_SEEN_KEY) !== 'seen' && isPristineDefaultGoals(state.goals)
  );
  const [welcomeFirstRun, setWelcomeFirstRun] = useState<boolean>(() =>
    isPristineDefaultGoals(state.goals)
  );

  // Plano atual (simulado, sem pagamento ainda — ver src/config/plans.ts)
  const [currentPlan, setCurrentPlan] = useState<PlanId>(() => loadCurrentPlan());
  const planRef = useRef<PlanId>(currentPlan);
  planRef.current = currentPlan;

  // Cor do aplicativo (menu de cores no cabeçalho, salva no aparelho)
  const [theme, setTheme] = useState<ThemeId>(() => loadTheme());

  // Termômetro de Medo e Ganância em Tempo Real (opção de mostrar/ocultar salva localmente)
  const [fgPayload, setFgPayload] = useState<FearGreedApiPayload | null>(null);
  const [market24hStats, setMarket24hStats] = useState<Record<string, Ticker24hStats>>({});
  const [fgLoading, setFgLoading] = useState(true);
  const [fgError, setFgError] = useState<string | null>(null);
  const [showThermometer, setShowThermometer] = useState<boolean>(() => {
    return SafeStorage.getItem('rg_crypto_show_thermometer_v1') !== 'false';
  });

  // Modal Confirmação
  const [confirmState, setConfirmState] = useState<{
    isOpen: boolean;
    title: string;
    message: string;
    onConfirm: () => void;
  }>({
    isOpen: false,
    title: '',
    message: '',
    onConfirm: () => {}
  });

  const showToast = useCallback(
    (message: string, type: ToastMessage['type'] = 'info', durationMs = 3200) => {
      const id = `${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      setToasts((prev) => [...prev, { id, message, type }]);
      setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, durationMs);
    },
    []
  );

  /** Abre o modal de planos explicando o bloqueio. */
  const openPlans = useCallback((reason: string | null = null) => {
    setPlansLockedReason(reason);
    setPlansOpen(true);
  }, []);

  /**
   * Trava de função premium: se o plano atual não inclui a função,
   * abre o modal de planos com o motivo e retorna false.
   */
  const requireFeature = useCallback(
    (feature: PremiumFeature): boolean => {
      if (isFeatureUnlocked(feature, planRef.current)) return true;
      const required = requiredPlanForFeature(feature);
      openPlans(
        `${FEATURE_LABELS[feature]} faz parte do plano ${required.nome}. ` +
          'A assinatura ainda não está à venda: use o modo de teste abaixo para experimentar.'
      );
      return false;
    },
    [openPlans]
  );

  const handleSelectTestPlan = useCallback(
    (plan: PlanId) => {
      setCurrentPlan(plan);
      planRef.current = plan;
      saveCurrentPlan(plan);
      showToast(
        `Modo de teste: você agora está simulando o plano ${getPlanDefinition(plan).nome}. Ninguém foi cobrado.`,
        'success'
      );
      if (userRef.current && isFeatureUnlocked('sincronizacao-nuvem', plan)) {
        showToast('Recarregue a página para a sincronização na nuvem começar.', 'info');
      }
    },
    [showToast]
  );

  const handleSelectTheme = useCallback(
    (next: ThemeId) => {
      setTheme(next);
      saveTheme(next);
    },
    []
  );

  const markWelcomeSeen = useCallback(() => {
    SafeStorage.setItem(WELCOME_SEEN_KEY, 'seen');
  }, []);

  const handleSkipWelcome = useCallback(() => {
    markWelcomeSeen();
    setWelcomeOpen(false);
  }, [markWelcomeSeen]);

  const handleOpenWelcome = useCallback(() => {
    setWelcomeFirstRun(isPristineDefaultGoals(stateRef.current.goals));
    setWelcomeOpen(true);
  }, []);

  /**
   * Cria as metas escolhidas nas boas-vindas.
   * Primeiro uso: substitui as metas de exemplo intactas.
   * Quem já tem metas: só adiciona moedas novas, sem apagar nada,
   * respeitando o limite do plano.
   */
  const handleCompleteWelcome = useCallback(
    (selections: WelcomeSelection[]) => {
      const prev = stateRef.current;
      const pristine = isPristineDefaultGoals(prev.goals);
      const existingSymbols = pristine ? [] : prev.goals.map((goal) => goal.symbol);
      const fresh = selections.filter(
        (selection) =>
          selection.targetAmount > 0 && !existingSymbols.includes(selection.symbol)
      );
      const baseCount = pristine ? 0 : prev.goals.length;
      const limite = getPlanDefinition(planRef.current).limiteMetas;

      if (limite !== null && baseCount + fresh.length > limite) {
        openPlans(
          `O plano ${getPlanDefinition(planRef.current).nome} permite até ${limite} metas. ` +
            'Metas ilimitadas fazem parte dos planos Básico e Premium.'
        );
        return;
      }
      if (fresh.length === 0) {
        handleSkipWelcome();
        return;
      }

      const fx = getEffectiveUsdtBrlRate(prev);
      const newGoals: CryptoGoal[] = fresh.flatMap((selection) => {
        const meta = SUPPORTED_CRYPTOS.find((crypto) => crypto.symbol === selection.symbol);
        if (!meta) return [];
        return [
          {
            id: `${meta.symbol}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            symbol: meta.symbol,
            name: meta.name,
            binancePair: meta.binancePair,
            fallbackPair: meta.fallbackPair,
            coingeckoId: meta.coingeckoId,
            color: meta.color,
            initialBalance: 0,
            targetAmount: selection.targetAmount,
            monthsCount: selection.monthsCount,
            retirementTargetPriceUSD: WELCOME_RETIREMENT_PRICES[meta.symbol] || 0,
            monthlyRecords: Array.from({ length: selection.monthsCount }, (_, i) => ({
              month: i + 1,
              label: getFutureMonthLabel(i),
              boughtQty: 0,
              pricePaidUSD: 0,
              fxRateBRL: fx
            }))
          }
        ];
      });

      updateAndPersist((current) => {
        const stillPristine = isPristineDefaultGoals(current.goals);
        const goals = stillPristine ? newGoals : [...current.goals, ...newGoals];
        return {
          ...current,
          goals,
          selectedGoalId: newGoals[0]?.id || current.selectedGoalId,
          mainTab: 'DCA',
          converter: {
            ...current.converter,
            targetGoalId: newGoals[0]?.id || current.converter.targetGoalId,
            targetSymbol: newGoals[0]?.symbol || current.converter.targetSymbol
          }
        };
      });

      markWelcomeSeen();
      setWelcomeOpen(false);
      showToast(
        `${newGoals.length} ${newGoals.length === 1 ? 'meta criada' : 'metas criadas'}! ` +
          'Agora é só registrar seus aportes mês a mês no Planejador DCA.',
        'success'
      );
    },
    // updateAndPersist é declarado mais abaixo neste componente; a referência
    // dentro do callback só é resolvida quando ele é chamado.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [handleSkipWelcome, markWelcomeSeen, openPlans, showToast]
  );

  const notifyCloudError = useCallback(
    (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.toLowerCase().includes('quota exceeded')) {
        showToast(
          'Limite diário gratuito do Firebase atingido. Seus dados continuam salvos localmente e a cota renova amanhã.',
          'error'
        );
      } else {
        showToast('Não foi possível sincronizar com o Firebase agora. Dados mantidos localmente.', 'error');
      }
    },
    [showToast]
  );

  const flushCloudSync = useCallback(
    async (manual = false) => {
      if (!isFeatureUnlocked('sincronizacao-nuvem', planRef.current)) {
        if (manual) requireFeature('sincronizacao-nuvem');
        return;
      }
      const activeUser = userRef.current;
      if (!activeUser) {
        if (manual) {
          showToast('Entre com sua conta Google para salvar no Firebase.', 'info');
        }
        return;
      }

      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }

      const versionAtStart = mutationVersionRef.current;
      isWritingCloudRef.current = true;
      setCloudStatus('syncing');

      try {
        const nextIds = await uploadFullStateToCloud(
          activeUser.uid,
          stateRef.current,
          userDocExistsRef.current,
          cloudGoalIdsRef.current
        );
        userDocExistsRef.current = true;
        cloudGoalIdsRef.current = nextIds;

        // Só marca como salvo se não houve nova edição enquanto o upload estava em voo
        if (mutationVersionRef.current === versionAtStart) {
          dirtyRef.current = false;
          setCloudStatus('saved');
          if (manual) {
            showToast('Todos os dados foram salvos no Firebase!', 'success');
          }
        } else {
          // Houve nova alteração durante o upload: agenda novo envio imediatamente
          dirtyRef.current = true;
          syncTimerRef.current = setTimeout(() => {
            void flushCloudSync(false);
          }, 250);
        }
      } catch (err) {
        setCloudStatus('error');
        notifyCloudError(err);
      } finally {
        isWritingCloudRef.current = false;
      }
    },
    [notifyCloudError, requireFeature, showToast]
  );

  const scheduleCloudSync = useCallback(() => {
    if (!isFeatureUnlocked('sincronizacao-nuvem', planRef.current)) return;
    if (!userRef.current || !cloudReadyRef.current) return;
    dirtyRef.current = true;
    setCloudStatus('syncing');

    if (syncTimerRef.current) {
      clearTimeout(syncTimerRef.current);
    }

    syncTimerRef.current = setTimeout(() => {
      void flushCloudSync(false);
    }, 600);
  }, [flushCloudSync]);

  const updateAndPersist = useCallback(
    (updater: (prev: AppState) => AppState) => {
      mutationVersionRef.current += 1;
      setState((prev) => {
        const next = updater(prev);
        saveState(next);
        stateRef.current = next;
        return next;
      });
      scheduleCloudSync();
    },
    [scheduleCloudSync]
  );

  // Listener de Autenticação Firebase + Sincronização em Tempo Real no Firestore
  useEffect(() => {
    let unsubCloud: (() => void) | null = null;
    let sessionCancelled = false;

    const cleanupCloudSession = () => {
      sessionCancelled = true;
      if (unsubCloud) {
        unsubCloud();
        unsubCloud = null;
      }
      if (syncTimerRef.current) {
        clearTimeout(syncTimerRef.current);
        syncTimerRef.current = null;
      }
      cloudReadyRef.current = false;
      userDocExistsRef.current = false;
      cloudGoalIdsRef.current = new Set();
      dirtyRef.current = false;
      isWritingCloudRef.current = false;
    };

    const applyCloudHydration = (
      settings: CloudUserSettingsData,
      goalsResult: CloudGoalsSnapshotResult
    ): boolean => {
      let migratedAny = false;
      const defaultFx = settings.manualUsdtBrlRate > 0 ? settings.manualUsdtBrlRate : 5.85;
      const migratedGoals = goalsResult.goals.map((g) => {
        const res = migrateGoalStartToDecember(g, defaultFx);
        if (res.changed) migratedAny = true;
        return res.goal;
      });

      const prev = stateRef.current;
      const mergedPrices = { ...prev.pricesUSD, ...goalsResult.customPricesUSD };
      const hasSelected = migratedGoals.some((g) => g.id === settings.selectedGoalId);
      const selectedGoalId = hasSelected
        ? settings.selectedGoalId
        : migratedGoals[0]?.id || '';

      const nextConverter: ConverterState = {
        ...settings.converter,
        targetGoalId: migratedGoals.some((g) => g.id === settings.converter.targetGoalId)
          ? settings.converter.targetGoalId
          : selectedGoalId
      };

      const next: AppState = {
        ...prev,
        currency: settings.currency,
        selectedGoalId,
        manualFxOverride: settings.manualFxOverride,
        manualUsdtBrlRate: settings.manualUsdtBrlRate,
        retirementGoalUSD: settings.retirementGoalUSD,
        cycleMultiplier: settings.cycleMultiplier,
        converter: nextConverter,
        goals: migratedGoals,
        pricesUSD: mergedPrices
      };

      saveState(next);
      stateRef.current = next;
      setState(next);

      return migratedAny;
    };

    const unsubAuth = onAuthStateChanged(auth, (nextUser) => {
      cleanupCloudSession();
      sessionCancelled = false;

      userRef.current = nextUser;
      setUser(nextUser);
      setAuthReady(true);

      if (!nextUser) {
        setCloudStatus('offline');
        return;
      }

      if (!isFeatureUnlocked('sincronizacao-nuvem', planRef.current)) {
        // Plano sem sincronização: não lê nem grava na nuvem.
        setCloudStatus('offline');
        return;
      }

      setCloudStatus('loading');

      let settingsLoaded = false;
      let settingsExists = false;
      let latestSettings: CloudUserSettingsData | null = null;
      let goalsLoaded = false;
      let latestGoalsResult: CloudGoalsSnapshotResult | null = null;
      let initializedSession = false;

      const tryCompleteInitialLoad = async () => {
        if (sessionCancelled || initializedSession || !settingsLoaded || !goalsLoaded || !latestGoalsResult) {
          return;
        }
        initializedSession = true;

        if (!settingsExists) {
          // Primeira conexão desta conta Google: migra automaticamente os dados locais para o Firebase
          isWritingCloudRef.current = true;
          setCloudStatus('syncing');
          try {
            const nextIds = await uploadFullStateToCloud(
              nextUser.uid,
              stateRef.current,
              false,
              latestGoalsResult.goalIds
            );
            if (sessionCancelled) return;
            userDocExistsRef.current = true;
            cloudGoalIdsRef.current = nextIds;
            cloudReadyRef.current = true;
            dirtyRef.current = false;
            setCloudStatus('saved');
            showToast('Conectado! Todos os seus dados foram salvos no Firebase.', 'success');
          } catch (err) {
            if (!sessionCancelled) {
              setCloudStatus('error');
              notifyCloudError(err);
            }
          } finally {
            isWritingCloudRef.current = false;
          }
          return;
        }

        // Já existem dados salvos na nuvem: hidrata o app mantendo cotações ao vivo
        userDocExistsRef.current = true;
        cloudGoalIdsRef.current = latestGoalsResult.goalIds;
        cloudReadyRef.current = true;
        let migratedAny = false;
        if (latestSettings) {
          migratedAny = applyCloudHydration(latestSettings, latestGoalsResult);
        }

        if (migratedAny) {
          // Atualiza os meses na nuvem para início em Dezembro (Dez/26 → Dez/27) uma única vez
          isWritingCloudRef.current = true;
          setCloudStatus('syncing');
          try {
            const nextIds = await uploadFullStateToCloud(
              nextUser.uid,
              stateRef.current,
              true,
              latestGoalsResult.goalIds
            );
            if (!sessionCancelled) {
              cloudGoalIdsRef.current = nextIds;
              setCloudStatus('saved');
              showToast('Calendário atualizado para Dez/26 a Dez/27 e salvo no Firebase!', 'success');
            }
          } catch (err) {
            if (!sessionCancelled) {
              setCloudStatus('error');
              notifyCloudError(err);
            }
          } finally {
            isWritingCloudRef.current = false;
          }
          return;
        }

        setCloudStatus('saved');
        showToast('Dados sincronizados com sua conta Firebase!', 'success');
      };

      unsubCloud = subscribeToUserCloudData(nextUser.uid, {
        onSettingsSnapshot: (exists, settings) => {
          if (sessionCancelled) return;
          settingsLoaded = true;
          settingsExists = exists;
          latestSettings = settings;

          if (!initializedSession) {
            void tryCompleteInitialLoad();
            return;
          }

          if (!isWritingCloudRef.current) {
            userDocExistsRef.current = exists;
            if (!dirtyRef.current && exists && settings && latestGoalsResult) {
              applyCloudHydration(settings, latestGoalsResult);
              setCloudStatus('saved');
            }
          }
        },
        onGoalsSnapshot: (result) => {
          if (sessionCancelled) return;
          goalsLoaded = true;
          latestGoalsResult = result;

          if (!initializedSession) {
            void tryCompleteInitialLoad();
            return;
          }

          if (!isWritingCloudRef.current) {
            cloudGoalIdsRef.current = result.goalIds;
            if (!dirtyRef.current && settingsExists && latestSettings) {
              applyCloudHydration(latestSettings, result);
              setCloudStatus('saved');
            }
          }
        },
        onError: (err) => {
          if (sessionCancelled) return;
          setCloudStatus('error');
          notifyCloudError(err);
        }
      });
    });

    return () => {
      cleanupCloudSession();
      unsubAuth();
    };
  }, [notifyCloudError, showToast]);

  const handleSignInGoogle = useCallback(async () => {
    if (!requireFeature('sincronizacao-nuvem')) return;
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (error: unknown) {
      const code =
        typeof error === 'object' && error !== null && 'code' in error
          ? String((error as { code?: unknown }).code)
          : '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        showToast('Login com Google cancelado.', 'info');
      } else if (code === 'auth/popup-blocked') {
        showToast('Pop-up bloqueado pelo navegador. Permita pop-ups para entrar com o Google.', 'error');
      } else {
        showToast('Não foi possível conectar com o Google agora. Tente novamente.', 'error');
      }
    }
  }, [requireFeature, showToast]);

  const handleSignOutGoogle = useCallback(async () => {
    try {
      if (dirtyRef.current && userRef.current && cloudReadyRef.current) {
        await flushCloudSync(false);
      }
      await signOut(auth);
      showToast('Conta Google desconectada. Seus dados continuam salvos localmente.', 'info');
    } catch {
      showToast('Erro ao desconectar da conta Google.', 'error');
    }
  }, [flushCloudSync, showToast]);

  const handleManualCloudSync = useCallback(() => {
    if (!requireFeature('sincronizacao-nuvem')) return;
    void flushCloudSync(true);
  }, [flushCloudSync, requireFeature]);

  const handleOpenAiReport = useCallback(() => {
    if (!requireFeature('relatorio-ia')) return;
    setAiReportOpen(true);
  }, [requireFeature]);

  const handleOpenAlerts = useCallback(() => {
    if (!requireFeature('alertas-preco')) return;
    setAlertsOpen(true);
  }, [requireFeature]);

  const handleChangeAlerts = useCallback((next: PriceAlert[]) => {
    setPriceAlerts(next);
    priceAlertsRef.current = next;
    savePriceAlerts(next);
  }, []);

  // Monitor de alertas (Premium): compara cada preço ao vivo com os gatilhos.
  // Ao cruzar, dispara notificação do navegador + toast + histórico, uma vez.
  useEffect(() => {
    if (!isFeatureUnlocked('alertas-preco', currentPlan)) return;
    const current = priceAlertsRef.current;
    if (!current.some((a) => a.active && !a.triggeredAtISO)) return;

    const accumulatedByGoal = new Map<string, number>();
    const accumulatedBySymbol = new Map<string, number>();
    for (const goal of state.goals) {
      const qty =
        goal.initialBalance +
        goal.monthlyRecords.reduce((sum, r) => sum + (Number(r.boughtQty) || 0), 0);
      accumulatedByGoal.set(goal.id, qty);
      accumulatedBySymbol.set(goal.symbol.toUpperCase(), qty);
    }

    let changed = false;
    const fired: Array<{ alert: PriceAlert; observed: number; message: string }> = [];
    const next = current.map((alert) => {
      if (!alert.active || alert.triggeredAtISO) return alert;
      const price = state.pricesUSD[alert.symbol];
      const qty =
        (alert.goalId ? accumulatedByGoal.get(alert.goalId) : undefined) ??
        accumulatedBySymbol.get(alert.symbol.toUpperCase());
      const { trigger, observedValue } = shouldTriggerAlert(alert, price, qty);
      if (trigger && observedValue !== null) {
        changed = true;
        const message =
          alert.kind === 'goal'
            ? `${alert.symbol} atingiu a meta de ${alert.targetQty} acumulados!`
            : `${alert.symbol} ${alert.kind === 'above' ? 'subiu para' : 'caiu para'} ${formatUSDT(observedValue)} (gatilho: ${formatUSDT(alert.targetPriceUSD)})`;
        fired.push({ alert, observed: observedValue, message });
        return {
          ...alert,
          triggeredAtISO: new Date().toISOString(),
          triggeredValue: observedValue,
          lastObservedPriceUSD: price ?? alert.lastObservedPriceUSD
        };
      }
      if (alert.kind !== 'goal' && price && price !== alert.lastObservedPriceUSD) {
        changed = true;
        return { ...alert, lastObservedPriceUSD: price };
      }
      return alert;
    });

    if (!changed) return;
    setPriceAlerts(next);
    priceAlertsRef.current = next;
    savePriceAlerts(next);

    if (fired.length > 0) {
      const records: TriggeredAlertRecord[] = fired.map(({ alert, observed, message }) => ({
        id: `disparo_${Date.now()}_${alert.id}`,
        alertId: alert.id,
        symbol: alert.symbol,
        name: alert.name,
        kind: alert.kind,
        targetPriceUSD: alert.targetPriceUSD,
        targetQty: alert.targetQty,
        observedValue: observed,
        triggeredAtISO: new Date().toISOString(),
        message: alert.note ? `${message} — ${alert.note}` : message
      }));
      setAlertsHistory((prev) => {
        const merged = [...records, ...prev].slice(0, 100);
        saveTriggeredHistory(merged);
        return merged;
      });
      for (const { alert, message } of fired) {
        fireBrowserNotification(`🔔 Alerta RG Crypto: ${alert.symbol}`, message);
        showToast(`🔔 Alerta disparado: ${message}`, 'success', 9000);
      }
    }
  }, [state.pricesUSD, state.goals, currentPlan, showToast]);

  const handleRefreshPrices = useCallback(
    async (manualTrigger = false) => {
      setIsSyncing(true);
      const current = stateRef.current;
      const result = await syncLivePrices(current.goals, current.pricesUSD, current.usdtBrlRate);

      setState((prev) => {
        const isConnectedNow = result.success || wsConnectedRef.current;
        const nextPrices = result.success ? { ...prev.pricesUSD, ...result.pricesUSD } : prev.pricesUSD;
        const nextFx = result.fxLive || result.success ? result.usdtBrlRate : prev.usdtBrlRate;
        const next: AppState = {
          ...prev,
          pricesUSD: nextPrices,
          usdtBrlRate: nextFx,
          isLiveConnected: isConnectedNow,
          lastPriceUpdate: result.success || result.fxLive ? new Date().toISOString() : prev.lastPriceUpdate,
          priceSource: wsConnectedRef.current
            ? 'Binance Tempo Real (WS)'
            : result.success
              ? result.source
              : result.fxLive
                ? result.source
                : !prev.lastPriceUpdate
                  ? 'Modo Offline / Referência'
                  : prev.priceSource
        };
        if (result.success || result.fxLive) {
          saveState(next);
          stateRef.current = next;
        }
        return next;
      });

      if (manualTrigger) {
        if (result.success) {
          showToast(`Cotações sincronizadas via ${result.source}!`, 'success');
        } else if (result.fxLive) {
          showToast('Cotação do Dólar atualizada! Criptos em modo de referência.', 'info');
        } else {
          showToast('APIs externas bloqueadas neste ambiente. Usando cotações locais.', 'info');
        }
      }

      setTimeout(() => setIsSyncing(false), 350);
    },
    [showToast]
  );

  // Sincronização REST inicial + respaldo a cada 15s (atualiza criptos customizadas e persiste localStorage)
  useEffect(() => {
    void handleRefreshPrices(false);
    const intervalId = setInterval(() => {
      void handleRefreshPrices(false);
    }, 15000);
    return () => clearInterval(intervalId);
  }, [handleRefreshPrices]);

  const handleRefreshSentiment = useCallback(
    async (manualTrigger = false) => {
      setFgLoading(true);
      try {
        const [fgRes, statsRes] = await Promise.allSettled([
          fetchFearGreedIndex(),
          fetchMarket24hStats(stateRef.current.goals)
        ]);

        if (fgRes.status === 'fulfilled') {
          setFgPayload(fgRes.value);
          setFgError(null);
        } else {
          setFgError('Não foi possível consultar o Índice de Medo e Ganância agora.');
          if (manualTrigger) {
            showToast('Não foi possível atualizar o índice Fear & Greed agora.', 'error');
          }
        }

        if (statsRes.status === 'fulfilled' && Object.keys(statsRes.value).length > 0) {
          setMarket24hStats(statsRes.value);
        }
      } finally {
        setFgLoading(false);
      }
    },
    [showToast]
  );

  // Sincronização periódica do Termômetro de Medo e Ganância + estatísticas 24h (a cada 60s)
  const goalSymbolsKey = state.goals
    .map((g) => g.symbol.toUpperCase())
    .sort()
    .join(',');

  useEffect(() => {
    void handleRefreshSentiment(false);
    const sentimentInterval = setInterval(() => {
      void handleRefreshSentiment(false);
    }, 60_000);
    return () => clearInterval(sentimentInterval);
  }, [handleRefreshSentiment, goalSymbolsKey]);

  // Stream WebSocket em tempo real (tick-a-tick) para todas as criptos e Dólar (USDT/BRL)

  useEffect(() => {
    const unsubscribe = subscribeLiveBinanceStream(stateRef.current.goals, {
      onStatusChange: (connected) => {
        wsConnectedRef.current = connected;
        if (connected) {
          setState((prev) => ({
            ...prev,
            isLiveConnected: true,
            priceSource: 'Binance Tempo Real (WS)'
          }));
        }
      },
      onTick: (tick) => {
        wsConnectedRef.current = true;
        setState((prev) => {
          const nextPrices =
            Object.keys(tick.priceUpdates).length > 0
              ? { ...prev.pricesUSD, ...tick.priceUpdates }
              : prev.pricesUSD;
          const nextFx = tick.usdtBrlRate && tick.usdtBrlRate > 0 ? tick.usdtBrlRate : prev.usdtBrlRate;
          const next: AppState = {
            ...prev,
            pricesUSD: nextPrices,
            usdtBrlRate: nextFx,
            isLiveConnected: true,
            lastPriceUpdate: new Date().toISOString(),
            priceSource: 'Binance Tempo Real (WS)'
          };
          stateRef.current = next;
          return next;
        });
      }
    });

    return () => {
      wsConnectedRef.current = false;
      unsubscribe();
    };
  }, [goalSymbolsKey]);

  const handleSetCurrency = (mode: CurrencyMode) => {
    updateAndPersist((prev) => ({ ...prev, currency: mode }));
  };

  const handleSelectMainTab = (tab: MainTab) => {
    updateAndPersist((prev) => ({ ...prev, mainTab: tab }));
  };

  const handleSelectGoal = (goalId: string) => {
    updateAndPersist((prev) => ({ ...prev, selectedGoalId: goalId }));
  };

  const handleTickerClick = (symbol: string) => {
    const found = state.goals.find((g) => g.symbol === symbol);
    if (found) {
      updateAndPersist((prev) => ({
        ...prev,
        mainTab: 'DCA',
        selectedGoalId: found.id
      }));
    } else {
      handleOpenGoalModal(undefined, symbol);
    }
  };

  const handleOpenGoalModal = (goalId?: string, preselect?: string) => {
    // Criar meta nova respeita o limite do plano (editar é sempre liberado).
    if (!goalId && !canCreateGoal(planRef.current, stateRef.current.goals.length)) {
      const limite = getPlanDefinition(planRef.current).limiteMetas;
      openPlans(
        `O plano ${getPlanDefinition(planRef.current).nome} permite até ${limite} metas. ` +
          'Metas ilimitadas fazem parte dos planos Básico e Premium. ' +
          'A assinatura ainda não está à venda: use o modo de teste abaixo para experimentar. ' +
          'Suas metas atuais continuam aqui, nada foi apagado.'
      );
      return;
    }
    setEditingGoalId(goalId || null);
    setPreselectSymbol(preselect || null);
    setGoalModalOpen(true);
  };

  const handleSaveGoal = (payload: GoalFormPayload) => {
    if (!payload.existingId && !canCreateGoal(planRef.current, stateRef.current.goals.length)) {
      const limite = getPlanDefinition(planRef.current).limiteMetas;
      setGoalModalOpen(false);
      openPlans(
        `O plano ${getPlanDefinition(planRef.current).nome} permite até ${limite} metas. ` +
          'Metas ilimitadas fazem parte dos planos Básico e Premium.'
      );
      return;
    }
    let symbol = payload.selectedAsset;
    let name = payload.selectedAsset;
    let binancePair = `${symbol}USDT`;
    let fallbackPair: string | null = null;
    let coingeckoId = symbol.toLowerCase();
    let color = '#10b981';

    if (payload.selectedAsset === 'CUSTOM') {
      const cleanedCustomSymbol = String(payload.customSymbol || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 20);
      if (!cleanedCustomSymbol) {
        showToast('Informe um ticker válido (apenas letras e números, ex: ADA).', 'error');
        return;
      }
      symbol = cleanedCustomSymbol;
      name = payload.customName || symbol;
      binancePair = `${symbol}USDT`;
      coingeckoId = symbol.toLowerCase();
      color = CUSTOM_PALETTE[state.goals.length % CUSTOM_PALETTE.length];
    } else {
      const meta = SUPPORTED_CRYPTOS.find((c) => c.symbol === payload.selectedAsset);
      if (meta) {
        symbol = meta.symbol;
        name = meta.name;
        binancePair = meta.binancePair;
        fallbackPair = meta.fallbackPair;
        coingeckoId = meta.coingeckoId;
        color = meta.color;
      }
    }

    const fx = getEffectiveUsdtBrlRate(state);

    updateAndPersist((prev) => {
      const nextPrices = { ...prev.pricesUSD };
      if (payload.selectedAsset === 'CUSTOM') {
        if (payload.customPriceUSD > 0) {
          nextPrices[symbol] = payload.customPriceUSD;
        } else if (!nextPrices[symbol]) {
          nextPrices[symbol] = 1.0;
        }
      }

      if (payload.existingId) {
        const nextGoals = prev.goals.map((g) => {
          if (g.id !== payload.existingId) return g;
          const updatedRecs = Array.from({ length: payload.monthsCount }, (_, i) => {
            if (g.monthlyRecords[i]) return g.monthlyRecords[i];
            return {
              month: i + 1,
              label: getFutureMonthLabel(i),
              boughtQty: 0,
              pricePaidUSD: 0,
              fxRateBRL: fx
            };
          });
          return {
            ...g,
            symbol,
            name,
            binancePair,
            fallbackPair,
            coingeckoId,
            color,
            initialBalance: payload.initialBalance,
            targetAmount: payload.targetAmount,
            monthsCount: payload.monthsCount,
            retirementTargetPriceUSD: payload.retirementTargetPriceUSD,
            monthlyRecords: updatedRecs
          };
        });

        return {
          ...prev,
          pricesUSD: nextPrices,
          goals: nextGoals,
          selectedGoalId: payload.existingId
        };
      }

      const newId = `${symbol}_${Date.now()}`;
      const newGoal: CryptoGoal = {
        id: newId,
        symbol,
        name,
        binancePair,
        fallbackPair,
        coingeckoId,
        color,
        initialBalance: payload.initialBalance,
        targetAmount: payload.targetAmount,
        monthsCount: payload.monthsCount,
        retirementTargetPriceUSD: payload.retirementTargetPriceUSD,
        monthlyRecords: Array.from({ length: payload.monthsCount }, (_, i) => ({
          month: i + 1,
          label: getFutureMonthLabel(i),
          boughtQty: 0,
          pricePaidUSD: 0,
          fxRateBRL: fx
        }))
      };

      return {
        ...prev,
        pricesUSD: nextPrices,
        goals: [...prev.goals, newGoal],
        selectedGoalId: newId,
        mainTab: 'DCA'
      };
    });

    showToast(
      payload.existingId ? `Meta de ${symbol} atualizada!` : `Meta de ${symbol} adicionada!`,
      'success'
    );
    setGoalModalOpen(false);
    // Sincroniza imediatamente a cotação ao vivo da cripto recém-adicionada/editada
    setTimeout(() => {
      void handleRefreshPrices(false);
    }, 60);
  };

  const handleDeleteGoal = (goalId: string) => {
    const goal = state.goals.find((g) => g.id === goalId);
    if (!goal) return;

    setConfirmState({
      isOpen: true,
      title: `Remover ${goal.name}?`,
      message: `Deseja excluir a meta de ${goal.name} e seu histórico mensal?`,
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        updateAndPersist((prev) => {
          const remaining = prev.goals.filter((g) => g.id !== goalId);
          return {
            ...prev,
            goals: remaining,
            selectedGoalId: remaining[0] ? remaining[0].id : ''
          };
        });
        showToast(`${goal.symbol} removido.`, 'info');
      }
    });
  };

  const handleUpdateRetirementPrice = (goalId: string, valDisplay: number) => {
    const fx = getEffectiveUsdtBrlRate(state);
    const usdVal = Number.isNaN(valDisplay) || valDisplay < 0 ? 0 : convertToUSD(valDisplay, state.currency, fx);

    updateAndPersist((prev) => ({
      ...prev,
      goals: prev.goals.map((g) => (g.id === goalId ? { ...g, retirementTargetPriceUSD: usdVal } : g))
    }));
  };

  const handleUpdateRetirementGoal = (valDisplay: number) => {
    const fx = getEffectiveUsdtBrlRate(state);
    const usdVal = Number.isNaN(valDisplay) || valDisplay < 0 ? 0 : convertToUSD(valDisplay, state.currency, fx);

    updateAndPersist((prev) => ({
      ...prev,
      retirementGoalUSD: usdVal
    }));
  };

  const ensureMonthlyRecords = (goal: CryptoGoal, minLength: number, fallbackFx: number) => {
    const targetLen = Math.max(goal.monthsCount, goal.monthlyRecords.length, minLength);
    return Array.from({ length: targetLen }, (_, idx) => {
      const existing = goal.monthlyRecords[idx];
      if (existing) return existing;
      return {
        month: idx + 1,
        label: getFutureMonthLabel(idx),
        boughtQty: 0,
        pricePaidUSD: 0,
        fxRateBRL: fallbackFx
      };
    });
  };

  const handleUpdateMonthlyRecordNumber = (
    goalId: string,
    monthIndex: number,
    field: 'boughtQty' | 'pricePaid',
    numValue: number
  ) => {
    const cleanVal = !Number.isFinite(numValue) || numValue < 0 ? 0 : numValue;

    updateAndPersist((prev) => {
      const fx = getEffectiveUsdtBrlRate(prev);
      return {
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const baseRecs = ensureMonthlyRecords(g, monthIndex + 1, fx);
          const recs = baseRecs.map((r, idx) => {
            if (idx !== monthIndex) return r;
            if (field === 'boughtQty') {
              const autoPrice =
                cleanVal > 0 && r.pricePaidUSD === 0 ? Number(prev.pricesUSD[g.symbol]) || 0 : r.pricePaidUSD;
              const autoFx = cleanVal > 0 && r.pricePaidUSD === 0 ? fx : r.fxRateBRL;
              const syncedEntries: MonthlyPurchaseEntry[] =
                cleanVal > 0
                  ? [
                      {
                        id: r.entries?.[0]?.id || `lot_${r.month}_${Date.now()}`,
                        qty: Number(cleanVal.toFixed(8)),
                        pricePaidUSD: autoPrice,
                        fxRateBRL: autoFx > 0 ? autoFx : fx,
                        dateISO: r.entries?.[0]?.dateISO || new Date().toISOString()
                      }
                    ]
                  : [];
              return {
                ...r,
                boughtQty: Number(cleanVal.toFixed(8)),
                pricePaidUSD: autoPrice,
                fxRateBRL: autoFx > 0 ? autoFx : fx,
                entries: syncedEntries
              };
            }
            const nextPriceUSD = convertToUSD(cleanVal, prev.currency, fx);
            const syncedEntries: MonthlyPurchaseEntry[] =
              r.boughtQty > 0
                ? [
                    {
                      id: r.entries?.[0]?.id || `lot_${r.month}_${Date.now()}`,
                      qty: r.boughtQty,
                      pricePaidUSD: nextPriceUSD,
                      fxRateBRL: r.fxRateBRL > 0 ? r.fxRateBRL : fx,
                      dateISO: r.entries?.[0]?.dateISO || new Date().toISOString()
                    }
                  ]
                : [];
            return { ...r, pricePaidUSD: nextPriceUSD, entries: syncedEntries };
          });
          return { ...g, monthlyRecords: recs };
        })
      };
    });
  };

  const handleAddPartialPurchase = (
    goalId: string,
    monthIndex: number,
    qty: number,
    priceDisplay: number
  ) => {
    const cleanQty = Number(qty);
    if (!Number.isFinite(cleanQty) || cleanQty <= 0) {
      showToast('Informe uma quantidade válida maior que zero.', 'error');
      return;
    }

    let toastMsg = '';

    updateAndPersist((prev) => {
      const fx = getEffectiveUsdtBrlRate(prev);
      return {
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const baseRecs = ensureMonthlyRecords(g, monthIndex + 1, fx);
          const currentRec = baseRecs[monthIndex];
          const liveUSD = Number(prev.pricesUSD[g.symbol]) || 0;
          const priceUSD =
            Number.isFinite(priceDisplay) && priceDisplay > 0
              ? convertToUSD(priceDisplay, prev.currency, fx)
              : liveUSD;

          const existingEntries = getNormalizedMonthEntries(currentRec, fx);
          const newEntry: MonthlyPurchaseEntry = {
            id: `lot_${monthIndex + 1}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            qty: Number(cleanQty.toFixed(8)),
            pricePaidUSD: Math.max(0, priceUSD),
            fxRateBRL: fx,
            dateISO: new Date().toISOString()
          };
          const nextEntries = [...existingEntries, newEntry];
          const summary = summarizeMonthlyEntries(nextEntries, fx);

          const plannedQty = Math.max(0, g.targetAmount - g.initialBalance) / Math.max(1, g.monthsCount);
          const isCompletedAfter =
            plannedQty > 0 ? summary.boughtQty >= plannedQty * 0.9999 : summary.boughtQty > 0;
          const remainingAfter = isCompletedAfter ? 0 : Math.max(0, plannedQty - summary.boughtQty);

          toastMsg = !isCompletedAfter
            ? `+${formatCryptoQty(cleanQty, g.symbol)} no Mês ${monthIndex + 1}! Faltam ${formatCryptoQty(remainingAfter, g.symbol)} neste mês.`
            : `Mês ${monthIndex + 1} concluído (${formatCryptoQty(summary.boughtQty, g.symbol)})!`;

          const recs = baseRecs.map((r, idx) =>
            idx === monthIndex
              ? {
                  ...r,
                  boughtQty: summary.boughtQty,
                  pricePaidUSD: summary.pricePaidUSD,
                  fxRateBRL: summary.fxRateBRL,
                  entries: nextEntries
                }
              : r
          );
          return { ...g, monthlyRecords: recs };
        })
      };
    });

    if (toastMsg) {
      showToast(toastMsg, 'success');
    }
  };

  const handleRemovePartialPurchase = (goalId: string, monthIndex: number, entryId: string) => {
    let removed = false;

    updateAndPersist((prev) => {
      const fx = getEffectiveUsdtBrlRate(prev);
      return {
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const baseRecs = ensureMonthlyRecords(g, monthIndex + 1, fx);
          const currentRec = baseRecs[monthIndex];
          const existingEntries = getNormalizedMonthEntries(currentRec, fx);
          const nextEntries = existingEntries.filter((e) => e.id !== entryId);
          if (nextEntries.length !== existingEntries.length) {
            removed = true;
          }
          const summary = summarizeMonthlyEntries(nextEntries, fx);

          const recs = baseRecs.map((r, idx) =>
            idx === monthIndex
              ? {
                  ...r,
                  boughtQty: summary.boughtQty,
                  pricePaidUSD: summary.pricePaidUSD,
                  fxRateBRL: summary.fxRateBRL,
                  entries: nextEntries
                }
              : r
          );
          return { ...g, monthlyRecords: recs };
        })
      };
    });

    if (removed) {
      showToast(`Lançamento parcial removido do Mês ${monthIndex + 1}.`, 'info');
    }
  };

  const handleQuickCompleteMonth = (goalId: string, monthIndex: number, plannedQty: number) => {
    let feedback: { msg: string; type: ToastMessage['type'] } | null = null;

    updateAndPersist((prev) => {
      const fx = getEffectiveUsdtBrlRate(prev);
      return {
        ...prev,
        goals: prev.goals.map((g) => {
          if (g.id !== goalId) return g;
          const baseRecs = ensureMonthlyRecords(g, monthIndex + 1, fx);
          const currentRec = baseRecs[monthIndex];
          const liveUSD = Number(prev.pricesUSD[g.symbol]) || 0;
          const existingEntries = getNormalizedMonthEntries(currentRec, fx);
          const currentSummary = summarizeMonthlyEntries(existingEntries, fx);

          const alreadyCompleted =
            plannedQty > 0
              ? currentSummary.boughtQty >= plannedQty * 0.9999
              : currentSummary.boughtQty > 0;

          if (alreadyCompleted) {
            feedback = {
              msg: `Mês ${monthIndex + 1} já atingiu a meta! Clique em "+" para lançar uma compra extra.`,
              type: 'info'
            };
            return g;
          }

          const remaining = Math.max(0, plannedQty - currentSummary.boughtQty);
          const qtyToAdd = Number((remaining > 0 ? remaining : plannedQty).toFixed(8));
          if (qtyToAdd <= 0) {
            return g;
          }

          const newEntry: MonthlyPurchaseEntry = {
            id: `lot_${monthIndex + 1}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            qty: qtyToAdd,
            pricePaidUSD: liveUSD,
            fxRateBRL: fx,
            dateISO: new Date().toISOString()
          };
          const nextEntries = [...existingEntries, newEntry];
          const nextSummary = summarizeMonthlyEntries(nextEntries, fx);

          feedback = existingEntries.length > 0
            ? {
                msg: `Restante de ${formatCryptoQty(qtyToAdd, g.symbol)} adicionado! Mês ${monthIndex + 1} concluído.`,
                type: 'success'
              }
            : {
                msg: `Mês ${monthIndex + 1} registrado (${formatCryptoQty(qtyToAdd, g.symbol)})!`,
                type: 'success'
              };

          const recs = baseRecs.map((r, idx) =>
            idx === monthIndex
              ? {
                  ...r,
                  boughtQty: nextSummary.boughtQty,
                  pricePaidUSD: nextSummary.pricePaidUSD,
                  fxRateBRL: nextSummary.fxRateBRL,
                  entries: nextEntries
                }
              : r
          );
          return { ...g, monthlyRecords: recs };
        })
      };
    });

    if (feedback) {
      const f = feedback as { msg: string; type: ToastMessage['type'] };
      showToast(f.msg, f.type);
    }
  };

  const handleAutoFillNextEmptyMonth = (goalId: string) => {
    const current = stateRef.current;
    const goal = current.goals.find((g) => g.id === goalId);
    if (!goal) return;

    const fx = getEffectiveUsdtBrlRate(current);
    const m = calculateGoalMetrics(goal, current.pricesUSD, fx);

    const nextPendingRow = m.schedule.find((row) => !row.isCompleted);
    if (!nextPendingRow) {
      showToast('Todos os meses já atingiram a meta!', 'info');
      return;
    }

    handleQuickCompleteMonth(goalId, nextPendingRow.index, nextPendingRow.plannedQty);
  };

  // Handlers Conversor
  const handleToggleConverterDirection = () => {
    updateAndPersist((prev) => ({
      ...prev,
      converter: {
        ...prev.converter,
        direction: prev.converter.direction === 'BRL_TO_USDT' ? 'USDT_TO_BRL' : 'BRL_TO_USDT'
      }
    }));
  };

  const handleUpdateConverterField = (field: keyof ConverterState, value: string | number) => {
    updateAndPersist((prev) => {
      const nextConv = { ...prev.converter };
      if (field === 'targetSymbol') {
        nextConv.targetSymbol = String(value);
      } else if (field === 'targetGoalId') {
        const gid = String(value);
        nextConv.targetGoalId = gid;
        nextConv.targetMonthIndex = 0;
        const g = prev.goals.find((item) => item.id === gid);
        if (g) nextConv.targetSymbol = g.symbol;
      } else if (field === 'targetMonthIndex') {
        nextConv.targetMonthIndex = parseInt(String(value), 10) || 0;
      } else if (field !== 'direction') {
        const val = parseFloat(String(value));
        nextConv[field] = Number.isNaN(val) || val < 0 ? 0 : val;
      }
      return { ...prev, converter: nextConv };
    });
  };

  const handleSetPresetBRL = (val: number) => {
    updateAndPersist((prev) => ({
      ...prev,
      converter: { ...prev.converter, direction: 'BRL_TO_USDT', amountBRL: val }
    }));
  };

  const handleSetPresetUSDT = (val: number) => {
    updateAndPersist((prev) => ({
      ...prev,
      converter: { ...prev.converter, direction: 'USDT_TO_BRL', amountUSDT: val }
    }));
  };

  const handleSendMonthlyUsdToConverter = (amountUSD: number) => {
    const cleanVal = Number(Math.max(0, amountUSD).toFixed(2));
    updateAndPersist((prev) => ({
      ...prev,
      mainTab: 'CONVERTER',
      converter: {
        ...prev.converter,
        direction: 'USDT_TO_BRL',
        amountUSDT: cleanVal
      }
    }));
  };

  const handleToggleManualFx = (checked: boolean) => {
    updateAndPersist((prev) => ({
      ...prev,
      manualFxOverride: checked,
      manualUsdtBrlRate:
        checked && (!prev.manualUsdtBrlRate || prev.manualUsdtBrlRate <= 0)
          ? prev.usdtBrlRate
          : prev.manualUsdtBrlRate
    }));
  };

  const handleUpdateManualFxValue = (rawVal: string) => {
    const val = parseFloat(rawVal);
    if (!Number.isNaN(val) && val > 0) {
      updateAndPersist((prev) => ({ ...prev, manualUsdtBrlRate: val }));
    }
  };

  const handleApplyConversionToSchedule = () => {
    const current = stateRef.current;
    const c = current.converter;
    const goal = current.goals.find((g) => g.id === c.targetGoalId) || current.goals[0];
    if (!goal) return;

    const spotFx = getEffectiveUsdtBrlRate(current);
    const res = calculateConverterResults(c, spotFx, current.pricesUSD);
    const livePriceUSD = Number(current.pricesUSD[goal.symbol]) || 0;

    if (livePriceUSD <= 0) {
      showToast(`Cotação de ${goal.symbol}/USDT indisponível.`, 'error');
      return;
    }

    const qtyBought = Number((res.netUSDT / livePriceUSD).toFixed(8));
    if (qtyBought <= 0) {
      showToast('Valor líquido insuficiente para lançar compra.', 'error');
      return;
    }

    const idx = Math.min(Math.max(1, goal.monthsCount) - 1, Math.max(0, c.targetMonthIndex));
    let hadExisting = false;

    updateAndPersist((prev) => {
      const fxNow = getEffectiveUsdtBrlRate(prev);
      return {
        ...prev,
        mainTab: 'DCA',
        selectedGoalId: goal.id,
        goals: prev.goals.map((g) => {
          if (g.id !== goal.id) return g;
          const baseRecs = ensureMonthlyRecords(g, idx + 1, fxNow);
          const currentRec = baseRecs[idx];
          const existingEntries = getNormalizedMonthEntries(currentRec, fxNow);
          hadExisting = existingEntries.length > 0;
          const newEntry: MonthlyPurchaseEntry = {
            id: `lot_${idx + 1}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            qty: qtyBought,
            pricePaidUSD: livePriceUSD,
            fxRateBRL: res.effectiveFxRate,
            dateISO: new Date().toISOString()
          };
          const nextEntries = [...existingEntries, newEntry];
          const summary = summarizeMonthlyEntries(nextEntries, res.effectiveFxRate);

          const recs = baseRecs.map((r, rIdx) =>
            rIdx === idx
              ? {
                  ...r,
                  boughtQty: summary.boughtQty,
                  pricePaidUSD: summary.pricePaidUSD,
                  fxRateBRL: summary.fxRateBRL,
                  entries: nextEntries
                }
              : r
          );
          return { ...g, monthlyRecords: recs };
        })
      };
    });

    showToast(
      hadExisting
        ? `Somado +${formatCryptoQty(qtyBought, goal.symbol)} (${formatUSDT(res.netUSDT)}) no Mês ${idx + 1}!`
        : `Lançado ${formatCryptoQty(qtyBought, goal.symbol)} (${formatUSDT(res.netUSDT)}) no Mês ${idx + 1}!`,
      'success'
    );
  };

  const handleUpdateCycleMultiplier = (val: number) => {
    updateAndPersist((prev) => ({
      ...prev,
      cycleMultiplier: !Number.isNaN(val) && val >= 1 ? val : 1.0
    }));
  };

  const handleExportCSV = () => {
    const ok = downloadCSVReport(state);
    showToast(ok ? 'Planilha CSV exportada!' : 'Erro ao exportar planilha CSV.', ok ? 'success' : 'error');
  };

  const handleExportJSON = () => {
    const ok = downloadJSONBackup(state);
    showToast(
      ok ? 'Backup JSON exportado!' : 'Não foi possível baixar o arquivo neste navegador.',
      ok ? 'success' : 'error'
    );
  };

  const handleImportJSON = (file: File) => {
    const reader = new FileReader();
    reader.onload = (e) => {
      try {
        const parsed = JSON.parse(String(e.target?.result || '')) as Partial<AppState>;
        if (parsed && Array.isArray(parsed.goals)) {
          const normalized = normalizeLoadedState(parsed);
          updateAndPersist(() => normalized);
          showToast('Backup importado com sucesso!', 'success');
        } else {
          showToast('Arquivo JSON inválido.', 'error');
        }
      } catch {
        showToast('Erro ao processar arquivo JSON.', 'error');
      }
    };
    reader.readAsText(file);
  };

  const handleOpenResetModal = () => {
    setConfirmState({
      isOpen: true,
      title: 'Restaurar Exemplo Padrão?',
      message: 'Isso restaurará as metas iniciais em USDT (10.000 Polygon de Dez/26 a Dez/27 + BNB). Continuar?',
      onConfirm: () => {
        setConfirmState((prev) => ({ ...prev, isOpen: false }));
        updateAndPersist((prev) => {
          const defaultGoals = getDefaultGoals(getEffectiveUsdtBrlRate(prev));
          return {
            ...prev,
            goals: defaultGoals,
            selectedGoalId: defaultGoals[0].id,
            mainTab: 'DCA',
            currency: 'USDT',
            retirementGoalUSD: 100000
          };
        });
        showToast('Exemplo padrão restaurado!', 'success');
      }
    });
  };

  const editingGoal = editingGoalId ? state.goals.find((g) => g.id === editingGoalId) || null : null;
  const fxRate = getEffectiveUsdtBrlRate(state);

  const sentimentSummary = useMemo(() => {
    if (!fgPayload) return null;
    return computeRealtimeSentimentSummary(
      fgPayload,
      market24hStats,
      state.goals,
      state.pricesUSD,
      fxRate
    );
  }, [fgPayload, market24hStats, state.goals, state.pricesUSD, fxRate]);

  const handleToggleThermometer = useCallback(() => {
    setShowThermometer((prev) => {
      const next = !prev;
      SafeStorage.setItem('rg_crypto_show_thermometer_v1', String(next));
      return next;
    });
  }, []);

  const navTabs: Array<{ id: MainTab; label: string; badge: string | null; icon: React.ReactNode }> = [
    {
      id: 'DCA',
      label: 'Planejador DCA',
      badge: String(state.goals.length),
      icon: <ClipboardList className="w-4 h-4" />
    },
    {
      id: 'ALLOCATION',
      label: 'Divisão da Carteira',
      badge: null,
      icon: <PieChart className="w-4 h-4" />
    },
    {
      id: 'CONVERTER',
      label: 'Conversor USDT ↔ BRL',
      badge: null,
      icon: <ArrowRightLeft className="w-4 h-4" />
    },
    {
      id: 'CHARTS',
      label: 'Simulador & Aposentadoria',
      badge: null,
      icon: <TrendingUp className="w-4 h-4" />
    },
    {
      id: 'HISTORY',
      label: 'Histórico & Evolução',
      badge: null,
      icon: <History className="w-4 h-4" />
    }
  ];

  return (
    <div className="min-h-screen flex flex-col bg-transparent text-slate-100">
      <Header
        state={state}
        isSyncing={isSyncing}
        user={user}
        authReady={authReady}
        cloudStatus={cloudStatus}
        onSignInGoogle={handleSignInGoogle}
        onSignOutGoogle={handleSignOutGoogle}
        onManualCloudSync={handleManualCloudSync}
        onSetCurrency={handleSetCurrency}
        onRefreshPrices={() => {
          void handleRefreshPrices(true);
          void handleRefreshSentiment(false);
        }}
        onExportCSV={handleExportCSV}
        onExportJSON={handleExportJSON}
        onImportJSON={handleImportJSON}
        onOpenResetModal={handleOpenResetModal}
        onTickerClick={handleTickerClick}
        onOpenAiReport={handleOpenAiReport}
        onNotify={(msg) => showToast(msg, 'success')}
        theme={theme}
        onSelectTheme={handleSelectTheme}
        currentPlan={currentPlan}
        onOpenAlerts={handleOpenAlerts}
        onOpenWelcome={handleOpenWelcome}
      />

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-5 space-y-5">
        <GlobalKPIs state={state} onUpdateRetirementGoal={handleUpdateRetirementGoal} />

        <FearGreedThermometer
          summary={sentimentSummary}
          loading={fgLoading}
          error={fgError}
          isLiveConnected={state.isLiveConnected}
          isOpen={showThermometer}
          onToggleOpen={handleToggleThermometer}
          onRefresh={() => void handleRefreshSentiment(true)}
        />

        {/* Navegação Principal */}
        <section className="flex flex-wrap items-center justify-between gap-3 border-b border-red-950/60 pb-3">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 max-w-full" role="tablist" aria-label="Seções do RG Crypto">
            {navTabs.map((tab) => {
              const active = state.mainTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => handleSelectMainTab(tab.id)}
                  className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs sm:text-sm font-bold transition-all whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-gradient-to-r from-red-600/25 via-red-800/20 to-[var(--rg-surface)] text-white border border-red-600/60 shadow-sm shadow-red-950/50'
                      : 'bg-[var(--rg-surface)]/85 text-slate-400 hover:text-white hover:bg-[var(--rg-surface-2)] border border-slate-800/90'
                  }`}
                >
                  <span className={active ? 'text-red-400' : 'text-slate-400'}>{tab.icon}</span>
                  <span>{tab.label}</span>
                  {tab.badge && (
                    <span
                      className={`text-[11px] font-mono px-1.5 py-0.5 rounded-md tabular-nums ${
                        active ? 'bg-red-600 text-white' : 'bg-slate-950 text-slate-300'
                      }`}
                    >
                      {tab.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => openPlans()}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-amber-500/40 bg-amber-500/10 text-amber-300 font-bold text-xs sm:text-sm hover:bg-amber-500/20 hover:text-amber-200 whitespace-nowrap"
            >
              <Crown className="w-4 h-4" aria-hidden="true" />
              <span>Planos · {getPlanDefinition(currentPlan).nome}</span>
            </button>
          <button
            type="button"
            onClick={() => handleOpenGoalModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl spfc-gradient-btn text-white font-bold text-xs sm:text-sm transition-all shadow-md shadow-red-950/50 border border-white/10 whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 stroke-[2.5]" />
            <span>Nova Meta Cripto</span>
          </button>
          </div>
        </section>

        {/* Área de Conteúdo Dinâmico */}
        <div key={state.mainTab} className="space-y-5 rg-fade-up">
          {state.mainTab === 'DCA' && (
            <DcaPlannerView
              state={state}
              onSelectGoal={handleSelectGoal}
              onOpenGoalModal={(id) => handleOpenGoalModal(id)}
              onDeleteGoal={handleDeleteGoal}
              onUpdateRetirementPrice={handleUpdateRetirementPrice}
              onUpdateMonthlyRecordNumber={handleUpdateMonthlyRecordNumber}
              onAddPartialPurchase={handleAddPartialPurchase}
              onRemovePartialPurchase={handleRemovePartialPurchase}
              onQuickCompleteMonth={handleQuickCompleteMonth}
              onAutoFillNextEmptyMonth={handleAutoFillNextEmptyMonth}
              onGoToConverter={() => handleSelectMainTab('CONVERTER')}
              onSendMonthlyUsdToConverter={handleSendMonthlyUsdToConverter}
            />
          )}

          {state.mainTab === 'ALLOCATION' && (
            <PortfolioAllocationView
              state={state}
              onOpenGoalInPlanner={(goalId) => {
                updateAndPersist((prev) => ({
                  ...prev,
                  selectedGoalId: goalId,
                  mainTab: 'DCA'
                }));
              }}
              onOpenNewGoalModal={() => handleOpenGoalModal()}
            />
          )}

          {state.mainTab === 'CONVERTER' && (
            <ConverterView
              state={state}
              onToggleDirection={handleToggleConverterDirection}
              onUpdateField={handleUpdateConverterField}
              onSetPresetBRL={handleSetPresetBRL}
              onSetPresetUSDT={handleSetPresetUSDT}
              onToggleManualFx={handleToggleManualFx}
              onUpdateManualFxValue={handleUpdateManualFxValue}
              onApplyConversionToSchedule={handleApplyConversionToSchedule}
            />
          )}

          {state.mainTab === 'CHARTS' && (
            <ChartsRetirementView
              state={state}
              onSelectGoal={handleSelectGoal}
              onUpdateCycleMultiplier={handleUpdateCycleMultiplier}
              onUpdateRetirementGoal={handleUpdateRetirementGoal}
              onUpdateRetirementPrice={handleUpdateRetirementPrice}
            />
          )}

          {state.mainTab === 'HISTORY' && <HistoryView state={state} />}
        </div>
      </main>

      <GoalModal
        isOpen={goalModalOpen}
        editingGoal={editingGoal}
        preselectSymbol={preselectSymbol}
        currency={state.currency}
        fxRate={fxRate}
        pricesUSD={state.pricesUSD}
        onClose={() => setGoalModalOpen(false)}
        onSave={handleSaveGoal}
      />

      <ConfirmModal
        isOpen={confirmState.isOpen}
        title={confirmState.title}
        message={confirmState.message}
        onCancel={() => setConfirmState((prev) => ({ ...prev, isOpen: false }))}
        onConfirm={confirmState.onConfirm}
      />

      <AiReportModal
        isOpen={aiReportOpen}
        state={state}
        onClose={() => setAiReportOpen(false)}
        onNotify={showToast}
        currentPlan={currentPlan}
        onLockedPdf={() => {
          setAiReportOpen(false);
          requireFeature('relatorio-pdf');
        }}
        sentiment={sentimentSummary}
      />

      <PriceAlertsModal
        isOpen={alertsOpen}
        state={state}
        alerts={priceAlerts}
        history={alertsHistory}
        onClose={() => setAlertsOpen(false)}
        onChangeAlerts={handleChangeAlerts}
        onClearHistory={() => {
          setAlertsHistory([]);
          saveTriggeredHistory([]);
        }}
        onNotify={showToast}
      />

      <footer className="border-t border-red-950/50 px-4 py-5 text-center">
        <p className="text-xs font-bold text-slate-300">RG Crypto DCA &amp; Aposentadoria</p>
        <p className="mx-auto mt-1 max-w-xl text-[11px] leading-relaxed text-slate-500">
          Ferramenta de organização, planejamento e simulação de acumulação em criptomoedas.
          Não é recomendação de investimento. Criptomoedas são voláteis e podem perder valor.
        </p>
        <button
          type="button"
          onClick={() => openPlans()}
          className="mt-2 text-xs font-bold text-amber-300 hover:text-amber-200 underline-offset-4 hover:underline"
        >
          Conhecer os planos
        </button>
      </footer>

      <WelcomeModal
        isOpen={welcomeOpen}
        isFirstRun={welcomeFirstRun}
        existingSymbols={
          welcomeFirstRun ? [] : state.goals.map((goal) => goal.symbol)
        }
        existingGoalsCount={welcomeFirstRun ? 0 : state.goals.length}
        currentPlan={currentPlan}
        pricesUSD={state.pricesUSD}
        fxRate={fxRate}
        onSkip={handleSkipWelcome}
        onComplete={handleCompleteWelcome}
        onOpenPlans={() => openPlans()}
      />

      <PlansModal
        isOpen={plansOpen}
        onClose={() => setPlansOpen(false)}
        onNotify={(msg) => showToast(msg, 'info')}
        currentPlan={currentPlan}
        onSelectTestPlan={handleSelectTestPlan}
        lockedReason={plansLockedReason}
      />

      <OfflineIndicator />
      <ToastContainer toasts={toasts} />
    </div>
  );
}

