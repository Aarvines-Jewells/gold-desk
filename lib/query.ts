/** Shared query shape so marketing helpers can run in tests without the Next.js driver. */
export type Query = <T = Record<string, unknown>>(text: string, params?: unknown[]) => Promise<T[]>;
