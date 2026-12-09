import { NavLink, useLocation } from 'react-router-dom'
import { useState, type ReactNode } from 'react'
import { Icon, type IconName } from '../ui/Icon'
import { FilterSelect } from '../ui'
import { PeriodPickerPopover } from '../ui/PeriodPickerPopover'
import { SectionTabs, type SectionTabsProps } from '../ui/SectionTabs'
import {
  Sidebar as ShadcnSidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  SidebarRail,
  SidebarTrigger,
  useSidebar,
} from '../ui/sidebar'
import { NotificationsBell } from './NotificationsBell'
import { useMeta, useRange, useUserProfile } from '../../lib/store'
import { useTheme } from '../../lib/theme'
import { useAuth } from '../../lib/auth'
import { date as fmtDate } from '../../lib/format'
import { periodBounds, singleMonthOf } from '../../lib/period'
import logo from '../../assets/logo-red.svg'

type NavItem = {
  to: string
  label: string
  icon: IconName
  /**
   * Só aparece pra quem faturou como PJ/freelancer (revisão de UX de
   * 26/09/2026) — travado em Configurações → Perfil, não aqui. Precificação
   * e Receita de parceiros são as duas telas do produto que só fazem
   * sentido pra esse público.
   */
  freelancerOnly?: boolean
}
type NavSection = { label: string; items: NavItem[] }

const NAV_SECTIONS: NavSection[] = [
  // Ordem pedida pelo usuário em 22/10/2026: o que se olha todo dia primeiro. A Saúde
  // financeira saiu do menu (dissolvida em Visão geral e Orçamento; Tarefas saiu do app em 08/12/2026); `/saude`
  // continua no ar para os detalhes e os ajustes.
  {
    label: 'Acompanhar',
    items: [
      { to: '/', label: 'Visão geral', icon: 'dashboard' },
      { to: '/patrimonio', label: 'Patrimônio', icon: 'layers' },
      { to: '/dre', label: 'Minha empresa', icon: 'scale' },
      { to: '/lancamentos', label: 'Lançamentos', icon: 'list' },
      { to: '/diario', label: 'Diário', icon: 'calendar' },
    ],
  },
  {
    label: 'Planejar',
    items: [
      { to: '/metas', label: 'Orçamento', icon: 'target' },
      { to: '/compras', label: 'Compras', icon: 'cart' },
      { to: '/investimentos', label: 'Investimentos', icon: 'trending' },
      { to: '/dividas', label: 'Endividamento', icon: 'landmark' },
      // Comercial: Precificação e Receita de parceiros juntas (`/parceiros` abre a aba Parceiros).
      { to: '/comercial', label: 'Comercial', icon: 'calculator', freelancerOnly: true },
    ],
  },
]

/**
 * "Configurações" (specs/settings-accounts-profiles, "Reorganização da
 * navegação"): infraestrutura que se configura uma vez, não telas abertas
 * todo dia — reagrupada atrás de um item só em vez de competir por espaço
 * com o que o usuário usa no dia a dia. Nenhuma rota muda: cada `to` abaixo
 * é a mesma URL de sempre, inclusive `/cartoes`, que só sai da lista de
 * primeiro nível — segue existindo e navegável normalmente.
 */
const SETTINGS_NAV: NavItem[] = [
  { to: '/perfil', label: 'Perfil', icon: 'user' },
  { to: '/ajustes', label: 'Contas e bancos', icon: 'bank' },
  { to: '/cartoes', label: 'Cartões', icon: 'wallet' },
  { to: '/categorias', label: 'TAGs e regras', icon: 'tags' },
  { to: '/importar', label: 'Importar', icon: 'upload' },
  // Contador (docs/specs/tarefas-comercial-contador): pacote do mês e acesso só leitura da parte PJ.
  { to: '/contador', label: 'Contador', icon: 'file', freelancerOnly: true },
]

function isNavActive(pathname: string, to: string) {
  return to === '/' ? pathname === '/' : pathname === to || pathname.startsWith(`${to}/`)
}

/**
 * Menu inferior do celular (08/12/2026, referência BERA.OS): abaixo de 768px a
 * barra lateral sai de vista e as três telas do dia a dia ficam a um toque. "Mais"
 * abre a mesma barra lateral em gaveta (resto do menu, Configurações, tema e
 * sair), para não manter uma segunda lista de rotas. Medidas do BERA.OS (58px,
 * ícone 22px, rótulo embaixo), com o rótulo em 11px (o mínimo do design system)
 * e o ativo em tinta, como na barra lateral.
 */
