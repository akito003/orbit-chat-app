import { useEffect, useLayoutEffect } from "react";

/**
 * Sets pre-paint styles in browsers without triggering the SSR warning.
 */
export const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;
