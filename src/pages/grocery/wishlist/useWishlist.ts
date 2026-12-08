import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { WishlistPriority, WishlistScope, WishlistStatus } from '@shared/wishlist'
import { api, ApiError } from '../../../lib/api'
import { useToast } from '../../../components/ui'

/** Forma da resposta de /wishlist (_shared/services/wishlist.ts). */
export type WishItem = {
  id: number
  name: string
  scope: WishlistScope
  priority: WishlistPriority
  estimatedCents: number | null
  targetMonth: string | null
  url: string | null
  notes: string | null
  status: WishlistStatus
  boughtOn: string | null
  paidCents: number | null
  transactionId: number | null
  transaction: { postedOn: string; description: string; amountCents: number; accountName: string | null } | null
  createdAt: string
}

export type WishLinkCandidate = {
  id: number
  postedOn: string
  description: string
  amountCents: number
  accountName: string | null
  differenceCents: number
}

export type WishFields = {
  name: string
  scope: WishlistScope
  priority: WishlistPriority
  estimatedCents: number | null
  targetMonth: string | null
  url: string | null
  notes: string | null
}

export const wishKeys = {
  all: ['wishlist'] as const,
  candidates: (id: number) => ['wishlist', 'link-candidates', id] as const,
}

export function useWishlist() {
  return useQuery({
    queryKey: wishKeys.all,
    queryFn: () => api.get<{ items: WishItem[] }>('/wishlist').then((r) => r.items),
  })
}

/** Mutação que, ao dar certo, relê a lista e avisa; no erro, mostra a mensagem do servidor. */
export function useWishMutation<TInput, TResult = WishItem>(
  run: (input: TInput) => Promise<TResult>,
  options: { success?: string; fallback: string; onSuccess?: (result: TResult) => void },
) {
  const queryClient = useQueryClient()
  const toast = useToast()
  return useMutation({
    mutationFn: run,
    onSuccess: (result) => {
      void queryClient.invalidateQueries({ queryKey: wishKeys.all })
      if (options.success) toast(options.success)
      options.onSuccess?.(result)
    },
    onError: (e) => toast(e instanceof ApiError ? e.message : options.fallback, 'error'),
  })
}
