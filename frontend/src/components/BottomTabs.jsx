import { NavLink } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { navigationFor } from '../lib/navigation.js'

const MAX_TABS = 4

// A small line icon for each kind of page, picked from the link's path.
function TabIcon({ to }) {
  let path = 'M4 11l8-7 8 7v9h-5v-6H9v6H4z' // home: dashboards and overviews
  if (/\/new$/.test(to)) path = 'M12 5v14M5 12h14'
  else if (to.startsWith('/vendors')) path = 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14zM20 20l-4-4'
  else if (to.startsWith('/pickups')) path = 'M3 7h11v9H3zM14 10h4l3 3v3h-7M7 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM17 19a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'
  else if (to.endsWith('/history')) path = 'M12 7v5l3 2M3 12a9 9 0 1 0 3-6.7M3 4v4h4'
  else if (to.endsWith('/impact')) path = 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z'
  else if (to.startsWith('/settings')) path = 'M6 16V11a6 6 0 1 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0'
  else if (to.startsWith('/food') || to.startsWith('/vendor/packages')) path = 'M4 7h16v12H4zM8 7V5h8v2'
  else if (to.startsWith('/coordinator') || to.startsWith('/vendor/')) path = 'M7 3h7l4 4v14H7zM14 3v4h4'
  return (
    <svg aria-hidden="true" viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={path} />
    </svg>
  )
}

// Phones only: exactly the links of the desktop top bar (navigationFor's `main`), as tabs along the
// bottom within thumb reach, so phone and desktop always show the same choices. Account pages stay in
// the menu, as on desktop. With fewer than two main links there is nothing to switch between.
export default function BottomTabs() {
  const { user, loading } = useAuth()
  if (loading || !user) return null
  const { main } = navigationFor(user)
  const tabs = main.slice(0, MAX_TABS)
  if (tabs.length < 2) return null

  return (
    <>
      {/* Keeps the last part of each page above the tab bar. */}
      <div aria-hidden="true" className="h-20 md:hidden" />
      <nav aria-label="Quick links" className="fixed inset-x-0 bottom-0 z-40 border-t border-gray-200/70 bg-canvas/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden">
        <ul className="mx-auto grid max-w-md" style={{ gridTemplateColumns: `repeat(${tabs.length}, minmax(0, 1fr))` }}>
          {tabs.map((tab) => (
            <li key={tab.to}>
              <NavLink
                to={tab.to}
                end
                className={({ isActive }) => `flex min-h-[3.5rem] flex-col items-center justify-center gap-0.5 px-1 py-2 text-[11px] font-semibold leading-tight ${
                  isActive ? 'text-brand-700' : 'text-gray-500 hover:text-ink'
                }`}
              >
                <TabIcon to={tab.to} />
                <span className="max-w-full truncate">{tab.label}</span>
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>
    </>
  )
}
