# 寻路事项

仅在工作范围使用 `map.md` 协调多个子事项时应用本流程。

## 文件布局

- 地图：`.scratch/<effort>/map.md`，保存 `Notes`、`Decisions-so-far` 和 `Fog`。
- 子事项：`.scratch/<effort>/issues/<NN>-<slug>.md`，头部用 `**Type:**`、`**Status:**` 和 `**Blocked by:**` 记录类型、状态与依赖。
- `Type` 使用 `research`、`prototype`、`grilling` 或 `task`；`Status` 使用 `ready-for-agent`、`claimed` 或 `resolved`。

## 工作步骤

1. 扫描子事项，找出状态为 `ready-for-agent` 且其所有依赖均为 `resolved` 的事项；编号最小者是当前前沿。完成条件是选中的事项确实开放且无阻塞。
2. 工作前把该事项设为 `**Status:** claimed` 并保存。状态可重新读取时完成认领。
3. 解答追加到 `## Answer`，再把状态设为 `resolved`。答案完整且状态已保存时完成子事项。
4. 在 `map.md` 的 `Decisions-so-far` 追加一条“结论摘要 + 子事项链接”的上下文指针。地图能独立指向新结论时完成同步。

## 完成标准

前沿选择、认领、答案、状态和地图指针五者一致；原事项内容与既有地图历史均被保留。
