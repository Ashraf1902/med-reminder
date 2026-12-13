import { router, type Href } from "expo-router";

/** Deep links and replaced routes may have nothing behind them. */
export function goBack(fallback: Href = "/medicines"): void {
  if (router.canGoBack()) {
    router.back();
  } else {
    router.replace(fallback);
  }
}
