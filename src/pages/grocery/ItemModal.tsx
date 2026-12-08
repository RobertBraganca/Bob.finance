import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { GROCERY_SECTIONS, subtotalCents, unitPriceFromLabel, type GrocerySection } from '@shared/grocery'
import { api, ApiError } from '../../lib/api'
import { centsToInput, money, parseMoneyInput } from '../../lib/format'
import { Button, Field, Modal, Segmented, Select, TextInput, useToast } from '../../components/ui'
import { PriceChange, parseQty, qtyToInput } from './parts'
import { groceryKeys } from './useGrocery'
import type { GroceryItem } from './types'

type PriceMode = 'unit' | 'label'

/**
 * Preço e quantidade de um item, no corredor. Preço primeiro (é o que se
 * digita; o modal foca o primeiro campo), já preenchido com o último pago.
 * Item vendido a quilo tem o modo "Valor da etiqueta": peso e total da
 * etiqueta da balança, e o preço por kg sai da conta (08/12/2026: a muçarela
 * entrou com o total da etiqueta no campo de preço por kg). A seção do
 * produto também se troca aqui.
 */
export function ItemModal({
  item,
  onSave,
  onUncheck,
  onClose,
}: {
  item: GroceryItem & { section: GrocerySection }
  onSave: (values: { qty: number; unitPriceCents: number }) => void
  onUncheck: () => void
  onClose: () => void
}) {
  const toast = useToast()
  const queryClient = useQueryClient()
  const weighed = item.unit === 'kg'
  const [mode, setMode] = useState<PriceMode>(weighed ? 'label' : 'unit')
  const [qty, setQty] = useState(qtyToInput(item.qty ?? item.plannedQty))
  const [price, setPrice] = useState(centsToInput(item.unitPriceCents ?? item.lastUnitPriceCents))
  const [label, setLabel] = useState(item.unitPriceCents !== null && item.qty !== null ? centsToInput(subtotalCents(item.qty, item.unitPriceCents)) : '')
  const [section, setSection] = useState<GrocerySection>(item.section)
  const [error, setError] = useState<string | null>(null)

  const parsedQty = parseQty(qty)
  const parsedLabel = parseMoneyInput(label)
  const unitPrice =
    mode === 'label'
      ? parsedQty !== null && parsedLabel !== null && parsedLabel >= 0
        ? unitPriceFromLabel(parsedQty, parsedLabel)
        : null
      : (() => {
          const p = parseMoneyInput(price)
          return p !== null && p >= 0 ? p : null
        })()
  const subtotal = parsedQty !== null && unitPrice !== null ? subtotalCents(parsedQty, unitPrice) : null

  const moveSection = useMutation({
    mutationFn: (next: GrocerySection) => api.patch(`/grocery/products/${item.productId}`, { section: next }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: groceryKeys.products })
      void queryClient.invalidateQueries({ queryKey: groceryKeys.active })
    },
    onError: (e) => {
      setSection(item.section)
      toast(e instanceof ApiError ? e.message : 'Não foi possível trocar a seção. Confira a conexão e tente de novo.', 'error')
    },
  })

  const save = () => {
    if (parsedQty === null) return setError(weighed ? 'Digite o peso, por exemplo 0,354.' : 'Digite a quantidade, por exemplo 1 ou 2.')
    if (unitPrice === null) return setError(mode === 'label' ? 'Digite o valor total da etiqueta, por exemplo 14,08.' : `Digite o preço por ${item.unit}, por exemplo 6,49.`)
    onSave({ qty: parsedQty, unitPriceCents: unitPrice })
  }

  const qtyField = (
    <Field label={weighed ? 'Peso (kg)' : `Quantidade (${item.unit})`}>{(id) => <TextInput id={id} numeral value={qty} onChange={setQty} />}</Field>
  )

  return (
    <Modal
      title={item.name}
      onClose={onClose}
      footer={
        <>
          {item.checked ? (
            <Button variant="quiet" onClick={onUncheck}>
              Tirar do carrinho
            </Button>
          ) : (
            <span />
          )}
          <Button variant="primary" icon="check" onClick={save}>
            Pôr no carrinho
          </Button>
        </>
      }
    >
      <form
        className="stack"
        onSubmit={(event) => {
          event.preventDefault()
          save()
        }}
      >
        {weighed && (
          <Segmented<PriceMode>
            ariaLabel="Como digitar o preço"
            value={mode}
            onChange={(m) => {
              setMode(m)
              setError(null)
            }}
            options={[
              { value: 'label', label: 'Valor da etiqueta' },
              { value: 'unit', label: 'Preço por kg' },
            ]}
          />
        )}
        {mode === 'label' ? (
          <div className="grid-2" style={{ gap: 'var(--sp-3)' }}>
            {qtyField}
            <Field label="Valor da etiqueta (R$)" hint="O total impresso na etiqueta da balança">
              {(id) => <TextInput id={id} numeral value={label} onChange={setLabel} placeholder="0,00" />}
            </Field>
          </div>
        ) : (
          <div className="grid-2" style={{ gap: 'var(--sp-3)' }}>
            <Field
              label={`Preço por ${item.unit}`}
              hint={item.lastUnitPriceCents !== null ? `Último: ${money(item.lastUnitPriceCents)}. Confira na gôndola.` : 'Primeira compra deste produto'}
            >
              {(id) => <TextInput id={id} numeral value={price} onChange={setPrice} placeholder="0,00" />}
            </Field>
            {qtyField}
          </div>
        )}
        <div className="row row--between" aria-live="polite">
          <span className="muted">{mode === 'label' && unitPrice !== null ? `${money(unitPrice)}/kg` : 'Subtotal'}</span>
          <span className="row" style={{ gap: 'var(--sp-2)' }}>
            <PriceChange price={unitPrice} last={item.lastUnitPriceCents} />
            <strong className="numeral">{subtotal === null ? '-' : money(subtotal)}</strong>
          </span>
        </div>
        {error && <span className="field__error">{error}</span>}
        <Field label="Seção" hint={moveSection.isPending ? 'Salvando…' : 'Vale para este produto em todas as listas'}>
          {(id) => (
            <Select<GrocerySection>
              id={id}
              value={section}
              onChange={(v) => {
                if (!v || v === section) return
                setSection(v)
                moveSection.mutate(v)
              }}
              options={GROCERY_SECTIONS.map((s) => ({ value: s.key, label: s.label }))}
            />
          )}
        </Field>
        <button type="submit" hidden />
      </form>
    </Modal>
  )
}
