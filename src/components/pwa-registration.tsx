"use client";

import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect } from "react";

export function PwaRegistration() {
  const router = useRouter();
  const client = useQueryClient();
  useEffect(() => {
    const refresh = (event: MessageEvent) => {
      if (event.data?.type !== "activity-notification") return;
      void client.invalidateQueries({ queryKey: ["personal"], predicate: query => query.queryKey[2] === "activities" });
      if (window.location.pathname !== "/") router.refresh();
    };
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.addEventListener("message", refresh);
      void navigator.serviceWorker.register("/sw.js", { scope: "/" }).catch(() => {
        // Notisinställningen visar ett användarnära fel om registreringen misslyckas.
      });
    }
    return () => { if ("serviceWorker" in navigator) navigator.serviceWorker.removeEventListener("message", refresh); };
  }, [client, router]);

  return null;
}

