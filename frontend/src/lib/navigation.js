import { canRequestFood } from './food.js'

// The navbar's links for each role. Every link goes to a page that role can open (see App.jsx),
// so nobody is sent to a page that just redirects them away.
//   main:    the links along the top (and first in the phone menu)
//   account: extra pages in the account menu under the user's name

export function navigationFor(user) {
  if (!user) {
    return { main: [{ to: '/vendors', label: 'Find vendors' }], account: [] }
  }

  switch (user.role) {
    case 'host':
      return {
        main: [
          { to: '/dashboard/host', label: 'My events' },
          { to: '/events/new', label: 'New event' },
          { to: '/vendors', label: 'Find vendors' },
          { to: '/food/mine', label: 'Leftover food' },
        ],
        account: [
          { to: '/food/new', label: 'Share leftover food' },
          { to: '/settings/telegram', label: 'Telegram settings' },
        ],
      }
    case 'vendor':
      return {
        main: [
          { to: '/dashboard/vendor', label: 'Dashboard' },
          { to: '/vendor/packages', label: 'Packages' },
          { to: '/vendor/availability', label: 'Availability' },
        ],
        account: [
          { to: '/vendor/profile/edit', label: 'Business profile' },
          { to: '/vendor/documents', label: 'Business documents' },
          { to: '/settings/telegram', label: 'Telegram settings' },
        ],
      }
    case 'donor':
      return {
        main: [
          { to: '/dashboard/donor', label: 'My food posts' },
          { to: '/food/new', label: 'Post food' },
        ],
        account: [{ to: '/settings/telegram', label: 'Telegram settings' }],
      }
    case 'coordinator':
      return canRequestFood(user)
        ? {
          main: [
            { to: '/dashboard/coordinator', label: 'Overview' },
            { to: '/pickups', label: 'Pickups' },
            { to: '/food/requests/new', label: 'Request food' },
          ],
          account: [
            { to: '/coordinator/proof', label: 'Verification documents' },
            { to: '/settings/telegram', label: 'Telegram settings' },
          ],
        }
        // Waiting for approval: only the dashboard (which explains why) and the documents page.
        : {
          main: [{ to: '/dashboard/coordinator', label: 'Dashboard' }],
          account: [
            { to: '/coordinator/proof', label: 'Verification documents' },
            { to: '/settings/telegram', label: 'Telegram settings' },
          ],
        }
    case 'collector':
      return {
        main: [{ to: '/dashboard/collector', label: "Today's pickups" }],
        account: [{ to: '/settings/telegram', label: 'Telegram settings' }],
      }
    case 'admin':
      return {
        main: [
          { to: '/dashboard/admin', label: 'Dashboard' },
          { to: '/vendors', label: 'Vendors' },
        ],
        account: [{ to: '/settings/telegram', label: 'Telegram settings' }],
      }
    default:
      return {
        main: [{ to: `/dashboard/${user.role}`, label: 'Dashboard' }],
        account: [{ to: '/settings/telegram', label: 'Telegram settings' }],
      }
  }
}

// "Samira Akter" -> "SA" for the account button.
export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
