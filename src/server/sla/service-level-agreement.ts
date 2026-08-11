export type ServiceCalendarVersion =
  "standard-v1" | "priority-v1" | "safety-24x7-v1";
export type ServiceRequestSeverity =
  "safety_hazard" | "unavailable" | "degraded" | "consultation";
export type ServiceLevel = "standard" | "priority";
export const restorationPauseReasons = [
  "customer_access_unavailable",
  "customer_rescheduled",
  "awaiting_paid_repair_decision",
  "external_power_outage",
] as const;
export type RestorationPauseReason = (typeof restorationPauseReasons)[number];

export type SlaTargets = {
  responseMinutes: number;
  restorationMinutes: number | null;
  calendarVersion: ServiceCalendarVersion;
};

const SHANGHAI_OFFSET_MS = 8 * 60 * 60 * 1_000;

type ServiceCalendar = {
  openMinute: number;
  closeMinute: number;
  serviceDays: ReadonlySet<number>;
};

const calendars: Record<ServiceCalendarVersion, ServiceCalendar> = {
  "standard-v1": {
    openMinute: 9 * 60,
    closeMinute: 18 * 60,
    serviceDays: new Set([1, 2, 3, 4, 5, 6]),
  },
  "priority-v1": {
    openMinute: 8 * 60,
    closeMinute: 22 * 60,
    serviceDays: new Set([0, 1, 2, 3, 4, 5, 6]),
  },
  "safety-24x7-v1": {
    openMinute: 0,
    closeMinute: 24 * 60,
    serviceDays: new Set([0, 1, 2, 3, 4, 5, 6]),
  },
};

const targetMatrix: Record<
  Exclude<ServiceRequestSeverity, "safety_hazard">,
  Record<ServiceLevel, Omit<SlaTargets, "calendarVersion">>
> = {
  unavailable: {
    standard: { responseMinutes: 240, restorationMinutes: 960 },
    priority: { responseMinutes: 60, restorationMinutes: 480 },
  },
  degraded: {
    standard: { responseMinutes: 480, restorationMinutes: 1_920 },
    priority: { responseMinutes: 120, restorationMinutes: 960 },
  },
  consultation: {
    standard: { responseMinutes: 480, restorationMinutes: null },
    priority: { responseMinutes: 240, restorationMinutes: null },
  },
};

export const restorationPauseReasonLabels = {
  customer_access_unavailable: "客户无法进入现场",
  customer_rescheduled: "客户主动改期",
  awaiting_paid_repair_decision: "等待客户付费维修决定",
  external_power_outage: "外部供电故障",
} as const satisfies Record<RestorationPauseReason, string>;

export function isAllowedRestorationPauseReason(
  value: string,
): value is RestorationPauseReason {
  return Object.hasOwn(restorationPauseReasonLabels, value);
}

export function getSlaTargets(
  severity: ServiceRequestSeverity,
  serviceLevel: ServiceLevel,
): SlaTargets {
  if (severity === "safety_hazard") {
    return {
      responseMinutes: 15,
      restorationMinutes: 480,
      calendarVersion: "safety-24x7-v1",
    };
  }
  return {
    ...targetMatrix[severity][serviceLevel],
    calendarVersion:
      serviceLevel === "priority" ? "priority-v1" : "standard-v1",
  };
}

function shanghaiDate(timestamp: Date) {
  return new Date(timestamp.getTime() + SHANGHAI_OFFSET_MS);
}

function utcDateFromShanghai(timestamp: Date) {
  return new Date(timestamp.getTime() - SHANGHAI_OFFSET_MS);
}

function startOfLocalDay(timestamp: Date) {
  return new Date(
    Date.UTC(
      timestamp.getUTCFullYear(),
      timestamp.getUTCMonth(),
      timestamp.getUTCDate(),
    ),
  );
}

