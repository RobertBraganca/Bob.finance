import { lazy, Suspense, useEffect, useState } from 'react'
import { Navigate, Route, Routes, useLocation } from 'react-router-dom'
import { BottomNav, Sidebar } from './components/shell/Shell'
import { AssistantPanel } from './components/assistant/AssistantPanel'
import { SidebarInset, SidebarProvider } from './components/ui/sidebar'
import { Card, Icon, OfflineBar, PageSkeleton } from './components/ui'
import { telemetry } from './lib/telemetry'
import { useAuth } from './lib/auth'
import { useUserProfile } from './lib/store'
import { LoginPage } from './pages/Login'
import { AccessDenied, AccountantApp, SetPasswordPage } from './pages/accountant/AccountantApp'
import { api } from './lib/api'
import { arrivedToSetPassword } from './lib/supabaseClient'
import { useQuery } from '@tanstack/react-query'
import { NotFoundPage, RouteErrorBoundary, clearChunkReloadFlag } from './components/shell/RouteErrorBoundary'

/**
 * Uma tela por rota, carregada só na primeira visita — antes disto, o
 * build de produção gerava um bundle único de ~1,4 MB (402 KB gzip) com as
 * 14 telas inteiras, mesmo pra quem só abre o Painel (achado de 29/08/2026).
 * `LoginPage` acima fica de fora de propósito: é a única coisa que TEM que
 * carregar antes de saber se existe sessão, então adiá-la só atrasaria o
 * próprio login. Cada `import()` resolve pro módulo inteiro da página — o
 * `.then` extrai só o export nomeado que `React.lazy` precisa (`default`).
 */
const Dashboard = lazy(() => import('./pages/Dashboard').then((m) => ({ default: m.Dashboard })))
const CompanyPage = lazy(() => import('./pages/company/CompanyPage').then((m) => ({ default: m.CompanyPage })))
const ImportPage = lazy(() => import('./pages/Import').then((m) => ({ default: m.ImportPage })))
const TransactionsPage = lazy(() => import('./pages/Transactions').then((m) => ({ default: m.TransactionsPage })))
const CategoriesPage = lazy(() => import('./pages/Categories').then((m) => ({ default: m.CategoriesPage })))
const DailyPage = lazy(() => import('./pages/Daily').then((m) => ({ default: m.DailyPage })))
const GoalsPage = lazy(() => import('./pages/Goals').then((m) => ({ default: m.GoalsPage })))
const BudgetSettingsPage = lazy(() => import('./pages/budget/BudgetSettingsPage').then((m) => ({ default: m.BudgetSettingsPage })))
const DebtPage = lazy(() => import('./pages/Debt').then((m) => ({ default: m.DebtPage })))
const CreditCardsPage = lazy(() => import('./pages/CreditCards').then((m) => ({ default: m.CreditCardsPage })))
const InvestmentsPage = lazy(() => import('./pages/Investments').then((m) => ({ default: m.InvestmentsPage })))
const PatrimonioPage = lazy(() => import('./pages/Patrimonio').then((m) => ({ default: m.PatrimonioPage })))
const FinancialHealthPage = lazy(() =>
  import('./pages/FinancialHealth').then((m) => ({ default: m.FinancialHealthPage })),
)
const AccountantPage = lazy(() => import('./pages/accountant/AccountantPage').then((m) => ({ default: m.AccountantPage })))
const GroceryPage = lazy(() => import('./pages/grocery/GroceryPage').then((m) => ({ default: m.GroceryPage })))
const PricingPage = lazy(() => import('./pages/Pricing').then((m) => ({ default: m.PricingPage })))
const ProposalFormPage = lazy(() => import('./pages/proposals/ProposalFormPage').then((m) => ({ default: m.ProposalFormPage })))
const ProposalDetailPage = lazy(() => import('./pages/proposals/ProposalDetailPage').then((m) => ({ default: m.ProposalDetailPage })))
const ClientDetailPage = lazy(() => import('./pages/clients/ClientDetailPage').then((m) => ({ default: m.ClientDetailPage })))
const DealDetailPage = lazy(() => import('./pages/comercial/DealDetailPage').then((m) => ({ default: m.DealDetailPage })))
const PersonDetailPage = lazy(() => import('./pages/comercial/PersonDetailPage').then((m) => ({ default: m.PersonDetailPage })))
const SettingsPage = lazy(() => import('./pages/Settings').then((m) => ({ default: m.SettingsPage })))
const ProfilePage = lazy(() => import('./pages/Profile').then((m) => ({ default: m.ProfilePage })))

