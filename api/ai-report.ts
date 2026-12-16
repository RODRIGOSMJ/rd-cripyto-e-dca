// Função serverless da Vercel: POST /api/ai-report
//
// Gera a análise escrita do relatório com o Gemini de verdade, usando a chave
// da variável de ambiente GEMINI_API_KEY (configurada no projeto da Vercel,
// nunca no código nem no cliente). Sem a chave — ou em qualquer falha —
// responde erro JSON controlado e o aplicativo usa a análise local completa
// (src/services/localAnalysis.ts), sem quebrar o botão.
//
// Mesmo padrão do server.ts (servidor Express usado no Google AI Studio):
// mesmo prompt, mesmo schema de resposta e mesmos modelos Flash gratuitos.

import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

export const config = {
  maxDuration: 60
};

const SYSTEM_INSTRUCTION =
  'Você é um analista financeiro sênior especializado em investimentos de criptomoedas, estratégia DCA (Dollar-Cost Averaging), câmbio USDT/BRL e planejamento de aposentadoria. ' +
  'Responda SEMPRE em português do Brasil (pt-BR), de forma clara, objetiva, profissional e bem escrita. ' +
  'Baseie-se EXCLUSIVAMENTE nos números reais enviados no JSON do usuário — nunca invente ativos, saldos ou preços. ' +
  'Estruture a análise com resumo executivo, pontos fortes, riscos e plano de ação. ' +
  'Destaque riscos de concentração, impacto do dólar, ritmo de aportes mensais e quão perto o usuário está do alvo de aposentadoria. ' +
  'NÃO recomende comprar ou vender nenhum ativo de forma personalizada; fale apenas de organização, disciplina de aportes e leitura dos números. ' +
  'Inclua um breve aviso de que a análise tem caráter informativo e educacional e não é recomendação de investimento.';

const REPORT_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    headline: {
      type: Type.STRING,
      description: 'Título executivo curto resumindo o momento atual da carteira.'
    },
    healthScore: {
      type: Type.INTEGER,
      description:
        'Pontuação de 0 a 100 refletindo consistência do DCA, diversificação e alinhamento ao alvo de aposentadoria.'
    },
    healthLabel: {
      type: Type.STRING,
      description: 'Classificação curta da pontuação (ex: Excelente, Sólida, Em Construção, Atenção).'
    },
    executiveSummary: {
      type: Type.STRING,
      description:
        'Resumo executivo completo em 2 a 3 parágrafos cobrindo patrimônio, aportes, câmbio e projeção de aposentadoria.'
    },
    cashflowAndFxAnalysis: {
      type: Type.STRING,
      description:
        'Análise do orçamento mensal consolidado em USDT/BRL, impacto da cotação atual do dólar e eficiência das taxas do conversor.'
    },
    retirementAnalysis: {
      type: Type.STRING,
      description:
        'Diagnóstico detalhado da distância entre o que já foi comprado (no preço-alvo), o que está planejado no DCA e a meta de aposentadoria.'
    },
    strengths: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de 3 a 5 pontos fortes da carteira e da disciplina de acumulação.'
    },
    risks: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de 3 a 5 riscos, alertas de concentração, volatilidade ou lacunas na meta.'
    },
    assetInsights: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          symbol: { type: Type.STRING },
          name: { type: Type.STRING },
          status: {
            type: Type.STRING,
            description: 'Status curto (ex: No ritmo, Atrasado, Concluído, Meta agressiva).'
          },
          commentary: {
            type: Type.STRING,
            description:
              'Comentário estratégico específico sobre preço médio, progresso, custo mensal e alvo de venda deste ativo.'
          }
        },
        required: ['symbol', 'name', 'status', 'commentary']
      }
    },
    actionPlan: {
      type: Type.ARRAY,
      items: { type: Type.STRING },
      description: 'Lista de 4 a 6 passos práticos e priorizados para os próximos meses (organização e disciplina, sem recomendação de compra/venda).'
    },
    disclaimer: {
      type: Type.STRING,
      description:
        'Nota breve informando que o relatório é educacional e não constitui recomendação de investimento.'
    }
  },
  required: [
    'headline',
    'healthScore',
    'healthLabel',
    'executiveSummary',
    'cashflowAndFxAnalysis',
    'retirementAnalysis',
    'strengths',
    'risks',
    'assetInsights',
    'actionPlan',
    'disclaimer'
  ]
};

const MAX_PAYLOAD_BYTES = 512 * 1024; // 512 KB — snapshot compacto é bem menor

