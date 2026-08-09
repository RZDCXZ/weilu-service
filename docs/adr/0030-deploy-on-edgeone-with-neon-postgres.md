# 沿用 EdgeOne 与 Neon 的独立部署

维履沿用原项目基线：Next.js、React、shadcn/ui 与 Tailwind 构建界面，同源 `/api` 使用 Hono，Drizzle 访问独立的 Neon PostgreSQL 新加坡实例，应用与私有临时文件部署在 EdgeOne Functions 和 Blob，并使用维履自己的域名。核心体验不在运行时依赖第三方字体、图标、脚本、地图或图片 CDN；业务代码、UI 和后端基础包也不从其他作品集项目复制或抽成共享包。实施前按官方文档核验当前 Node 运行时、定时触发和私有文件能力。这个选择减少跨项目复用并绑定具体托管平台，却保持项目独立性、同源安全边界和面向中国访问的既定部署方向。
