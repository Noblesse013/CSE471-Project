import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../auth/auth-context.js'
import { HappeningChart, RolesChart, TimelineChart } from '../components/AdminCharts.jsx'
import { OverviewCards, RecentActivity } from '../components/AdminOverview.jsx'
import {
  DashboardPage, FilterSelect, ListPanel, Notice, PanelEmpty, PanelNote, Row, RowActions, RowList, StatTiles,
} from '../components/Dashboard.jsx'
import ExchangeRateBox from '../components/ExchangeRateBox.jsx'
import LoadError from '../components/LoadError.jsx'
import { api } from '../lib/api.js'
import { formatDhaka } from '../lib/events.js'
import { CATEGORY_LABELS, CREDENTIAL_STYLES } from '../lib/providers.js'
import { COORDINATOR_TYPES } from '../lib/roles.js'
import { QUEUE_STATUSES, QUEUE_TYPES } from '../lib/verification.js'

const COORDINATOR_LABELS = Object.fromEntries(COORDINATOR_TYPES.map((t) => [t.value, t.label]))

// The tiles along the top: the platform at a glance, then the review work waiting.
function tilesFrom(overview, counts) {
  return [
    { key: 'users', label: 'Users', value: overview ? overview.users.total : null, hint: overview ? `${overview.users.newThisWeek} new this week` : '', tone: 'text-gray-900' },
    { key: 'pending', label: 'Waiting for review', value: counts ? counts.pending : null, hint: 'Vendors and coordinators', tone: 'text-amber-700' },
    { key: 'events', label: 'Upcoming events', value: overview ? overview.events.upcoming : null, hint: 'Drafts and published', tone: 'text-blue-700' },
    { key: 'food', label: 'Food open now', value: overview ? overview.food.posts.openNow : null, hint: 'Posts coordinators can reserve', tone: 'text-emerald-700' },
  ]
}

const COLUMNS = 'md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_11rem_8rem_6rem]'

// What kind of account a queue row is: "Vendor · Caterer" or "Coordinator · Orphanage".
function typeLabel(row) {
  return row.kind === 'vendor'
    ? `Vendor · ${CATEGORY_LABELS[row.category] || row.category}`
    : `Coordinator · ${COORDINATOR_LABELS[row.coordinatorType] || row.coordinatorType || '—'}`
}

// /dashboard/admin (#20): vendors and coordinators waiting for verification, oldest first.
export default function AdminDashboardPage() {
  const { user } = useAuth()
  const location = useLocation()
  const [type, setType] = useState('all')
  const [status, setStatus] = useState('pending')
  const [rows, setRows] = useState(null)
  const [counts, setCounts] = useState(null)
  const [overview, setOverview] = useState(null)
  const [overviewError, setOverviewError] = useState(null)
  const [error, setError] = useState(null)
  const [version, setVersion] = useState(0)
  const notice = location.state && location.state.notice

  // A new filter shows "Loading…" until its list arrives.
  function changeFilter(set, current, value) {
    if (value === current) return // already showing it
    setRows(null)
    setError(null)
    set(value)
  }

  useEffect(() => {
    let active = true
    api(`/api/admin/credentials?type=${type}&status=${status}`).then(
      ({ data }) => active && setRows(data),
      (loadError) => active && setError(loadError),
    )
    return () => { active = false }
  }, [type, status, version])

  // The tiles count everyone once, whatever the filters show. If this fails the tiles just show "–".
  useEffect(() => {
    let active = true
    api('/api/admin/credentials?type=all&status=all').then(
      ({ data }) => {
        if (!active) return
        const by = (s) => data.filter((row) => row.status === s).length
        setCounts({ pending: by('pending'), approved: by('approved'), rejected: by('rejected'), all: data.length })
      },
      () => {},
    )
    return () => { active = false }
  }, [version])

  // The platform overview: people, events, vendors and food, plus the latest activity.
  useEffect(() => {
    let active = true
    api('/api/admin/overview').then(
      ({ data }) => { if (active) { setOverview(data); setOverviewError(null) } },
      (loadError) => active && setOverviewError(loadError),
    )
    return () => { active = false }
  }, [version])

  // Try again after a failed load (fetched fresh from the server, nothing is kept between visits).
  function retry() {
    setRows(null)
    setError(null)
    setVersion((v) => v + 1)
  }

  return (
    <DashboardPage
      eyebrow="Admin dashboard"
      title={`Hello, ${user.name}`}
      subtitle="Everyone on Utshob and what they're doing, and the accounts waiting for your review. All times are Dhaka time (BST)."
    >
      <Notice>{notice}</Notice>

      <StatTiles tiles={tilesFrom(overview, counts)} />

      {/* 1. At a glance: what's happening now and the last 14 days. */}
      {overviewError && <div className="mt-8"><LoadError error={overviewError} onRetry={retry} what="the overview" /></div>}
      {!overview && !overviewError && <p className="mt-8 text-sm text-gray-500">Loading the overview…</p>}
      {overview && (
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <HappeningChart overview={overview} />
          <TimelineChart overview={overview} />
        </div>
      )}

      {/* 2. The admin's to-do list. */}

      <ListPanel
        title="Verification queue"
        shown={rows ? rows.length : null}
        controls={(
          <>
            <FilterSelect value={type} onChange={(value) => changeFilter(setType, type, value)} options={QUEUE_TYPES} />
            <FilterSelect label="Status" value={status} onChange={(value) => changeFilter(setStatus, status, value)} options={QUEUE_STATUSES} />
          </>
        )}
      >
        {error && <div className="px-5 py-4"><LoadError error={error} onRetry={retry} what="the queue" /></div>}
        {!rows && !error && <PanelNote>Loading…</PanelNote>}
        {rows && rows.length === 0 && (
          <PanelEmpty title={status === 'pending' ? 'Nobody is waiting for review. 🎉' : 'Nobody here.'} />
        )}

        {rows && rows.length > 0 && (
          <RowList columns={COLUMNS} headings={['Name', 'Type', 'Submitted', 'Status', 'Actions']}>
            {rows.map((row) => {
              const badge = CREDENTIAL_STYLES[row.status] || CREDENTIAL_STYLES.not_submitted
              return (
                <Row key={row.id} columns={COLUMNS}>
                  <span className="min-w-0">
                    <span className="block font-semibold text-gray-900">{row.name}</span>
                    <span className="block truncate text-gray-500" title={row.email}>{row.email}</span>
                  </span>
                  <span className="text-gray-700">{typeLabel(row)}</span>
                  <span className="text-gray-700">
                    {row.submittedAt ? formatDhaka(row.submittedAt, { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
                  </span>
                  <span>
                    <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${badge.className}`}>{badge.label}</span>
                  </span>
                  <RowActions>
                    <Link to={`/admin/review/${row.id}`} className="font-medium text-emerald-700 hover:underline">
                      {row.status === 'pending' ? 'Review →' : 'View →'}
                    </Link>
                  </RowActions>
                </Row>
              )
            })}
          </RowList>
        )}
      </ListPanel>

      <ExchangeRateBox />

      {/* 3. Who uses the platform, and the detailed counts. */}
      {overview && (
        <div className="mt-8 grid gap-4 lg:grid-cols-2">
          <RolesChart overview={overview} />
          <OverviewCards overview={overview} />
        </div>
      )}

      {/* 4. The latest things people did. */}
      <RecentActivity overview={overview} />
    </DashboardPage>
  )
}
