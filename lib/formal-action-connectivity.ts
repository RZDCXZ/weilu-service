export type OnlineOnlyFormalAction =
  "arrival" | "physical_isolation" | "diagnosis";

export type OnlineOnlyFormalActionState = {
  canSubmit: boolean;
  buttonLabel: string;
  incompleteMessage: string;
};

/** 正式现场事实只可联网写入；离线数据只能停留在当前浏览器会话草稿中。 */
export function onlineOnlyFormalActionState(
  action: OnlineOnlyFormalAction,
  online: boolean,
): OnlineOnlyFormalActionState {
  if (action === "arrival") {
    return online
      ? {
          canSubmit: true,
          buttonLabel: "记录到场",
          incompleteMessage: "",
        }
      : {
          canSubmit: false,
          buttonLabel: "离线：无法记录到场",
          incompleteMessage: "当前离线：到场只能联网记录，未形成正式履约事实。",
        };
  }

  const labels =
    action === "diagnosis"
      ? {
          online: "提交现场诊断",
          offline: "离线：无法提交诊断",
          incomplete: "当前离线：诊断只能联网记录，草稿尚未形成正式工程事实。",
        }
      : {
          online: "记录物理隔离",
          offline: "离线：仅保留草稿",
          incomplete:
            "当前离线：物理隔离只能联网记录，草稿尚未形成正式隔离事实。",
        };

  return online
    ? {
        canSubmit: true,
        buttonLabel: labels.online,
        incompleteMessage: "",
      }
    : {
        canSubmit: false,
        buttonLabel: labels.offline,
        incompleteMessage: labels.incomplete,
      };
}
