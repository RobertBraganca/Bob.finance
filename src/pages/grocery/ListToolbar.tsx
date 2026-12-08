import { useMemo, useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { GROCERY_SECTIONS, normalizeName, searchProducts, suggestSection, type GrocerySection, type GroceryUnit } from '@shared/grocery'
import { api, ApiError } from '../../lib/api'
import { money } from '../../lib/format'
import { Button, Field, Icon, Modal, Segmented, Select, TextInput, useToast } from '../../components/ui'
import { groceryKeys } from './useGrocery'
import { sectionCounts, type SectionFilter } from './sections'
import type { GroceryItem, GroceryProduct } from './types'

/**
 * Barra fixa no topo da lista (ajustes de 08/12/2026): a busca filtra a lista
 * enquanto digita e é também onde se adiciona produto, sem rolar até o fim.
 * Digitou algo que não está na lista: aparecem os produtos do catálogo que
 * casam (com sinônimos: "pasta de dente" acha "Creme dental") e, se nenhum é
 * exatamente o digitado, "Criar". Os chips filtram por seção.
 */
export function ListToolbar({
  items,
  products,
  catalog,
  query,
  onQuery,
  filter,
  onFilter,
  onAdd,
}: {
  items: GroceryItem[]
  products: GroceryProduct[]
  catalog: Map<number, GroceryProduct>
  query: string
  onQuery: (q: string) => void
  filter: SectionFilter
  onFilter: (f: SectionFilter) => void
  onAdd: (product: GroceryProduct) => void
}) {
  const [creating, setCreating] = useState<string | null>(null)
  const inList = useMemo(() => new Set(items.map((i) => i.productId)), [items])
  const chips = sectionCounts(items, catalog)
  const q = normalizeName(query)
  const candidates = q ? searchProducts(query, products.filter((p) => !inList.has(p.id))).slice(0, 6) : []
  const exact = products.some((p) => normalizeName(p.name) === q)

  const add = (p: GroceryProduct) => {
    onAdd(p)
    onQuery('')
  }

  return (
    <div className="grocery-toolbar">
      <div className="grocery-search">
        <Icon name="search" size={16} />
        <input
          className="grocery-search__input"
          type="search"
          inputMode="search"
          enterKeyHint="search"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
          placeholder="Buscar ou adicionar produto"
          aria-label="Buscar na lista ou adicionar produto"
        />
        {query && <Button size="sm" variant="quiet" icon="x" title="Limpar busca" onClick={() => onQuery('')} />}
      </div>

      {q && (candidates.length > 0 || !exact) && (
        <ul className="grocery-suggest" aria-label="Adicionar à lista">
          {candidates.map((p) => (
            <li key={p.id}>
              <button type="button" className="grocery-suggest__item" onClick={() => add(p)}>
                <Icon name="plus" size={14} />
                <span className="truncate" style={{ flex: 1 }}>
                  {p.name}
                </span>
                <span className="muted numeral">{p.lastUnitPriceCents !== null ? `${money(p.lastUnitPriceCents)}/${p.unit}` : 'sem preço'}</span>
              </button>
            </li>
          ))}
          {!exact && (
            <li>
              <button type="button" className="grocery-suggest__item grocery-suggest__item--new" onClick={() => setCreating(query.trim())}>
                <Icon name="plus" size={14} />
                <span className="truncate" style={{ flex: 1 }}>
                  Criar “{query.trim()}”
                </span>
                <span className="muted">produto novo</span>
              </button>
            </li>
          )}
        </ul>
      )}

      {chips.length > 1 && (
        <div className="grocery-chips" role="group" aria-label="Filtrar por seção">
          <button type="button" className="grocery-chip" aria-pressed={filter === 'todas'} onClick={() => onFilter('todas')}>
            Todas <span className="grocery-chip__count">{items.length}</span>
          </button>
          {chips.map((c) => (
            <button key={c.key} type="button" className="grocery-chip" aria-pressed={filter === c.key} onClick={() => onFilter(filter === c.key ? 'todas' : c.key)}>
              {c.short} <span className="grocery-chip__count">{c.count}</span>
            </button>
          ))}
        </div>
      )}

      {creating !== null && (
        <NewProductModal
          initialName={creating}
          onClose={() => setCreating(null)}
          onCreated={(p) => {
            setCreating(null)
            add(p)
          }}
        />
      )}
    </div>
  )
}

/** Produto novo: nome, unidade e seção (sugerida pelo nome, trocável). */
function NewProductModal({ initialName, onClose, onCreated }: { initialName: string; onClose: () => void; onCreated: (p: GroceryProduct) => void }) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const [name, setName] = useState(initialName)
  const [unit, setUnit] = useState<GroceryUnit>('un')
  const [section, setSection] = useState<GrocerySection | null>(null)
  const effectiveSection = section ?? suggestSection(name)
  const [error, setError] = useState<string | null>(null)

  const create = useMutation({
    mutationFn: () => api.post<{ product: GroceryProduct }>('/grocery/products', { name, unit, section: effectiveSection }),
    onSuccess: ({ product }) => {
      void queryClient.invalidateQueries({ queryKey: groceryKeys.products })
      onCreated({ ...product, lastUnitPriceCents: null, lastPurchasedOn: null })
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : 'Não foi possível criar o produto. Confira a conexão e tente de novo.', 'error'),
  })

  const submit = () => {
    if (!normalizeName(name)) return setError('Digite o nome do produto.')
    create.mutate()
  }

  return (
    <Modal
      title="Produto novo"
      onClose={onClose}
      footer={
        <>
          <Button variant="quiet" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="primary" icon="plus" loading={create.isPending} onClick={submit}>
            Adicionar à lista
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(e) => {
          e.preventDefault()
          submit()
        }}
      >
        <Field label="Nome" error={error} hint="Prefira o nome genérico (Açúcar refinado 1kg): o preço é comparado entre compras pelo nome.">
          {(id) => (
            <TextInput
              id={id}
              value={name}
              onChange={(v) => {
                setName(v)
                setError(null)
              }}
            />
          )}
        </Field>
        <Field label="Unidade do preço">
          {() => (
            <Segmented<GroceryUnit>
              ariaLabel="Unidade do preço"
              value={unit}
              onChange={setUnit}
              options={[
                { value: 'un', label: 'Unidade' },
                { value: 'kg', label: 'Quilo' },
                { value: 'L', label: 'Litro' },
              ]}
            />
          )}
        </Field>
        <Field label="Seção" hint={section === null ? 'Sugerida pelo nome' : undefined}>
          {(id) => (
            <Select<GrocerySection> id={id} value={effectiveSection} onChange={(v) => v && setSection(v)} options={GROCERY_SECTIONS.map((s) => ({ value: s.key, label: s.label }))} />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