export function addServiceMinutes(
  startedAt: Date,
  minutes: number,
  calendarVersion: ServiceCalendarVersion,
) {
  if (!Number.isFinite(minutes) || minutes <= 0) {
    throw new Error("SLA 分钟必须大于零");
  }

  const calendar = calendars[calendarVersion];
  let cursor = shanghaiDate(startedAt);
  let remaining = minutes;

  while (remaining > 0) {
    const dayStart = startOfLocalDay(cursor);
    const day = dayStart.getUTCDay();
    if (!calendar.serviceDays.has(day)) {
      cursor = new Date(dayStart.getTime() + 24 * 60 * 60 * 1_000);
      continue;
    }

    const opensAt = new Date(
      dayStart.getTime() + calendar.openMinute * 60 * 1_000,
    );
    const closesAt = new Date(
      dayStart.getTime() + calendar.closeMinute * 60 * 1_000,
    );
    if (cursor < opensAt) cursor = opensAt;
    if (cursor >= closesAt) {
      cursor = new Date(dayStart.getTime() + 24 * 60 * 60 * 1_000);
      continue;
    }

    const availableMinutes = (closesAt.getTime() - cursor.getTime()) / 60_000;
    if (remaining <= availableMinutes) {
      return utcDateFromShanghai(
        new Date(cursor.getTime() + remaining * 60_000),
      );
    }
    remaining -= availableMinutes;
    cursor = new Date(dayStart.getTime() + 24 * 60 * 60 * 1_000);
  }

  return utcDateFromShanghai(cursor);
}

export function serviceMinutesBetween(
  startedAt: Date,
  endedAt: Date,
  calendarVersion: ServiceCalendarVersion,
) {
  if (endedAt < startedAt) {
    throw new Error("SLA 结束时间不能早于开始时间");
  }

  const calendar = calendars[calendarVersion];
  const localStart = shanghaiDate(startedAt);
  const localEnd = shanghaiDate(endedAt);
  let dayStart = startOfLocalDay(localStart);
  let elapsedMinutes = 0;

  while (dayStart < localEnd) {
    if (calendar.serviceDays.has(dayStart.getUTCDay())) {
      const opensAt = new Date(
        dayStart.getTime() + calendar.openMinute * 60_000,
      );
      const closesAt = new Date(
        dayStart.getTime() + calendar.closeMinute * 60_000,
      );
      const intervalStart = Math.max(localStart.getTime(), opensAt.getTime());
      const intervalEnd = Math.min(localEnd.getTime(), closesAt.getTime());
      if (intervalEnd > intervalStart) {
        elapsedMinutes += (intervalEnd - intervalStart) / 60_000;
      }
    }
    dayStart = new Date(dayStart.getTime() + 24 * 60 * 60 * 1_000);
  }

  return elapsedMinutes;
}

export type SlaPauseInterval = {
  startedAt: Date;
  endedAt: Date | null;
};

export function calculateSlaProgress(input: {
  clock: "response" | "restoration";
  startedAt: Date;
  targetMinutes: number;
  calendarVersion: ServiceCalendarVersion;
  asOf: Date;
  pauses?: SlaPauseInterval[];
}) {
  const pauseRanges = (
    input.clock === "restoration" ? (input.pauses ?? []) : []
  )
    .map((pause) => ({
      start: Math.max(pause.startedAt.getTime(), input.startedAt.getTime()),
      end: Math.min(
        (pause.endedAt ?? input.asOf).getTime(),
        input.asOf.getTime(),
      ),
    }))
    .filter((pause) => pause.end > pause.start)
    .sort((left, right) => left.start - right.start);

  const mergedPauses: Array<{ start: number; end: number }> = [];
  for (const pause of pauseRanges) {
    const previous = mergedPauses.at(-1);
    if (previous && pause.start <= previous.end) {
      previous.end = Math.max(previous.end, pause.end);
    } else {
      mergedPauses.push({ ...pause });
    }
  }

  const pausedMinutes = mergedPauses.reduce(
    (total, pause) =>
      total +
      serviceMinutesBetween(
        new Date(pause.start),
        new Date(pause.end),
        input.calendarVersion,
      ),
    0,
  );
  const rawElapsedMinutes = serviceMinutesBetween(
    input.startedAt,
    input.asOf,
    input.calendarVersion,
  );
  const elapsedMinutes = Math.max(0, rawElapsedMinutes - pausedMinutes);
  const remainingMinutes = Math.max(0, input.targetMinutes - elapsedMinutes);

  return {
    elapsedMinutes,
    remainingMinutes,
    pausedMinutes,
    threshold:
      elapsedMinutes >= input.targetMinutes
        ? ("breached" as const)
        : elapsedMinutes >= input.targetMinutes * 0.75
          ? ("warning" as const)
          : ("on_track" as const),
    dueAt: addServiceMinutes(
      input.startedAt,
      input.targetMinutes + pausedMinutes,
      input.calendarVersion,
    ),
  };
}
