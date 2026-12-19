import { useEffect } from "react";

/** A fragment may resolve against the initial summary before React replaces
 * it, or may not exist until the route mounts. Restore scroll and keyboard
 * position once the actual page is laid out (and on in-page navigation). */
export function useBuyerAnchor() {
  useEffect(() => {
    let frame = 0;
    function navigate() {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const target = document.getElementById(window.location.hash.slice(1));
        if (target?.hasAttribute("data-buyer-anchor")) {
          target.focus({ preventScroll: true });
          target.scrollIntoView({ block: "start", behavior: "instant" });
        }
      });
    }
    navigate();
    window.addEventListener("hashchange", navigate);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("hashchange", navigate);
    };
  }, []);
}
