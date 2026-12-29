import { useEffect, type RefObject } from "react";
// On a phone the keyboard covers half the page. This tells the styles how much can still be seen, so
// End conversation stays at the top and the box sits just above the keyboard. The newest line stays
// in sight.
export function useRoomAboveKeyboard(list: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const seen = window.visualViewport;
    if (!seen) return;
    const root = document.documentElement;
    const fit = () => {
      // Somebody who has zoomed in to read is left alone.
      if (seen.scale > 1.01) return;
      root.style.setProperty("--seen", seen.height + "px");
      window.scrollTo(0, 0);
      list.current?.scrollTo({ top: list.current.scrollHeight });
    };
    fit();
    seen.addEventListener("resize", fit);
    return () => {
      seen.removeEventListener("resize", fit);
      root.style.removeProperty("--seen");
    };
  }, [list]);
}
