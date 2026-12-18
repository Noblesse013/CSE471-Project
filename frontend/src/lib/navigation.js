import { canRequestFood } from './food.js'

// The navbar's links for each role. Every link goes to a page that role can open (see App.jsx),
// so nobody is sent to a page that just redirects them away.
//   main:    the links along the top (and first in the phone menu)
//   account: extra pages in the account menu under the user's name

export function navigationFor(user) {
  if (!user) {
    return { main: [{ to: '/vendors', label: 'Find vendors' }], account: [] }
  }

  // Rule: no link here repeats a button that is already on the role's own dashboard.
  const telegram = { to: '/settings/telegram', label: 'Telegram alerts' }
  switch (user.role) {
    case 'host':
      return {
        // "+ Create event" and "My food posts" are buttons on the dashboard, so they aren't repeated here.
        main: [
          { to: '/dashboard/host', label: 'My events' },
          { to: '/vendors', label: 'Find vendors' },
          { to: '/food/new', label: 'Share leftovers' },
        ],
        account: [
          { to: '/quotations', label: 'Quotations' },
          { to: '/bookings', label: 'Bookings' },
          { to: '/plans', label: 'Plans' },
          { to: '/history', label: 'Food history' },
          telegram,
        ],
      }
    case 'vendor':
      // The dashboard keeps only Edit profile and View public profile; the rest lives here.
      return {
        main: [
          { to: '/dashboard/vendor', label: 'Dashboard' },
          { to: '/vendor/packages', label: 'Packages' },
          { to: '/vendor/availability', label: 'Availability' },
        ],
        account: [
          { to: '/vendor/quotations', label: 'Quotation requests' },
          { to: '/vendor/bookings', label: 'Bookings' },
          { to: '/vendor/documents', label: 'Business documents' },
          telegram,
        ],
      }
    case 'donor':
      // "Post surplus food" is the dashboard's big button, so it isn't repeated here.
      return {
        main: [
          { to: '/dashboard/donor', label: 'Dashboard' },
          { to: '/history', label: 'History' },
          { to: '/donor/impact', label: 'My impact' },
        ],
        account: [telegram],
      }
    case 'coordinator':
      return canRequestFood(user)
        ? {
          // "Request food" is the Overview's main button, so it isn't repeated here.
          main: [
            { to: '/dashboard/coordinator', label: 'Overview' },
            { to: '/pickups', label: 'Pickups' },
            { to: '/history', label: 'History' },
          ],
          account: [
            { to: '/coordinator/proof', label: 'Verification documents' },
            telegram,
          ],
        }
        // Waiting for approval: the dashboard explains why and links to the documents page.
        : {
          main: [{ to: '/dashboard/coordinator', label: 'Dashboard' }],
          account: [telegram],
        }
    case 'collector':
      // New pickups reach a collector's phone through Telegram, so it is one tap away.
      return {
        main: [{ to: '/dashboard/collector', label: "Today's pickups" }, telegram],
        account: [],
      }
    case 'admin':
      return {
        main: [
          { to: '/dashboard/admin', label: 'Dashboard' },
          { to: '/admin/outcome-requests', label: 'Outcome requests' },
          { to: '/vendors', label: 'Vendors' },
          { to: '/history', label: 'History' },
        ],
        account: [telegram],
      }
    default:
      return {
        main: [{ to: `/dashboard/${user.role}`, label: 'Dashboard' }],
        account: [telegram],
      }
  }
}

// "Samira Akter" -> "SA" for the account button.
export function initials(name = '') {
  const parts = name.trim().split(/\s+/).filter(Boolean)
  if (parts.length === 0) return '?'
  return (parts[0][0] + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase()
}