const BOTTOM_NAV: Array<{ to: string; label: string; icon: IconName }> = [
  { to: '/', label: 'Visão geral', icon: 'dashboard' },
  { to: '/lancamentos', label: 'Lançamentos', icon: 'list' },
  { to: '/compras', label: 'Compras', icon: 'cart' },
]

export function BottomNav() {
  const location = useLocation()
  const { setOpenMobile, openMobile } = useSidebar()
  const onMain = BOTTOM_NAV.some((item) => isNavActive(location.pathname, item.to))

  return (
    <nav className="bottom-nav" aria-label="Menu principal">
      {BOTTOM_NAV.map((item) => (
        <NavLink key={item.to} to={item.to} end={item.to === '/'} className="bottom-nav__item" onClick={() => setOpenMobile(false)}>
          <Icon name={item.icon} size={22} />
          <span>{item.label}</span>
        </NavLink>
      ))}
      <button
        type="button"
        className={`bottom-nav__item${!onMain || openMobile ? ' active' : ''}`}
        aria-expanded={openMobile}
        onClick={() => setOpenMobile(!openMobile)}
      >
        <Icon name="menu" size={22} />
        <span>Mais</span>
      </button>
    </nav>
  )
}

export function Sidebar() {
  const meta = useMeta()
  const profile = useUserProfile()
  const isPersonalAccount = profile.data?.profile.accountType === 'personal'
  const location = useLocation()
  const uncategorized = meta.data?.ledger.count === 0 ? 0 : undefined
  const { setOpenMobile } = useSidebar()
  const { theme, toggle } = useTheme()
  const isDark = theme === 'dark'
  const { signOut } = useAuth()
  // Aberto por padrão se a rota atual já está em Configurações, ou se o
  // sinal de "comece aqui" (nenhum lançamento ainda) está ativo — do
  // contrário, começa fechado para não competir por espaço com o resto.
  const [settingsOpen, setSettingsOpen] = useState(
    () => SETTINGS_NAV.some((item) => location.pathname === item.to) || uncategorized === 0,
  )

  return (
    <ShadcnSidebar collapsible="icon">
      <SidebarHeader>
        <div className="flex items-center justify-between gap-2 px-2 py-1">
          <div className="flex items-center gap-2 overflow-hidden">
            <img src={logo} alt="BOB.OS" className="size-6 shrink-0" />
            <span className="truncate text-sm font-semibold group-data-[collapsible=icon]:hidden">
              Finanças
            </span>
          </div>
          <SidebarTrigger className="group-data-[collapsible=icon]:hidden" />
        </div>
      </SidebarHeader>

      <SidebarContent>
        {NAV_SECTIONS.map((section) => (
          <SidebarGroup key={section.label}>
            <SidebarGroupLabel>{section.label}</SidebarGroupLabel>
            <SidebarMenu>
              {section.items
                .filter((item) => !item.freelancerOnly || !isPersonalAccount)
                .map((item) => (
                  <SidebarMenuItem key={item.to}>
                    <SidebarMenuButton
                      isActive={isNavActive(location.pathname, item.to)}
                      tooltip={item.label}
                      onClick={() => setOpenMobile(false)}
                      render={<NavLink to={item.to} end={item.to === '/'} />}
                    >
                      <Icon name={item.icon} size={16} />
                      <span>{item.label}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                ))}
            </SidebarMenu>
          </SidebarGroup>
        ))}

        <SidebarGroup>
          <SidebarGroupLabel>Configurar</SidebarGroupLabel>
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                tooltip="Configurações"
                aria-expanded={settingsOpen}
                onClick={() => setSettingsOpen((v) => !v)}
              >
                <Icon name="settings" size={16} />
                <span>Configurações</span>
              </SidebarMenuButton>
              {uncategorized === 0 && !settingsOpen && <SidebarMenuBadge>comece aqui</SidebarMenuBadge>}
              {settingsOpen && (
                <SidebarMenuSub>
                  {SETTINGS_NAV.filter((item) => !item.freelancerOnly || !isPersonalAccount).map((item) => (
                    <SidebarMenuSubItem key={item.to}>
                      <SidebarMenuSubButton
                        isActive={location.pathname === item.to}
                        onClick={() => setOpenMobile(false)}
                        render={<NavLink to={item.to} />}
                      >
                        <Icon name={item.icon} size={16} />
                        <span>{item.label}</span>
                        {item.to === '/importar' && uncategorized === 0 && (
                          <span className="ml-auto text-[10px] text-sidebar-foreground/70">
                            comece aqui
                          </span>
                        )}
                      </SidebarMenuSubButton>
                    </SidebarMenuSubItem>
                  ))}
                </SidebarMenuSub>
              )}
            </SidebarMenuItem>
          </SidebarMenu>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip={isDark ? 'Usar tema claro' : 'Usar tema escuro'} onClick={toggle}>
              <Icon name={isDark ? 'sun' : 'moon'} size={16} />
              <span>{isDark ? 'Tema claro' : 'Tema escuro'}</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
          <SidebarMenuItem>
            <SidebarMenuButton tooltip="Sair" onClick={() => signOut()}>
              <Icon name="logout" size={16} />
              <span>Sair</span>
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
        <div className="px-2 py-1 text-xs text-sidebar-foreground/70 group-data-[collapsible=icon]:hidden">
          {meta.data?.ledger.count ? (
            <>
              <strong className="tabular-nums">{meta.data.ledger.count.toLocaleString('pt-BR')}</strong>{' '}
              lançamentos
              <br />
              {fmtDate(meta.data.ledger.min)} a {fmtDate(meta.data.ledger.max)}
            </>
          ) : (
            'Nenhum dado ainda'
          )}
        </div>
      </SidebarFooter>

      <SidebarRail />
    </ShadcnSidebar>
  )
}

