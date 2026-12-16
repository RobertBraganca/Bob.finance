import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { centsToInput, date as fmtDate, money, parseMoneyInput } from '../../lib/format'
import { ActionMenu, Button, Card, ConfirmDeleteModal, EmptyState, LoadError, Field, Icon, ListRow, Modal, Money, Pill, Segmented, SkeletonLines, TextArea, TextInput, useToast } from '../../components/ui'
import { useIsMobile } from '../../hooks/use-mobile'
import { IvKpi } from '../debt/EndividamentoParts'
import { CmFigure } from '../comercial/painel/PainelParts'
import { useServiceCatalog, type CatalogService, type UncataloguedService } from './useServiceCatalog'

type Draft = { service: CatalogService } | { fromTitle: UncataloguedService } | 'new'

/**
 * Aba Serviços de Precificação (specs/clientes-e-negocios, fase 3): o catálogo
 * leve que se escolhe ao montar o orçamento, com o que cada serviço já vendeu
 * nos orçamentos aprovados. Os itens sem catálogo aparecem agrupados pelo
 * título, para ver o que vale cadastrar. Só observa (decisions/0010).
 */
type ServiceFilter = 'all' | 'sold' | 'unsold'
const PAGE = 8

export function ServicesTab({ creating, onCreate, onCloseCreate }: { creating: boolean; onCreate: () => void; onCloseCreate: () => void }) {
  const toast = useToast()
  const mobile = useIsMobile()
  const [filter, setFilter] = useState<ServiceFilter>('all')
  const [showAll, setShowAll] = useState(false)
  const queryClient = useQueryClient()
  const catalog = useServiceCatalog()
  const [draft, setDraft] = useState<Draft | null>(null)
  const [deleting, setDeleting] = useState<CatalogService | null>(null)
  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['services'] })
  }

  const adopt = useMutation({
    mutationFn: (id: number) => api.post<{ linked: number }>(`/pricing/services/${id}/adopt`, {}),
    onSuccess: ({ linked }) => {
      toast(linked === 0 ? 'Nenhum item antigo com esse nome' : linked === 1 ? '1 item antigo ligado ao serviço' : `${linked} itens antigos ligados ao serviço`)
      refresh()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao ligar os itens', 'error'),
  })
  const remove = useMutation({
    mutationFn: (id: number) => api.del(`/pricing/services/${id}`),
    onSuccess: () => {
      toast('Serviço removido do catálogo')
      setDeleting(null)
      refresh()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao remover', 'error'),
  })

  const services = catalog.data?.services ?? []
  const loose = catalog.data?.uncatalogued ?? []
  const soldCents = services.reduce((sum, s) => sum + s.stats.revenueCents, 0)
  const looseCents = loose.reduce((sum, s) => sum + s.revenueCents, 0)
  const top = [...services].sort((a, b) => b.stats.revenueCents - a.stats.revenueCents)[0]
  const editing = creating ? 'new' : draft

  const unsold = services.filter((sv) => sv.stats.timesSold === 0)
  const shown = services.filter((sv) => (filter === 'sold' ? sv.stats.timesSold > 0 : filter === 'unsold' ? sv.stats.timesSold === 0 : true))
  const visible = showAll ? shown : shown.slice(0, PAGE)
  // Preço médio de venda abaixo do preço de partida: o desconto pode ter virado regra.
  const discounted = services
    .filter((sv) => sv.stats.quantity > 0 && sv.defaultPriceCents > 0)
    .map((sv) => ({ sv, avg: Math.round(sv.stats.revenueCents / sv.stats.quantity) }))
    .filter((x) => x.avg < x.sv.defaultPriceCents)
    .sort((x, y) => y.sv.stats.revenueCents - x.sv.stats.revenueCents)[0]
  const menu = (sv: CatalogService) => [
    { label: 'Editar serviço', icon: 'pencil' as const, onSelect: () => setDraft({ service: sv }) },
    { label: 'Ligar itens antigos com o mesmo nome', icon: 'link' as const, onSelect: () => adopt.mutate(sv.id), disabled: adopt.isPending },
    { label: 'Remover do catálogo', icon: 'trash' as const, danger: true, onSelect: () => setDeleting(sv) },
  ]

  return (
    <div className="ac cm-services">
      {/* Linha de números (Figma, Etapa 10 › Comercial · Serviços). */}
      <div className="ac-row ac-row--four ac-row--stats">
        <IvKpi
          label="Vendido pelo catálogo"
          value={catalog.data ? <Money cents={soldCents} size="hero" /> : '-'}
          foot={catalog.data ? (services.length === 1 ? '1 serviço cadastrado' : `${services.length} serviços cadastrados`) : undefined}
          assumptions={catalog.data ? { base: catalog.data.assumptions.base, receita: catalog.data.assumptions.receita } : null}
        />
        <IvKpi
          label="Mais vendido"
          value={top && top.stats.revenueCents > 0 ? <Money cents={top.stats.revenueCents} size="hero" /> : <span className="pl-kpi__none">nenhum</span>}
          foot={
            top && top.stats.revenueCents > 0
              ? `${top.name}, ${top.stats.timesSold === 1 ? '1 venda' : `${top.stats.timesSold} vendas`}`
              : 'nenhuma venda pelo catálogo ainda'
          }
          assumptions={{ formula: 'O serviço do catálogo com mais receita nos orçamentos aprovados.' }}
        />
        <IvKpi
          label="Fora do catálogo"
          value={catalog.data ? <span className={looseCents > 0 ? 'cm-amber' : undefined}><Money cents={looseCents} size="hero" /></span> : '-'}
          foot="vendido com título livre, entre os 10 maiores"
          assumptions={catalog.data ? { formula: catalog.data.assumptions.semCatalogo } : null}
        />
        <IvKpi
          label="Serviços sem venda"
          value={<CmFigure>{catalog.data ? unsold.length : '-'}</CmFigure>}
          foot={catalog.data ? `de ${services.length} no catálogo` : undefined}
        />
      </div>

      <section className="card cm-services-card">
        <header className="card__head">
          <div>
            <h2 className="card__title">Catálogo{catalog.data ? ` · ${services.length} ${services.length === 1 ? 'serviço' : 'serviços'}` : ''}</h2>
            <p className="card__sub">O que você vende, com preço de partida e o que cada serviço já rendeu</p>
          </div>
        </header>
        <div className="cm-toolbar">
          <Segmented
            ariaLabel="Filtrar serviços"
            value={filter}
            onChange={(next) => {
              setFilter(next)
              setShowAll(false)
            }}
            options={[
              { value: 'all', label: 'Todos' },
              { value: 'sold', label: 'Com venda' },
              { value: 'unsold', label: 'Sem venda' },
            ]}
          />
          <div className="cm-toolbar__end">
            <Button variant="primary" icon="plus" onClick={onCreate}>
              Novo serviço
            </Button>
          </div>
        </div>
        {catalog.isError ? (
          <LoadError title="Falha ao carregar" body="Não foi possível carregar o catálogo agora. Tente de novo em instantes." onRetry={() => catalog.refetch()} retrying={catalog.isFetching} />
        ) : !catalog.data ? (
          <SkeletonLines lines={4} />
        ) : services.length === 0 ? (
          <EmptyState
            icon="layers"
            title="Nenhum serviço no catálogo"
            body="Cadastre o que você vende, com um preço de partida. No orçamento, escolha do catálogo e os números de cada serviço passam a somar juntos."
            action={
              <Button icon="plus" onClick={onCreate}>
                Cadastrar serviço
              </Button>
            }
          />
        ) : shown.length === 0 ? (
          <EmptyState icon="search" title="Nenhum serviço com esse filtro" />
        ) : mobile ? (
          <ul className="cm-list">
            {visible.map((sv) => (
              <ListRow
                key={sv.id}
                as="li"
                variant="mobile"
                title={sv.active ? sv.name : `${sv.name} · fora de uso`}
                meta={sv.stats.timesSold > 0 ? `${sv.stats.timesSold === 1 ? '1 venda' : `${sv.stats.timesSold} vendas`} · ${money(sv.stats.revenueCents)}` : 'sem venda'}
                value={sv.defaultPriceCents > 0 ? money(sv.defaultPriceCents) : '-'}
                valueMeta="preço de partida"
                onOpen={() => setDraft({ service: sv })}
              />
            ))}
          </ul>
        ) : (
          <div className="table-wrap">
            <table className="table table--clickable cx-table cm-table">
              <thead>
                <tr>
                  <th scope="col">Serviço</th>
                  <th scope="col" className="table__num">Preço de partida</th>
                  <th scope="col" className="table__num">Vendas</th>
                  <th scope="col" className="table__num">Receita</th>
                  <th scope="col" className="table__num">Clientes</th>
                  <th scope="col" className="table__num">Última venda</th>
                  <th scope="col" style={{ width: 44 }}>
                    <span className="sr-only">Ações</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {visible.map((sv) => {
                  const sold = sv.stats.timesSold > 0
                  return (
                    <tr key={sv.id} tabIndex={0} onClick={() => setDraft({ service: sv })} onKeyDown={(event) => event.key === 'Enter' && setDraft({ service: sv })}>
                      <td>
                        <span className="cx-row__title">
                          {sv.name}
                          {!sv.active && <Pill>fora de uso</Pill>}
                        </span>
                        {/* Só o resumo (a primeira linha): o escopo inteiro abre no Editar. */}
                        {sv.description && (
                          <span className="cx-row__sub service-summary" title={sv.description}>
                            {sv.description.split('\n')[0]}
                          </span>
                        )}
                      </td>
                      <td className="table__num tabular">{sv.defaultPriceCents > 0 ? money(sv.defaultPriceCents) : <span className="muted">-</span>}</td>
                      <td className={`table__num tabular${sold ? '' : ' muted'}`}>{sv.stats.timesSold}</td>
                      <td className="table__num">{sold ? <strong className="tabular">{money(sv.stats.revenueCents)}</strong> : <span className="muted tabular">{money(0)}</span>}</td>
                      <td className={`table__num tabular${sold ? '' : ' muted'}`}>{sv.stats.clients}</td>
                      <td className="table__num tabular">{sv.stats.lastSoldOn ? fmtDate(sv.stats.lastSoldOn) : <span className="muted">-</span>}</td>
                      <td onClick={(event) => event.stopPropagation()} onKeyDown={(event) => event.stopPropagation()}>
                        <ActionMenu itemName={sv.name} items={menu(sv)} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
        {catalog.data && shown.length > PAGE && (
          <div className="cm-foot cm-foot--row">
            <span>
              Mostrando {visible.length} de {shown.length}
            </span>
            <Button size="sm" onClick={() => setShowAll((v) => !v)}>
              {showAll ? 'Mostrar menos' : 'Mostrar mais'}
            </Button>
          </div>
        )}
        {discounted && (
          <p className="pl-alert cm-alert">
            <Icon name="info" size={15} />
            <span>
              {discounted.sv.name} saiu em média por {money(discounted.avg)}, abaixo do preço de partida de {money(discounted.sv.defaultPriceCents)}. Se o desconto virou
              regra, vale ajustar o preço no catálogo.
            </span>
          </p>
        )}
      </section>

      {loose.length > 0 && (
        <Card title="Vendido fora do catálogo" subtitle="Itens de orçamentos aprovados com título livre, agrupados pelo título">
          <ul className="stack stack--tight">
            {loose.map((u) => (
              <li key={u.title} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                <span style={{ minWidth: 0 }}>
                  <strong style={{ fontWeight: 600 }}>{u.title}</strong>
                  <span className="muted" style={{ display: 'block', fontSize: 'var(--text-xs)' }}>
                    {u.timesSold === 1 ? '1 venda' : `${u.timesSold} vendas`} · {u.clients === 1 ? '1 cliente' : `${u.clients} clientes`} · {money(u.revenueCents)}
                  </span>
                </span>
                <Button size="sm" icon="plus" onClick={() => setDraft({ fromTitle: u })}>
                  Pôr no catálogo
                </Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {editing && (
        <ServiceFormModal
          draft={editing}
          onClose={() => {
            setDraft(null)
            onCloseCreate()
          }}
          onSaved={refresh}
        />
      )}
      {deleting && (
        <ConfirmDeleteModal
          title={`Remover ${deleting.name} do catálogo?`}
          body="Os itens dos orçamentos continuam como estão, só deixam de somar neste serviço. Para só esconder do seletor, edite e marque como fora de uso."
          confirmLabel="Remover serviço"
          pending={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={() => remove.mutate(deleting.id)}
        />
      )}
    </div>
  )
}

function ServiceFormModal({ draft, onClose, onSaved }: { draft: Draft; onClose: () => void; onSaved: () => void }) {
  const toast = useToast()
  const service = typeof draft === 'object' && 'service' in draft ? draft.service : null
  const fromTitle = typeof draft === 'object' && 'fromTitle' in draft ? draft.fromTitle : null
  const [name, setName] = useState(service?.name ?? fromTitle?.title ?? '')
  const [description, setDescription] = useState(service?.description ?? '')
  const [price, setPrice] = useState(
    service ? centsToInput(service.defaultPriceCents) : fromTitle && fromTitle.quantity > 0 ? centsToInput(Math.round(fromTitle.revenueCents / fromTitle.quantity)) : '',
  )
  const [active, setActive] = useState(service?.active ?? true)
  const priceCents = price.trim() === '' ? 0 : parseMoneyInput(price)

  const save = useMutation({
    mutationFn: async () => {
      const body = { name: name.trim(), description: description.trim() || null, defaultPriceCents: Math.abs(priceCents ?? 0), active }
      if (service) return { saved: await api.patch<CatalogService>(`/pricing/services/${service.id}`, body), linked: 0 }
      const saved = await api.post<CatalogService>('/pricing/services', body)
      // Veio de um título já vendido: liga de uma vez os itens antigos com esse nome.
      const linked = fromTitle ? (await api.post<{ linked: number }>(`/pricing/services/${saved.id}/adopt`, {})).linked : 0
      return { saved, linked }
    },
    onSuccess: ({ saved, linked }) => {
      toast(service ? 'Serviço atualizado' : linked > 0 ? `${saved.name} no catálogo, com ${linked === 1 ? '1 item antigo ligado' : `${linked} itens antigos ligados`}` : `${saved.name} no catálogo`)
      onSaved()
      onClose()
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'falha ao salvar o serviço', 'error'),
  })

  return (
    <Modal
      title={service ? `Editar ${service.name}` : 'Novo serviço'}
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose} disabled={save.isPending}>
            Cancelar
          </Button>
          <Button variant="primary" icon="check" onClick={() => save.mutate()} disabled={!name.trim() || priceCents === null} loading={save.isPending}>
            {service ? 'Salvar serviço' : 'Cadastrar serviço'}
          </Button>
        </>
      }
    >
      <div className="stack">
        <Field label="Nome">{(id) => <TextInput id={id} value={name} onChange={setName} placeholder="ex. Identidade visual" />}</Field>
        <Field label="Descrição e escopo" hint="Na lista aparece só a primeira linha. Entra no item do orçamento quando ele ainda não tem descrição.">
          {(id) => <TextArea id={id} value={description} onChange={setDescription} rows={8} placeholder="Resumo na primeira linha; depois o que inclui, o que fica de fora e o prazo" />}
        </Field>
        <Field
          label="Preço de partida (R$)"
          hint={fromTitle ? 'Sugerido pela média do que já foi vendido com esse título.' : 'Opcional. No orçamento, o preço continua editável.'}
          error={priceCents === null ? 'Confira o valor.' : null}
        >
          {(id) => <TextInput id={id} value={price} onChange={setPrice} placeholder="0,00" numeral />}
        </Field>
        <label className="row" style={{ gap: 'var(--sp-2)', cursor: 'pointer', minHeight: 44 }}>
          <input type="checkbox" className="checkbox" checked={active} onChange={(event) => setActive(event.target.checked)} />
          <span style={{ fontSize: 'var(--text-sm)' }}>Em uso (aparece ao montar o orçamento)</span>
        </label>
      </div>
    </Modal>
  )
}
