import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../lib/api'
import { useToast } from '../../components/ui'
import type { AlertKey, DealKindV2, LifecycleManual } from '@shared/comercial'
import type { BaseSegment, CompaniesResponse, Deal, DealDetail, DealsResponse, PersonDetail, PersonRow } from './types'

/**
 * Leitura e escrita da área Comercial (docs/specs/comercial). Toda escrita
 * invalida as chaves comerciais e as antigas (clientes, orçamentos, cotações),
 * porque um negócio aparece nas duas.
 */

const COMERCIAL_KEYS = ['comercial', 'deals', 'clients', 'client', 'proposals', 'proposal', 'pricing-quotes', 'pricing-quote-analytics']

export function useInvalidateComercial() {
  const queryClient = useQueryClient()
  return (everything = false) => {
    if (everything) return queryClient.invalidateQueries()
    for (const key of COMERCIAL_KEYS) queryClient.invalidateQueries({ queryKey: [key] })
  }
}

export type DealsQuery = { kind?: DealKindV2; alert?: AlertKey; view?: 'open' | 'closed' | 'all'; from?: string; to?: string; q?: string; clientId?: number }

export function useDeals(query: DealsQuery) {
  return useQuery({
    queryKey: ['comercial', 'deals', query],
    queryFn: () => api.get<DealsResponse>('/pricing/deals', query),
    placeholderData: (previous) => previous,
  })
}

export function useDealDetail(id: number | null) {
  return useQuery({
    queryKey: ['comercial', 'deal', id],
    queryFn: () => api.get<DealDetail>(`/pricing/deals/${id}`),
    enabled: id != null,
  })
}

export function useCompanies(segment: BaseSegment, q: string) {
  return useQuery({
    queryKey: ['comercial', 'companies', segment, q],
    queryFn: () => api.get<CompaniesResponse>('/pricing/base/companies', { segment, q: q || undefined }),
    placeholderData: (previous) => previous,
  })
}

export function usePeople(q: string, clientId?: number) {
  return useQuery({
    queryKey: ['comercial', 'people', q, clientId ?? null],
    queryFn: () => api.get<{ people: PersonRow[] }>('/pricing/people', { q: q || undefined, clientId }),
    placeholderData: (previous) => previous,
  })
}

export function usePersonDetail(id: number | null) {
  return useQuery({
    queryKey: ['comercial', 'person', id],
    queryFn: () => api.get<PersonDetail>(`/pricing/people/${id}`),
    enabled: id != null,
  })
}

/** Mutação com toast de erro e invalidação comercial no sucesso. */
export function useComercialMutation<TInput, TResult = unknown>(
  fn: (input: TInput) => Promise<TResult>,
  opts: { success?: string | ((result: TResult, input: TInput) => string); everything?: boolean; onSuccess?: (result: TResult, input: TInput) => void } = {},
) {
  const toast = useToast()
  const invalidate = useInvalidateComercial()
  return useMutation({
    mutationFn: fn,
    onSuccess: (result, input) => {
      invalidate(opts.everything)
      if (opts.success) toast(typeof opts.success === 'string' ? opts.success : opts.success(result, input))
      opts.onSuccess?.(result, input)
    },
    onError: (error) => toast(error instanceof Error ? error.message : 'algo deu errado', 'error'),
  })
}

export const comercialApi = {
  createDeal: (body: Partial<Deal> & { title: string }) => api.post<Deal>('/pricing/deals', body),
  updateDeal: (id: number, body: Partial<Deal>) => api.patch<Deal>(`/pricing/deals/${id}`, body),
  setStage: (id: number, stage: string, lostReason?: string | null) => api.post<Deal>(`/pricing/deals/${id}/stage`, { stage, lostReason }),
  setPaused: (id: number, paused: boolean) => api.post<Deal>(`/pricing/deals/${id}/pause`, { paused }),
  reopen: (id: number) => api.post<{ deal: Deal; keptTransactions: number }>(`/pricing/deals/${id}/reopen`),
  win: (id: number, body: unknown) => api.post<Deal>(`/pricing/deals/${id}/win`, body),
  deleteDeal: (id: number) => api.del<{ ok: true }>(`/pricing/deals/${id}`),
  createTouch: (body: { kind: string; happenedOn: string; text?: string | null; clientId?: number | null; personId?: number | null; dealId?: number | null }) =>
    api.post('/pricing/touches', body),
  deleteTouch: (id: number) => api.del(`/pricing/touches/${id}`),
  createPerson: (body: Record<string, unknown>) => api.post('/pricing/people', body),
  updatePerson: (id: number, body: Record<string, unknown>) => api.patch(`/pricing/people/${id}`, body),
  deletePerson: (id: number) => api.del(`/pricing/people/${id}`),
  setLifecycle: (clientId: number, lifecycleManual: LifecycleManual) => api.patch(`/pricing/companies/${clientId}/lifecycle`, { lifecycleManual }),
}
