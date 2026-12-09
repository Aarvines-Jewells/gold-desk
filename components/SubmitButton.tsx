"use client";

import { useFormStatus } from "react-dom";

/** A submit button that locks itself and says what is happening while its form is being sent. */
export function SubmitButton({
  children, pendingText = "Working…", className = "btn", ...rest
}: { children: React.ReactNode; pendingText?: string } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  const { pending } = useFormStatus();
  return (
    <button {...rest} className={className} disabled={pending || rest.disabled} aria-busy={pending}>
      {pending ? pendingText : children}
    </button>
  );
}
