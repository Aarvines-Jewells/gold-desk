export function Notice({ error, saved }: { error?: string; saved?: string }) {
  if (error) return <p role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</p>;
  if (saved) return <p role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800">Saved.</p>;
  return null;
}
