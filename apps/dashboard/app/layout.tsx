import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "SYSTEM Dashboard",
  description: "All-in-one Discord management dashboard"
};

export default function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="ar">
      <body>{children}</body>
    </html>
  );
}
