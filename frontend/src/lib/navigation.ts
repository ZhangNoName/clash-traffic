import type { MouseEvent } from "react";

// The local server exports one HTML entry per route. Once mounted, update the
// shared shell via usePathname without fetching another document or RSC payload.
export function navigate(event: MouseEvent<HTMLAnchorElement>) {
  const link = event.currentTarget;
  if (
    event.defaultPrevented ||
    event.button !== 0 ||
    event.metaKey ||
    event.ctrlKey ||
    event.altKey ||
    event.shiftKey ||
    link.target ||
    link.hasAttribute("download") ||
    link.origin !== location.origin
  )
    return;
  event.preventDefault();
  if (link.href !== location.href)
    window.history.pushState(null, "", link.href);
  window.scrollTo(0, 0);
}
