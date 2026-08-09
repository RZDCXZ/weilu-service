import type { HTMLAttributes } from "react";

import { cn } from "@/lib/utils";

type BadgeProps = HTMLAttributes<HTMLSpanElement> & {
  tone?: "neutral" | "accent" | "danger" | "success";
};

export function Badge({ className, tone = "neutral", ...props }: BadgeProps) {
  return (
    <span
      className={cn(
        "inline-flex min-h-6 w-fit items-center rounded-full border px-2 py-0.5 text-[11px] font-bold whitespace-nowrap",
        tone === "neutral" && "border-[#d9d0c4] bg-[#f3ece2] text-[#47413b]",
        tone === "accent" && "border-[#d9b69f] bg-[#f3e2d2] text-[#8d3f16]",
        tone === "danger" && "border-[#df9490] bg-[#fff1ed] text-[#942020]",
        tone === "success" && "border-[#a9c3a9] bg-[#e9f1e7] text-[#3f6845]",
        className,
      )}
      {...props}
    />
  );
}