/**
 * Rota de desenvolvimento do assistente (`/dev/assistente`): só existe no
 * `vite dev`. Em produção `import.meta.env.DEV` é `false` na compilação, então
 * o `import()` abaixo e o chunk dele não entram no build.
 */
const AssistantDevPage = import.meta.env.DEV
  ? lazy(() => import('./pages/dev/AssistantDev').then((m) => ({ default: m.AssistantDevPage })))
  : null

/** Fallback do Suspense enquanto o chunk da rota baixa — só aparece na
 * primeira visita a cada tela (chunk fica em cache do navegador depois).
 * Genérico de propósito: não sabe ainda qual tela está vindo. */
function RouteFallback() {
  return (
    <PageSkeleton
      cards={[
        { span: 12, variant: 'block', height: 120 },
        { span: 6, variant: 'lines', lines: 4 },
        { span: 6, variant: 'lines', lines: 4 },
      ]}
    />
  )
}

/**
 * `.claude/launch.json` keeps `autoPort: true` on purpose (vite.config.ts's
 * own comment: another session's dev server may already hold 5173), mas
 * preferências como tema (`lib/theme.tsx`) e notificações dispensadas
 * (`lib/insights.ts`) ficam em `localStorage`, escopado por origem (host +
 * porta). Trocar de porta entre reinícios silenciosamente reseta essas
 * preferências — isso avisa em vez de deixar o usuário achar que é bug.
 */
function PortWarning() {
  const [port] = useState(() => window.location.port)
  if (!port || port === '5173') return null
  return (
    <div style={{ margin: 'var(--sp-4) var(--sp-4) 0' }}>
      <Card muted className="row row--wrap">
        <Icon name="alert" size={16} />
        <span style={{ fontSize: 'var(--text-xs)' }}>
          Servidor nesta sessão está na porta {port}, não a 5173 padrão. Preferências salvas
          neste navegador (ex. tema, notificações dispensadas) podem não persistir entre
          reinícios do servidor.
        </span>
      </Card>
    </div>
  )
}

/** Uma feature por rota — chave de log de uso, não rótulo de UI. */
const FEATURE_BY_PATH: Record<string, string> = {
  '/': 'dashboard',
  '/contador': 'accountant',
  '/diario': 'daily',
  '/lancamentos': 'transactions',
  '/dre': 'dre',
  '/metas': 'goals',
  '/dividas': 'debt',
  '/cartoes': 'credit-cards',
  '/investimentos': 'investments',
  '/patrimonio': 'patrimonio',
  '/saude': 'financial-health',
  '/comercial': 'pricing',
  '/parceiros': 'partners',
  '/importar': 'import',
  '/categorias': 'categories',
  '/ajustes': 'settings',
  '/perfil': 'profile',
}

/** `/comercial/orcamentos/12` → `/comercial`: subpáginas herdam a seção nos mapas abaixo. */
function sectionOf(pathname: string): string {
  return `/${pathname.split('/')[1] ?? ''}`
}

/** Uma chamada por navegação cobre toda página sem precisar instrumentar cada uma. */
function usePageViewTelemetry() {
  const location = useLocation()
  useEffect(() => {
    const feature = FEATURE_BY_PATH[location.pathname] ?? FEATURE_BY_PATH[sectionOf(location.pathname)] ?? 'unknown'
    telemetry.view(feature)
  }, [location.pathname])
}

/** Mesmo rótulo do item de navegação lateral (Shell.tsx) para cada rota. */
const PAGE_TITLE_BY_PATH: Record<string, string> = {
  '/': 'Visão geral',
  '/contador': 'Contador',
  '/patrimonio': 'Patrimônio',
  '/diario': 'Diário',
  '/lancamentos': 'Lançamentos',
  '/dre': 'Minha empresa',
  '/saude': 'Saúde financeira',
  '/comercial': 'Comercial',
  '/parceiros': 'Receita de parceiros',
  '/metas': 'Orçamento',
  '/dividas': 'Endividamento',
  '/investimentos': 'Investimentos',
  '/ajustes': 'Contas e bancos',
  '/cartoes': 'Cartões',
  '/categorias': 'TAGs e regras',
  '/importar': 'Importar',
  '/perfil': 'Perfil',
}

/**
 * Auditoria de acessibilidade de 26/09/2026: numa SPA, trocar de rota não
 * recarrega a página, então o título da aba (e o que um leitor de tela
 * anuncia ao navegar) ficava travado em "Finanças" pras 15 rotas do app.
 * Mesmo mapa de rótulos da navegação lateral, pra nunca discordar dela.
 */
