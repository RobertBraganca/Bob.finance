import { useEffect, useId, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { STAGE_LABEL } from '@shared/comercial'
import { PageHeader } from '../../components/shell/Shell'
import { Button, Card, ConfirmDeleteModal, EmptyState, SkeletonLines, TextInput } from '../../components/ui'
import { money } from '../../lib/format'
import { ClientPicker } from '../clients/ClientPicker'
import { LongTextField } from './DealControls'
import { TrailCard } from './Trail'
import { comercialApi, useComercialMutation, usePersonDetail } from './useComercial'
import type { Person } from './types'

/** Ficha da pessoa (docs/specs/comercial): dados, empresa, negócios e trilha. */
export function PersonDetailPage() {
  const { id: rawId } = useParams()
  const id = Number(rawId)
  const navigate = useNavigate()
  const detail = usePersonDetail(Number.isFinite(id) ? id : null)
  const [deleting, setDeleting] = useState(false)
  const remove = useComercialMutation(() => comercialApi.deletePerson(id), { success: 'Pessoa removida', onSuccess: () => navigate('/comercial/base?ver=pessoas') })
  const d = detail.data

  if (detail.isError) {
    return (
      <>
        <PageHeader title="Pessoa" />
        <div className="page">
          <Card>
            <EmptyState icon="search" title="Pessoa não encontrada" action={<Button onClick={() => navigate('/comercial/base?ver=pessoas')}>Voltar à base</Button>} />
          </Card>
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={d?.person.name ?? 'Pessoa'}
        subtitle={d ? [d.person.role, d.client?.name ?? 'sem empresa'].filter(Boolean).join(' · ') : undefined}
        actions={
          <Button variant="quiet" icon="arrowLeft" onClick={() => navigate(d?.client ? `/comercial/empresas/${d.client.id}` : '/comercial/base?ver=pessoas')}>
            {d?.client ? d.client.name : 'Clientes'}
          </Button>
        }
      />
      <div className="page stack stack--loose">
        {!d ? (
          <Card>
            <SkeletonLines lines={6} />
          </Card>
        ) : (
          <div className="detail-grid">
            <div className="stack stack--loose">
              <TrailCard items={d.trail} target={{ personId: d.person.id, clientId: d.person.clientId }} showDeal />
            </div>
            <div className="stack stack--loose">
              <PersonForm person={d.person} />
              <Card title="Negócios">
                {d.deals.length === 0 ? (
                  <p className="muted" style={{ margin: 0 }}>
                    Nenhum negócio ligado.
                  </p>
                ) : (
                  <ul className="plain-list">
                    {d.deals.map((deal) => (
                      <li key={deal.id} className="row row--between" style={{ gap: 'var(--sp-2)' }}>
                        <button type="button" className="link-button" onClick={() => navigate(`/comercial/negocios/${deal.id}`)}>
                          {deal.title}
                        </button>
                        <span className="muted">
                          {STAGE_LABEL[deal.stage]}
                          {deal.valueCents ? ` · ${money(deal.valueCents)}` : ''}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Card>
              <Button variant="quiet" icon="trash" onClick={() => setDeleting(true)}>
                Remover pessoa
              </Button>
            </div>
          </div>
        )}
      </div>
      {deleting && d && (
        <ConfirmDeleteModal
          title={`Remover ${d.person.name}?`}
          body="A pessoa sai da base. Os toques registrados com ela continuam na trilha da empresa e dos negócios, sem o nome."
          confirmLabel="Remover pessoa"
          pending={remove.isPending}
          onCancel={() => setDeleting(false)}
          onConfirm={() => remove.mutate(undefined)}
        />
      )}
    </>
  )
}

function PersonForm({ person }: { person: Person }) {
  const [form, setForm] = useState(() => toForm(person))
  useEffect(() => setForm(toForm(person)), [person])
  const ids = { name: useId(), role: useId(), email: useId(), phone: useId(), company: useId(), inDeals: useId() }
  const dirty = JSON.stringify(form) !== JSON.stringify(toForm(person))
  const save = useComercialMutation(
    () =>
      comercialApi.updatePerson(person.id, {
        name: form.name.trim(),
        role: form.role.trim() || null,
        email: form.email.trim() || null,
        phone: form.phone.trim() || null,
        clientId: form.clientId,
        isPrimary: form.isPrimary,
        roleInDeals: form.roleInDeals.trim() || null,
        notes: form.notes.trim() || null,
      }),
    { success: 'Pessoa salva' },
  )
  const set = (patch: Partial<ReturnType<typeof toForm>>) => setForm((f) => ({ ...f, ...patch }))
  return (
    <Card title="Dados">
      <div className="stack">
        <div className="field">
          <label className="field__label" htmlFor={ids.name}>
            Nome
          </label>
          <TextInput id={ids.name} value={form.name} onChange={(v) => set({ name: v })} />
        </div>
        <div className="field">
          <label className="field__label" htmlFor={ids.company}>
            Empresa
          </label>
          <ClientPicker id={ids.company} value={form.clientId} onChange={(c) => set({ clientId: c?.id ?? null })} />
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.role}>
              Cargo
            </label>
            <TextInput id={ids.role} value={form.role} onChange={(v) => set({ role: v })} />
          </div>
          <div className="field" style={{ flex: '1 1 160px' }}>
            <label className="field__label" htmlFor={ids.inDeals}>
              Papel nos negócios
            </label>
            <TextInput id={ids.inDeals} value={form.roleInDeals} onChange={(v) => set({ roleInDeals: v })} placeholder="Decide, influencia, paga…" />
          </div>
        </div>
        <div className="row row--wrap" style={{ gap: 'var(--sp-3)' }}>
          <div className="field" style={{ flex: '1 1 180px' }}>
            <label className="field__label" htmlFor={ids.email}>
              E-mail
            </label>
            <TextInput id={ids.email} value={form.email} onChange={(v) => set({ email: v })} type="email" />
          </div>
          <div className="field" style={{ flex: '1 1 140px' }}>
            <label className="field__label" htmlFor={ids.phone}>
              Telefone
            </label>
            <TextInput id={ids.phone} value={form.phone} onChange={(v) => set({ phone: v })} type="tel" />
          </div>
        </div>
        <label className="row" style={{ gap: 'var(--sp-2)', cursor: 'pointer' }}>
          <input type="checkbox" className="checkbox" checked={form.isPrimary} onChange={(e) => set({ isPrimary: e.target.checked })} />
          <span style={{ fontSize: 'var(--text-sm)' }}>Contato principal da empresa</span>
        </label>
        <LongTextField label="Notas" value={form.notes} onChange={(v) => set({ notes: v })} />
        <div className="row" style={{ justifyContent: 'flex-end' }}>
          <Button variant={dirty ? 'primary' : 'ghost'} icon="check" disabled={!dirty || !form.name.trim()} onClick={() => save.mutate(undefined)} loading={save.isPending}>
            Salvar
          </Button>
        </div>
      </div>
    </Card>
  )
}

function toForm(p: Person) {
  return {
    name: p.name,
    role: p.role ?? '',
    email: p.email ?? '',
    phone: p.phone ?? '',
    clientId: p.clientId,
    isPrimary: p.isPrimary,
    roleInDeals: p.roleInDeals ?? '',
    notes: p.notes ?? '',
  }
}
