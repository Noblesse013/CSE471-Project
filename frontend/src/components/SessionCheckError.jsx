// Shown when the app couldn't ask the server who is logged in (offline, server error).
export default function SessionCheckError({ error, onRetry }) {
  return (
    <main className="mx-auto max-w-md px-4 py-16 text-center">
      <h1 className="text-xl font-semibold text-gray-900">Couldn&apos;t check your login</h1>
      <p role="alert" className="mt-2 text-sm text-gray-600">{error.message}</p>
      <button
        onClick={onRetry}
        className="btn btn-primary mt-6"
      >
        Try again
      </button>
    </main>
  )
}
