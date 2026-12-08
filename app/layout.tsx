import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "MaxTech UK Command Center",
  description: "Instantly + Google Sheets in one view",
  robots: { index: false, follow: false },
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
