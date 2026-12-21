'use client';

import * as React from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  ArrowLeftRight,
  Banknote,
  ChartPie,
  Coins,
  Flame,
  Compass,
  Command as CommandIcon,
  BookOpen,
  FlaskConical,
  HelpCircle,
  LayoutDashboard,
  LogOut,
  Menu,
  Paperclip,
  PiggyBank,
  Receipt,
  Repeat,
  Search,
  Settings,
  Shapes,
  ShieldCheck,
  Wallet,
  Workflow,
  ScanText,
} from 'lucide-react';
import { cn } from '@/lib/utils';
import { Button } from '@/components/ui/button';
import { Sheet } from '@/components/ui/sheet';
import { Tooltip } from '@/components/ui/tooltip';
import { ThemeToggle } from '@/components/theme-toggle';
import { CommandPalette } from '@/components/command-palette';
import { NotificationInbox } from '@/components/notifications/inbox';
import { ConnectionSwitcher, type SwitchableConnection } from '@/components/connection-switcher';
import { ConnectionBanner } from '@/components/connection-banner';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ProductTour, START_TOUR_EVENT } from '@/components/product-tour';
import { MobileNav } from '@/components/mobile-nav';
import type { MobileNavSlots } from '@/lib/mobile-nav';
import type { TourState } from '@/lib/tour';
import { signOutAction } from '@/server/auth/actions';
import { DEMO_BANNER } from '@/lib/demo';
import type { NotificationView } from '@/lib/notifications/view';

/**
 * M0 application shell. The information architecture is docs/PROJECT_PLAN.md §5.3;
 * E3-01 replaces this with the full collapsible sidebar, breadcrumb trail and
 * command palette.
 */

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  /** Set until the milestone that implements the route lands. */
  milestone?: string;
  /** Other routes that belong to this item, so it stays lit while you are on them. */
  alsoActive?: string[];
}

/**
 * The administrator's section, appended to the nav only for an administrator.
 *
 * Hiding it is a courtesy, not a control — `requireAdmin()` on the page is what
 * makes /admin unreachable, and it 404s rather than redirecting. A link that
 * everyone can see and only some can open is a worse experience than no link,
 * which is the only reason this is conditional at all.
 */
const ADMIN_SECTION: { heading: string; items: NavItem[] } = {
  heading: 'Administer',
  items: [{ href: '/admin', label: 'Admin', icon: ShieldCheck }],
};

const NAV_SECTIONS: Array<{ heading: string; items: NavItem[] }> = [
  {
    heading: 'Overview',
    items: [
      { href: '/dashboard', label: 'Dashboard', icon: LayoutDashboard },
      { href: '/accounts', label: 'Accounts', icon: Wallet },
      { href: '/transactions', label: 'Transactions', icon: ArrowLeftRight },
    ],
  },
  {
    heading: 'Plan',
    items: [
      { href: '/budgets', label: 'Budgets', icon: Banknote },
      { href: '/categories', label: 'Categories', icon: Shapes, alsoActive: ['/tags'] },
      { href: '/bills', label: 'Subscriptions', icon: Receipt },
      { href: '/piggy-banks', label: 'Piggy banks', icon: PiggyBank },
      { href: '/attachments', label: 'Attachments', icon: Paperclip },
    ],
  },
  {
    heading: 'Analyse',
    items: [{ href: '/reports', label: 'Reports', icon: ChartPie }],
  },
  {
    heading: 'Automate',
    items: [
      { href: '/recurring', label: 'Recurring', icon: Repeat },
      { href: '/rules', label: 'Rules', icon: Workflow },
      { href: '/capture', label: 'Capture', icon: ScanText },
      { href: '/currencies', label: 'Currencies', icon: Coins },
    ],
  },
];

/**
 * Where this app's source lives, for the AGPL §13 offer rendered in the nav.
 * A fork that changes the code has to change this to point at itself.
 */
const SOURCE_URL = 'https://github.com/jituboss/firefly-studio';

