# RG Crypto DCA — Plano para assinantes

Guia prático para o Rodrigo transformar o RG Crypto num produto com assinatura,
quando ele decidir. **Hoje nada está sendo cobrado** (pagamento ainda não
conectado), mas as **travas já estão ligadas** desde 2026-12-16
(`PAYWALL_ENABLED = true` em `src/config/plans.ts`), a pedido do Rodrigo.

## Estado atual (2026-12-16): travas ligadas, plano simulado

- **Grátis (padrão):** até 3 metas; planejador DCA, preços ao vivo, conversor,
  termômetro, simulador/aposentadoria, exportação CSV/JSON, dados no aparelho.
  Metas já existentes acima do limite **não são apagadas** — só não dá para
  criar novas (editar continua liberado).
- **Básico (R$ 29/mês):** tudo do Grátis + metas ilimitadas + sincronização
  na nuvem (login Google).
- **Premium (R$ 49/mês):** tudo do Básico + relatório com IA, relatório em
  PDF e alertas de preço/meta — **implementados de verdade em 2026-12-16**
  (ver seção "Alertas e análise PDF" abaixo).
- Ao tentar usar função bloqueada, o app abre o modal de planos explicando
  qual plano libera. Botões de assinar avisam "em breve".
- **Como testar:** botão "Planos" → "Modo de teste (sem pagamento)" →
  Testar Grátis / Básico / Premium. O plano simulado fica no aparelho
  (localStorage `rg-plan`, padrão `free`). Ninguém é cobrado.
- **Menu de cores:** botão "Cores" no cabeçalho — Vermelho (padrão), Verde,
  Azul, Roxo e Grafite (escuro neutro). Salvo no aparelho (`rg-theme`);
  cores das moedas/gráficos não mudam.
- **O que falta para cobrar de verdade:** (1) provedor de pagamento
  (Asaas Pix/cartão recomendado); (2) webhook gravando `plan`/`planUntil`
  no documento do usuário no Firestore; (3) app lendo esse campo em vez do
  `rg-plan` local e removendo o seletor de teste; (4) servidor para o
  relatório IA e para o webhook; (5) domínio próprio autorizado no Firebase.

## 1. Preços sugeridos (ponto de partida, ajustar com teste)

| Plano | Preço | Para quem |
|---|---|---|
| Grátis | R$ 0 | Conhecer a ferramenta, até 3 metas, dados no aparelho |
| Básico | **R$ 29/mês** | Quem acumula todo mês: metas ilimitadas + nuvem |
| Premium | **R$ 49/mês** | Relatórios PDF/IA + alertas de preço |

- Faixa de mercado no Brasil para ferramenta de investimento: R$ 19–39 no básico.
  Começar em R$ 29 deixa espaço para promoção de lançamento (ex.: R$ 19 nos
  primeiros 3 meses ou para os primeiros 50 assinantes).
- Oferecer plano anual com desconto (ex.: 10 meses pelo preço de 12) ajuda no
  caixa e reduz cancelamento.
- Conta rápida: 100 assinantes a R$ 29 = ~R$ 2.900/mês; 1.000 = ~R$ 29 mil/mês
  (antes de taxas do meio de pagamento e impostos).

## 2. O que vai em cada plano (já preparado no código)

Definido em `src/config/plans.ts` (`PLANS` + `isFeatureUnlocked`):

- **Grátis:** planejador DCA, preços ao vivo, conversor USDT/BRL, termômetro de
  medo e ganância, até 3 metas, dados locais.
- **Básico:** metas ilimitadas, sincronização na nuvem (login Google, já existe),
  simulador de ciclo/aposentadoria completo, divisão da carteira, exportação
  CSV/JSON.
- **Premium:** tudo do Básico + relatório PDF, relatório com IA, alertas de
  preço/meta do mês.

Regra de ouro: **não tirar de quem já usa** o que hoje é grátis de uma vez.
Melhor caminho: manter o grátis útil, e cobrar pelo que é novo/conveniente
(nuvem, relatórios, alertas). Quem já é usuário antigo pode ganhar o Básico
grátis por um período como agradecimento.

