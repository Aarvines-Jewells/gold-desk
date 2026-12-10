"use client";

import { useFormStatus } from "react-dom";

/**
 * A submit button that locks itself while its form is being sent. When a form has several
 * submit buttons, only the one that was pressed shows the "working" text; the others just lock.
 */
export function SubmitButton({
  children, pendingText = "Working…", className = "btn", ...rest
}: { children: React.ReactNode; pendingText?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending, action } = useFormStatus();
  const mine = pending && (rest.formAction === undefined || action === rest.formAction);
  return (
    <button {...rest} className={className} disabled={pending || rest.disabled} aria-busy={mine}>
      {mine ? pendingText : children}
    </button>
  );
}
