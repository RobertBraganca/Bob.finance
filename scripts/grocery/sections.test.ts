import assert from 'node:assert/strict'
import { describe, test } from 'node:test'
import { GROCERY_SECTIONS, searchProducts, subtotalCents, suggestSection, unitPriceFromLabel } from '../../shared/grocery'

/** Seções, busca e preço pela etiqueta (ajustes de 08/12/2026 da lista de compras). */

describe('suggestSection', () => {
  const cases: Array<[string, string]> = [
    ['Banana prata', 'hortifruti'],
    ['Batata inglesa', 'hortifruti'],
    ['Batata palha Karis 400g', 'mercearia'],
    ['Molho de tomate Ekma refil 1,7kg', 'mercearia'],
    ['Patinho bovino', 'acougue'],
    ['Filé de peito de frango Sadia 1kg', 'acougue'],
    ['Queijo muçarela fatiado', 'acougue'],
    ['Pão de forma Plusvita 480g', 'padaria'],
    ['Leite integral Capel 1L', 'laticinios'],
    ['Leite condensado 395g', 'mercearia'],
    ['Leite em pó Ninho integral 380g', 'mercearia'],
    ['Margarina', 'laticinios'],
    ['Ovos brancos grandes c/30', 'laticinios'],
    ['Arroz Catarinão branco 5kg', 'mercearia'],
    ['Macarrão parafuso Sarloni 1kg', 'mercearia'],
    ['Maçã gala', 'hortifruti'],
    ['Vinagre de álcool', 'mercearia'],
    ['Dueto Fugini 170g', 'mercearia'],
    ['Sabão em pó', 'limpeza'],
    ['Filtro de café Aroma Max 102', 'mercearia'],
    ['Refrigerante 2L', 'bebidas'],
    ['Detergente Odd neutro 500ml', 'limpeza'],
    ['Lava-roupas Tixan refil 900ml', 'limpeza'],
    ['Álcool com bicarbonato Sol 1L', 'limpeza'],
    ['Saco de lixo 30L c/30', 'limpeza'],
    ['Creme dental Close Up 70g', 'higiene'],
    ['Papel higiênico Neve 20m c/12', 'higiene'],
    ['Fralda Huggies pants 70und', 'higiene'],
    ['Sabonete Johnson’s amêndoa 80g', 'higiene'],
    ['Conjunto de copos Nadir Lights 300ml', 'outros'],
  ]
  for (const [name, section] of cases) {
    test(`${name} → ${section}`, () => assert.equal(suggestSection(name), section))
  }
  test('toda sugestão é uma seção da lista', () => {
    const keys = new Set(GROCERY_SECTIONS.map((s) => s.key))
    for (const [name] of cases) assert.ok(keys.has(suggestSection(name)))
  })
})

describe('searchProducts', () => {
  const products = [
    { id: 1, name: 'Creme dental Close Up 70g' },
    { id: 2, name: 'Lava-roupas Tixan refil 900ml' },
    { id: 3, name: 'Leite integral Capel 1L' },
    { id: 4, name: 'Leite condensado 395g' },
    { id: 5, name: 'Açúcar refinado 1kg' },
  ]
  const ids = (q: string) => searchProducts(q, products).map((p) => p.id)

  test('sem acento e sem caixa, por pedaço de palavra', () => {
    assert.deepEqual(ids('acucar'), [5])
    assert.deepEqual(ids("LEI"), [3, 4]) // empate: ordem do catálogo
  })
  test('todas as palavras precisam aparecer', () => {
    assert.deepEqual(ids('leite cond'), [4])
  })
  test('sinônimos acham o produto com outro nome', () => {
    assert.deepEqual(ids('pasta de dente'), [1])
    assert.deepEqual(ids('sabão líquido'), [2])
    assert.deepEqual(ids('pasta'), [1]) // começo da frase do sinônimo, digitando no corredor
    // menos de 3 letras não puxa sinônimo
    assert.deepEqual(searchProducts('pa', [{ id: 1, name: 'Creme dental' }]), [])
  })
  test('nome que começa com a busca vem antes', () => {
    const r = searchProducts('cap', [
      { id: 1, name: 'Leite integral Capel 1L' },
      { id: 2, name: 'Capa de chuva' },
    ])
    assert.deepEqual(
      r.map((p) => p.id),
      [2, 1],
    )
  })
  test('busca vazia não devolve nada', () => {
    assert.deepEqual(ids('  '), [])
  })
})

describe('unitPriceFromLabel', () => {
  test('preço por kg que reproduz o total da etiqueta', () => {
    const p = unitPriceFromLabel(0.354, 1408) ?? -1
    assert.equal(subtotalCents(0.354, p), 1408)
    assert.ok(Math.abs(p - 3980) <= 5)
  })
  test('quantidade inteira', () => {
    assert.equal(unitPriceFromLabel(2, 1000), 500)
  })
  test('sem exato possível, fica no mais próximo acima', () => {
    const p = unitPriceFromLabel(2, 1001) ?? -1
    assert.equal(subtotalCents(2, p), 1002)
  })
  test('quantidade zero não tem preço', () => {
    assert.equal(unitPriceFromLabel(0, 1000), null)
  })
})
