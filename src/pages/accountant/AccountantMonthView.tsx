import type { ReactNode } from 'react'
import { bps, date as fmtDate, money } from '../../lib/format'
import { Button, Card, EmptyState, Money, Pill, Slab } from '../../components/ui'
import { useIsMobile } from '../../hooks/use-mobile'
import { IvBar, IvKpi } from '../debt/EndividamentoParts'
import { transactionsCsv, type AccountantMonth, type AccountantPackage } from './types'

const CEILING_TONE = { ok: 'neutral', attention: 'warning', critical: 'critical' } as const
const CEILING_COLOR = { ok: 'var(--ink-1)', attention: 'var(--status-warning)', critical: 'var(--status-critical)' } as const

/** "Transferência enviada pelo Pix|Robert…": o que vem depois do "|" é a contraparte, numa segunda linha. */
function splitDescription(text: string): { title: string; party: string | null } {
  const cut = text.indexOf('|')
  if (cut < 0) return { title: text, party: null }
  return { title: text.slice(0, cut).trim(), party: text.slice(cut + 1).trim() || null }
}

/** Baixa o extrato PJ do mês em CSV, o mesmo arquivo que vai no pacote. */
function exportCsv(month: AccountantMonth) {
  const url = URL.createObjectURL(new Blob([transactionsCsv(month)], { type: 'text/csv' }))
  const link = document.createElement('a')
  link.href = url
  link.download = `extrato-pj-${month.period}.csv`
  link.click()
  URL.revokeObjectURL(url)
}

/**
 * O mês da empresa como o contador vê: o mesmo recorte na prévia do dono e no
 * acesso do contador (docs/specs/tarefas-comercial-contador). Só a conta PJ.
 * Layout da Etapa 7 do Figma: números, teto do MEI e o extrato (8) com a
 * coluna `aside` (4) ao lado; sem `aside`, o extrato ocupa a largura toda.
 */
