import type { Metadata } from "next";
import localFont from "next/font/local";

import "./globals.css";

const notoSansSc = localFont({
  src: "../product-ui/prototype/public/assets/fonts/noto-sans-sc-latin-wght-normal.woff2",
  display: "swap",
  variable: "--font-noto-sans-sc",
  weight: "100 900",
});

export const metadata: Metadata = {
  title: "维履 · Weilu Service｜公开作品集 RC",
  description:
    "成都区域充电设施服务的公开作品集 RC。使用合成数据创建 24 小时匿名演示沙箱。",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="zh-CN" data-scroll-behavior="smooth">
      <body className={notoSansSc.variable}>{children}</body>
    </html>
  );
}