/**
 * ONE filter row, above everything it scopes. Changing it re-renders every
 * chart on the page against the same slice — never a filter inside a card.
 */
export function RangeFilter({ hideAccountFilter }: { hideAccountFilter?: boolean } = {}) {
  const range = useRange()
  const meta = useMeta()
  const accounts = meta.data?.accounts ?? []
  // Com um mês inteiro escolhido, "01/09/2026 a 30/09/2026" só repete o
  // rótulo do seletor. As datas continuam para 3m/6m/ano, intervalo livre e
  // o mês corrente (que vai só até hoje).
  const month = singleMonthOf(range)
  const showDates = !month || range.to !== periodBounds(month).to

  return (
    <div className="row row--wrap" style={{ gap: 'var(--sp-2)' }}>
      <PeriodPickerPopover
        preset={range.preset}
        from={range.from}
        to={range.to}
        anchor={range.anchor}
        onPreset={range.setPreset}
        onCustom={range.setCustom}
      />
      {!hideAccountFilter && (
        <FilterSelect
          icon="wallet"
          value={range.accountId}
          placeholder="Todas as contas"
          options={accounts.map((account) => ({ value: account.id, label: account.name }))}
          onChange={range.setAccountId}
        />
      )}
      {showDates && (
        <span className="muted" style={{ fontSize: 'var(--text-xs)' }}>
          {fmtDate(range.from)} a {fmtDate(range.to)}
        </span>
      )}
    </div>
  )
}

/**
 * Três grupos com papéis diferentes, que antes dividiam um bloco só e
 * quebravam linha onde dava (o botão principal e o sino acabavam sozinhos,
 * cada um numa linha; revisão de 01/10/2026):
 * - `actions`: o que a página FAZ (botão principal, configurar). Fica junto
 *   do título, num bloco só com o sino.
 * - `filters`: o RECORTE dos dados (período, conta, opções da lista) e ações
 *   sobre esse recorte (exportar). Sempre numa faixa própria, abaixo.
 * O layout de cada largura vive em `.topbar` (base.css).
 */
export function PageHeader<T extends string = string>({
  title,
  subtitle,
  actions,
  filters,
  tabs,
}: {
  title: string
  subtitle?: ReactNode
  actions?: ReactNode
  filters?: ReactNode
  /** Seções da página: abas no fim do cabeçalho, iguais em todas as telas. */
  tabs?: SectionTabsProps<T>
}) {
  return (
    <header className={tabs ? 'topbar topbar--tabs' : 'topbar'}>
      <div className="topbar__title">
        <h1 className="h1">{title}</h1>
        {subtitle && (
          <p className="muted" style={{ fontSize: 'var(--text-sm)', marginTop: 2 }}>
            {subtitle}
          </p>
        )}
      </div>
      {/* Ações e sino num bloco só: se não couberem ao lado do título, descem
          juntos, em vez de o sino sobrar sozinho numa linha. */}
      <div className="topbar__end">
        {actions && <div className="topbar__actions">{actions}</div>}
        <NotificationsBell />
      </div>
      {filters && <div className="topbar__filters">{filters}</div>}
      {tabs && (
        <div className="topbar__tabs">
          <SectionTabs {...tabs} />
        </div>
      )}
    </header>
  )
}
