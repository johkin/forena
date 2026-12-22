"use client";

import { useState } from "react";

type TeamMenuItem = "overview" | "calendar" | "members" | "rotation" | "evaluation";

type Props = {
  organizationSlug: string;
  teamSlug: string;
  teamName: string;
  canManageRoster: boolean;
  leaderView: boolean;
  canManagePlaces?: boolean;
  canEvaluate?: boolean;
  activeItem?: TeamMenuItem;
  onSelectView?: (view: "overview" | "calendar") => void;
  triggerOnly?: boolean;
  hideTrigger?: boolean;
  navigationOnly?: boolean;
};

export function TeamMenu({
  organizationSlug,
  teamSlug,
  teamName,
  leaderView,
  canManagePlaces = leaderView,
  canEvaluate,
  activeItem,
  onSelectView,
  triggerOnly = false,
  hideTrigger = false,
  navigationOnly = false,
}: Props) {
  const [open, setOpen] = useState(false);
  const teamHref = `/o/${organizationSlug}/t/${teamSlug}`;

  function selectView(view: "overview" | "calendar") {
    setOpen(false);
    onSelectView?.(view);
  }

  const links = <>
        <p className="eyebrow">{teamName}</p>
        <nav>
          {onSelectView ? (
            <>
              <button className={activeItem === "overview" ? "active" : ""} onClick={() => selectView("overview")} type="button">Översikt</button>
              <button className={activeItem === "calendar" ? "active" : ""} onClick={() => selectView("calendar")} type="button">Kalender</button>
            </>
          ) : (
            <>
              <a className={activeItem === "overview" ? "active" : ""} onClick={() => setOpen(false)} href={teamHref}>Översikt</a>
              <a className={activeItem === "calendar" ? "active" : ""} onClick={() => setOpen(false)} href={`${teamHref}?view=calendar`}>Kalender</a>
            </>
          )}
          <a className={activeItem === "members" ? "active" : ""} onClick={() => setOpen(false)} href={`${teamHref}/members`}>Truppen</a>
          {canManagePlaces ? <a aria-current={activeItem === "rotation" ? "page" : undefined} className={activeItem === "rotation" ? "active" : ""} onClick={() => setOpen(false)} href={`${teamHref}/rotation`}>Platser mellan lag</a> : null}
          {canEvaluate ? <a aria-current={activeItem === "evaluation" ? "page" : undefined} className={activeItem === "evaluation" ? "active" : ""} onClick={() => setOpen(false)} href={`${teamHref}/evaluation`}>Spelarutvärdering</a> : null}
          {leaderView ? <a onClick={() => setOpen(false)} href={`/o/${organizationSlug}/activity-settings?team=${encodeURIComponent(teamSlug)}`}>Aktivitetsinställningar</a> : null}
        </nav>
        {leaderView ? <><p className="eyebrow">Publicering</p><nav><a onClick={() => setOpen(false)} href="#news">Nyheter</a><a onClick={() => setOpen(false)} href="#pages">Sidor</a></nav></> : null}
  </>;

  if (navigationOnly) return <div className="team-navigation">{links}</div>;

  return (
    <>
      {!hideTrigger ? <button
        className={`mobile-menu-button ${triggerOnly ? "" : "team-menu-desktop-trigger"}`}
        type="button"
        aria-label={open ? "Stäng meny" : "Öppna meny"}
        aria-expanded={open}
        aria-controls={triggerOnly ? "mobile-main-navigation" : "main-navigation"}
        onClick={() => setOpen((current) => !current)}
      >
        {open ? "✕" : "☰"}
      </button> : null}

      {open ? <button className="mobile-menu-backdrop" aria-label="Stäng meny" type="button" onClick={() => setOpen(false)} /> : null}

      {!triggerOnly || open ? <aside id={triggerOnly ? "mobile-main-navigation" : "main-navigation"} className={`sidebar ${open ? "mobile-open" : ""}`} aria-label="Huvudmeny">{links}</aside> : null}
    </>
  );
}

