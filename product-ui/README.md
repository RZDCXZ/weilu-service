# 维履 · Weilu Service 设计交付

本目录包含基于 [`prod.md`](./prod.md) 完成的完整产品设计稿。设计基线已于 2026-08-09 确认并完成 QA；选定的方案 1「现场账本」以可靠履约、现场安全、事实追溯和克制的信息密度为核心。

## 交付内容

- [`visual-targets/option-1-field-ledger.png`](./visual-targets/option-1-field-ledger.png)：已确认的视觉源。
- [`DESIGN_SYSTEM.md`](./DESIGN_SYSTEM.md)：颜色、字体、间距、组件、状态、响应式与无障碍规则。
- [`INFORMATION_ARCHITECTURE.md`](./INFORMATION_ARCHITECTURE.md)：页面地图、角色导航与详情语义模板。
- [`USER_FLOWS.md`](./USER_FLOWS.md)：完整演示与快速售后跨角色流程。
- [`PAGE_COVERAGE.md`](./PAGE_COVERAGE.md)：85 个页面/容器的设计覆盖与模式映射。
- [`ASSET_MANIFEST.md`](./ASSET_MANIFEST.md)：合成视觉素材清单与使用边界。
- [`prototype/`](./prototype/)：可操作的高保真响应式原型。
- [`prototype/design-qa.md`](./prototype/design-qa.md)：视觉对比与交互 QA 记录。
- [`AGENTS.md`](./AGENTS.md)：后续设计与原型改动必须遵守的产品、视觉和验收契约。

## 原型能力

- 公开作品集入口、完整/快速模式选择和沙箱初始化。
- 角色切换、对象范围提示、主演示清单、全局搜索与站内通知。
- 销售、调度、工程师、仓库、主管和客户门户全部 P0/P1 页面。
- 焦味安全故障的完整快速流程：报修 → 分诊 → 派工 → 物理隔离 → 临时方案 → 质保 → 备件 → 永久恢复 → 服务验收 → 审计。
- 命令后果确认、版本/幂等语义、权限解释、附件可见范围和异常恢复状态。
- 1280–1440px 桌面、1194px 横向平板、360/390px 移动端设计。

## 本地预览

```bash
cd product-ui/prototype
npm install
npm run dev
```

构建与 Sites 契约检查：

```bash
npm run build
npm run test:sites
```

业务规则仍以根目录 [`CONTEXT.md`](../CONTEXT.md)、[基础 RC 规格](../.scratch/weilu-service-portfolio-rc/spec.md)和相关 [`docs/adr/`](../docs/adr/) 为准；视觉稿不得改写领域不变量。