function usePageTitle() {
  const location = useLocation()
  useEffect(() => {
    const label = PAGE_TITLE_BY_PATH[location.pathname] ?? PAGE_TITLE_BY_PATH[sectionOf(location.pathname)]
    document.title = label ? `${label} · Finanças` : 'Finanças'
  }, [location.pathname])
}

/**
 * Só monta depois do gate de sessão em `App`, então `useUserProfile` (e
 * qualquer outra query autenticada) nunca dispara com um 401 previsível
 * enquanto ninguém logou ainda.
 */
/** Só monta quando a rota terminou de carregar: aí a recarga automática de chunk pode valer de novo. */
function ChunkLoaded() {
  useEffect(() => clearChunkReloadFlag(), [])
  return null
}

function AuthedApp() {
  // Revisão de UX de 26/09/2026: modo "Pessoal" trava telas pensadas só pra
  // quem fatura como PJ/freelancer. Enquanto o perfil ainda carrega, o
  // padrão é `freelancer` (permissivo) — nunca bloqueia de forma
  // momentânea quem já tem acesso, só quando o servidor de fato confirma
  // `personal`.
  const profile = useUserProfile()
  const isPersonalAccount = profile.data?.profile.accountType === 'personal'
  const location = useLocation()

  return (
    <SidebarProvider>
      <Sidebar />
      {/* `min-w-0`: sem isso a área principal crescia até o conteúdo mais
          largo (as 7 abas de Investimentos, 113px além da tela em 840px) em
          vez de deixar a pílula de abas rolar por dentro. */}
      <SidebarInset className="min-w-0">
        <div className="main">
          <PortWarning />
          <RouteErrorBoundary resetKey={location.pathname}>
          <Suspense fallback={<RouteFallback />}>
            <ChunkLoaded />
            <Routes>
              <Route path="/" element={<Dashboard />} />
              <Route path="/diario" element={<DailyPage />} />
              <Route path="/lancamentos" element={<TransactionsPage />} />
              <Route path="/dre" element={<CompanyPage />} />
              <Route path="/metas" element={<GoalsPage />} />
              <Route path="/metas/ajustar" element={<BudgetSettingsPage />} />
              <Route path="/dividas" element={<DebtPage />} />
              <Route path="/cartoes" element={<CreditCardsPage />} />
              <Route path="/investimentos" element={<InvestmentsPage />} />
              <Route path="/patrimonio" element={<PatrimonioPage />} />
              <Route path="/saude" element={<FinancialHealthPage />} />
              {/* Tarefas saiu do app (08/12/2026): link antigo volta para a Visão geral. */}
              <Route path="/tarefas/*" element={<Navigate to="/" replace />} />
              <Route path="/compras" element={<GroceryPage />} />
              {/* Mercado virou Compras (08/12/2026): link antigo mantém a aba. */}
              <Route path="/mercado" element={<LegacyRedirect to="/compras" />} />
              <Route path="/contador" element={isPersonalAccount ? <Navigate to="/" replace /> : <AccountantPage />} />
              {/* Comercial (docs/specs/comercial): a aba é o endereço. */}
              <Route path="/comercial" element={isPersonalAccount ? <Navigate to="/" replace /> : <PricingPage />} />
              {['negocios', 'base', 'servicos', 'parceiros', 'parametros'].map((tab) => (
                <Route key={tab} path={`/comercial/${tab}`} element={isPersonalAccount ? <Navigate to="/" replace /> : <PricingPage />} />
              ))}
              <Route path="/comercial/negocios/:id" element={isPersonalAccount ? <Navigate to="/" replace /> : <DealDetailPage />} />
              <Route path="/comercial/empresas/:id" element={isPersonalAccount ? <Navigate to="/" replace /> : <ClientDetailPage />} />
              <Route path="/comercial/pessoas/:id" element={isPersonalAccount ? <Navigate to="/" replace /> : <PersonDetailPage />} />
              {/* Orçamentos de serviço (decisions/0040): páginas próprias, com endereço. */}
              <Route path="/comercial/orcamentos/novo" element={isPersonalAccount ? <Navigate to="/" replace /> : <ProposalFormPage />} />
              <Route path="/comercial/orcamentos/:id" element={isPersonalAccount ? <Navigate to="/" replace /> : <ProposalDetailPage />} />
              <Route path="/comercial/orcamentos/:id/editar" element={isPersonalAccount ? <Navigate to="/" replace /> : <ProposalFormPage />} />
              {/* Precificação virou Comercial (08/12/2026): links antigos continuam. */}
              <Route path="/precificacao/*" element={<PricingRedirect />} />
              <Route path="/parceiros" element={<Navigate to={isPersonalAccount ? '/' : '/comercial/parceiros'} replace />} />
              <Route path="/importar" element={<ImportPage />} />
              <Route path="/categorias" element={<CategoriesPage />} />
              <Route path="/ajustes" element={<SettingsPage />} />
              <Route path="/perfil" element={<ProfilePage />} />
              {/* Rotas absorvidas como aba em revisão de sidebar (07/09/2026) — redirect para quem
                  não tinha o link salvo com o hash da aba nova. */}
              <Route path="/parcelamentos" element={<Navigate to="/lancamentos" replace />} />
              <Route path="/aposentadoria" element={<Navigate to="/investimentos" replace />} />
              <Route path="/motor" element={<Navigate to="/saude" replace />} />
              <Route path="*" element={<NotFoundPage />} />
            </Routes>
          </Suspense>
          </RouteErrorBoundary>
        </div>
      </SidebarInset>
      {/* Menu inferior do celular (abaixo de 768px); o "Mais" abre a barra lateral em gaveta. */}
      <BottomNav />
      {/* Botão fixo + painel do assistente: um só, em todas as telas autenticadas. */}
      <AssistantPanel />
    </SidebarProvider>
  )
}

