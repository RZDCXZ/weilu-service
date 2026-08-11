"use client";

import { useEffect, useRef, useState } from "react";

export function InvitationCountdown({
  expiresAt,
  asOf,
  onExpired,
}: {
  expiresAt: string;
  asOf: string;
  onExpired(): void;
}) {
  const [clock, setClock] = useState(() => {
    const now = Date.now();
    return {
      asOf,
      now,
      serverOffsetMs: new Date(asOf).getTime() - now,
    };
  });
  const expiredNotified = useRef(false);
  const remainingSeconds = Math.max(
    0,
    Math.ceil(
      (new Date(expiresAt).getTime() - (clock.now + clock.serverOffsetMs)) /
        1_000,
    ),
  );

  useEffect(() => {
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock((previous) => ({
        asOf,
        now,
        serverOffsetMs:
          previous.asOf === asOf
            ? previous.serverOffsetMs
            : new Date(asOf).getTime() - now,
      }));
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [asOf]);

  useEffect(() => {
    expiredNotified.current = false;
  }, [expiresAt]);

  useEffect(() => {
    if (remainingSeconds !== 0 || expiredNotified.current) return;
    expiredNotified.current = true;
    onExpired();
  }, [onExpired, remainingSeconds]);

  const minutes = Math.floor(remainingSeconds / 60)
    .toString()
    .padStart(2, "0");
  const seconds = (remainingSeconds % 60).toString().padStart(2, "0");
  return (
    <strong className={remainingSeconds === 0 ? "is-expired" : undefined}>
      {minutes}:{seconds}
    </strong>
  );
}
