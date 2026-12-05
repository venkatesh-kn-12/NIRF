import type { Metadata } from "next";
import "./globals.css";
import { RootLayoutWrapper } from "@/components/RootLayoutWrapper";

export const metadata: Metadata = {
  title: "MCA NIRF Assist — Institutional Portal",
  description: "Academic data intelligence repository for NIRF metric compilation, verification workflows, and DCS parameter analytics.",
};

function getConfiguredDbName(): string {
  if (process.env.MONGODB_DB?.trim()) {
    return process.env.MONGODB_DB.trim();
  }
  const uri = process.env.MONGODB_URI || "";
  const pathPart = uri.split("?")[0];
  return pathPart.substring(pathPart.lastIndexOf("/") + 1) || "mca_nirf";
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const dbName = getConfiguredDbName();
  const testDbName = dbName.endsWith("_test") ? dbName : null;

  return (
    <html lang="en">
      <body className="bg-surface-canvas text-slate-800 antialiased min-h-screen">
        <RootLayoutWrapper testDbName={testDbName}>{children}</RootLayoutWrapper>
      </body>
    </html>
  );
}

