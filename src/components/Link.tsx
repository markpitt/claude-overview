import type { ReactNode } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { isWebUrl } from "../lib/links";

/** Opens in the system browser, never inside the app's webview. Anything that isn't a web link shows as plain text. */
export function Link({ href, children, className }: { href: string; children: ReactNode; className?: string }) {
  if (!isWebUrl(href)) return <span className={className}>{children}</span>;
  return (
    <a
      href={href}
      className={className}
      onClick={(e) => {
        e.preventDefault();
        void openUrl(href.trim());
      }}
    >
      {children}
    </a>
  );
}
