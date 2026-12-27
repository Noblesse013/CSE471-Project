import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { Link, NavLink, useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { celebrate } from '../lib/confetti.js'
import { navigationFor } from '../lib/navigation.js'
import { ROLE_LABELS } from '../lib/roles.js'
import Avatar from './Avatar.jsx'
import LanguageSwitch from './LanguageSwitch.jsx'
import NotificationBell from './NotificationBell.jsx'

const linkClass = ({ isActive }) => `rounded-[10px] border-2 px-3 py-1.5 text-sm font-bold transition-colors ${
  isActive ? 'border-ink bg-marigold text-ink shadow-[0_2px_0_var(--color-ink)]' : 'border-transparent text-ink hover:border-ink/20 hover:bg-butter'
}`
// The main links on wide screens: the marigold marker behind them shows the active one.
const deskLinkClass = ({ isActive }) => `relative z-10 rounded-[10px] border-2 border-transparent px-3 py-1.5 text-sm font-bold text-ink transition-colors ${
  isActive ? '' : 'hover:text-brand-800'
}`
const mobileLinkClass = ({ isActive }) => `block rounded-[10px] border-2 px-3.5 py-2.5 text-sm font-bold ${
  isActive ? 'border-ink bg-marigold text-ink' : 'border-transparent text-ink hover:bg-butter'
}`
const menuItemClass = ({ isActive }) => `mx-1.5 block rounded-lg px-3 py-2 text-sm ${
  isActive ? 'bg-butter font-bold text-ink' : 'text-gray-700 hover:bg-sand'
}`

// The site navbar, on every page (#8, #23). Each role gets links to the pages it can use
// (lib/navigation.js); the account menu under the user's name holds the rest and Log out.
// On small screens the links fold into a menu button.
export default function Navbar() {
  const { user, loading, logout } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const [leaving, setLeaving] = useState(false)
  const [error, setError] = useState('')
  const [accountOpen, setAccountOpen] = useState(false)
  const [mobileOpen, setMobileOpen] = useState(false)
  const accountRef = useRef(null)
  const { main, account: roleLinks } = navigationFor(user)
  // Everyone's own profile comes first in the account menu.
  const account = user ? [{ to: '/profile', label: 'My profile' }, ...roleLinks] : roleLinks

  // A soft shadow under the bar once the page is scrolled, so it reads as floating above it.
  const [scrolled, setScrolled] = useState(false)
  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8)
    onScroll()
    window.addEventListener('scroll', onScroll, { passive: true })
    return () => window.removeEventListener('scroll', onScroll)
  }, [])

  // The marker slides to the link under the mouse, and back to the active one (or away) after.
  const linksRef = useRef(null)
  const markerRef = useRef(null)
  function moveMarker(link) {
    const marker = markerRef.current
    if (!marker) return
    if (!link) { marker.style.opacity = '0'; return }
    marker.style.opacity = '1'
    marker.style.setProperty('--x', `${link.offsetLeft}px`)
    marker.style.setProperty('--w', `${link.offsetWidth}px`)
  }
  const markActive = () => moveMarker(linksRef.current && linksRef.current.querySelector('a[aria-current="page"]'))
  useLayoutEffect(() => {
    markActive()
    // Turn the slide on only after the first placement, so it doesn't fly in from the left.
    const frame = requestAnimationFrame(() => { if (markerRef.current) markerRef.current.dataset.ready = 'true' })
    if (document.fonts) document.fonts.ready.then(markActive)
    window.addEventListener('resize', markActive)
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('resize', markActive)
    }
  })

  // Close both menus after moving to another page.
  const [lastPath, setLastPath] = useState(location.pathname)
  if (lastPath !== location.pathname) {
    setLastPath(location.pathname)
    setAccountOpen(false)
    setMobileOpen(false)
  }

  // Close the account menu on a click outside it, or on Escape.
  useEffect(() => {
    if (!accountOpen) return undefined
    const onClick = (event) => { if (accountRef.current && !accountRef.current.contains(event.target)) setAccountOpen(false) }
    const onKey = (event) => { if (event.key === 'Escape') setAccountOpen(false) }
    document.addEventListener('mousedown', onClick)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onClick)
      document.removeEventListener('keydown', onKey)
    }
  }, [accountOpen])

  async function handleLogout() {
    setLeaving(true)
    setError('')
    try {
      await logout()
      navigate('/', { replace: true })
    } catch (logoutError) {
      setError(`Couldn't log out: ${logoutError.message}`)
    } finally {
      // Always reset, also after a successful log out: the navbar stays on screen, and the next
      // person to log in must get a working "Log out" button, not a stuck "Logging out…".
      setLeaving(false)
      setAccountOpen(false)
      setMobileOpen(false)
    }
  }

  const roleLabel = user ? ROLE_LABELS[user.role] || user.role : ''

  return (
    <header data-scrolled={scrolled} className="site-header sticky top-0 z-40 border-b-2 border-ink bg-canvas/90 backdrop-blur-md">
      <nav aria-label="Main" className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <div className="flex min-w-0 items-center gap-6">
          <Link
            to="/"
            className="group flex shrink-0 items-center gap-2.5"
            aria-label="Utshob home"
            onClick={(event) => {
              const box = event.currentTarget.getBoundingClientRect()
              celebrate({ x: (box.left + 20) / window.innerWidth, y: (box.top + 20) / window.innerHeight, count: 70 })
            }}
          >
            <span aria-hidden="true" className="flex h-10 w-10 -rotate-6 items-center justify-center rounded-[10px] border-2 border-ink bg-marigold text-xl leading-none font-extrabold text-ink shadow-[2px_2px_0_var(--color-ink)] transition-transform duration-300 group-hover:rotate-[354deg] group-hover:bg-marigold-light" lang="bn">উ</span>
            <span className="flex items-baseline gap-2">
              <span className="font-display text-xl text-ink sm:text-2xl">Utshob</span>
              <span className="hidden text-base font-bold text-brand-700 sm:inline" lang="bn">উৎসব</span>
            </span>
          </Link>
          {!loading && (
            <div
              ref={linksRef}
              className="relative hidden items-center gap-1 md:flex"
              onMouseOver={(event) => {
                const link = event.target instanceof Element && event.target.closest('a')
                if (link) moveMarker(link)
              }}
              onMouseLeave={markActive}
            >
              <span ref={markerRef} aria-hidden="true" className="nav-marker" style={{ opacity: 0 }} />
              {main.map((item) => <NavLink key={item.to} to={item.to} className={deskLinkClass}>{item.label}</NavLink>)}
            </div>
          )}
        </div>

        {!loading && (
          <div className="flex items-center gap-1">
            <LanguageSwitch className="mr-1" />
            {user ? (
              <>
                <NotificationBell />
                <div ref={accountRef} className="relative hidden md:block">
                  <button
                    type="button"
                    onClick={() => setAccountOpen((open) => !open)}
                    aria-expanded={accountOpen}
                    aria-haspopup="menu"
                    className="flex items-center gap-2 rounded-full py-1 pr-2.5 pl-1 hover:bg-sand"
                  >
                    <Avatar user={user} size="sm" />
                    <span className="hidden text-left leading-tight lg:block">
                      <span className="block text-sm font-medium text-gray-900">{user.name}</span>
                      <span className="block text-xs text-gray-500">{roleLabel}</span>
                    </span>
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="h-4 w-4 text-gray-500"><path d="M5.5 7.5 10 12l4.5-4.5" stroke="currentColor" strokeWidth="1.5" fill="none" strokeLinecap="round" strokeLinejoin="round" /></svg>
                    <span className="sr-only">Account menu</span>
                  </button>
                  {accountOpen && (
                    <div role="menu" className="absolute right-0 mt-2 w-64 overflow-hidden rounded-[14px] border-2 border-ink bg-paper pb-1.5 shadow-raised">
                      <div className="mb-1.5 flex items-center gap-3 border-b-2 border-ink bg-butter px-4 py-3">
                        <Avatar user={user} size="md" />
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-gray-900">{user.name}</p>
                          {user.username && <p className="truncate text-xs font-semibold text-brand-700">@{user.username}</p>}
                          <p className="truncate text-xs text-gray-600">
                            {roleLabel}
                            {user.accountId && <> · <span className="font-mono">{user.accountId}</span></>}
                          </p>
                        </div>
                      </div>
                      <div className="px-4">
                        {user.status === 'pending' && (
                          <span className="mb-1.5 inline-block rounded-full bg-amber-100 px-2 py-0.5 text-xs font-medium text-amber-800">Pending approval</span>
                        )}
                      </div>
                      {account.map((item) => (
                        <NavLink key={item.to} to={item.to} role="menuitem" className={menuItemClass}>{item.label}</NavLink>
                      ))}
                      <button
                        type="button"
                        role="menuitem"
                        onClick={handleLogout}
                        disabled={leaving}
                        className="mx-1.5 mt-1.5 block w-[calc(100%-0.75rem)] rounded-lg border-t border-gray-100 px-3 py-2 text-left text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                      >
                        {leaving ? 'Logging out…' : 'Log out'}
                      </button>
                    </div>
                  )}
                </div>
              </>
            ) : (
              <>
                <NavLink to="/login" className={linkClass}>Log in</NavLink>
                <Link to="/register" className="btn btn-primary ml-1 px-4 py-2">
                  Join
                </Link>
              </>
            )}

            {(user || main.length > 0) && (
              <button
                type="button"
                onClick={() => setMobileOpen((open) => !open)}
                aria-expanded={mobileOpen}
                aria-controls="mobile-menu"
                className="rounded-full p-2 text-gray-700 hover:bg-sand md:hidden"
              >
                <span className="sr-only">{mobileOpen ? 'Close menu' : 'Open menu'}</span>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" className="h-6 w-6">
                  {mobileOpen
                    ? <path d="M6 6l12 12M18 6 6 18" strokeLinecap="round" />
                    : <path d="M4 7h16M4 12h16M4 17h16" strokeLinecap="round" />}
                </svg>
              </button>
            )}
          </div>
        )}
      </nav>

      {mobileOpen && !loading && (
        <div id="mobile-menu" className="border-t border-gray-200/70 bg-canvas px-4 py-3 md:hidden">
          {user && (
            <div className="mb-2 flex items-center gap-3 px-3 py-2">
              <Avatar user={user} size="md" />
              <span className="leading-tight">
                <span className="block text-sm font-semibold text-gray-900">{user.name}</span>
                <span className="block text-xs text-gray-500">
                  {user.username ? `@${user.username} · ${roleLabel}` : roleLabel}
                </span>
              </span>
            </div>
          )}
          <div className="space-y-1">
            {[...main, ...account].map((item) => <NavLink key={item.to} to={item.to} className={mobileLinkClass}>{item.label}</NavLink>)}
          </div>
          {user && (
            <button
              type="button"
              onClick={handleLogout}
              disabled={leaving}
              className="mt-2 block w-full rounded-xl px-3.5 py-2.5 text-left text-sm font-semibold text-red-700 hover:bg-red-50 disabled:opacity-60"
            >
              {leaving ? 'Logging out…' : 'Log out'}
            </button>
          )}
        </div>
      )}
      {error && <p role="alert" className="bg-red-50 px-4 py-2 text-center text-sm text-red-700">{error}</p>}
    </header>
  )
}
