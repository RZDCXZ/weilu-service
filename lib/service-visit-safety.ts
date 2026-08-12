export type SafetyTransferVisit = {
  physicalIsolation: { version: number } | null;
  physicalIsolationRequired: boolean;
  physicalIsolationQualificationHandoff?: unknown | null;
};

export type SafetyTransferGuardState = {
  awaitingFirstIsolation: boolean;
  qualificationHandoffAlreadyRecorded: boolean;
  qualificationHandoffAvailable: boolean;
  transferBlocked: boolean;
};

/**
 * 调度界面只显示数据库已经判定为“仍待首次隔离”的到场访问。
 * 这样历史普通访问、迁移豁免和资格失效交接都不会让界面与服务端边界脱节。
 */
export function safetyTransferGuardState({
  safetyHazard,
  visits,
  isSupervisor,
  safetyQualificationExpiresAt,
  asOf,
}: {
  safetyHazard: boolean;
  visits: readonly SafetyTransferVisit[];
  isSupervisor: boolean;
  safetyQualificationExpiresAt: string | null;
  asOf: string | null;
}): SafetyTransferGuardState {
  const awaitingFirstIsolation =
    safetyHazard &&
    !visits.some((visit) => visit.physicalIsolation?.version === 1) &&
    visits.some((visit) => visit.physicalIsolationRequired);
  const qualificationHandoffAlreadyRecorded = visits.some(
    (visit) => visit.physicalIsolationQualificationHandoff != null,
  );
  const qualificationExpiresAt = safetyQualificationExpiresAt
    ? Date.parse(safetyQualificationExpiresAt)
    : Number.NaN;
  const asOfTime = asOf ? Date.parse(asOf) : Number.NaN;
  const qualificationHandoffAvailable =
    awaitingFirstIsolation &&
    isSupervisor &&
    !qualificationHandoffAlreadyRecorded &&
    Number.isFinite(qualificationExpiresAt) &&
    Number.isFinite(asOfTime) &&
    qualificationExpiresAt < asOfTime;

  return {
    awaitingFirstIsolation,
    qualificationHandoffAlreadyRecorded,
    qualificationHandoffAvailable,
    transferBlocked: awaitingFirstIsolation && !qualificationHandoffAvailable,
  };
}