## 3. Caminho técnico para cobrar (Brasil)

1. **Conta de recebimento:** abrir MEI (se ainda não tiver para isso) e conta PJ
   digital. Isso permite emitir nota e receber como empresa.
2. **Meio de pagamento (escolher um):**
   - **Asaas** — brasileiro, Pix recorrente, boleto e cartão; bom para começar,
     taxa por transação, sem mensalidade pesada.
   - **Stripe** — cartão recorrente muito bem feito; Pix no Brasil é mais
     limitado que o Asaas. Bom se um dia vender para fora.
   - **Mercado Pago / PagSeguro** — conhecidos do público, assinatura recorrente
     disponível, taxas maiores.
   - Recomendação para começar: **Asaas com Pix + cartão**, porque o público
     brasileiro paga Pix e o custo fixo é baixo.
3. **Como o app sabe quem pagou:**
   - O usuário já entra com login Google (Firebase Auth, já funciona).
   - Ao confirmar o pagamento, o provedor avisa um endereço do servidor
     (webhook) → grava no Firestore, no documento do usuário, o campo
     `plan: "basico" | "premium"` e `planUntil: <data>`.
   - O app lê esse campo e chama `isFeatureUnlocked(feature, plan)`.
   - Cancelou/venceu: o webhook atualiza o campo e o app volta ao grátis
     (sem apagar os dados da pessoa).
4. **Ligar o paywall:** ✅ feito em 2026-12-16 (`PAYWALL_ENABLED = true`),
   com plano simulado local para teste. Quando o passo 3 estiver pronto,
   trocar a leitura do plano simulado (`rg-plan`) pelo campo `plan` do
   Firestore e remover o seletor de teste do modal.
5. **Servidor:** o relatório com IA (`/api/ai-report`) precisa do servidor
   (`server.ts`) rodando — na Vercel estática ele não roda. Opções: função
   serverless na Vercel, ou hospedar o servidor no Cloud Run/Railway/Render.
   Isso também é onde o webhook de pagamento deve morar.

## 4. Hospedagem e domínio

- Hoje: Vercel (site estático) + Firebase (login e dados). Custo inicial ~zero
  nos planos gratuitos; Firebase cobra conforme uso (Firestore/Auth).
- Comprar um domínio próprio quando for lançar (ex.: rgcrypto.com.br no
  Registro.br) e apontar para a Vercel. **Lembrar:** ao trocar de domínio,
  autorizar o domínio novo no Firebase (Authentication → Settings →
  Authorized domains), senão o login Google não funciona.
- Chaves: nunca colocar chave secreta (Gemini, pagamento) no código do site;
  só no servidor/variáveis de ambiente da hospedagem.

## 5. Divulgação usando o que o Rodrigo já tem

- **Canal História Tricolor / Novelinha:** não misturar demais os temas, mas um
  vídeo ocasional "como eu organizo minhas criptos" mostrando a ferramenta em
  uso real, com link na descrição, traz o público certo sem custo.
- **Prova social:** mostrar a própria evolução (patrimônio, metas batidas) —
  é o conteúdo que convence, porque é real.
- **Lista de espera:** antes de cobrar, coletar e-mails/WhatsApp de interessados
  ("quero ser avisado") para medir demanda de verdade.
- **Preço de fundador:** primeiros assinantes pagam menos para sempre —
  cria urgência e recompensa quem acreditou cedo.
- Não prometer rentabilidade nem "sinal de compra": vender **organização e
  disciplina**, que é o que a ferramenta entrega.

## 6. Cuidados legais e de confiança

- Deixar claro no site e nos termos: **ferramenta de organização e simulação,
  não é recomendação de investimento**, não promete lucro, cripto é volátil.
  (O rodapé e o modal de planos já trazem esse aviso.)
- Termos de uso + política de privacidade simples (LGPD): o que é coletado
  (e-mail do login, metas que a pessoa cadastra), onde fica (Firebase),
  como excluir a conta e os dados.
