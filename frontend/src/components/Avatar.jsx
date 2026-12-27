import { initials } from '../lib/navigation.js'

const SIZES = {
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-sm',
  lg: 'h-24 w-24 text-3xl',
}

// A person's profile photo, or their initials on a coloured circle when they have none.
// Decorative: the name is always written next to it, so screen readers skip it.
export default function Avatar({ user, size = 'sm', className = '' }) {
  const box = `${SIZES[size] || SIZES.sm} shrink-0 overflow-hidden rounded-full border-2 border-ink ${className}`
  if (user && user.avatarUrl) {
    return <img aria-hidden="true" alt="" src={user.avatarUrl} className={`${box} bg-white object-cover`} />
  }
  return (
    <span aria-hidden="true" className={`${box} flex items-center justify-center bg-turquoise font-extrabold text-ink`}>
      {initials((user && user.name) || '')}
    </span>
  )
}