/**
 * Raiz do app: a barra de conexão (handoff do redesign, §8) vale para toda
 * tela, inclusive o login e a área do contador, então mora acima do gate.
 */
export function App() {
  return (
    <>
      <OfflineBar />
      <AppRoutes />
    </>
  )
}

function AppRoutes() {
  usePageViewTelemetry()
  usePageTitle()
  const { session, loading } = useAuth()
  const location = useLocation()

  // Só em desenvolvimento: painel do assistente isolado, sem login (ver acima).
  if (import.meta.env.DEV && AssistantDevPage && location.pathname === '/dev/assistente') {
    return (
      <Suspense fallback={null}>
        <AssistantDevPage />
      </Suspense>
    )
  }

  // Nada renderiza (nem a tela de login) até saber se já existe uma sessão
  // salva — evita o flash de "login" antes do redirect silencioso de quem
  // já estava logado.
  if (loading) return null
  if (!session) return <LoginPage />

  return <RoleGate userId={session.user.id} />
}

/**
 * Quem entrou (docs/specs/tarefas-comercial-contador, fase 5): o dono vai direto
 * para o app, sem chamada extra (o id dele é o mesmo fixo do servidor); qualquer
 * outro login pergunta à função `accountant` se é um contador ativo. Quem veio
 * pelo link do convite define a senha primeiro.
 */
const OWNER_USER_ID = '23d255ea-c812-4733-aaff-fdb3ef838117'

function RoleGate({ userId }: { userId: string }) {
  const [settingPassword, setSettingPassword] = useState(arrivedToSetPassword)
  const isOwner = userId === OWNER_USER_ID
  const me = useQuery({
    queryKey: ['accountant', 'me', userId],
    queryFn: () => api.get<{ role: 'owner' | 'accountant'; email: string | null }>('/accountant/me'),
    enabled: !isOwner,
    retry: false,
    staleTime: Infinity,
  })

  if (settingPassword) return <SetPasswordPage onDone={() => setSettingPassword(false)} />
  if (isOwner) return <AuthedApp />
  if (me.isPending) return null
  if (me.data?.role === 'accountant') return <AccountantApp email={me.data.email} />
  if (me.data?.role === 'owner') return <AuthedApp />
  return <AccessDenied />
}

/**
 * `/precificacao...` (antes de 08/12/2026) → `/comercial...`: `?aba=clientes`
 * vira a Base, as outras abas viram caminho, `clientes/:id` vira `empresas/:id`.
 */
function PricingRedirect() {
  const { pathname, search } = useLocation()
  const params = new URLSearchParams(search)
  const rest = pathname.replace(/^\/precificacao/, '')
  if (rest.startsWith('/clientes/')) return <Navigate to={`/comercial/empresas/${rest.slice('/clientes/'.length)}`} replace />
  if (rest.startsWith('/orcamentos')) return <Navigate to={`/comercial${rest}${search}`} replace />
  const aba = params.get('aba')
  const tab = aba === 'clientes' ? 'base' : aba && ['negocios', 'servicos', 'parceiros', 'parametros'].includes(aba) ? aba : null
  return <Navigate to={tab ? `/comercial/${tab}` : '/comercial'} replace />
}

/** Rota renomeada: leva para a nova mantendo `?aba=` e o resto da busca. */
function LegacyRedirect({ to }: { to: string }) {
  const { search } = useLocation()
  return <Navigate to={`${to}${search}`} replace />
}
