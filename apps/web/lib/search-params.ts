"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

/** Read and update URL search params (filters live in the URL so they survive a refresh). */
export function useSearchParamState() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();

  const set = useCallback(
    (patch: Record<string, string | number | boolean | null | undefined>) => {
      const next = new URLSearchParams(params.toString());
      for (const [k, v] of Object.entries(patch)) {
        if (v === null || v === undefined || v === "" || v === false) next.delete(k);
        else next.set(k, String(v));
      }
      const qs = next.toString();
      router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
    },
    [params, pathname, router],
  );

  const get = useCallback((key: string) => params.get(key) ?? undefined, [params]);
  const getInt = useCallback(
    (key: string) => {
      const v = params.get(key);
      const n = v === null ? NaN : Number(v);
      return Number.isInteger(n) ? n : undefined;
    },
    [params],
  );
  return { params, get, getInt, set };
}
