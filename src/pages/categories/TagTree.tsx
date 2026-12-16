import { useId, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useQuery } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { bps } from '../../lib/format'
import { currentPeriod, periodBounds } from '../../lib/period'
import { useCategories, type CategoryNode } from '../../lib/store'
import { ActionMenu, Button, Card, EmptyState, Icon, Money, Pill, SkeletonLines, Slab } from '../../components/ui'
import { isIconName } from '../../components/ui/Icon'
import { useIsMobile } from '../../hooks/use-mobile'
import type { Slice } from '../../components/charts/CategoryRing'

const KINDS = [
  { value: 'expense', label: 'Despesa', short: 'Despesa', of: 'Das despesas' },
  { value: 'income', label: 'Receita', short: 'Receita', of: 'Das receitas' },
  { value: 'transfer', label: 'Transferência', short: 'Transf.', of: 'Das transferências' },
  { value: 'investment', label: 'Investimento', short: 'Invest.', of: 'Dos investimentos' },
] as const
type Kind = (typeof KINDS)[number]['value']

/** Lançamentos da TAG-mãe somando os das subTAGs. */
const totalOf = (node: CategoryNode) => node.transactionCount + node.children.reduce((s, c) => s + c.transactionCount, 0)

const fold = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()

function TagIcon({ node, size = 32 }: { node: CategoryNode; size?: number }) {
  return (
    <span className="cf-tag-icon" style={{ width: size, height: size, background: node.color }} aria-hidden="true">
      <Icon name={isIconName(node.icon) ? node.icon : 'tags'} size={Math.round(size * 0.5)} strokeWidth={2} />
    </span>
  )
}

type SpendingSlices = { byCategory: Slice[]; incomeByCategory: Slice[] }

/**
 * Árvore de TAGs (Figma, Etapa 7 › TAGs e regras): a lista de TAGs-mãe por
 * tipo, com busca, ao lado do detalhe da TAG escolhida (subTAGs com a
 * participação em lançamentos, o mês corrente e atalhos). No celular a lista
 * ocupa a tela e o detalhe abre por cima, com "voltar".
 */
