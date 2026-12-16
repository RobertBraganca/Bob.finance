import { useEffect, useRef, useState } from 'react'
import { Icon } from './Icon'

const hhmm = (date: Date) => date.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })

/**
 * Barra global de conexão (handoff §6 e §8, decisão da etapa 13): fina, no
 * topo, para o app todo.
 *
 * - Sem rede: "Sem conexão · mostrando dados de {hora}". A hora é a do
 *   último momento em que o navegador estava on-line (ao perder a conexão,
 *   ou a hora em que a página abriu, se já abriu sem rede).
 * - Ao voltar: "Conectado" por 2 s, e some.
 * - `role="status"` sempre montado, para o leitor de tela já conhecer a
 *   região antes de a mensagem aparecer.
 *
 * Compras mantém o indicador de pendências próprio; esta barra não sabe
 * nada de fila de sincronização.
 */
export function OfflineBar() {
  const [online, setOnline] = useState(() => (typeof navigator === 'undefined' ? true : navigator.onLine))
  const [since, setSince] = useState(() => new Date())
  const [justReconnected, setJustReconnected] = useState(false)
  const timer = useRef<number | undefined>(undefined)

  useEffect(() => {
    const goOffline = () => {
      window.clearTimeout(timer.current)
      setJustReconnected(false)
      setOnline(false)
      setSince(new Date())
    }
    const goOnline = () => {
      setOnline(true)
      setJustReconnected(true)
      window.clearTimeout(timer.current)
      timer.current = window.setTimeout(() => setJustReconnected(false), 2000)
    }
    window.addEventListener('offline', goOffline)
    window.addEventListener('online', goOnline)
    return () => {
      window.removeEventListener('offline', goOffline)
      window.removeEventListener('online', goOnline)
      window.clearTimeout(timer.current)
    }
  }, [])

  const visible = !online || justReconnected

  return (
    <div role="status" className="offline-bar-region">
      {visible && (
        <div className={['offline-bar', online && 'offline-bar--back'].filter(Boolean).join(' ')}>
          <Icon name={online ? 'check' : 'alert'} size={12} strokeWidth={2.4} />
          {online ? 'Conectado' : `Sem conexão · mostrando dados de ${hhmm(since)}`}
        </div>
      )}
    </div>
  )
}
