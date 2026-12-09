import { sql } from 'drizzle-orm'
import type { GrocerySection } from '../core/grocery.ts'
import type { WishlistPriority, WishlistScope, WishlistStatus } from '../core/wishlist.ts'
import type { DealKindV2, DealOrigin, DealStageV2, LifecycleManual, TouchKind } from '../core/comercial.ts'
import {
  bigint,
  boolean,
  check,
  doublePrecision,
  index,
  jsonb,
  numeric,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core'

/**
 * Traduzido de SQLite (better-sqlite3) para Postgres (Supabase) na Fase 3
 * de decisions/0026. Nomes de export e de propriedade continuam idênticos
 * de propósito — é o que todo o resto do backend importa como
 * `schema.<tabela>.<coluna>` — só o dialeto por baixo mudou. Fonte de
 * verdade do shape real das tabelas: supabase/migrations/*.sql (já
 * aplicadas e verificadas contra o dado real nas Fases 1-2).
 */

const now = sql`now_iso()`
const id = () => bigint('id', { mode: 'number' }).primaryKey().generatedAlwaysAsIdentity()
/** Tabelas singleton (settings): id é a constante 1, não uma identity — ver 20260828002409_fix_singleton_id_default.sql */
const singletonId = () => bigint('id', { mode: 'number' }).primaryKey().default(1)
const int = (name: string) => bigint(name, { mode: 'number' })

/* ------------------------------------------------------------------ *
 * Enumerated types — um por "kind"/"status" antes documentado só em
 * comentário no schema.ts; agora validado pelo próprio Postgres.
 * ------------------------------------------------------------------ */
export const accountKindEnum = pgEnum('account_kind', [
  'checking',
  'savings',
  'credit_card',
  'investment',
  'loan',
  'cash',
])
/**
 * `personal` trava, na UI, as telas pensadas só pra quem fatura como PJ/
 * freelancer (Precificação, Receita de parceiros) — não apaga nem esconde
 * dado já existente nelas, só o ACESSO daqui pra frente (revisão de UX de
 * 26/09/2026). `freelancer` é o padrão: é o público que o produto já
 * assumia por completo antes deste campo existir (ver `docs/PRD.md`).
 */
export const accountTypeEnum = pgEnum('account_type', ['personal', 'freelancer'])
export const csvDelimiterEnum = pgEnum('csv_delimiter', [',', ';', 'tab', 'auto'])
export const csvDateFormatEnum = pgEnum('csv_date_format', [
  'dd/MM/yyyy',
  'yyyy-MM-dd',
  'dd-MM-yyyy',
  'dd/MM/yy',
])
export const csvSignConventionEnum = pgEnum('csv_sign_convention', [
  'signed',
  'signed_inverted',
  'debit_credit',
  'type_flag',
])
export const categoryKindEnum = pgEnum('category_kind', ['income', 'expense', 'transfer', 'investment'])
/**
 * Onde uma categoria entra no DRE formal (specs/dre, "DRE PJ formal") —
 * null é o padrão implícito (Receita Bruta pra income, Despesa
 * Operacional pra expense), nunca gravado à parte porque não precisa:
 * são os dois maiores baldes, tudo que não foi classificado explicitamente
 * cai neles. Só existe pra categorias-mãe (parentId is null) — uma
 * subcategoria herda da mãe, igual já faz com cor e kind.
 */
export const dreGroupEnum = pgEnum('dre_group', ['deduction', 'cost', 'financial', 'tax'])
/** Dedução no IRPF (decisions/0047, core/irpf.ts); `none` = não deduz, nulo = pelo nome. */
export const irpfGroupEnum = pgEnum('irpf_group', ['health', 'education', 'pension', 'alimony', 'none'])
export const ruleFieldEnum = pgEnum('rule_field', ['description', 'raw_category'])
export const ruleMatchTypeEnum = pgEnum('rule_match_type', ['contains', 'starts_with', 'equals', 'regex'])
export const ruleDirectionEnum = pgEnum('rule_direction', ['any', 'in', 'out'])
export const ruleOriginEnum = pgEnum('rule_origin', ['user', 'learned'])
export const duplicateStatusEnum = pgEnum('duplicate_status', ['none', 'in_batch', 'in_ledger'])
export const suggestionSourceEnum = pgEnum('suggestion_source', ['rule', 'memory', 'raw_category', 'none'])
export const importStatusEnum = pgEnum('import_status', ['staged', 'committed', 'discarded'])
export const txnSourceEnum = pgEnum('txn_source', ['csv', 'manual', 'daily', 'adjustment', 'open_finance'])
export const categorizedByEnum = pgEnum('categorized_by', ['rule', 'memory', 'manual', 'raw_category', 'none'])
export const txnDirectionEnum = pgEnum('txn_direction', ['in', 'out'])
export const debtKindEnum = pgEnum('debt_kind', [
  'credit_card',
  'personal_loan',
  'financing',
  'overdraft',
  'student',
  'other',
])
export const debtPaymentKindEnum = pgEnum('debt_payment_kind', ['payment', 'charge'])
/** stocks | fii | fixed_income | treasury | crypto | funds | etf_intl | cash | pension | other — ver ASSET_CLASSES em services/investments.ts, a fonte de verdade real */
export const assetClassKindEnum = pgEnum('asset_class_kind', [
  'stocks',
  'fii',
  'fixed_income',
  'treasury',
  'crypto',
  'funds',
  'etf_intl',
  'cash',
  'pension',
  'other',
  // Imobilizado (imóvel, veículo, joia): sem cotação de mercado, valor
  // sempre declarado manualmente pelo usuário — já era o caminho padrão
  // de `asset_valuations` pra qualquer classe fora de stocks/fii (ver
  // estudo de viabilidade #12, 29/08/2026); ganha classe própria (não
  // "other") pra ter linha visível própria em alocação/Meus ativos, mesmo
  // motivo de `treasury` ter saído de `fixed_income`.
  'illiquid',
])
export const forecastKindEnum = pgEnum('forecast_kind', ['recurring', 'installment', 'single'])
export const tradeKindEnum = pgEnum('trade_kind', ['buy', 'sell', 'dividend'])
/** Tributação diferente: JSCP tem 15% retido na fonte, Dividendos são isentos. Só se aplica a kind='dividend'. */
export const dividendTypeEnum = pgEnum('dividend_type', ['dividendo', 'jscp'])
export const benchmarkCodeEnum = pgEnum('benchmark_code', ['CDI', 'IPCA', 'IBOV', 'IFIX', 'SMLL', 'IDIV', 'IVVB11'])
export const benchmarkSourceEnum = pgEnum('benchmark_source', ['bcb', 'brapi_etf'])
export const investmentGoalPurposeEnum = pgEnum('investment_goal_purpose', [
  'retirement',
  'buy_property',
  'financial_independence',
  'children_education',
  'travel',
])
/** Sistema de amortização de um contrato (decisions/0041). */
export const amortizationSystemEnum = pgEnum('amortization_system', ['sac', 'price'])

/** Por que a dívida saiu da lista (specs/debt-v2): quitada, virou um acordo ou encerrada à mão. */
export const debtClosedReasonEnum = pgEnum('debt_closed_reason', ['paid', 'renegotiated', 'manual'])
export const propertyPlanStatusEnum = pgEnum('property_plan_status', ['planning', 'purchased'])
export const assistantActionStatusEnum = pgEnum('assistant_action_status', ['proposed', 'applied', 'undone', 'expired'])
/** De onde vem o realizado de um grupo do orçamento (decisions/0042). */
export const budgetGroupSourceEnum = pgEnum('budget_group_source', ['categories', 'goal_contributions', 'other_contributions'])
export const pricingDimensionEnum = pgEnum('pricing_dimension', [
  'complexity',
  'urgency',
  'client_size',
  'usage_rights',
])
export const quoteStatusEnum = pgEnum('quote_status', [
  'draft',
  'sent',
  'in_review',
  'needs_changes',
  'paused',
  'rejected',
  'approved',
])

/* ------------------------------------------------------------------ *
 * Accounts — multi-account from day one, even though v1 is one user.
 * ------------------------------------------------------------------ */
export const accounts = pgTable('accounts', {
  id: id(),
  name: text('name').notNull(),
  institution: text('institution').notNull(),
  kind: accountKindEnum('kind').notNull().default('checking'),
  currency: text('currency').notNull().default('BRL'),
  openingBalanceCents: int('opening_balance_cents').notNull().default(0),
  archived: boolean('archived').notNull().default(false),
  createdAt: text('created_at').notNull().default(now),
})

/* ------------------------------------------------------------------ *
 * Category tree — parent row plus children. One level of nesting is
 * the product contract; the schema allows deeper without migration.
 * ------------------------------------------------------------------ */
export const categories = pgTable(
  'categories',
  {
    id: id(),
    parentId: int('parent_id').references((): AnyPgColumn => categories.id),
    name: text('name').notNull(),
    kind: categoryKindEnum('kind').notNull().default('expense'),
    color: text('color').notNull().default('#2a78d6'),
    icon: text('icon').notNull().default('tag'),
    dreGroup: dreGroupEnum('dre_group'),
    irpfGroup: irpfGroupEnum('irpf_group'),
    /**
     * Grupo do orçamento (decisions/0042). Nulo herda o da mãe; sem grupo
     * na cadeia, a despesa cai em "Sem grupo". Classificação, não meta:
     * vale também para os meses passados.
     */
    budgetGroupId: int('budget_group_id').references((): AnyPgColumn => budgetGroups.id, { onDelete: 'set null' }),
    /** "Fora do orçamento" (ex.: Negócio numa conta pessoal); herda da mãe como o grupo. */
    budgetExcluded: boolean('budget_excluded').notNull().default(false),
    sortOrder: int('sort_order').notNull().default(0),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('categories_parent_idx').on(t.parentId),
    index('categories_budget_group_idx').on(t.budgetGroupId),
    uniqueIndex('categories_parent_name_uq').on(t.parentId, t.name),
  ],
)

/* ------------------------------------------------------------------ *
 * Rules — deterministic, user-editable, evaluated by priority.
 * ------------------------------------------------------------------ */
export const categoryRules = pgTable(
  'category_rules',
  {
    id: id(),
    categoryId: int('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    field: ruleFieldEnum('field').notNull().default('description'),
    matchType: ruleMatchTypeEnum('match_type').notNull().default('contains'),
    pattern: text('pattern').notNull(),
    direction: ruleDirectionEnum('direction').notNull().default('any'),
    amountMinCents: int('amount_min_cents'),
    amountMaxCents: int('amount_max_cents'),
    accountId: int('account_id').references(() => accounts.id),
    priority: int('priority').notNull().default(100),
    origin: ruleOriginEnum('origin').notNull().default('user'),
    hitCount: int('hit_count').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('category_rules_category_idx').on(t.categoryId),
    index('category_rules_account_idx').on(t.accountId),
    index('category_rules_priority_idx').on(t.priority),
    uniqueIndex('category_rules_uq').on(t.field, t.matchType, t.pattern, t.direction),
  ],
)

/**
 * Learned memory — every manual correction bumps a counter for the
 * normalized merchant signature. The suggestion layer reads this by
 * frequency; it becomes a real rule only when promoted (manually, or
 * automatically once it crosses the confirmation threshold).
 */
export const categoryMemory = pgTable(
  'category_memory',
  {
    id: id(),
    signature: text('signature').notNull(),
    categoryId: int('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    hits: int('hits').notNull().default(1),
    promotedRuleId: int('promoted_rule_id').references(() => categoryRules.id, { onDelete: 'set null' }),
    lastSeenAt: text('last_seen_at').notNull().default(now),
  },
  (t) => [
    index('category_memory_category_idx').on(t.categoryId),
    index('category_memory_promoted_rule_idx').on(t.promotedRuleId),
    uniqueIndex('category_memory_uq').on(t.signature, t.categoryId),
  ],
)

/* ------------------------------------------------------------------ *
 * Parser profiles — a bank's CSV dialect expressed as DATA, so adding
 * a bank is a row, never a code change in the import pipeline.
 * ------------------------------------------------------------------ */
export const parserProfiles = pgTable(
  'parser_profiles',
  {
    id: id(),
    name: text('name').notNull(),
    institution: text('institution').notNull(),
    delimiter: csvDelimiterEnum('delimiter').notNull().default(';'),
    encoding: text('encoding').notNull().default('utf-8'),
    dateFormat: csvDateFormatEnum('date_format').notNull().default('dd/MM/yyyy'),
    decimalSeparator: text('decimal_separator').notNull().default(','),
    thousandsSeparator: text('thousands_separator').notNull().default('.'),
    signConvention: csvSignConventionEnum('sign_convention').notNull().default('signed'),
    hasHeader: boolean('has_header').notNull().default(true),
    skipRows: int('skip_rows').notNull().default(0),
    /** JSON map of logical field to CSV header name (or numeric index) */
    columnMap: jsonb('column_map').notNull(),
    /** JSON string[] — header tokens used to auto-detect this profile */
    headerSignature: jsonb('header_signature').notNull(),
    /** JSON string[] — rows matching these are dropped (totals, balance lines) */
    ignorePatterns: jsonb('ignore_patterns').notNull(),
    defaultAccountId: int('default_account_id').references(() => accounts.id),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('parser_profiles_default_account_idx').on(t.defaultAccountId),
    uniqueIndex('parser_profiles_name_uq').on(t.name),
  ],
)

/* ------------------------------------------------------------------ *
 * Import staging — nothing reaches `transactions` before review.
 * ------------------------------------------------------------------ */
export const importBatches = pgTable(
  'import_batches',
  {
    id: id(),
    profileId: int('profile_id').references(() => parserProfiles.id),
    accountId: int('account_id')
      .notNull()
      .references(() => accounts.id),
    filename: text('filename').notNull(),
    rowCount: int('row_count').notNull().default(0),
    parsedCount: int('parsed_count').notNull().default(0),
    duplicateCount: int('duplicate_count').notNull().default(0),
    errorCount: int('error_count').notNull().default(0),
    committedCount: int('committed_count').notNull().default(0),
    status: importStatusEnum('status').notNull().default('staged'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('import_batches_profile_idx').on(t.profileId), index('import_batches_account_idx').on(t.accountId)],
)

export const stagedTransactions = pgTable(
  'staged_transactions',
  {
    id: id(),
    batchId: int('batch_id')
      .notNull()
      .references(() => importBatches.id, { onDelete: 'cascade' }),
    rowIndex: int('row_index').notNull(),
    postedOn: text('posted_on'),
    description: text('description').notNull().default(''),
    descriptionNorm: text('description_norm').notNull().default(''),
    amountCents: int('amount_cents'),
    rawCategory: text('raw_category'),
    dedupeHash: text('dedupe_hash'),
    duplicateOf: duplicateStatusEnum('duplicate_of').notNull().default('none'),
    // Sem FK de propósito: uma linha em staging pode apontar para uma
    // transaction que ainda nem existe na hora de detectar duplicata
    // dentro do próprio lote.
    duplicateTxnId: int('duplicate_txn_id'),
    suggestedCategoryId: int('suggested_category_id').references(() => categories.id),
    suggestionSource: suggestionSourceEnum('suggestion_source').notNull().default('none'),
    suggestionDetail: text('suggestion_detail'),
    /** the reviewer's choice; falls back to the suggestion on commit */
    categoryId: int('category_id').references(() => categories.id),
    include: boolean('include').notNull().default(true),
    parseError: text('parse_error'),
    rawLine: text('raw_line'),
    /**
     * Sugestão (nunca certeza) de que esta linha do CSV é o mesmo evento de
     * uma transação manual/Diário JÁ confirmada no ledger — estudo de
     * viabilidade #15, 29/08/2026. Diferente de `duplicateOf` (hash exato,
     * mesma descrição): aqui a descrição nunca bate (texto livre do usuário
     * vs. texto do banco), então o critério é conta+valor+janela de ±15
     * dias, igual `reconciliationCandidates` já usa. FK de verdade (ao
     * contrário de `duplicateTxnId`) porque só aponta pra transação já
     * commitada, nunca uma irmã do mesmo lote ainda não inserida.
     */
    possibleManualMatchId: int('possible_manual_match_id').references(() => transactions.id, {
      onDelete: 'set null',
    }),
    /** o usuário confirmou: ao commitar, este CSV substitui o lançamento manual acima (que é excluído). Nunca automático — começa sempre false. */
    replaceManualMatch: boolean('replace_manual_match').notNull().default(false),
    /** Id da transação no provedor de Open Finance (Pluggy). Nulo em linha de CSV. Vai junto para `transactions.externalId` no commit. */
    externalId: text('external_id'),
    /**
     * Parcela pendente (de previsão ou dívida) que esta linha paga: mesma
     * conta, mesmo valor, até 15 dias de diferença. Só preenchido quando há
     * EXATAMENTE uma candidata (`pendingMatchCount = 1`); aí o commit liga
     * as duas sozinho (decisions/0039). Com duas ou mais, a linha fica na
     * fila e a ligação continua sendo pela sugestão do Painel.
     */
    pendingMatchId: int('pending_match_id').references(() => transactions.id, { onDelete: 'set null' }),
    pendingMatchCount: int('pending_match_count').notNull().default(0),
    /**
     * Sugestão de quitação: o valor bate (até 3%) com o saldo devedor de
     * uma dívida ativa paga por esta conta. Nunca automático: só quita se o
     * usuário marcar `settlePayoff` na revisão.
     */
    possiblePayoffDebtId: int('possible_payoff_debt_id').references(() => debts.id, { onDelete: 'set null' }),
    settlePayoff: boolean('settle_payoff').notNull().default(false),
  },
  (t) => [
    index('staged_batch_idx').on(t.batchId),
    index('staged_suggested_category_idx').on(t.suggestedCategoryId),
    index('staged_category_idx').on(t.categoryId),
    // FKs para transactions e debts: sem eles, cada delete de lançamento (desfazer
    // importação) varria as 27 mil linhas daqui. Parciais, porque quase todas são nulas.
    index('staged_pending_match_idx').on(t.pendingMatchId).where(sql`${t.pendingMatchId} is not null`),
    index('staged_manual_match_idx').on(t.possibleManualMatchId).where(sql`${t.possibleManualMatchId} is not null`),
    index('staged_payoff_debt_idx').on(t.possiblePayoffDebtId).where(sql`${t.possiblePayoffDebtId} is not null`),
  ],
)

/* ------------------------------------------------------------------ *
 * transactions — THE single source of truth. Every dashboard is an
 * aggregation over this table; there are no derived report tables.
 * ------------------------------------------------------------------ */
export const transactions = pgTable(
  'transactions',
  {
    id: id(),
    accountId: int('account_id')
      .notNull()
      .references(() => accounts.id),
    /** ISO date YYYY-MM-DD — sorts chronologically as text */
    postedOn: text('posted_on').notNull(),
    description: text('description').notNull(),
    descriptionNorm: text('description_norm').notNull().default(''),
    /** signed integer cents: negative = money out, positive = money in */
    amountCents: int('amount_cents').notNull(),
    /** derived from the sign, stored so aggregations skip CASE everywhere */
    direction: txnDirectionEnum('direction').notNull(),
    categoryId: int('category_id').references(() => categories.id, { onDelete: 'set null' }),
    rawCategory: text('raw_category'),
    source: txnSourceEnum('source').notNull().default('csv'),
    categorizedBy: categorizedByEnum('categorized_by').notNull().default('none'),
    ruleId: int('rule_id').references(() => categoryRules.id, { onDelete: 'set null' }),
    importBatchId: int('import_batch_id').references(() => importBatches.id, { onDelete: 'set null' }),
    dedupeHash: text('dedupe_hash').notNull(),
    /** set when the reviewer knowingly kept a flagged duplicate */
    duplicateAccepted: boolean('duplicate_accepted').notNull().default(false),
    /**
     * Item 4 do backlog de 07/09/2026: um lançamento que o usuário não
     * quer ver no dia a dia (ex. uma transferência interna repetitiva),
     * sem apagar nem categorizar diferente — nunca mexe em nenhum total
     * (`totals()`/`dailySeries()`/etc. não filtram por isto, só a lista de
     * Lançamentos filtra por padrão). Distinto de `accounts.archived`
     * (arquivar a CONTA inteira): aqui é por LANÇAMENTO, e um lançamento
     * de uma conta arquivada continua contando como oculto só se marcado
     * explicitamente.
     */
    hidden: boolean('hidden').notNull().default(false),
    /**
     * "Ignorar transação" (01/10/2026): o lançamento continua na lista, riscado,
     * mas não entra em NENHUMA conta do app: totais, gráficos, DRE, metas e o
     * saldo da conta. Diferente de `hidden`, que só some da lista e continua
     * contando. A importação ainda o enxerga como duplicado: ignorado é um
     * evento real que o usuário não quer somar, não um evento que não existiu.
     */
    ignored: boolean('ignored').notNull().default(false),
    notes: text('notes'),
    /**
     * A confirmed future receipt/expense the bank hasn't posted yet — a
     * freelancer's next invoice, an already-agreed installment. Lives in
     * this same table (unified with real lançamentos) but every totals
     * query excludes it by default, so it can never inflate a closed
     * period's real Entradas/Saídas. Becomes a normal row (pending=false)
     * once reconciled against the real posted transaction, or stays
     * pending until the statement actually arrives.
     */
    pending: boolean('pending').notNull().default(false),
    /** the recurring/installment template that materialized this row, if any */
    forecastId: int('forecast_id').references(() => cashFlowForecasts.id, { onDelete: 'cascade' }),
    /** the debt whose remaining parcela this row materializes, if any */
    debtId: int('debt_id').references(() => debts.id, { onDelete: 'cascade' }),
    /** the approved quote whose revenue this row is, if any (decisions/0032 follow-up) */
    sourceQuoteId: int('source_quote_id').references(() => projectQuotes.id, { onDelete: 'set null' }),
    /** o orçamento de serviço aprovado de onde veio esta receita, se veio (decisions/0040) */
    sourceProposalId: int('source_proposal_id').references(() => serviceProposals.id, { onDelete: 'set null' }),
    /** o negócio (docs/specs/comercial) cuja vitória gerou esta receita, se gerou */
    sourceDealId: int('source_deal_id').references(() => deals.id, { onDelete: 'set null' }),
    /**
     * The partner platform whose withdrawal this row is, if any — set only
     * on the entrada that a saque generates in the destination account.
     * Same shape and purpose as `sourceQuoteId` above: the domain object
     * that produced the row, invisible in Lançamentos, and the only link
     * the derived platform balance needs to know what has already been
     * withdrawn (decisions/0037).
     */
    partnerPlatformId: int('partner_platform_id').references(() => partnerPlatforms.id, {
      onDelete: 'set null',
    }),
    /**
     * The credit card this purchase was made on, if any — set manually
     * (categorizing a card is the same act as categorizing a category),
     * never inferred automatically (item 7 do backlog de 07/09/2026).
     * Distinct from `accountId`: that is the checking account whose
     * statement eventually PAYS the card's bill, this is the card the
     * purchase actually ran on. `set null` on delete: removing a card
     * must never delete the purchases it financed.
     */
    creditCardId: int('credit_card_id').references(() => creditCards.id, { onDelete: 'set null' }),
    /**
     * The YYYY-MM occurrence a materialized row fills, fixed at creation
     * time — independent of `postedOn`, which the user can freely edit
     * without that edit being mistaken for "this occurrence never
     * happened" (see decisions/0017).
     */
    occurrencePeriod: text('occurrence_period'),
    /**
     * Set the first time the user edits postedOn/description/amountCents
     * of a pending row tied to a forecast or debt template. Once true,
     * syncMaterializedRows skips the row entirely on the next template
     * edit (decisions/0017).
     */
    manuallyEdited: boolean('manually_edited').notNull().default(false),
    /**
     * Id da transação no provedor de Open Finance (Pluggy), quando veio de
     * lá. É o que impede a mesma transação de entrar duas vezes: a descrição
     * do provedor não é igual à do CSV do banco, então `dedupeHash` sozinho
     * não pega a repetição.
     */
    externalId: text('external_id'),
    /**
     * Entrou sozinho, sem passar pela fila de revisão (Open Finance com
     * entrada direta, decisions/0039): nem duplicado, nem parecido com um
     * lançamento manual, nem ambíguo entre parcelas. Fica `true` até o
     * usuário marcar como conferido (ou editar o lançamento), e é isso que
     * alimenta a lista "Entradas automáticas".
     */
    needsReview: boolean('needs_review').notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('txn_posted_idx').on(t.postedOn),
    index('txn_account_posted_idx').on(t.accountId, t.postedOn),
    index('txn_category_idx').on(t.categoryId),
    index('txn_dedupe_idx').on(t.accountId, t.dedupeHash),
    index('txn_pending_idx').on(t.pending),
    index('txn_rule_idx').on(t.ruleId),
    index('txn_import_batch_idx').on(t.importBatchId),
    index('txn_forecast_idx').on(t.forecastId),
    index('txn_debt_idx').on(t.debtId),
    index('txn_source_quote_idx').on(t.sourceQuoteId),
    index('txn_source_proposal_idx').on(t.sourceProposalId),
    index('txn_partner_platform_idx').on(t.partnerPlatformId).where(sql`${t.partnerPlatformId} is not null`),
    // Guards the race in materialize()/materializeDebtInstallments(): two
    // concurrent calls both seeing "period missing" before either INSERT
    // commits used to be able to double-insert the same pending occurrence.
    // NULLs are never equal to each other in Postgres, so legacy rows
    // materialized before occurrencePeriod existed (occurrence_period is
    // null) never conflict with one another.
    uniqueIndex('txn_forecast_occurrence_uq')
      .on(t.forecastId, t.occurrencePeriod)
      .where(sql`${t.forecastId} is not null`),
    uniqueIndex('txn_debt_occurrence_uq')
      .on(t.debtId, t.occurrencePeriod)
      .where(sql`${t.debtId} is not null`),
    uniqueIndex('txn_external_id_uq').on(t.externalId).where(sql`${t.externalId} is not null`),
    index('txn_needs_review_idx').on(t.needsReview).where(sql`${t.needsReview}`),
  ],
)

/* ------------------------------------------------------------------ *
 * Debt
 * ------------------------------------------------------------------ */
export const debts = pgTable(
  'debts',
  {
    id: id(),
    name: text('name').notNull(),
    kind: debtKindEnum('kind').notNull().default('credit_card'),
    institution: text('institution'),
    principalCents: int('principal_cents').notNull().default(0),
    /** annual nominal rate in basis points: 1200 = 12.00% a.a. */
    aprBps: int('apr_bps').notNull().default(0),
    minimumPaymentCents: int('minimum_payment_cents').notNull().default(0),
    scheduledPaymentCents: int('scheduled_payment_cents').notNull().default(0),
    dueDay: int('due_day').notNull().default(10),
    /** total parcelas in the contract — null for revolving debt (cartão, cheque especial) that has none */
    installmentCount: int('installment_count'),
    /** optional last period a revolving debt still materializes a pendency for — mirrors cashFlowForecasts.endPeriod */
    endPeriod: text('end_period'),
    accountId: int('account_id').references(() => accounts.id),
    /**
     * A âncora FIXA da parcela 0 de uma dívida parcelada (YYYY-MM-DD, dia
     * ignorado) — `materializeDebtInstallments` indexa toda parcela a
     * partir daqui, nunca a partir de "hoje" nem recomputado das linhas
     * que ainda existem (bug corrigido em 07/09/2026: apagar a parcela
     * mais antiga movia essa âncora e fabricava uma parcela extra fora do
     * contrato). Preenchido no cadastro; nulo só em dívida antiga de antes
     * desta coluna existir de verdade, hoje corrigida por migração.
     */
    openedOn: text('opened_on'),
    /**
     * Contrato amortizado (decisions/0041): `sac` ou `price` fazem cada
     * parcela sair do cronograma e o saldo ser o do cronograma depois das
     * parcelas pagas. Nulo = parcela fixa e pagamento inteiro abatendo o
     * saldo, o comportamento de toda dívida anterior a esta coluna.
     */
    amortization: amortizationSystemEnum('amortization'),
    /** Seguros e taxas somados a cada parcela de um contrato amortizado; não entram em juros nem amortização. */
    monthlyFeesCents: int('monthly_fees_cents').notNull().default(0),
    /** TAG padrão das parcelas pendentes que a dívida materializa (specs/debt-v2), para o grupo do Orçamento */
    categoryId: int('category_id').references(() => categories.id, { onDelete: 'set null' }),
    /**
     * Paga dentro da fatura deste cartão (specs/personal-picture): conta uma
     * vez no Endividamento e não gera pendência na conta.
     */
    paidViaCardId: int('paid_via_card_id').references((): AnyPgColumn => creditCards.id, { onDelete: 'set null' }),
    closedOn: text('closed_on'),
    /** nulo nas ativas e nas encerradas antes desta coluna */
    closedReason: debtClosedReasonEnum('closed_reason'),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('debts_account_idx').on(t.accountId),
    index('debts_category_idx').on(t.categoryId),
    index('debts_paid_via_card_idx').on(t.paidViaCardId),
  ],
)

/**
 * Acordo que substituiu dívidas (specs/debt-v2): `debtId` é o acordo,
 * `originDebtId` cada dívida que ele encerrou, com o saldo dela no dia.
 */
export const debtRenegotiations = pgTable(
  'debt_renegotiations',
  {
    id: id(),
    debtId: int('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    originDebtId: int('origin_debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    originBalanceCents: int('origin_balance_cents').notNull(),
    agreedOn: text('agreed_on').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('debt_renegotiation_origin_uq').on(t.originDebtId), index('debt_renegotiation_debt_idx').on(t.debtId)],
)

/**
 * A foto do mês (specs/personal-picture): score e patrimônio pessoal,
 * gravados pela rotina diária; a última gravação do mês é a foto dele.
 */
export const monthlySnapshots = pgTable(
  'monthly_snapshots',
  {
    id: id(),
    period: text('period').notNull(),
    scoreBps: int('score_bps'),
    netWorthCents: int('net_worth_cents').notNull(),
    companyCents: int('company_cents').notNull().default(0),
    debtCents: int('debt_cents').notNull().default(0),
    details: jsonb('details').notNull().default({}),
    takenAt: text('taken_at').notNull().default(now),
  },
  (t) => [uniqueIndex('monthly_snapshot_period_uq').on(t.period)],
)

/** Balance history, so the debt trend is measured rather than guessed. */
export const debtSnapshots = pgTable(
  'debt_snapshots',
  {
    id: id(),
    debtId: int('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    asOf: text('as_of').notNull(),
    balanceCents: int('balance_cents').notNull(),
  },
  (t) => [uniqueIndex('debt_snapshot_uq').on(t.debtId, t.asOf)],
)

/**
 * The payment ledger — a log of real events (parcela paga, novo uso/
 * saque) the UI can show and count, entirely separate from
 * `debt_snapshots` (the measured balance).
 */
export const debtPayments = pgTable(
  'debt_payments',
  {
    id: id(),
    debtId: int('debt_id')
      .notNull()
      .references(() => debts.id, { onDelete: 'cascade' }),
    kind: debtPaymentKindEnum('kind').notNull().default('payment'),
    paidOn: text('paid_on').notNull(),
    amountCents: int('amount_cents').notNull(),
    notes: text('notes'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('debt_payments_debt_idx').on(t.debtId, t.paidOn)],
)

/* ------------------------------------------------------------------ *
 * Credit cards
 * ------------------------------------------------------------------ */
export const creditCards = pgTable(
  'credit_cards',
  {
    id: id(),
    name: text('name').notNull(),
    institution: text('institution'),
    /** the checking account whose statement pays this card's bill */
    accountId: int('account_id').references(() => accounts.id),
    creditLimitCents: int('credit_limit_cents').notNull().default(0),
    closingDay: int('closing_day').notNull().default(1),
    dueDay: int('due_day').notNull().default(10),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('credit_cards_account_idx').on(t.accountId)],
)

export const creditCardSnapshots = pgTable(
  'credit_card_snapshots',
  {
    id: id(),
    cardId: int('card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    asOf: text('as_of').notNull(),
    availableLimitCents: int('available_limit_cents').notNull(),
  },
  (t) => [uniqueIndex('credit_card_snapshot_uq').on(t.cardId, t.asOf)],
)

/**
 * Resumo do cartão vindo do Meu Pluggy (specs/card-summary-sync,
 * decisions/0044). Nenhuma compra vira lançamento: só limite, saldo,
 * faturas fechadas e o resumo por mês.
 */
export const cardConnections = pgTable(
  'card_connections',
  {
    id: id(),
    creditCardId: int('credit_card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    providerItemId: text('provider_item_id').notNull(),
    providerAccountId: text('provider_account_id').notNull(),
    providerAccountLabel: text('provider_account_label').notNull().default(''),
    /** saldo atual da fatura (`balance` da conta de cartão) */
    balanceCents: int('balance_cents'),
    /** disponível informado pelo banco; nulo quando vem 0 sem fazer sentido */
    availableCents: int('available_cents'),
    minimumPaymentCents: int('minimum_payment_cents'),
    dueDate: text('due_date'),
    lastSyncedAt: text('last_synced_at'),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('card_connections_provider_account_uq').on(t.providerAccountId),
    uniqueIndex('card_connections_card_uq').on(t.creditCardId),
  ],
)

export const cardBills = pgTable(
  'card_bills',
  {
    id: id(),
    creditCardId: int('credit_card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    providerBillId: text('provider_bill_id').notNull(),
    dueDate: text('due_date').notNull(),
    closingDate: text('closing_date'),
    totalCents: int('total_cents').notNull(),
    minimumCents: int('minimum_cents'),
    /** encargos da fatura, fora `OTHER` (saldo levado) */
    financeChargesCents: int('finance_charges_cents').notNull().default(0),
    financeCharges: jsonb('finance_charges'),
    syncedAt: text('synced_at').notNull().default(now),
  },
  (t) => [uniqueIndex('card_bills_provider_uq').on(t.providerBillId), index('card_bills_card_idx').on(t.creditCardId)],
)

/** Por cartão e mês de fatura: o já lançado, as parcelas projetadas e os encargos. Refeita a cada sincronização. */
export const cardMonths = pgTable(
  'card_months',
  {
    id: id(),
    creditCardId: int('credit_card_id')
      .notNull()
      .references(() => creditCards.id, { onDelete: 'cascade' }),
    period: text('period').notNull(),
    postedCents: int('posted_cents').notNull().default(0),
    projectedCents: int('projected_cents').notNull().default(0),
    chargesCents: int('charges_cents').notNull().default(0),
    installmentPurchases: int('installment_purchases').notNull().default(0),
  },
  (t) => [uniqueIndex('card_months_uq').on(t.creditCardId, t.period)],
)

/* ------------------------------------------------------------------ *
 * Monthly goals
 * ------------------------------------------------------------------ */
export const monthlyGoals = pgTable(
  'monthly_goals',
  {
    id: id(),
    /** YYYY-MM */
    period: text('period').notNull(),
    incomeTargetCents: int('income_target_cents'),
    spendCapCents: int('spend_cap_cents'),
    /** basis points: 2000 = 20% */
    savingsRateTargetBps: int('savings_rate_target_bps'),
    note: text('note'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('monthly_goals_period_uq').on(t.period)],
)

/** Grupos do orçamento por % da renda (specs/budget-groups). */
export const budgetGroups = pgTable('budget_groups', {
  id: id(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  sortOrder: int('sort_order').notNull().default(0),
  source: budgetGroupSourceEnum('source').notNull().default('categories'),
  archived: boolean('archived').notNull().default(false),
  createdAt: text('created_at').notNull().default(now),
})

/**
 * Os % de cada grupo, válidos a partir de `effectivePeriod` (YYYY-MM). O mês
 * M usa o plano de maior período ≤ M: mudar os % nunca reescreve o passado.
 */
export const budgetPlans = pgTable(
  'budget_plans',
  {
    id: id(),
    effectivePeriod: text('effective_period').notNull(),
    /** `[{ groupId, targetBps }]`, soma 10000 */
    allocations: jsonb('allocations').notNull(),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('budget_plans_period_uq').on(t.effectivePeriod)],
)

export const categoryCaps = pgTable(
  'category_caps',
  {
    id: id(),
    period: text('period').notNull(),
    categoryId: int('category_id')
      .notNull()
      .references(() => categories.id, { onDelete: 'cascade' }),
    capCents: int('cap_cents').notNull(),
  },
  (t) => [index('category_caps_category_idx').on(t.categoryId), uniqueIndex('category_caps_uq').on(t.period, t.categoryId)],
)

/* ------------------------------------------------------------------ *
 * Investments
 * ------------------------------------------------------------------ */
export const assets = pgTable(
  'assets',
  {
    id: id(),
    name: text('name').notNull(),
    ticker: text('ticker'),
    assetClass: assetClassKindEnum('asset_class').notNull().default('stocks'),
    /** BRAPI's summaryProfile.sector (e.g. "Energia", "Bancos") — populated on quote refresh, null until then */
    sector: text('sector'),
    currency: text('currency').notNull().default('BRL'),
    accountId: int('account_id').references(() => accounts.id),
    /** counts toward the emergency-reserve progress (e.g. a CDB/Tesouro Selic held as reserve) */
    countsTowardReserve: boolean('counts_toward_reserve').notNull().default(false),
    /**
     * Ativo separado para uma meta (decisions/0041). Exclusivo com
     * `countsTowardReserve`; meta sem ativo ligado mede a carteira inteira.
     */
    goalId: int('goal_id').references((): AnyPgColumn => investmentGoals.id, { onDelete: 'set null' }),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('assets_account_idx').on(t.accountId),
    uniqueIndex('assets_name_uq').on(t.name),
    index('assets_goal_idx').on(t.goalId),
  ],
)

/**
 * Singleton settings row (id is always 1) — o único lugar no app inteiro
 * com um nome de exibição e o "tipo de uso" (specs/dashboard, saudação da
 * Home). `displayName` null é o padrão (saudação sem nome, nunca um
 * placeholder inventado); `accountType` começa em `freelancer` pra não
 * mudar o comportamento de quem já usa o produto hoje.
 */
export const profileSettings = pgTable(
  'profile_settings',
  {
    id: singletonId(),
    displayName: text('display_name'),
    accountType: accountTypeEnum('account_type').notNull().default('freelancer'),
  },
  () => [check('profile_settings_singleton', sql`id = 1`)],
)

/**
 * Singleton settings row (id is always 1) — the reserve TARGET is a
 * multiple of monthly cost of living, computed fresh from real expense
 * data rather than stored, so it tracks spending as it changes.
 */
export const emergencyReserveSettings = pgTable(
  'emergency_reserve_settings',
  {
    id: singletonId(),
    /** months of living cost to hold: 6, 12, or 24 */
    multiple: int('multiple').notNull().default(6),
    lookbackMonths: int('lookback_months').notNull().default(3),
    /** overrides the computed average when set; null means "use the computed average" */
    manualLivingCostCents: int('manual_living_cost_cents'),
  },
  () => [check('emergency_reserve_settings_singleton', sql`id = 1`)],
)

/** Meta mensal de proventos (dividendos/JSCP), comparada contra o total pago dos últimos 12 meses. Null = sem meta configurada. */
export const passiveIncomeSettings = pgTable(
  'passive_income_settings',
  {
    id: singletonId(),
    monthlyTargetCents: int('monthly_target_cents'),
  },
  () => [check('passive_income_settings_singleton', sql`id = 1`)],
)

/**
 * A recurring retainer or an already-agreed installment deal — the
 * template that materializes real rows into `transactions` (pending =
 * true) for every future occurrence, rather than a separate preview.
 */
export const cashFlowForecasts = pgTable(
  'cash_flow_forecasts',
  {
    id: id(),
    description: text('description').notNull(),
    kind: forecastKindEnum('kind').notNull().default('recurring'),
    amountCents: int('amount_cents').notNull(),
    /** the account this is expected to post to once real */
    accountId: int('account_id').references(() => accounts.id),
    categoryId: int('category_id').references(() => categories.id, { onDelete: 'set null' }),
    /** YYYY-MM of the first occurrence (recurring) or installment #1 (installment) */
    startPeriod: text('start_period').notNull(),
    /** day of month the money is expected to land */
    dueDay: int('due_day').notNull().default(1),
    /** total parcelas — null for recurring, which has no end */
    installmentCount: int('installment_count'),
    /** how many parcelas are already confirmed/received, e.g. 1 of 3 */
    installmentsRealized: int('installments_realized').notNull().default(0),
    /** optional last period for a recurring entry that has a known end */
    endPeriod: text('end_period'),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    /** the approved quote this recurring forecast was created from, if any — same shape/purpose as transactions.sourceQuoteId */
    sourceQuoteId: int('source_quote_id').references(() => projectQuotes.id, { onDelete: 'set null' }),
    /** o negócio recorrente ganho que criou esta previsão, se criou */
    sourceDealId: int('source_deal_id').references(() => deals.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('cash_flow_forecasts_account_idx').on(t.accountId),
    index('cash_flow_forecasts_category_idx').on(t.categoryId),
    index('cash_flow_forecasts_source_quote_idx').on(t.sourceQuoteId),
  ],
)

/** A suggested (pending, real) pair the user said is NOT a match. */
export const reconciliationDismissals = pgTable(
  'reconciliation_dismissals',
  {
    id: id(),
    // Sem FK de propósito: referencia a linha "pending" genérica
    // (transaction OU forecast), não uma tabela só.
    pendingId: int('pending_id').notNull(),
    matchId: int('match_id').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('reconciliation_dismissals_uq').on(t.pendingId, t.matchId)],
)

/**
 * O usuário disse que esta assinatura de comerciante NÃO é uma assinatura
 * recorrente (ou já confirmou e virou `cashFlowForecasts` — nesse caso
 * também entra aqui, pra não sugerir de novo o que já foi aceito). Item 8
 * do backlog de 07/09/2026: sugestão nunca vira previsão sozinha
 * (decisions/0003), mesmo padrão de `reconciliationDismissals` acima.
 */
export const subscriptionDismissals = pgTable('subscription_dismissals', {
  signature: text('signature').primaryKey(),
  createdAt: text('created_at').notNull().default(now),
})

/** A recurring/installment occurrence the user explicitly deleted — not "not yet materialized" but "never happening". */
export const skippedOccurrences = pgTable(
  'skipped_occurrences',
  {
    id: id(),
    forecastId: int('forecast_id').references(() => cashFlowForecasts.id, { onDelete: 'cascade' }),
    debtId: int('debt_id').references(() => debts.id, { onDelete: 'cascade' }),
    /** YYYY-MM */
    period: text('period').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('skipped_occurrences_debt_idx').on(t.debtId),
    // Split in two, both partial: a plain unique index on (forecastId,
    // debtId, period) never fires here, because forecastId/debtId are
    // nullable and every real row has exactly one of them null — Postgres
    // never treats two NULLs as equal, so the old single index gave false
    // confidence while never actually deduping (found in the 28/08/2026
    // review, same defect the txn_*_occurrence_uq indexes below had).
    uniqueIndex('skipped_occurrences_forecast_uq')
      .on(t.forecastId, t.period)
      .where(sql`${t.forecastId} is not null`),
    uniqueIndex('skipped_occurrences_debt_uq')
      .on(t.debtId, t.period)
      .where(sql`${t.debtId} is not null`),
  ],
)

/**
 * "Revisei a DRE deste mês" — o único estado do checklist de fechamento
 * mensal (estudo de viabilidade #7, 29/08/2026) que não é derivado de
 * outra tabela. Existência de uma linha para o período = revisado.
 */
export const monthlyClosingReviews = pgTable(
  'monthly_closing_reviews',
  {
    id: id(),
    /** YYYY-MM */
    period: text('period').notNull(),
    reviewedAt: text('reviewed_at').notNull().default(now),
  },
  (t) => [uniqueIndex('monthly_closing_reviews_period_uq').on(t.period)],
)

/** Contributions and withdrawals — the "contributed capital" line. */
export const assetTrades = pgTable(
  'asset_trades',
  {
    id: id(),
    assetId: int('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    kind: tradeKindEnum('kind').notNull().default('buy'),
    tradedOn: text('traded_on').notNull(),
    quantity: doublePrecision('quantity').notNull().default(0),
    unitPriceCents: int('unit_price_cents').notNull().default(0),
    feesCents: int('fees_cents').notNull().default(0),
    /** Só para kind='dividend': decide a tributação (JSCP 15% retido, Dividendos isento). Null para buy/sell. */
    dividendType: dividendTypeEnum('dividend_type'),
    /** "Data Com" — data-limite pra ter direito ao provento. Opcional mesmo para dividend. */
    exDate: text('ex_date'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('asset_trades_asset_idx').on(t.assetId, t.tradedOn)],
)

/** Marks to market — the "portfolio value" line. */
export const assetValuations = pgTable(
  'asset_valuations',
  {
    id: id(),
    assetId: int('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    asOf: text('as_of').notNull(),
    unitPriceCents: int('unit_price_cents').notNull(),
  },
  (t) => [uniqueIndex('asset_valuations_uq').on(t.assetId, t.asOf)],
)

/**
 * Monthly return of the portfolio's benchmarks — CDI/IPCA from the
 * Banco Central's SGS API and B3 index proxies approximated from the
 * ETF that tracks each one via BRAPI.
 */
export const benchmarkReturns = pgTable(
  'benchmark_returns',
  {
    id: id(),
    code: benchmarkCodeEnum('code').notNull(),
    period: text('period').notNull(),
    returnBps: int('return_bps').notNull(),
    source: benchmarkSourceEnum('source').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('benchmark_returns_uq').on(t.code, t.period)],
)

export const investmentGoals = pgTable('investment_goals', {
  id: id(),
  name: text('name').notNull(),
  targetValueCents: int('target_value_cents').notNull().default(0),
  targetDate: text('target_date'),
  monthlyContributionCents: int('monthly_contribution_cents').notNull().default(0),
  /** expected annual return, basis points */
  expectedReturnBps: int('expected_return_bps').notNull().default(800),
  /**
   * retirement | buy_property | financial_independence | children_education | travel
   * — purely an organizing label; never read by suggestContribution or any
   * other calculation (decisions/0010). Null when the user leaves it unset.
   */
  purpose: investmentGoalPurposeEnum('purpose'),
  active: boolean('active').notNull().default(true),
  createdAt: text('created_at').notNull().default(now),
})

/**
 * Plano de compra de imóvel: premissas de uma meta `buy_property`
 * (specs/property-plan). As contas moram em `shared/propertyPlan.ts`.
 */
export const propertyPlans = pgTable(
  'property_plans',
  {
    id: id(),
    goalId: int('goal_id')
      .notNull()
      .references(() => investmentGoals.id, { onDelete: 'cascade' }),
    priceCents: int('price_cents').notNull(),
    appreciationBps: int('appreciation_bps').notNull().default(400),
    downPaymentBps: int('down_payment_bps').notNull().default(2000),
    /** `[{ label, kind: 'pct' | 'fixed', value }]`: bps quando pct, centavos quando fixed. */
    costs: jsonb('costs').notNull(),
    otherResourcesCents: int('other_resources_cents').notNull().default(0),
    financingRateBps: int('financing_rate_bps').notNull().default(1100),
    termMonths: int('term_months').notNull().default(360),
    system: amortizationSystemEnum('system').notNull().default('sac'),
    monthlyFeesCents: int('monthly_fees_cents').notNull().default(0),
    /** Renda informada; nulo usa a renda típica do app. */
    incomeOverrideCents: int('income_override_cents'),
    incomeLimitBps: int('income_limit_bps').notNull().default(3000),
    /** Gasto que some depois da compra (ex.: aluguel), descontado do custo de vida da reserva. */
    expenseReliefCents: int('expense_relief_cents').notNull().default(0),
    status: propertyPlanStatusEnum('status').notNull().default('planning'),
    debtId: int('debt_id').references(() => debts.id, { onDelete: 'set null' }),
    assetId: int('asset_id').references(() => assets.id, { onDelete: 'set null' }),
    purchasedOn: text('purchased_on'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('property_plans_goal_uq').on(t.goalId)],
)

export const targetAllocations = pgTable(
  'target_allocations',
  {
    id: id(),
    goalId: int('goal_id').references(() => investmentGoals.id, { onDelete: 'cascade' }),
    assetClass: assetClassKindEnum('asset_class').notNull(),
    /** basis points of the portfolio: 3000 = 30% */
    targetBps: int('target_bps').notNull(),
  },
  (t) => [
    // Split in two, both partial: `goalId is null` means "global policy"
    // (a real, used case, not an absence of one) — a plain unique index on
    // (goalId, assetClass) never fires for those rows, same NULL-defeats-
    // uniqueness defect as skipped_occurrences above.
    uniqueIndex('target_alloc_goal_uq')
      .on(t.goalId, t.assetClass)
      .where(sql`${t.goalId} is not null`),
    uniqueIndex('target_alloc_global_uq')
      .on(t.assetClass)
      .where(sql`${t.goalId} is null`),
  ],
)

/* ------------------------------------------------------------------ *
 * Resistance scoring ("Diagrama do Cerrado") — a yes/no questionnaire
 * per asset class.
 * ------------------------------------------------------------------ */
export const criteria = pgTable(
  'criteria',
  {
    id: id(),
    assetClass: assetClassKindEnum('asset_class').notNull(),
    label: text('label').notNull(),
    sortOrder: int('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('criteria_class_idx').on(t.assetClass)],
)

export const assetCriteriaAnswers = pgTable(
  'asset_criteria_answers',
  {
    id: id(),
    assetId: int('asset_id')
      .notNull()
      .references(() => assets.id, { onDelete: 'cascade' }),
    criteriaId: int('criteria_id')
      .notNull()
      .references(() => criteria.id, { onDelete: 'cascade' }),
    checked: boolean('checked').notNull(),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('asset_criteria_answers_asset_idx').on(t.assetId),
    index('asset_criteria_answers_criteria_idx').on(t.criteriaId),
    uniqueIndex('asset_criteria_uq').on(t.assetId, t.criteriaId),
  ],
)

/* ------------------------------------------------------------------ *
 * Financial-health parameters — the ONLY thing the intelligence layer
 * stores (decisions/0010). Singleton row, id always 1.
 * ------------------------------------------------------------------ */
export const financialHealthSettings = pgTable(
  'financial_health_settings',
  {
    id: singletonId(),
    weightLiquidity: int('weight_liquidity').notNull().default(20),
    weightDebt: int('weight_debt').notNull().default(20),
    weightSpending: int('weight_spending').notNull().default(20),
    weightReserve: int('weight_reserve').notNull().default(20),
    weightAllocation: int('weight_allocation').notNull().default(20),
    costLookbackMonths: int('cost_lookback_months').notNull().default(3),
    riskCardShareBps: int('risk_card_share_bps').notNull().default(3500),
    riskReserveCoverageBps: int('risk_reserve_coverage_bps').notNull().default(10_000),
    riskAllocationDriftBps: int('risk_allocation_drift_bps').notNull().default(1_000),
    riskSpendingCapBps: int('risk_spending_cap_bps').notNull().default(10_000),
    riskDebtToIncomeBps: int('risk_debt_to_income_bps').notNull().default(3_000),
    riskPositiveMarginBps: int('risk_positive_margin_bps').notNull().default(2_000),
  },
  () => [check('financial_health_settings_singleton', sql`id = 1`)],
)

/**
 * Financial-engine parameters, same singleton shape and reason as
 * `financial_health_settings` (decisions/0010).
 */
export const financialEngineSettings = pgTable(
  'financial_engine_settings',
  {
    id: singletonId(),
    /** which account holds the PJ books; null reads the whole ledger */
    pjAccountId: int('pj_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** which account receives the pró-labore; null disables the paired-flow derivation */
    pfAccountId: int('pf_account_id').references(() => accounts.id, { onDelete: 'set null' }),
    /** overrides the derived pró-labore; null keeps deriving it from the ledger */
    proLaboreCents: int('pro_labore_cents'),
    /**
     * Overrides the "Investimento" destination's target in `availableForAllocation`
     * (default: sum of active investment goals' monthly contribution). Added
     * 09/09/2026: the goal-derived sum doesn't reflect what is actually
     * investable this month, and can read as disproportionate against real
     * income — the user asked for a manual number here, same "vazio deriva"
     * shape as `proLaboreCents` above.
     */
    investmentPlannedCents: int('investment_planned_cents'),
    taxRateBps: int('tax_rate_bps').notNull().default(0),
    reservePlannedCents: int('reserve_planned_cents').notNull().default(0),
    marginCents: int('margin_cents').notNull().default(0),
    /* Minha empresa (MEI), decisions/0043. */
    /** DAS mensal; nulo = o último DAS pago encontrado na conta PJ */
    dasMonthlyCents: int('das_monthly_cents'),
    /** colchão da PJ em meses de custo fixo, antes da "retirada possível" */
    pjCushionMonths: doublePrecision('pj_cushion_months').notNull().default(2),
    /** teto anual de faturamento do MEI */
    meiAnnualLimitCents: int('mei_annual_limit_cents').notNull().default(8_100_000),
    /** TAGs de DAS; nulo = detecção pelo nome ("imposto", "das") ou dre_group 'tax' */
    dasCategoryIds: jsonb('das_category_ids'),
  },
  (t) => [
    index('financial_engine_settings_pj_account_idx').on(t.pjAccountId),
    index('financial_engine_settings_pf_account_idx').on(t.pfAccountId),
    check('financial_engine_settings_singleton', sql`id = 1`),
  ],
)

/* ------------------------------------------------------------------ *
 * Precificação de projetos (decisions/0012)
 * ------------------------------------------------------------------ */
export const pricingSettings = pgTable(
  'pricing_settings',
  {
    id: singletonId(),
    /** 176 = 22 working days x 8h */
    availableHoursPerMonth: int('available_hours_per_month').notNull().default(176),
    billablePercentageBps: int('billable_percentage_bps').notNull().default(6_000),
  },
  () => [check('pricing_settings_singleton', sql`id = 1`)],
)

export const pricingMultiplierOptions = pgTable(
  'pricing_multiplier_options',
  {
    id: id(),
    dimension: pricingDimensionEnum('dimension').notNull(),
    label: text('label').notNull(),
    description: text('description'),
    /** 10000 = 1.0x */
    multiplierBps: int('multiplier_bps').notNull(),
    sortOrder: int('sort_order').notNull().default(0),
    active: boolean('active').notNull().default(true),
  },
  (t) => [index('pricing_multiplier_dimension_idx').on(t.dimension)],
)

/**
 * A saved quote. The three output numbers are FROZEN at simulation
 * time, never recalculated (decisions/0021).
 */
/* ------------------------------------------------------------------ *
 * Clientes (specs/clientes-e-negocios, fases 2 e 3): lead, empresa ou
 * pessoa, com contatos e os nomes com que pagam no extrato (o LTV lê o
 * dinheiro real). Cotação e orçamento apontam para o cliente por
 * `client_id`; o `client_label` continua sendo o nome que sai no documento.
 * ------------------------------------------------------------------ */
export const clientKindEnum = pgEnum('client_kind', ['lead', 'company', 'person'])
export const clientStatusEnum = pgEnum('client_status', ['active', 'inactive', 'ended', 'archived'])

export const clients = pgTable(
  'clients',
  {
    id: id(),
    name: text('name').notNull(),
    kind: clientKindEnum('kind').notNull().default('company'),
    status: clientStatusEnum('status').notNull().default('active'),
    segment: text('segment'),
    email: text('email'),
    phone: text('phone'),
    /** CPF ou CNPJ, como o usuário digitou */
    document: text('document'),
    website: text('website'),
    /** de onde veio: indicação, rede social, site... */
    source: text('source'),
    description: text('description'),
    /** marcado pelo usuário; a recorrência também é inferida do extrato (services/clients.ts) */
    isRecurring: boolean('is_recurring').notNull().default(false),
    /** Lead ou Qualificado: só vale enquanto a empresa não tem histórico (shared/comercial.ts) */
    lifecycleManual: text('lifecycle_manual').$type<LifecycleManual>().notNull().default('lead'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('clients_name_uq').on(sql`lower(${t.name})`), index('clients_status_idx').on(t.status)],
)

export const clientContacts = pgTable(
  'client_contacts',
  {
    id: id(),
    clientId: int('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    role: text('role'),
    email: text('email'),
    phone: text('phone'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('client_contacts_client_idx').on(t.clientId)],
)

/** Nome do pagador como aparece no extrato, normalizado (`normalizeDescription`). */
export const clientPayerAliases = pgTable(
  'client_payer_aliases',
  {
    id: id(),
    clientId: int('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    alias: text('alias').notNull(),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('client_payer_aliases_uq').on(t.clientId, t.alias)],
)

/** Lançamento escolhido à mão para um cliente: vale mais que o orçamento de origem e o nome do pagador. */
export const clientTransactionLinks = pgTable(
  'client_transaction_links',
  {
    id: id(),
    clientId: int('client_id')
      .notNull()
      .references(() => clients.id, { onDelete: 'cascade' }),
    transactionId: int('transaction_id')
      .notNull()
      .references(() => transactions.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('client_transaction_links_tx_uq').on(t.transactionId), index('client_transaction_links_client_idx').on(t.clientId)],
)

/** Catálogo leve de serviços (fase 3): o item do orçamento pode apontar para um. */
export const serviceCatalog = pgTable(
  'service_catalog',
  {
    id: id(),
    name: text('name').notNull(),
    description: text('description'),
    defaultPriceCents: int('default_price_cents').notNull().default(0),
    active: boolean('active').notNull().default(true),
    sortOrder: int('sort_order').notNull().default(0),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('service_catalog_name_uq').on(sql`lower(${t.name})`)],
)

export const projectQuotes = pgTable(
  'project_quotes',
  {
    id: id(),
    /** "cliente ou projeto": texto livre, o que sai na cotação */
    clientLabel: text('client_label').notNull(),
    /** o cliente da lista, quando ligado (specs/clientes-e-negocios) */
    clientId: int('client_id').references(() => clients.id, { onDelete: 'set null' }),
    /** o negócio de que este documento faz parte (docs/specs/comercial) */
    dealId: int('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    estimatedHours: doublePrecision('estimated_hours').notNull(),
    /** {label, amountCents}[] */
    directCosts: jsonb('direct_costs').notNull().default(sql`'[]'::jsonb`),
    complexityOptionId: int('complexity_option_id').references(() => pricingMultiplierOptions.id, {
      onDelete: 'set null',
    }),
    urgencyOptionId: int('urgency_option_id').references(() => pricingMultiplierOptions.id, { onDelete: 'set null' }),
    clientSizeOptionId: int('client_size_option_id').references(() => pricingMultiplierOptions.id, {
      onDelete: 'set null',
    }),
    usageRightsOptionId: int('usage_rights_option_id').references(() => pricingMultiplierOptions.id, {
      onDelete: 'set null',
    }),
    extraMarginBps: int('extra_margin_bps').notNull().default(0),
    hourlyBaseCents: int('hourly_base_cents').notNull(),
    minimumPriceCents: int('minimum_price_cents').notNull(),
    recommendedPriceCents: int('recommended_price_cents').notNull(),
    /** recommendedPriceCents × 1.3 — a third anchor point, never a fourth price the API lets you approve at (`services/pricing.ts`) */
    premiumPriceCents: int('premium_price_cents').notNull(),
    /** what was actually negotiated at approval — null until approved; approveQuote defaults it to recommendedPriceCents when the user doesn't override it, never silently different from what the ledger transaction actually used */
    actualPriceCents: int('actual_price_cents'),
    /**
     * Condições comerciais, não insumo de cálculo: mudar parcelamento ou
     * a nota de condição não recomputa nenhum dos preços congelados, então
     * seguem editáveis mesmo depois da aprovação (`decisions/0021` trava
     * só os campos que mudariam o preço).
     */
    installments: int('installments').notNull().default(1),
    paymentTerms: text('payment_terms'),
    status: quoteStatusEnum('status').notNull().default('draft'),
    createdAt: text('created_at').notNull().default(now),
    /** Last edit, distinct from createdAt — decisions/0021, an edit recomputes the frozen numbers. */
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('project_quotes_complexity_idx').on(t.complexityOptionId),
    index('project_quotes_urgency_idx').on(t.urgencyOptionId),
    index('project_quotes_client_size_idx').on(t.clientSizeOptionId),
    index('project_quotes_usage_rights_idx').on(t.usageRightsOptionId),
    index('project_quotes_client_idx').on(t.clientId),
  ],
)

/* ------------------------------------------------------------------ *
 * Orçamentos de serviço (decisions/0040, specs/service-proposals): o
 * documento que vai ao cliente, separado da cotação, que continua sendo a
 * calculadora. Totais nunca guardados: `shared/proposals.ts` deriva dos
 * itens a cada leitura; só a aprovação congela o valor
 * (`approvedAmountCents`), que é o que foi para as receitas geradas.
 * ------------------------------------------------------------------ */
/** `negotiating` e `paused` (fase 4): os mesmos estágios da cotação, para o fluxo unificado. */
export const proposalStatusEnum = pgEnum('proposal_status', ['draft', 'sent', 'approved', 'rejected', 'negotiating', 'paused'])

export const serviceProposals = pgTable(
  'service_proposals',
  {
    id: id(),
    /** sequencial próprio, exibido como #0001 (default vem de `service_proposal_number_seq`) */
    number: int('number').notNull().default(sql`nextval('service_proposal_number_seq')`),
    title: text('title').notNull(),
    /** texto livre, como em `project_quotes` (decisions/0012): o nome que sai no PDF */
    clientLabel: text('client_label').notNull(),
    /** o cliente da lista, quando ligado (specs/clientes-e-negocios) */
    clientId: int('client_id').references(() => clients.id, { onDelete: 'set null' }),
    /** o negócio de que este documento faz parte (docs/specs/comercial) */
    dealId: int('deal_id').references(() => deals.id, { onDelete: 'set null' }),
    status: proposalStatusEnum('status').notNull().default('draft'),
    /** desconto sobre o subtotal, 10000 = 100% */
    discountBps: int('discount_bps').notNull().default(0),
    validityDays: int('validity_days').notNull().default(15),
    installments: int('installments').notNull().default(1),
    paymentTerms: text('payment_terms'),
    deliveryTerms: text('delivery_terms'),
    notes: text('notes'),
    /** primeira vez que o PDF foi compartilhado */
    sentAt: text('sent_at'),
    /** total congelado na aprovação (o que foi para as receitas); nulo fora dela */
    approvedAmountCents: int('approved_amount_cents'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('service_proposals_number_uq').on(t.number),
    index('service_proposals_status_idx').on(t.status),
    index('service_proposals_client_idx').on(t.clientId),
  ],
)

export const serviceProposalItems = pgTable(
  'service_proposal_items',
  {
    id: id(),
    proposalId: int('proposal_id')
      .notNull()
      .references(() => serviceProposals.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    description: text('description'),
    unitPriceCents: int('unit_price_cents').notNull(),
    /** aceita decimais (12,5 horas) */
    quantity: doublePrecision('quantity').notNull().default(1),
    sortOrder: int('sort_order').notNull().default(0),
    /** cotação de onde o preço veio, se veio; apagar a cotação não muda o item */
    sourceQuoteId: int('source_quote_id').references(() => projectQuotes.id, { onDelete: 'set null' }),
    /** serviço do catálogo, se escolhido de lá; o título e o preço continuam editáveis no item */
    serviceId: int('service_id').references(() => serviceCatalog.id, { onDelete: 'set null' }),
  },
  (t) => [
    index('service_proposal_items_proposal_idx').on(t.proposalId),
    index('service_proposal_items_quote_idx').on(t.sourceQuoteId),
    index('service_proposal_items_service_idx').on(t.serviceId),
  ],
)

/** Quem emite o orçamento: o cabeçalho do PDF. Uma linha só. */
export const proposalIssuerSettings = pgTable(
  'proposal_issuer_settings',
  {
    id: singletonId(),
    businessName: text('business_name'),
    /** CPF ou CNPJ, só dígitos */
    document: text('document'),
    email: text('email'),
    phone: text('phone'),
    /** caminho no bucket privado `proposal-assets` do Storage */
    logoPath: text('logo_path'),
    defaultValidityDays: int('default_validity_days').notNull().default(15),
  },
  () => [check('proposal_issuer_settings_singleton', sql`id = 1`)],
)

/* ------------------------------------------------------------------ *
 * Usage events — tela aberta, ação-chave feita, erro exibido ao
 * usuário. Base para melhoria contínua de UX/UI: o quê e onde, nunca
 * conteúdo financeiro nem clique a clique.
 * ------------------------------------------------------------------ */
export const usageEventKindEnum = pgEnum('usage_event_kind', ['view', 'action', 'error'])

export const usageEvents = pgTable(
  'usage_events',
  {
    id: id(),
    occurredAt: text('occurred_at').notNull().default(now),
    /** id aleatório gerado no navegador (localStorage), não é identidade de usuário — só agrupa eventos da mesma aba/sessão. */
    sessionId: text('session_id').notNull(),
    /** página/área do app, ex. "dashboard", "pricing", "transactions" */
    feature: text('feature').notNull(),
    kind: usageEventKindEnum('kind').notNull(),
    /** rótulo específico do evento, ex. "quote_created", "csv_commit", "validation_error" */
    name: text('name').notNull(),
    detail: jsonb('detail'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('usage_events_feature_idx').on(t.feature),
    index('usage_events_occurred_at_idx').on(t.occurredAt),
    index('usage_events_kind_idx').on(t.kind),
  ],
)

/* ------------------------------------------------------------------ *
 * Receita de parceiros — comissões de plataforma (Wbuy, Hostinger,
 * Nuvemshop, Adobe) que acumulam saldo INTERNO na plataforma até bater
 * um mínimo de saque, e só viram dinheiro de verdade quando sacadas.
 *
 * Duas tabelas de domínio, nenhum ledger paralelo e nenhum saldo
 * gravado. A relação com `transactions` é a mesma que `projectQuotes`
 * tem: o valor acumula no domínio e a REALIZAÇÃO (o saque, como a
 * aprovação de uma cotação) é que escreve a linha real no ledger, na
 * conta de destino que o usuário escolher.
 * ------------------------------------------------------------------ */
export const partnerPlatforms = pgTable(
  'partner_platforms',
  {
    id: id(),
    name: text('name').notNull(),
    /**
     * Mínimo de saque da plataforma, editável a qualquer momento — é uma
     * regra do parceiro, não um dado histórico. Zero significa "sem
     * mínimo", e nesse caso a barra de progresso não tem o que medir.
     */
    minWithdrawalCents: int('min_withdrawal_cents').notNull().default(0),
    notes: text('notes'),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [uniqueIndex('partner_platforms_name_uq').on(sql`lower(${t.name})`)],
)

/**
 * Log de competência: o que a plataforma passou a DEVER, com data e valor.
 *
 * Não é um lançamento, e não deve virar um: esse dinheiro não está em
 * conta nenhuma até o saque, então uma linha em `transactions` aqui
 * inflaria saldo e receita de um mês em que nada entrou. O saldo da
 * plataforma é `sum(amount_cents)` daqui menos o que já foi sacado —
 * sempre derivado, nunca uma coluna (`architecture.md`, "Derivação em vez
 * de saldo guardado").
 */
export const partnerCommissions = pgTable(
  'partner_commissions',
  {
    id: id(),
    platformId: int('platform_id')
      .notNull()
      .references(() => partnerPlatforms.id, { onDelete: 'cascade' }),
    /** ISO date YYYY-MM-DD — ordena cronologicamente como texto, igual `postedOn` */
    earnedOn: text('earned_on').notNull(),
    amountCents: int('amount_cents').notNull(),
    notes: text('notes'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    index('partner_commissions_platform_idx').on(t.platformId, t.earnedOn),
    index('partner_commissions_earned_idx').on(t.earnedOn),
  ],
)

/* ------------------------------------------------------------------ *
 * Open Finance (docs/specs/open-finance-sync, decisions/0038)
 *
 * Uma linha por conta do provedor ligada a uma conta do app. A
 * sincronização só produz um lote de importação (`importBatches` +
 * `stagedTransactions`), igual a um CSV: nada entra no ledger sem revisão.
 * ------------------------------------------------------------------ */
export const bankConnections = pgTable(
  'bank_connections',
  {
    id: id(),
    accountId: int('account_id')
      .notNull()
      .references(() => accounts.id, { onDelete: 'cascade' }),
    provider: text('provider').notNull().default('pluggy'),
    /** Conexão no provedor (item da Pluggy): uma por banco. */
    providerItemId: text('provider_item_id').notNull(),
    /** Conta dentro da conexão. Cada conta do provedor liga a uma conta do app, no máximo. */
    providerAccountId: text('provider_account_id').notNull(),
    /** Como o provedor descreve a conta (banco, tipo, final), só para a tela. */
    providerAccountLabel: text('provider_account_label').notNull().default(''),
    /**
     * Primeiro dia que a sincronização lê (YYYY-MM-DD). Na criação, é o dia
     * do último extrato CSV desta conta: o histórico que já veio por CSV
     * fica intacto, e o próprio dia de corte passa pela checagem de
     * duplicado por data e valor.
     */
    syncFrom: text('sync_from').notNull(),
    lastSyncedAt: text('last_synced_at'),
    /** Quantas transações novas a última sincronização mandou para revisão. */
    lastSyncCount: int('last_sync_count'),
    lastError: text('last_error'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('bank_connections_provider_account_uq').on(t.provider, t.providerAccountId),
    index('bank_connections_account_idx').on(t.accountId),
  ],
)

/* ------------------------------------------------------------------ *
 * Assistente em linguagem natural (docs/specs/assistente, seção C)
 *
 * Uma linha por proposta: a frase, o que o modelo propôs, o que o `apply`
 * gravou (com o antes/depois de cada ação) e o estado. É a auditoria e a
 * fonte do Desfazer; o servidor aplica SÓ o que está aqui, nunca o corpo do
 * navegador. Sem coluna nova em `transactions`: o comentário usa `notes`.
 * ------------------------------------------------------------------ */
export const assistantActions = pgTable(
  'assistant_actions',
  {
    id: id(),
    proposalId: uuid('proposal_id').notNull(),
    conversationId: uuid('conversation_id'),
    phrase: text('phrase').notNull(),
    /** { summary, actions: ProposedAction[], questions: string[] } */
    proposal: jsonb('proposal').notNull(),
    /**
     * entradas aplicadas, cada uma com o antes e o depois, o `batch` (o undoToken do
     * apply que a gravou) e `undone`; vários apply por proposta somam entradas; nulo até o primeiro
     */
    applied: jsonb('applied'),
    status: assistantActionStatusEnum('status').notNull().default('proposed'),
    createdAt: timestamp('created_at', { withTimezone: true, mode: 'string' }).notNull().defaultNow(),
    appliedAt: timestamp('applied_at', { withTimezone: true, mode: 'string' }),
    undoneAt: timestamp('undone_at', { withTimezone: true, mode: 'string' }),
  },
  (t) => [
    uniqueIndex('assistant_actions_proposal_uq').on(t.proposalId),
    index('assistant_actions_created_idx').on(t.createdAt),
  ],
)

/* ------------------------------------------------------------------ *
 * Tarefas financeiras (docs/specs/tarefas-comercial-contador, fase 1).
 * As automáticas são calculadas na leitura; aqui só as manuais e o "feito".
 * ------------------------------------------------------------------ */
/** `group`: a tarefa principal, que só junta subtarefas (não vence, não vira evento). */
export const taskKindEnum = pgEnum('task_kind', ['custom', 'nf', 'group'])
/** `weekly`: `due_day` é o dia da semana, 1 (segunda) a 7 (domingo). */
export const taskRecurrenceEnum = pgEnum('task_recurrence', ['once', 'monthly', 'yearly', 'weekly'])

export const tasks = pgTable(
  'tasks',
  {
    id: id(),
    /** a tarefa principal (kind = group) desta subtarefa; um nível só */
    parentId: int('parent_id').references((): AnyPgColumn => tasks.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    kind: taskKindEnum('kind').notNull().default('custom'),
    clientId: int('client_id').references(() => clients.id, { onDelete: 'set null' }),
    amountCents: int('amount_cents'),
    notes: text('notes'),
    recurrence: taskRecurrenceEnum('recurrence').notNull().default('once'),
    dueOn: text('due_on'),
    dueDay: int('due_day'),
    dueMonth: int('due_month'),
    startsOn: text('starts_on'),
    endsOn: text('ends_on'),
    active: boolean('active').notNull().default(true),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [index('tasks_active_idx').on(t.active), index('tasks_client_idx').on(t.clientId), index('tasks_parent_idx').on(t.parentId)],
)

export const taskCompletions = pgTable(
  'task_completions',
  {
    id: id(),
    taskKey: text('task_key').notNull(),
    status: text('status').notNull().default('done'),
    reference: text('reference'),
    note: text('note'),
    doneAt: text('done_at').notNull().default(now),
  },
  (t) => [uniqueIndex('task_completions_key_uq').on(t.taskKey)],
)

/** Comentários e mudanças de etapa de uma ocorrência (o detalhe da tarefa). */
export const taskNotes = pgTable(
  'task_notes',
  {
    id: id(),
    taskKey: text('task_key').notNull(),
    taskId: int('task_id').references(() => tasks.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull().default('comment'),
    body: text('body'),
    fromStage: text('from_stage'),
    toStage: text('to_stage'),
    createdAt: text('created_at').notNull().default(now),
  },
  (t) => [index('task_notes_key_idx').on(t.taskKey, t.createdAt), index('task_notes_task_idx').on(t.taskId)],
)

/* ------------------------------------------------------------------ *
 * Google Agenda (docs/specs/tarefas-comercial-contador, fase 3)
 * ------------------------------------------------------------------ */
export const googleCalendarConnection = pgTable('google_calendar_connection', {
  id: bigint('id', { mode: 'number' }).primaryKey().default(1),
  email: text('email'),
  refreshToken: text('refresh_token').notNull(),
  calendarId: text('calendar_id').notNull().default('primary'),
  connectedAt: text('connected_at').notNull().default(now),
  lastSyncAt: text('last_sync_at'),
  lastError: text('last_error'),
})

export const googleCalendarEvents = pgTable(
  'google_calendar_events',
  {
    id: id(),
    taskKey: text('task_key').notNull(),
    eventId: text('event_id').notNull(),
    signature: text('signature').notNull(),
    syncedAt: text('synced_at').notNull().default(now),
  },
  (t) => [uniqueIndex('google_calendar_events_key_uq').on(t.taskKey)],
)

/* ------------------------------------------------------------------ *
 * Acesso do contador (docs/specs/tarefas-comercial-contador, fase 5)
 * ------------------------------------------------------------------ */
export const appUsers = pgTable('app_users', {
  userId: uuid('user_id').primaryKey(),
  email: text('email').notNull(),
  role: text('role').notNull().default('accountant'),
  invitedAt: text('invited_at').notNull().default(now),
  revokedAt: text('revoked_at'),
})

/* ------------------------------------------------------------------ *
 * Lista de compras / Mercado (docs/specs/lista-de-compras). O preço não é
 * guardado no produto: último preço, histórico e índice da cesta são
 * derivados dos itens das compras concluídas.
 * ------------------------------------------------------------------ */
export const groceryUnitEnum = pgEnum('grocery_unit', ['un', 'kg', 'L'])
export const groceryTripStatusEnum = pgEnum('grocery_trip_status', ['planning', 'shopping', 'done'])

/** quantidade com 3 casas (1,250 kg); lida como number */
const qty = (name: string) => numeric(name, { precision: 10, scale: 3, mode: 'number' })

export const groceryProducts = pgTable(
  'grocery_products',
  {
    id: id(),
    name: text('name').notNull(),
    /** nome normalizado (core/grocery#normalizeName): evita duplicata */
    nameKey: text('name_key').notNull(),
    unit: groceryUnitEnum('unit').notNull(),
    defaultQty: qty('default_qty').notNull().default(1),
    /** seção do mercado (shared/grocery.ts#GROCERY_SECTIONS); a sugestão por nome fica no app */
    section: text('section').$type<GrocerySection>().notNull().default('outros'),
    archived: boolean('archived').notNull().default(false),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('grocery_products_name_key_key').on(t.nameKey)],
)

export const groceryTrips = pgTable(
  'grocery_trips',
  {
    id: id(),
    status: groceryTripStatusEnum('status').notNull().default('planning'),
    startedAt: text('started_at'),
    /** data da compra (YYYY-MM-DD), gravada ao concluir */
    purchasedOn: text('purchased_on'),
    /** o lançamento real (Open Finance) desta compra; a compra nunca cria lançamento */
    transactionId: int('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('grocery_trips_transaction_id_key').on(t.transactionId)],
)

export const groceryTripItems = pgTable(
  'grocery_trip_items',
  {
    id: id(),
    tripId: int('trip_id')
      .notNull()
      .references(() => groceryTrips.id, { onDelete: 'cascade' }),
    productId: int('product_id')
      .notNull()
      .references(() => groceryProducts.id),
    plannedQty: qty('planned_qty').notNull(),
    qty: qty('qty'),
    unitPriceCents: int('unit_price_cents'),
    checked: boolean('checked').notNull().default(false),
    /** escrita com client_rev menor ou igual ao gravado é ignorada (fila offline) */
    clientRev: int('client_rev').notNull().default(0),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    uniqueIndex('grocery_trip_items_trip_id_product_id_key').on(t.tripId, t.productId),
    index('grocery_trip_items_product_idx').on(t.productId),
  ],
)

export const grocerySettings = pgTable('grocery_settings', {
  id: singletonId(),
  /** categoria cujo teto (category_caps) e gasto valem como orçamento de mercado */
  categoryId: int('category_id').references(() => categories.id, { onDelete: 'set null' }),
  updatedAt: text('updated_at').notNull().default(now),
})

/* ------------------------------------------------------------------ *
 * Lista de desejos em Compras (docs/specs/lista-de-desejos): compras
 * planejadas, pessoais ou da casa. Nunca cria lançamento; ao comprar, pode
 * apontar para o lançamento real.
 * ------------------------------------------------------------------ */
export const wishlistItems = pgTable(
  'wishlist_items',
  {
    id: id(),
    name: text('name').notNull(),
    scope: text('scope').$type<WishlistScope>().notNull().default('pessoal'),
    priority: text('priority').$type<WishlistPriority>().notNull().default('media'),
    estimatedCents: int('estimated_cents'),
    /** mês em que se quer comprar (YYYY-MM) */
    targetMonth: text('target_month'),
    url: text('url'),
    notes: text('notes'),
    status: text('status').$type<WishlistStatus>().notNull().default('wanted'),
    boughtOn: text('bought_on'),
    paidCents: int('paid_cents'),
    /** o lançamento real da compra; o desejo nunca cria lançamento */
    transactionId: int('transaction_id').references(() => transactions.id, { onDelete: 'set null' }),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [uniqueIndex('wishlist_items_transaction_id_key').on(t.transactionId), index('wishlist_items_status_idx').on(t.status, t.targetMonth)],
)

/* ------------------------------------------------------------------ *
 * Comercial, fase 1 (docs/specs/comercial): o negócio nasce no primeiro
 * contato e junta cotações e orçamentos; pessoas substituem
 * client_contacts; toques formam a trilha manual.
 * ------------------------------------------------------------------ */
export const deals = pgTable(
  'deals',
  {
    id: id(),
    title: text('title').notNull(),
    clientId: int('client_id').references(() => clients.id, { onDelete: 'set null' }),
    stage: text('stage').$type<DealStageV2>().notNull().default('contact'),
    paused: boolean('paused').notNull().default(false),
    kind: text('kind').$type<DealKindV2>().notNull().default('one_off'),
    /** nulo = ainda sem valor */
    valueCents: int('value_cents'),
    lostReason: text('lost_reason'),
    origin: text('origin').$type<DealOrigin>(),
    originNote: text('origin_note'),
    /** o que foi combinado: prazo, forma de pagamento, observações */
    agreedNote: text('agreed_note'),
    nextStep: text('next_step'),
    nextStepOn: text('next_step_on'),
    contractStart: text('contract_start'),
    /** nulo = sem prazo */
    contractMonths: int('contract_months'),
    autoRenew: boolean('auto_renew').notNull().default(false),
    adjustmentNote: text('adjustment_note'),
    openedOn: text('opened_on').notNull(),
    closedOn: text('closed_on'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [index('deals_stage_idx').on(t.stage, t.paused), index('deals_client_idx').on(t.clientId)],
)

export const dealStageHistory = pgTable(
  'deal_stage_history',
  {
    id: id(),
    dealId: int('deal_id')
      .notNull()
      .references(() => deals.id, { onDelete: 'cascade' }),
    /** nulo na primeira linha (o negócio nasceu) */
    fromStage: text('from_stage').$type<DealStageV2>(),
    toStage: text('to_stage').$type<DealStageV2>().notNull(),
    paused: boolean('paused').notNull().default(false),
    changedAt: text('changed_at').notNull().default(now),
  },
  (t) => [index('deal_stage_history_deal_idx').on(t.dealId, t.changedAt)],
)

export const people = pgTable(
  'people',
  {
    id: id(),
    clientId: int('client_id').references(() => clients.id, { onDelete: 'set null' }),
    name: text('name').notNull(),
    role: text('role'),
    email: text('email'),
    phone: text('phone'),
    isPrimary: boolean('is_primary').notNull().default(false),
    /** decisor, financeiro, operacional... */
    roleInDeals: text('role_in_deals'),
    notes: text('notes'),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [index('people_client_idx').on(t.clientId)],
)

export const touches = pgTable(
  'touches',
  {
    id: id(),
    kind: text('kind').$type<TouchKind>().notNull(),
    happenedOn: text('happened_on').notNull(),
    text: text('text'),
    clientId: int('client_id').references(() => clients.id, { onDelete: 'cascade' }),
    personId: int('person_id').references(() => people.id, { onDelete: 'cascade' }),
    dealId: int('deal_id').references(() => deals.id, { onDelete: 'cascade' }),
    createdAt: text('created_at').notNull().default(now),
    updatedAt: text('updated_at').notNull().default(now),
  },
  (t) => [
    index('touches_client_idx').on(t.clientId, t.happenedOn),
    index('touches_person_idx').on(t.personId, t.happenedOn),
    index('touches_deal_idx').on(t.dealId, t.happenedOn),
  ],
)