export function TagTree({
  rulesCount,
  memoryCount,
  onEdit,
  onAdd,
  onShowRules,
  onShowMemory,
  onApplyRules,
  applying,
}: {
  rulesCount: number | null
  memoryCount: number | null
  onEdit: (node: CategoryNode) => void
  /** `null` = nova TAG-mãe */
  onAdd: (parent: CategoryNode | null) => void
  onShowRules: () => void
  onShowMemory: () => void
  onApplyRules: () => void
  applying: boolean
}) {
  const { data, isError } = useCategories()
  const mobile = useIsMobile()
  const searchId = useId()
  const [kind, setKind] = useState<Kind>('expense')
  const [search, setSearch] = useState('')
  const [selectedId, setSelectedId] = useState<number | null>(null)
  /** celular: o detalhe só aparece depois de tocar numa TAG */
  const [detailOpen, setDetailOpen] = useState(false)

  const tree = data?.tree ?? []
  const ofKind = tree.filter((n) => n.kind === kind)
  const q = fold(search.trim())
  const visible = q ? ofKind.filter((n) => fold(n.name).includes(q) || n.children.some((c) => fold(c.name).includes(q))) : ofKind
  const selected = ofKind.find((n) => n.id === selectedId) ?? visible[0] ?? null

  const pick = (node: CategoryNode) => {
    setSelectedId(node.id)
    setDetailOpen(true)
  }

  const list = (
    <Card className="cf-tags">
      <div className="stack">
        <div className="lc-tabs cf-tabs cf-tabs--fill" role="tablist" aria-label="Tipo de TAG">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              role="tab"
              aria-selected={kind === k.value}
              className="lc-tabs__btn"
              onClick={() => {
                setKind(k.value)
                setSelectedId(null)
              }}
            >
              {k.short}
              <span className="lc-tabs__count">{tree.filter((n) => n.kind === k.value).length}</span>
            </button>
          ))}
        </div>
        <label className="cf-search" htmlFor={searchId}>
          <Icon name="search" size={15} />
          <span className="sr-only">Buscar TAG ou subTAG</span>
          <input id={searchId} type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Buscar TAG ou subTAG" />
        </label>
        {isError ? (
          <EmptyState icon="alert" title="Falha ao carregar" body="Não foi possível carregar as TAGs agora. Tente novamente em instantes." />
        ) : !data ? (
          <SkeletonLines lines={6} />
        ) : visible.length === 0 ? (
          <p className="iv-note">{q ? 'Nenhuma TAG com esse nome.' : 'Nenhuma TAG deste tipo ainda.'}</p>
        ) : (
          <ul className="cf-tag-list" aria-label="TAGs-mãe">
            {visible.map((node) => (
              <li key={node.id}>
                <button
                  type="button"
                  className="cf-tag-row"
                  aria-current={!mobile && selected?.id === node.id ? 'true' : undefined}
                  onClick={() => pick(node)}
                >
                  <TagIcon node={node} />
                  <span className="cf-tag-row__name">
                    <strong>{node.name}</strong>
                    <span>
                      {node.children.length} {node.children.length === 1 ? 'subTAG' : 'subTAGs'}
                    </span>
                  </span>
                  <span className="cf-tag-row__count">{totalOf(node).toLocaleString('pt-BR')}</span>
                  <Icon name="chevronRight" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
        {!mobile && (
          <button type="button" className="cf-link-btn" onClick={() => onAdd(null)}>
            <Icon name="plus" size={13} /> Nova TAG-mãe
          </button>
        )}
      </div>
    </Card>
  )

  const shortcuts = (
    <div className={mobile ? 'cf-tag-shortcuts' : 'ac-row ac-row--three cf-tag-shortcuts'}>
      <Slab accent className="cf-shortcut">
        <span className="cf-shortcut__label">{mobile ? 'Regras' : 'Regras automáticas'}</span>
        <span className="cf-kpi-num">{rulesCount ?? '-'}</span>
        {!mobile && <span className="cf-shortcut__foot">Categorizam sozinhas o que entra.</span>}
        <span className="cf-shortcut__action">
          <Button variant="slab" size="sm" onClick={onShowRules}>
            Ver regras
          </Button>
        </span>
      </Slab>
      <section className="card cf-shortcut">
        <span className="cf-shortcut__label">Aprendizado</span>
        <span className="cf-kpi-num">{memoryCount ?? '-'}</span>
        {!mobile && <span className="cf-shortcut__foot">Correções suas que viram regra nas próximas vezes.</span>}
        <span className="cf-shortcut__action">
          <Button size="sm" onClick={onShowMemory}>
            Ver aprendizado
          </Button>
        </span>
      </section>
      {!mobile && (
        <section className="card cf-shortcut">
          <span className="cf-shortcut__label">Sem TAG</span>
          <span className="cf-shortcut__foot">Lançamentos ainda sem categoria recebem as regras daqui, sem mexer no que você já escolheu.</span>
          <span className="cf-shortcut__action">
            <Button size="sm" onClick={onApplyRules} loading={applying}>
              Aplicar regras
            </Button>
          </span>
        </section>
      )}
    </div>
  )

  if (mobile) {
    if (detailOpen && selected) {
      return (
        <div className="stack stack--loose">
          <button type="button" className="cf-back" onClick={() => setDetailOpen(false)}>
            <Icon name="arrowLeft" size={14} /> TAGs e regras
          </button>
          <TagDetail node={selected} siblings={ofKind} mobile onEdit={onEdit} onAdd={onAdd} onShowRules={onShowRules} />
        </div>
      )
    }
    return (
      <>
        {list}
        {shortcuts}
        <Button icon="plus" onClick={() => onAdd(null)}>
          Nova TAG-mãe
        </Button>
      </>
    )
  }

  return (
    <>
      <div className="ac-row cf-tag-layout">
        {list}
        {selected ? (
          <TagDetail node={selected} siblings={ofKind} mobile={false} onEdit={onEdit} onAdd={onAdd} onShowRules={onShowRules} />
        ) : (
          <Card>
            <EmptyState icon="tags" title="Nenhuma TAG escolhida" body="Escolha uma TAG na lista para ver as subTAGs e os atalhos." />
          </Card>
        )}
      </div>
      {shortcuts}
    </>
  )
}

function TagDetail({
  node,
  siblings,
  mobile,
  onEdit,
  onAdd,
  onShowRules,
}: {
  node: CategoryNode
  siblings: CategoryNode[]
  mobile: boolean
  onEdit: (node: CategoryNode) => void
  onAdd: (parent: CategoryNode | null) => void
  onShowRules: () => void
}) {
  const navigate = useNavigate()
  const kind = KINDS.find((k) => k.value === node.kind) ?? KINDS[0]
  const total = totalOf(node)
  const kindTotal = siblings.reduce((s, n) => s + totalOf(n), 0)
  const shareBps = kindTotal > 0 ? Math.round((total / kindTotal) * 10_000) : 0
  const rows = [...node.children].sort((a, b) => b.transactionCount - a.transactionCount)
  const goToTransactions = () => navigate(`/lancamentos?parentCategoryId=${node.id}`)

  return (
    <Card className="cf-tag-detail">
      <div className="stack stack--loose">
        <header className="cf-tag-detail__head">
          <TagIcon node={node} size={48} />
          <span className="cf-tag-detail__title">
            <h2>{node.name}</h2>
            <Pill>{kind.label}</Pill>
          </span>
          {!mobile && (
            <span className="cf-tag-detail__actions">
              <Button onClick={() => onEdit(node)}>Editar</Button>
              <ActionMenu
                itemName={node.name}
                items={[
                  { label: 'Editar TAG', icon: 'pencil', onSelect: () => onEdit(node) },
                  { label: 'Nova subTAG', icon: 'plus', onSelect: () => onAdd(node) },
                  { label: `Ver os ${total.toLocaleString('pt-BR')} lançamentos`, icon: 'list', onSelect: goToTransactions },
                  { label: 'Criar regra', icon: 'sparkle', onSelect: onShowRules },
                ]}
              />
            </span>
          )}
        </header>

        <div className="cf-facts cf-facts--three">
          <div>
            <span>Lançamentos</span>
            <strong>{total.toLocaleString('pt-BR')}</strong>
          </div>
          <div>
            <span>SubTAGs</span>
            <strong>{node.children.length}</strong>
          </div>
          <div>
            <span>{kind.of}</span>
            <strong>{bps(shareBps, 0)}</strong>
          </div>
        </div>

        {rows.length > 0 || node.transactionCount > 0 ? (
          <div className="cf-subtags">
            {!mobile && (
              <div className="cf-subtags__row cf-subtags__head" aria-hidden="true">
                <span>SubTAG</span>
                <span>Participação</span>
                <span>Lançamentos</span>
              </div>
            )}
            <ul>
              {rows.map((child) => (
                <li key={child.id}>
                  <button type="button" className="cf-subtags__row" onClick={() => onEdit(child)} aria-label={`Editar subTAG ${child.name}`}>
                    <SubtagCells name={child.name} color={node.color} count={child.transactionCount} total={total} />
                  </button>
                </li>
              ))}
              {node.transactionCount > 0 && (
                <li>
                  <div className="cf-subtags__row cf-subtags__row--own">
                    <SubtagCells name={`Só "${node.name}", sem subTAG`} color={node.color} count={node.transactionCount} total={total} hollow />
                  </div>
                </li>
              )}
            </ul>
          </div>
        ) : (
          <p className="iv-note">Nenhuma subTAG e nenhum lançamento ainda.</p>
        )}

        {mobile ? (
          <div className="stack">
            <Button icon="plus" onClick={() => onAdd(node)}>
              Nova subTAG
            </Button>
            <div className="cf-two-buttons">
              <Button onClick={() => onEdit(node)}>Editar TAG</Button>
              <Button onClick={goToTransactions}>Ver lançamentos</Button>
            </div>
          </div>
        ) : (
          <>
            <button type="button" className="cf-link-btn" onClick={() => onAdd(node)}>
              <Icon name="plus" size={13} /> Nova subTAG em {node.name}
            </button>
            <p className="cf-callout">
              Uma subTAG herda a cor e o tipo da TAG-mãe: o gráfico de rosca agrupa por mãe, então uma filha com cor própria reportaria o grupo
              errado.
            </p>
            <MonthBlock node={node} />
            <div className="ac-block">
              <p className="ac-eyebrow">Atalhos</p>
              <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
                <Button size="sm" onClick={goToTransactions}>
                  Ver os {total.toLocaleString('pt-BR')} lançamentos
                </Button>
                <Button size="sm" onClick={onShowRules}>
                  Criar regra para {node.name}
                </Button>
              </div>
            </div>
          </>
        )}
      </div>
    </Card>
  )
}

function SubtagCells({ name, color, count, total, hollow }: { name: string; color: string; count: number; total: number; hollow?: boolean }) {
  const share = total > 0 ? Math.round((count / total) * 10_000) : 0
  return (
    <>
      <span className="cf-subtags__name">
        <span className={hollow ? 'iv-dot cf-dot--hollow' : 'iv-dot'} style={hollow ? { borderColor: color } : { background: color }} />
        {name}
      </span>
      <span className="cf-subtags__share">
        <span className="iv-bar" role="img" aria-label={`${bps(share, 0)} dos lançamentos da TAG`}>
          <span style={{ width: `${share / 100}%`, background: color, opacity: hollow ? 0.45 : 1 }} />
        </span>
        <span className="iv-meta">{bps(share, 0)}</span>
      </span>
      <strong className="cf-subtags__count">{count.toLocaleString('pt-BR')}</strong>
    </>
  )
}

/** "Em dezembro": quanto a TAG movimentou no mês corrente, da mesma conta do "Para onde foi". */
function MonthBlock({ node }: { node: CategoryNode }) {
  const period = currentPeriod()
  const { from, to } = periodBounds(period)
  const spending = useQuery({
    queryKey: ['category-spending', from, to],
    queryFn: () => api.get<SpendingSlices>('/analytics/category-spending', { from, to }),
    enabled: node.kind === 'expense' || node.kind === 'income',
  })
  if (node.kind !== 'expense' && node.kind !== 'income') return null
  const slices = (node.kind === 'expense' ? spending.data?.byCategory : spending.data?.incomeByCategory) ?? []
  const sorted = [...slices].sort((a, b) => b.amountCents - a.amountCents)
  const index = sorted.findIndex((s) => s.categoryId === node.id)
  const slice = index >= 0 ? sorted[index]! : null
  const monthName = new Date(`${period}-15T12:00:00`).toLocaleDateString('pt-BR', { month: 'long' })
  const expense = node.kind === 'expense'

  return (
    <div className="ac-block">
      <p className="ac-eyebrow">Em {monthName}</p>
      {!spending.data ? (
        <SkeletonLines lines={1} />
      ) : !slice ? (
        <p className="iv-note">{expense ? 'Nada gasto nesta TAG no mês até agora.' : 'Nada recebido nesta TAG no mês até agora.'}</p>
      ) : (
        <>
          <div className="cf-month">
            <div>
              <span>{expense ? 'Gasto' : 'Recebido'}</span>
              <Money cents={Math.abs(slice.amountCents)} />
            </div>
            <div>
              <span>{expense ? 'Das saídas do mês' : 'Das entradas do mês'}</span>
              <strong>{bps(slice.shareBps, 1)}</strong>
            </div>
            <div>
              <span>{expense ? 'No "Para onde foi"' : 'Entre as entradas'}</span>
              <strong>{index + 1}ª TAG</strong>
            </div>
          </div>
          <span className="iv-bar">
            <span style={{ width: `${slice.shareBps / 100}%`, background: 'var(--status-good)' }} />
          </span>
        </>
      )}
    </div>
  )
}
