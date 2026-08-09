import Link from "next/link";

import { cn } from "@/lib/utils";

export function Wordmark({ className }: { className?: string }) {
  return (
    <Link
      className={cn("wordmark", className)}
      href="/"
      aria-label="维履公开入口"
    >
      <span>维履</span>
      <small>Weilu Service</small>
    </Link>
  );
}
