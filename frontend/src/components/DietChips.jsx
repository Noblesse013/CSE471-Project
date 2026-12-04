import { useDietaryTags } from '../lib/dietaryTags.js'

// Small chips for diet keys ('gluten_free' -> "Gluten-free"), using the shared list's labels.
export default function DietChips({ tags, empty = 'Any food' }) {
  const diets = useDietaryTags()
  if (!tags || tags.length === 0) return <span className="text-sm text-gray-500">{empty}</span>
  const label = (key) => diets.tags?.find((item) => item.tag === key)?.label || key
  return (
    <span className="flex flex-wrap gap-1.5">
      {tags.map((key) => (
        <span key={key} className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-800">{label(key)}</span>
      ))}
    </span>
  )
}
