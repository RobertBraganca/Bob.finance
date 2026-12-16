import { useState, type ReactNode } from 'react'
import { date, dateShort, money } from '../../../lib/format'
import { Button, Card, EmptyState, Icon, Money, Pill, Segmented } from '../../../components/ui'
import { fmtChange, type ProductTrend, type TripSummary } from '../types'

/* ==================================================================
   Peças do Painel de Compras no layout da Etapa 4 (Figma "Compras — Web
   1440 · v2" e "Compras — Mobile 390"). Todo número vem de
   `/grocery-insights/analytics`, `/grocery/trips` e da lista de desejos.
   ================================================================== */

const MONTHS_LONG = ['Janeiro', 'Fevereiro', 'Março', 'Abril', 'Maio', 'Junho', 'Julho', 'Agosto', 'Setembro', 'Outubro', 'Novembro', 'Dezembro']

/** Card de número da linha de KPIs (mesma peça do Orçamento, `.pl-kpi`). */
export function GrKpi({ label, value, meta, foot }: { label: string; value: ReactNode; meta?: ReactNode; foot?: ReactNode }) {
  return (
    <section className="card pl-kpi">
      <span className="pl-kpi__label">{label}</span>
      <span className="pl-kpi__value">{value}</span>
      {(meta || foot) && (
        <span className="pl-kpi__meta">
          {meta}
          {foot && <span className="pl-kpi__foot">{foot}</span>}
        </span>
      )}
    </section>
  )
}

/** Índice (118,4) com uma casa, como no gráfico. */
export const fmtIndexValue = (value: number) => value.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })

/** "Novembro foi o mês de maior gasto com mercado em 2026." Só meses que já aconteceram. */
export function peakMonthNote(points: Array<{ monthIndex: number; currentCents: number | null }>, year: string): string | null {
  let best: { monthIndex: number; cents: number } | null = null
  for (const p of points) if (p.currentCents !== null && p.currentCents > 0 && (!best || p.currentCents > best.cents)) best = { monthIndex: p.monthIndex, cents: p.currentCents }
  if (!best) return null
  return `${MONTHS_LONG[best.monthIndex - 1]} foi o mês de maior gasto com mercado em ${year}.`
}

/** Variação do índice entre a primeira e a última compra com índice: "+3,5% de 10 out a 08 dez". */
export function indexSpan(points: Array<{ purchasedOn: string; index: number | null }>): { last: number; change: number; label: string } | null {
  const rows = points.filter((p) => p.index !== null)
  const first = rows[0]
  const last = rows[rows.length - 1]
  if (!first || !last || rows.length < 2) return null
  const change = Math.round(((last.index! - first.index!) / first.index!) * 1000) / 1000
  return { last: last.index!, change, label: `${fmtChange(change)} de ${dateShort(first.purchasedOn)} a ${dateShort(last.purchasedOn)}` }
}

/**
 * As compras concluídas, cada uma com o vínculo ao lançamento do cartão ou da
 * conta. A ação é "Vincular" enquanto não houver lançamento.
 */
