"use client";

import React from "react";
import { usePathname } from "next/navigation";
import { AppShell } from "./AppShell";
import { CycleProvider } from "@/context/CycleContext";

const UNPROTECTED_ROUTES = ["/login", "/setup-admin"];

export function RootLayoutWrapper({
  children,
  testDbName = null,
}: {
  children: React.ReactNode;
  testDbName?: string | null;
}) {
  const pathname = usePathname();

  const banner = testDbName ? (
    <div
      role="status"
      data-testid="test-database-banner"
      className="bg-amber-500 text-slate-950 text-xs font-bold px-4 py-1.5 text-center tracking-wide border-b border-amber-600 sticky top-0 z-50"
    >
      TEST DATABASE ACTIVE ({testDbName}) — Changes do not affect production Atlas data.
    </div>
  ) : null;

  // If on login or setup-admin, render without sidebar shell
  const isUnprotected = UNPROTECTED_ROUTES.some(
    (route) => pathname === route || pathname?.startsWith(`${route}/`)
  );

  if (isUnprotected) {
    return (
      <CycleProvider>
        {banner}
        {children}
      </CycleProvider>
    );
  }

  // All authenticated routes get CycleProvider + the 288px Stitch sidebar layout
  return (
    <CycleProvider>
      {banner}
      <AppShell>{children}</AppShell>
    </CycleProvider>
  );
}