interface MinimalRequest {
  method?: string;
  body?: unknown;
  headers?: Record<string, string | string[] | undefined>;
}

interface MinimalResponse {
  status: (code: number) => MinimalResponse;
  json: (payload: unknown) => void;
  setHeader: (name: string, value: string) => void;
}

function parseJsonResponse(rawText: string) {
  const cleaned = rawText
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

async function generateReportWithFallback(apiKey: string, promptPayload: string) {
  const ai = new GoogleGenAI({ apiKey });

  // Mesmos modelos do server.ts: Flash-Lite gratuito primeiro, Hydrogen de reserva.
  const attempts: Array<{ model: string; thinkingLevel?: ThinkingLevel }> = [
    { model: 'gemini-3.1-flash-lite', thinkingLevel: ThinkingLevel.MINIMAL },
    { model: 'gemini-4-hydrogen', thinkingLevel: ThinkingLevel.LOW }
  ];

  let lastError: unknown;
  for (const cfg of attempts) {
    try {
      const response = await ai.models.generateContent({
        model: cfg.model,
        contents: promptPayload,
        config: {
          systemInstruction: SYSTEM_INSTRUCTION,
          responseMimeType: 'application/json',
          responseSchema: REPORT_SCHEMA,
          ...(cfg.thinkingLevel
            ? { thinkingConfig: { thinkingLevel: cfg.thinkingLevel } }
            : {}),
          abortSignal: AbortSignal.timeout(45000)
        }
      });

      const rawText = (response.text ?? '').trim();
      if (!rawText) {
        throw new Error('A IA retornou uma resposta vazia.');
      }

      const report = parseJsonResponse(rawText);
      if (!report || typeof report !== 'object' || !report.headline) {
        throw new Error('A IA retornou um relatório incompleto.');
      }

      return { modelUsed: cfg.model, report };
    } catch (err) {
      lastError = err;
      const msg = err instanceof Error ? err.message : String(err);
      console.warn(`[api/ai-report] Model ${cfg.model} failed:`, msg);

      // Erro de autenticação/chave: não adianta tentar outro modelo.
      if (
        msg.includes('API_KEY_INVALID') ||
        msg.includes('PERMISSION_DENIED') ||
        msg.includes('GEMINI_API_KEY')
      ) {
        throw err;
      }
      // 429 / 404 / 5xx / timeout: tenta o próximo modelo.
      await new Promise((r) => setTimeout(r, 400));
    }
  }

  throw lastError;
}

export default async function handler(req: MinimalRequest, res: MinimalResponse) {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.status(405).json({ error: 'Método não permitido. Use POST.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    // Sem chave configurada: erro limpo; o app usa a análise local.
    res.status(503).json({
      error: 'Chave da API Gemini não configurada no servidor (GEMINI_API_KEY).'
    });
    return;
  }

  try {
    const body = (typeof req.body === 'string' ? JSON.parse(req.body) : req.body) as
      | { snapshot?: unknown }
      | undefined;
    const snapshot = body?.snapshot;
    if (!snapshot || typeof snapshot !== 'object') {
      res.status(400).json({ error: 'Dados da carteira ausentes ou inválidos.' });
      return;
    }

    const serialized = JSON.stringify(snapshot);
    if (serialized.length > MAX_PAYLOAD_BYTES) {
      res.status(413).json({ error: 'Dados da carteira grandes demais para a análise.' });
      return;
    }

    const prompt =
      'Analise os dados completos desta carteira cripto DCA e gere um relatório executivo detalhado em JSON:\n\n' +
      serialized;

    const { report, modelUsed } = await generateReportWithFallback(apiKey, prompt);

    res.status(200).json({
      generatedAt: new Date().toISOString(),
      modelUsed,
      report
    });
  } catch (err: unknown) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    let status = 500;
    let userMsg = 'Não foi possível gerar o relatório com IA agora. Tente novamente em instantes.';

    if (
      rawMsg.includes('GEMINI_API_KEY') ||
      rawMsg.includes('API_KEY_INVALID') ||
      rawMsg.includes('PERMISSION_DENIED') ||
      rawMsg.includes('403')
    ) {
      status = 403;
      userMsg = 'Chave da API Gemini não configurada ou inválida no servidor.';
    } else if (rawMsg.includes('RESOURCE_EXHAUSTED') || rawMsg.includes('429')) {
      status = 429;
      userMsg = 'Limite gratuito de requisições da API Gemini atingido no momento. Aguarde ~1 minuto.';
    }

    console.error('[api/ai-report] Final Error:', rawMsg);
    res.status(status).json({ error: userMsg });
  }
}
