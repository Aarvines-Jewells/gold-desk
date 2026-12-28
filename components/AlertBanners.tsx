import Link from "next/link";

export function AlertBanners({ alerts }: { alerts: { id: number; severity: string; title: string; body: string; href: string | null }[] }) {
  if (alerts.length === 0) return null;
  return (
    <ul className="mb-4 space-y-2">
      {alerts.slice(0, 6).map((a) => (
        <li key={a.id} className={`rounded-lg border px-3 py-2 text-sm ${a.severity === "alert" ? "border-red-200 bg-red-50 text-red-900" : "border-amber-200 bg-amber-50 text-amber-950"}`}>
          <p className="font-semibold">{a.title}</p>
          <p>{a.body} {a.href && <Link className="underline" href={a.href}>Open</Link>}</p>
        </li>
      ))}
    </ul>
  );
}