export function TripsCard({ trips, onLink }: { trips: TripSummary[] | undefined; onLink: (tripId: number) => void }) {
  const unlinked = (trips ?? []).filter((t) => t.transactionId === null).length
  return (
    <Card
      className="gr-trips"
      title="Compras no mercado"
      subtitle="As listas concluídas viram compras. Vincule cada uma ao lançamento do cartão ou da conta."
      actions={unlinked > 0 ? <Pill tone="warning">{`${unlinked} sem lançamento`}</Pill> : undefined}
    >
      {!trips || trips.length === 0 ? (
        <EmptyState icon="clock" title="Nenhuma compra concluída" body="Cada compra concluída na aba No mercado entra aqui." />
      ) : (
        <ul className="gr-trips__list" aria-label="Compras concluídas">
          {trips.map((t) => (
            <li key={t.id} className="gr-trip">
              <span className="gr-trip__icon" aria-hidden="true">
                <Icon name="cart" size={16} />
              </span>
              <span className="gr-trip__text">
                <strong>Compra de {date(t.purchasedOn)}</strong>
                <small>
                  {t.itemCount} {t.itemCount === 1 ? 'item' : 'itens'} ·{' '}
                  {t.transactionId === null
                    ? 'sem lançamento vinculado'
                    : t.transactionAmountCents !== null
                      ? `cobrado ${money(Math.abs(t.transactionAmountCents))}`
                      : 'lançamento vinculado'}
                </small>
              </span>
              <span className="gr-trip__value">
                <Money cents={t.realCents} />
              </span>
              <span className="gr-trip__action">
                {t.transactionId === null ? (
                  <Button size="sm" onClick={() => onLink(t.id)}>
                    Vincular
                  </Button>
                ) : (
                  <Pill tone="good" icon="check">
                    vinculada
                  </Pill>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}

type Sort = 'up' | 'down' | 'name'
const SHOWCASE = 6

function sortProducts(list: ProductTrend[], sort: Sort): ProductTrend[] {
  const copy = [...list]
  if (sort === 'name') return copy.sort((a, b) => a.name.localeCompare(b.name, 'pt-BR'))
  const dir = sort === 'up' ? -1 : 1
  return copy.sort((a, b) => dir * ((a.change ?? 0) - (b.change ?? 0)) || a.name.localeCompare(b.name, 'pt-BR'))
}

function ProductRow({ p }: { p: ProductTrend }) {
  const single = p.history.length < 2
  return (
    <li className="gr-price">
      <span className="gr-price__text">
        <strong>{p.name}</strong>
        <small>
          {single
            ? `${money(p.lastUnitPriceCents)}/${p.unit} · 1 compra`
            : `${money(p.firstUnitPriceCents)} → ${money(p.lastUnitPriceCents)}/${p.unit} · ${p.history.length} compras`}
        </small>
      </span>
      {/* Uma compra só não tem variação: nada à direita, em vez de um "0%" que não diz nada. */}
      {!single && p.change !== null && (
        <Pill tone={p.change > 0 ? 'critical' : p.change < 0 ? 'good' : 'neutral'}>{fmtChange(p.change)}</Pill>
      )}
    </li>
  )
}

/**
 * Preço por produto: as duas colunas do Figma (os que mais subiram e os que
 * mais caíram, por unidade) e, em "Ver todos os produtos", a lista inteira
 * com a ordem escolhida.
 */
export function PriceCard({ products }: { products: ProductTrend[] }) {
  const [all, setAll] = useState(false)
  const [sort, setSort] = useState<Sort>('up')
  const compared = products.filter((p) => p.history.length >= 2 && p.change !== null)
  const up = sortProducts(compared.filter((p) => p.change! > 0), 'up').slice(0, SHOWCASE)
  const down = sortProducts(compared.filter((p) => p.change! < 0), 'down').slice(0, SHOWCASE)
  return (
    <Card
      className="gr-prices"
      title="Preço por produto"
      subtitle="Primeiro e último preço pagos, por unidade"
      actions={
        products.length > 0 && (
          <Button onClick={() => setAll((v) => !v)}>
            {all ? 'Ver os destaques' : 'Ver todos os produtos'}
          </Button>
        )
      }
    >
      {products.length === 0 ? (
        <EmptyState icon="cart" title="Nenhum preço registrado" body="Os preços aparecem aqui depois da primeira compra concluída." />
      ) : all ? (
        <div className="stack">
          <Segmented<Sort>
            ariaLabel="Ordenar produtos"
            value={sort}
            onChange={setSort}
            options={[
              { value: 'up', label: 'Mais subiram' },
              { value: 'down', label: 'Mais caíram' },
              { value: 'name', label: 'Nome' },
            ]}
          />
          <ul className="gr-prices__list" aria-label="Preço por produto">
            {sortProducts(products, sort).map((p) => (
              <ProductRow key={p.productId} p={p} />
            ))}
          </ul>
        </div>
      ) : (
        <div className="gr-prices__cols">
          <section aria-label="Mais subiram">
            <h3 className="ac-eyebrow">Mais subiram</h3>
            {up.length === 0 ? (
              <p className="gr-prices__empty">Nenhum produto ficou mais caro.</p>
            ) : (
              <ul className="gr-prices__list">
                {up.map((p) => (
                  <ProductRow key={p.productId} p={p} />
                ))}
              </ul>
            )}
          </section>
          <section aria-label="Mais caíram">
            <h3 className="ac-eyebrow">Mais caíram</h3>
            {down.length === 0 ? (
              <p className="gr-prices__empty">Nenhum produto ficou mais barato.</p>
            ) : (
              <ul className="gr-prices__list">
                {down.map((p) => (
                  <ProductRow key={p.productId} p={p} />
                ))}
              </ul>
            )}
          </section>
        </div>
      )}
    </Card>
  )
}
