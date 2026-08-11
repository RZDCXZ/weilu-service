# 本地事项跟踪

项目规格和事项以 Markdown 保存在 `.scratch/`。

## 按任务读取

- **分诊** — 把 `Status` 设为规范分诊角色前，读 `triage-labels.md`。
- **寻路** — 操作 `map.md`、前沿、认领或解答子事项时，读 `wayfinding.md`。

## 文件布局

- 一个工作范围对应 `.scratch/<feature-slug>/`。
- 规格位于 `.scratch/<feature-slug>/spec.md`。
- 每个实现事项独占 `.scratch/<feature-slug>/issues/<NN>-<slug>.md`；编号从 `01` 递增。
- 事项头部使用 `**What to build:**`、`**Blocked by:**` 和 `**Status:**`；阻塞项引用同一工作范围内的事项编号。

## 工作步骤

1. 优先使用用户给出的路径或事项编号，并在已有工作范围内定位目标。完成条件是目标文件唯一确定。
2. 发布新规格或事项时，创建对应的单一 Markdown 文件；新事项使用下一个未占用编号。完成条件是没有合并事项文件或重复编号。
3. 更新已有事项时保留原正文；讨论追加到 `## Comments`，完成结果追加到 `## Answer`。完成条件是原始要求和历史仍可追溯。
4. 更新 `**Status:**` 时使用 `triage-labels.md` 或 `wayfinding.md` 定义的精确值。

## 完成标准

请求的变更只落在规范位置；文件名、事项编号、阻塞引用和状态值均有效；追加内容保留既有历史。