- Direito de arrependimento de 7 dias (compra online) e cancelamento fácil,
  sem multa — além de lei, reduz reclamação e chargeback.
- Nota fiscal pelo MEI e guardar comprovantes; conversar com um contador
  quando a receita crescer.
- Backup dos dados dos usuários e exportação (CSV/JSON já existem) — confiança
  é o produto.

## 7. Ordem sugerida de execução

1. Usar a cópia melhorada por um tempo e validar com usuários reais (grátis).
2. Lista de espera + medir interesse.
3. MEI/conta PJ + Asaas (Pix/cartão) em modo teste.
4. Webhook → campo `plan` no Firestore → testar os 3 planos na própria conta.
5. Domínio próprio + autorizar no Firebase + termos/privacidade.
6. ✅ Travas ligadas com plano simulado (2026-12-16). Falta conectar o
   pagamento e ler o plano do Firestore; depois, preço de fundador e
   divulgação no canal.
7. Acompanhar: quantos entram, quantos pagam, quantos cancelam e por quê.


## Alertas de preço e análise PDF (implementados em 2026-12-16)

### Alertas de preço e de meta (Premium) — funcionando
- Menu **Dados → Alertas de preço e de meta** abre a tela de alertas.
- A pessoa cria alerta por moeda: **preço subir para** / **cair para** um valor
  em USDT (com atalhos -10%/-5%/+5%/+10%) ou **meta acumulada atingida**
  (quantidade da meta). Dá para editar, pausar/retomar, excluir e reativar
  depois de disparado. Alertas ficam salvos no aparelho
  (`rg-price-alerts-v1`) e os disparos vão para um histórico
  (`rg-price-alerts-history-v1`).
- O app compara cada preço ao vivo da Binance com o gatilho; ao **cruzar**,
  dispara **notificação do navegador** (se a pessoa permitiu) + aviso na tela
  + registro no histórico. Dispara uma vez por alerta. Se o gatilho já estiver
  cruzado ao criar, dispara no próximo preço (bom para testar).
- **Limite honesto:** sem servidor de push, o alerta só dispara com o app
  **aberto ou em segundo plano** no aparelho. Com o app fechado, o aviso chega
  ao abrir de novo. Push com app fechado = etapa futura com servidor/Firebase
  Cloud Messaging (precisa de backend + cadastro do aparelho de cada assinante).

### Análise completa em PDF (Premium) — funcionando sem servidor
- Menu **Dados → Relatório de análise** gera a análise na tela e o botão
  **Baixar Relatório Completo em PDF** entrega um PDF A4 completo: capa com
  score de saúde, cartões de KPI (patrimônio USDT/R$, investido, resultado,
  progresso), panorama financeiro, **gráfico de rosca da distribuição**,
  **barras de progresso de cada meta**, **gráfico da evolução do DCA mês a
  mês** (investido x planejado), **gráfico do projeto de aposentadoria/ciclo**,
  **termômetro de medo e ganância**, análise escrita (resumo, fluxo de aportes
  e câmbio, aposentadoria, pontos fortes, riscos), raio-X de todas as moedas,
  análise individual por cripto, plano de ação, detalhe de cada meta,
  cronograma mês a mês, conversor e nota legal.
- **Análise escrita local:** gerada no próprio aparelho a partir dos dados
  reais (`src/services/localAnalysis.ts`) — funciona no deploy estático da
  Vercel, sem chave de API no cliente. Se o servidor com IA
  (`/api/ai-report`, Gemini) estiver no ar no futuro, o app usa a análise da
  IA automaticamente e mostra "Gerado com IA no servidor"; sem servidor,
  mostra "Análise gerada no aparelho" e nunca quebra o botão.
- Para cobrar pela IA de verdade um dia: hospedar o `server.ts` (Cloud
  Run/Railway) ou função serverless com a chave Gemini só no servidor, e
  limitar gerações por assinante (custo por relatório).
