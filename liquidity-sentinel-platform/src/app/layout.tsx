import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: "Liquidity Sentinel · 流动性监测与预警",
  description: "宏观 → 市场 → 赛道 → 项目 四层流动性穿透，流动性方向概率预测与机会/风险预警。",
};
export const viewport: Viewport = { themeColor: "#07090c", colorScheme: "dark" };

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="zh-CN">
      <body className="antialiased">{children}</body>
    </html>
  );
}