export function AccountantMonthView({ month, aside }: { month: AccountantMonth; aside?: ReactNode }) {
  const mobile = useIsMobile()
  if (!month.pjAccount) {
    return (
      <>
        <Card>
          <EmptyState icon="info" title="Sem conta da empresa" body="A conta PJ ainda não foi escolhida no Motor financeiro, então não há o que mostrar ao contador." />
        </Card>
        {aside}
      </>
    )
  }
  const s = month.summary
  const c = month.ceiling
  const year = month.period.slice(0, 4)

  const statement = (
    <Card
      flush
      title="Extrato da conta PJ"
      subtitle={`${month.totals.count} lançamentos · entradas ${money(month.totals.inCents)} · saídas ${money(Math.abs(month.totals.outCents))}`}
      actions={
        month.transactions.length > 0 ? (
          <Button size="sm" variant="quiet" icon="download" onClick={() => exportCsv(month)}>
            Exportar
          </Button>
        ) : undefined
      }
    >
      {month.transactions.length === 0 ? (
        <EmptyState icon="list" title="Nenhum lançamento no mês" body="Nada registrado na conta da empresa neste período." />
      ) : mobile ? (
        <ul className="cf-statement">
          {month.transactions.map((t) => (
            <li key={t.id}>
              <span className="cf-statement__main">
                <strong>{splitDescription(t.description).title}</strong>
                {splitDescription(t.description).party && <span className="cf-statement__party">{splitDescription(t.description).party}</span>}
                <span className="cf-statement__meta">
                  {fmtDate(t.postedOn)}
                  {t.categoryName ? ` · ${t.categoryName}` : ''}
                  {t.pending ? ' · pendente' : ''}
                </span>
                {t.clientName && <Pill>{t.clientName}</Pill>}
              </span>
              <strong className={`cf-statement__value ${t.amountCents > 0 ? 'pos' : ''}`}>{money(t.amountCents)}</strong>
            </li>
          ))}
        </ul>
      ) : (
        <div className="table-wrap">
          <table className="table cf-table">
            <thead>
              <tr>
                <th scope="col">Data</th>
                <th scope="col">Descrição</th>
                <th scope="col">TAG</th>
                <th scope="col" className="table__num">
                  Valor
                </th>
              </tr>
            </thead>
            <tbody>
              {month.transactions.map((t) => (
                <tr key={t.id}>
                  <td className="tabular muted">{fmtDate(t.postedOn).slice(0, 5)}</td>
                  <td>
                    <span style={{ overflowWrap: 'anywhere' }}>{splitDescription(t.description).title}</span>
                    {splitDescription(t.description).party && <span className="cf-statement__party">{splitDescription(t.description).party}</span>}
                    {(t.clientName || t.pending) && (
                      <span className="cf-statement__tags">
                        {t.clientName && <Pill>{t.clientName}</Pill>}
                        {t.pending && <Pill tone="warning">pendente</Pill>}
                      </span>
                    )}
                  </td>
                  <td>{t.categoryName ? <Pill>{t.categoryName}</Pill> : <span className="muted">-</span>}</td>
                  <td className="table__num">
                    <strong className={`tabular ${t.amountCents > 0 ? 'pos' : ''}`}>{money(t.amountCents)}</strong>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  )

  return (
    <>
      <div className="ac-row ac-row--four ac-row--stats">
        <Slab accent className="pl-kpi pl-kpi--hero iv-hero" title="Faturamento">
          <span className="pl-kpi__value">{s ? <Money cents={s.revenueCents} size="hero" /> : '-'}</span>
          <span className="pl-kpi__meta">
            <span className="pl-kpi__foot">entradas de receita na conta {month.pjAccount.name}</span>
          </span>
        </Slab>
        <IvKpi
          label="DAS"
          value={s ? <Money cents={s.dasCents} size="hero" /> : '-'}
          meta={s ? s.dasPending ? <Pill tone="warning">ainda não pago no mês</Pill> : <Pill tone="good">pago no mês</Pill> : undefined}
        />
        <IvKpi label="Custos" value={s ? <Money cents={s.costsCents} size="hero" /> : '-'} foot="saídas da empresa no mês" />
        <IvKpi
          label="Resultado"
          value={s ? <Money cents={s.profitCents} size="hero" tone={s.profitCents < 0 ? 'down' : undefined} /> : '-'}
          foot={s ? `retiradas ${money(s.withdrawalsCents)}` : undefined}
        />
      </div>

      {c && (
        <section className="card cf-ceiling">
          <span className="cf-ceiling__title">
            <strong>Teto do MEI em {year}</strong>
            <span>Faturamento acumulado no ano</span>
          </span>
          <span className="cf-ceiling__bar">
            <IvBar usedBps={c.usedBps} color={CEILING_COLOR[c.state]} label={`${bps(c.usedBps, 0)} do teto do MEI`} />
            <span className="cf-ceiling__nums">
              <strong>
                {money(c.yearRevenueCents)} de {money(c.limitCents)}
              </strong>
              <span>faltam {money(Math.max(0, c.limitCents - c.yearRevenueCents))}</span>
            </span>
          </span>
          <Pill tone={CEILING_TONE[c.state]}>{bps(c.usedBps, 0)} do teto</Pill>
        </section>
      )}

      {aside ? (
        <div className="ac-row ac-row--wide">
          {statement}
          <div className="ac-cell">{aside}</div>
        </div>
      ) : (
        statement
      )}
    </>
  )
}

/** Pacotes já gerados, com os arquivos (links de 1 hora, gerados na hora de abrir). */
export function PackagesList({
  packages,
  onRevoke,
  revoking,
  emptyHint,
}: {
  packages: AccountantPackage[]
  onRevoke?: (p: AccountantPackage) => void
  revoking?: boolean
  /** texto sob "Nenhum pacote gerado ainda" */
  emptyHint?: string
}) {
  if (packages.length === 0)
    return (
      <div className="cf-empty">
        <strong>Nenhum pacote gerado ainda</strong>
        {emptyHint && <span>{emptyHint}</span>}
      </div>
    )
  return (
    <ul className="stack stack--tight">
      {packages.map((p) => (
        <li key={`${p.period}/${p.createdAt}`} className="row row--between row--wrap" style={{ gap: 'var(--sp-2)' }}>
          <span style={{ minWidth: 0, fontSize: 'var(--text-sm)' }}>
            <strong style={{ fontWeight: 600 }}>{p.period.split('-').reverse().join('/')}</strong>
            <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
              gerado em {new Date(Number(p.createdAt)).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
            </span>
          </span>
          <span className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
            {p.files.map((f) =>
              f.url ? (
                <a key={f.name} href={f.url} target="_blank" rel="noreferrer" className="badge badge--info">
                  {f.name.endsWith('.pdf') ? 'PDF' : 'CSV'}
                </a>
              ) : null,
            )}
            {onRevoke && (
              <button type="button" className="link-button" onClick={() => onRevoke(p)} disabled={revoking} style={{ fontSize: 'var(--text-xs)' }}>
                Revogar
              </button>
            )}
          </span>
        </li>
      ))}
    </ul>
  )
}