function SidebarNav({
  onNavigate,
  version,
  isAdmin = false,
}: {
  onNavigate?: () => void;
  version?: string;
  isAdmin?: boolean;
}) {
  const pathname = usePathname();
  const sections = isAdmin ? [...NAV_SECTIONS, ADMIN_SECTION] : NAV_SECTIONS;

  return (
    <nav aria-label="Main" data-tour="nav" className="flex flex-1 flex-col gap-6 p-3">
      {sections.map((section) => (
        <div key={section.heading}>
          <p className="text-muted-foreground px-3 pb-1.5 text-[0.6875rem] font-semibold tracking-wider uppercase">
            {section.heading}
          </p>
          <ul className="space-y-0.5">
            {section.items.map((item) => {
              const active =
                pathname === item.href ||
                (item.href !== '/dashboard' && pathname.startsWith(`${item.href}/`)) ||
                (item.alsoActive ?? []).some(
                  (extra) => pathname === extra || pathname.startsWith(`${extra}/`),
                );
              const pending = Boolean(item.milestone);
              return (
                <li key={item.href}>
                  <Link
                    href={pending ? '/dashboard' : item.href}
                    onClick={onNavigate}
                    aria-current={active ? 'page' : undefined}
                    aria-disabled={pending || undefined}
                    className={cn(
                      'flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm transition-colors',
                      active
                        ? 'bg-sidebar-accent text-sidebar-accent-foreground font-medium'
                        : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
                      pending && 'opacity-55',
                    )}
                  >
                    <item.icon className="size-4 shrink-0" aria-hidden="true" />
                    <span className="flex-1 truncate">{item.label}</span>
                    {item.milestone ? (
                      <span className="text-muted-foreground border-border rounded border px-1 text-[0.625rem] font-medium">
                        {item.milestone}
                      </span>
                    ) : null}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}

      {/*
        Pinned to the bottom of the nav rather than sitting under the last
        item, so it does not read as another destination. `mt-auto` needs the
        nav to be a flex column that grows, which is why it is `flex-1`.
      */}
      {version ? (
        <p className="text-muted-foreground mt-auto px-3 pt-4 text-[0.6875rem] tabular-nums">
          {/*
            The link is not decoration. Firefly Studio is AGPL-3.0, and §13
            requires anyone running a modified copy for other people over a
            network to offer those users its source — an offer nobody can act
            on unless the running app itself points at it.
          */}
          <a
            href={SOURCE_URL}
            target="_blank"
            rel="noreferrer noopener"
            className="hover:text-foreground focus-visible:ring-ring rounded-sm focus-visible:ring-2 focus-visible:outline-none"
            title={`Firefly Studio ${version} — source (AGPL-3.0)`}
          >
            v{version} · source
          </a>
        </p>
      ) : null}
    </nav>
  );
}

/** What the unfolded rail shows; everything else is one tap away under All. */
const INNER_RAIL: NavItem[] = NAV_SECTIONS.flatMap((section) => section.items).filter((item) =>
  [
    '/dashboard',
    '/accounts',
    '/transactions',
    '/budgets',
    '/categories',
    '/bills',
    '/reports',
    '/capture',
  ].includes(item.href),
);

/**
 * The navigation on an unfolded phone: always there, where a tablet has a
 * hamburger. The full sidebar needs 15rem that an inner display cannot spare.
 */
function InnerRail({
  isAdmin,
  menuOpen,
  onOpenMenu,
}: {
  isAdmin: boolean;
  menuOpen: boolean;
  onOpenMenu: () => void;
}) {
  const pathname = usePathname();
  const items = isAdmin ? [...INNER_RAIL, ...ADMIN_SECTION.items] : INNER_RAIL;
  const itemClass =
    'focus-visible:ring-ring flex min-h-13 flex-col items-center justify-center gap-1 rounded-lg text-[0.625rem] font-medium transition-colors focus-visible:ring-2 focus-visible:outline-none';

  return (
    <aside
      data-print="hide"
      className="bg-sidebar border-sidebar-border inner:flex fixed inset-y-0 left-0 z-30 hidden w-[calc(var(--nav-rail)+var(--inset-left))] [scrollbar-width:none] flex-col overflow-y-auto border-r pt-[var(--inset-top)] pb-[env(safe-area-inset-bottom)] pl-[var(--inset-left)]"
    >
      <nav aria-label="Main" data-tour="nav" className="flex flex-col gap-0.5 px-1 py-1.5">
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={menuOpen}
          onClick={onOpenMenu}
          className={cn(itemClass, 'text-muted-foreground hover:bg-sidebar-accent')}
        >
          <Menu className="size-5" aria-hidden="true" />
          All
        </button>
        {items.map((item) => {
          const active = [item.href, ...(item.alsoActive ?? [])].some(
            (href) => pathname === href || pathname.startsWith(`${href}/`),
          );
          return (
            <Link
              key={item.href}
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                itemClass,
                active
                  ? 'bg-sidebar-accent text-sidebar-accent-foreground'
                  : 'text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-accent-foreground',
              )}
            >
              <item.icon className="size-5 shrink-0" aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
      </nav>
    </aside>
  );
}

export function AppShell({
  children,
  userName,
  connections = [],
  notifications,
  unread = 0,
  version,
  isDemo = false,
  isAdmin = false,
  tour = null,
  mobileNav,
}: {
  children: React.ReactNode;
  /**
   * The phone bottom bar: its two chosen slots, and what the add panel needs
   * without a page to supply it. Required, not optional: on a phone the bar
   * is the only navigation, and a layout that left it out made its section a
   * dead end (Settings and Admin did, before this was required).
   */
  mobileNav: { slots: MobileNavSlots; today: string; currency: string };
  /** E2-20 — the product tour's saved progress; null if never offered. */
  tour?: TourState | null;
  userName?: string;
  /** E2-26 — shows the banner, so nobody mistakes invented figures for theirs. */
  isDemo?: boolean;
  /** E2-23 — every Firefly instance this user has attached. */
  connections?: SwitchableConnection[];
  notifications?: NotificationView[];
  unread?: number;
  /** The running build, from server/version.ts. */
  version?: string;
  /** Shows the Administer section. The page guards itself regardless. */
  isAdmin?: boolean;
}): React.JSX.Element {
  const active = connections.find((entry) => entry.isDefault) ?? connections[0] ?? null;
  const [mobileOpen, setMobileOpen] = React.useState(false);
  const pathname = usePathname();
  const settingsActive = pathname.startsWith('/settings');

  return (
    /*
     * `overflow-x-clip`, NOT `overflow-x-hidden`.
     *
     * CSS computes a `visible` axis to `auto` when the other axis is `hidden`,
     * so `overflow-x: hidden` here silently made this element a scroll
     * container for the whole app — and every `position: sticky` inside it was
     * measured against a scrollport that never moves. The app header declared
     * `sticky top-0` and scrolled straight off the screen; measured at
     * top=-900px after a 900px scroll, on every page.
     *
     * `clip` is the exception to that rule: paired with `overflow-y: visible`
     * the y axis stays visible, so no scroll container is created and sticky
     * works, while horizontal overflow is clipped exactly as before.
     */
    <div className="bg-background min-h-svh overflow-x-clip">
      {/* Desktop sidebar */}
      <aside className="bg-sidebar border-sidebar-border fixed inset-y-0 left-0 z-30 hidden w-60 flex-col overflow-y-auto border-r lg:flex">
        <div className="flex h-14 shrink-0 items-center gap-2 px-5">
          <Flame className="text-primary size-5" aria-hidden="true" />
          <span className="font-semibold tracking-tight">Firefly Studio</span>
        </div>
        <SidebarNav version={version} isAdmin={isAdmin} />
      </aside>

      {/*
        Mobile drawer. This was a hand-built overlay with a backdrop and an
        Escape key and nothing else: Tab walked straight out of the open drawer
        onto the page behind it, so a keyboard user could focus links they
        could not see. Sheet carries the focus trap, the scroll lock on both
        axes, `role="dialog"` and the return of focus to the menu button.
      */}
      <Sheet
        open={mobileOpen}
        onClose={() => setMobileOpen(false)}
        side="left"
        title="Main navigation"
        showTitle={false}
        className="lg:hidden"
        panelClassName="bg-sidebar border-sidebar-border"
        header={
          <div className="flex items-center gap-2">
            <Flame className="text-primary size-5" aria-hidden="true" />
            <span className="font-semibold tracking-tight">Firefly Studio</span>
          </div>
        }
      >
        <SidebarNav onNavigate={() => setMobileOpen(false)} version={version} isAdmin={isAdmin} />
      </Sheet>

      <InnerRail isAdmin={isAdmin} menuOpen={mobileOpen} onOpenMenu={() => setMobileOpen(true)} />

      <div className="inner:pl-[var(--nav-rail)] min-w-0 lg:pl-60">
        <header className="bg-background/80 border-border sticky top-0 z-20 flex h-[var(--header-offset)] items-center gap-3 border-b px-4 pt-[var(--inset-top)] backdrop-blur-sm sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            // Phones use the bottom bar's More instead, and an unfolded phone its
            // icon rail; tablets keep the drawer.
            className="rail:hidden inner:hidden max-sm:hidden lg:hidden"
            aria-label="Open navigation"
            data-tour="nav-mobile"
            aria-expanded={mobileOpen}
            onClick={() => setMobileOpen(true)}
          >
            <Menu className="size-4" />
          </Button>
          <div className="min-w-0 flex-1 max-sm:flex max-sm:items-center max-sm:gap-2">
            {/* Phones: the wordmark takes the hamburger's place, and the
                switcher beside it only appears with more than one instance. */}
            <Link
              href="/dashboard"
              className="flex shrink-0 items-center gap-1.5 font-semibold tracking-tight sm:hidden"
            >
              <Flame className="text-primary size-5" aria-hidden="true" />
              Firefly Studio
            </Link>
            <ConnectionSwitcher connections={connections} />
          </div>

          {userName ? (
            <span className="text-muted-foreground hidden max-w-[16ch] truncate text-sm md:inline">
              {userName}
            </span>
          ) : null}

          {/* Phones only: the ⌘K shortcut has no keyboard to be typed on, so the
              search it opens needs a button. */}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Search"
            className="sm:hidden"
            onClick={() =>
              document.dispatchEvent(
                new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true }),
              )
            }
          >
            <Search className="size-4" />
          </Button>

          <NotificationInbox items={notifications ?? []} unread={unread} />

          {/* Settings lives here rather than in the sidebar: it is a place you
              visit occasionally and leave, not one of the ledger views you move
              between. /settings redirects to the connections page. */}
          {/* Settings, help, theme and sign-out live in the bottom bar's More
              on a phone, so the header there holds only what is used often. */}
          <Tooltip content="Settings" side="bottom" className="max-sm:hidden">
            <Button
              asChild
              variant="ghost"
              size="icon"
              aria-label="Settings"
              className={cn(settingsActive && 'bg-accent text-accent-foreground')}
            >
              <Link href="/settings">
                <Settings className="size-4" />
              </Link>
            </Button>
          </Tooltip>

          {/* E2-20 — "resumable from Help": the tour restarts from here, at
              the step it was closed on. */}
          <DropdownMenu>
            <Tooltip content="Help" side="bottom" className="max-sm:hidden">
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" aria-label="Help" data-tour="help">
                  <HelpCircle className="size-4" />
                </Button>
              </DropdownMenuTrigger>
            </Tooltip>
            <DropdownMenuContent align="end">
              <DropdownMenuItem onSelect={() => window.dispatchEvent(new Event(START_TOUR_EVENT))}>
                <Compass aria-hidden="true" />
                {tour?.status === 'dismissed' ? 'Resume the tour' : 'Take the tour'}
              </DropdownMenuItem>
              <DropdownMenuItem
                onSelect={() =>
                  document.dispatchEvent(
                    new KeyboardEvent('keydown', { key: 'k', metaKey: true, ctrlKey: true }),
                  )
                }
              >
                <CommandIcon aria-hidden="true" />
                Search and commands
                <kbd className="text-muted-foreground ml-auto text-[10px]">⌘K</kbd>
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <a href={`${SOURCE_URL}#readme`} target="_blank" rel="noreferrer noopener">
                  <BookOpen aria-hidden="true" />
                  Documentation
                </a>
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>

          <div className="flex max-sm:hidden">
            <ThemeToggle />
          </div>

          {/*
            E22-07 — tell the service worker to empty its cache on the way out.
            Nothing user-specific is stored in it by design, but "sign out" on a
            shared machine should not leave that promise resting on whether the
            reader trusts the worker's fetch handler. Fire-and-forget: the sign
            out must not wait on it, or fail with it.
          */}
          <form
            action={signOutAction}
            className="max-sm:hidden"
            onSubmit={() => {
              navigator.serviceWorker?.controller?.postMessage('clear-cache');
            }}
          >
            <Tooltip content="Sign out" side="bottom">
              <Button type="submit" variant="ghost" size="icon" aria-label="Sign out">
                <LogOut className="size-4" />
              </Button>
            </Tooltip>
          </form>
        </header>

        {/* E2-25 — a broken connection must announce itself. Without this a
            revoked token looks exactly like a quiet month: every page renders,
            every figure is just stale. */}
        {active && active.status && active.status !== 'ok' ? (
          <ConnectionBanner label={active.label} status={active.status} connectionId={active.id} />
        ) : null}

        {/* Phones: room at the bottom for the bar, so the last row of a page is
            never under it. */}
        <main
          id="main"
          className="rail:pb-[calc(1.5rem+env(safe-area-inset-bottom))] inner:pb-[calc(1.5rem+env(safe-area-inset-bottom))] min-w-0 px-4 py-6 max-sm:pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6 lg:px-8"
        >
          {isDemo ? (
            <div
              role="status"
              className="border-warning/40 bg-warning-muted text-warning mb-5 flex items-start gap-2.5 rounded-lg border px-3.5 py-2.5 text-sm"
            >
              <FlaskConical className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <p className="min-w-0">{DEMO_BANNER}</p>
            </div>
          ) : null}
          {children}
        </main>
      </div>

      <CommandPalette isAdmin={isAdmin} />
      <ProductTour initialState={tour} />
      <MobileNav
        slots={mobileNav.slots}
        today={mobileNav.today}
        currency={mobileNav.currency}
        isAdmin={isAdmin}
        version={version}
        sourceUrl={SOURCE_URL}
        userName={userName}
      />
    </div>
  );
}
