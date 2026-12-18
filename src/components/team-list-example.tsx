"use client";
import { useEffect, useRef } from "react";
import { widgetHtml } from "@/lib/chatgpt/team-list-widget";

export function TeamListExample({ empty = false }: { empty?: boolean }) {
  const frame = useRef<HTMLIFrameElement>(null);
  useEffect(() => {
    function receive(event: MessageEvent) {
      const child = frame.current?.contentWindow;
      if (!child || event.source !== child || event.data?.jsonrpc !== "2.0") return;
      const message = event.data;
      if (message.method === "ui/initialize") {
        child.postMessage({ jsonrpc: "2.0", id: message.id, result: {
          protocolVersion: "2026-01-26", hostInfo: { name: "Komponentgalleri", version: "1" },
          hostCapabilities: { serverTools: {} }, hostContext: {},
        } }, "*");
      } else if (message.method === "ui/notifications/initialized") {
        const teams = empty ? [] : [{ id: "20000000-0000-4000-8000-000000000001", name: "Exempellaget", club: "Exempel IF", section: "Fotboll" }];
        child.postMessage({ jsonrpc: "2.0", method: "ui/notifications/tool-result", params: { structuredContent: { teams } } }, "*");
      } else if (message.method === "tools/call" && message.params?.name === "call_tool" && message.params?.arguments?.name === "get_team_overview") {
        child.postMessage({ jsonrpc: "2.0", id: message.id, result: { content: [{ type: "text",
          text: "Exempellaget · Exempel IF · Fotboll\nInga kommande aktiviteter.\nactivity.manage: ja\ninvitation.manage: nej\nroster.manage: nej" }] } }, "*");
      }
    }
    window.addEventListener("message", receive);
    if (frame.current) frame.current.srcdoc = widgetHtml;
    return () => window.removeEventListener("message", receive);
  }, [empty]);
  return <iframe ref={frame} title={empty ? "Laglista utan lag" : "Laglista med exempellag"} sandbox="allow-scripts" style={{ width: "100%", border: 0 }} />;
}
