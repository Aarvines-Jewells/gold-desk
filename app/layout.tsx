import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gold Desk",
  description: "Live gold payout rates for every purity.",
  applicationName: "Gold Desk",
  appleWebApp: { capable: true, title: "Gold Desk", statusBarStyle: "default" },
  formatDetection: { telephone: false },
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover", themeColor: "#faf9f6" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body className="min-h-screen bg-[#faf9f6] text-stone-900 antialiased">{children}</body>
    </html>
  );
}
