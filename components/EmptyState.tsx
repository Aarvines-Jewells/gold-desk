import Link from "next/link";

export function EmptyState({ title, body, href, action }: {
  title: string;
  body: string;
  href?: string;
  action?: string;
}) {
  return (
    <div className="card text-center">
      <p className="font-semibold text-stone-800">{title}</p>
      <p className="mt-1 text-sm text-stone-600">{body}</p>
      {href && action && <Link href={href} className="btn mt-4">{action}</Link>}
    </div>
  );
}
