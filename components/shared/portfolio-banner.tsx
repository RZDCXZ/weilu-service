import { ShieldCheck } from "@phosphor-icons/react/dist/ssr";

export function PortfolioBanner({ compact = false }: { compact?: boolean }) {
  return (
    <div
      className={
        compact
          ? "portfolio-banner portfolio-banner--compact"
          : "portfolio-banner"
      }
    >
      <div className="portfolio-banner__facts">
        <ShieldCheck size={16} weight="duotone" aria-hidden="true" />
        <strong>公开作品集 RC</strong>
        <span aria-hidden="true">·</span>
        <span>合成数据</span>
        <span aria-hidden="true">·</span>
        <span>非生产用途</span>
        <span aria-hidden="true">·</span>
        <span>Asia/Shanghai</span>
      </div>
      <span className="portfolio-banner__expiry">
        沙箱时限 <strong>24:00</strong>
      </span>
    </div>
  );
}
