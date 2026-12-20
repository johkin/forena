"use client";

import { useQuery } from "@tanstack/react-query";
import Link from "next/link";
import type { PersonalContext } from "@/lib/personal-context";
import { usePersonalAccount, usePersonalContext } from "./personal-query-provider";

type MyTeams = Pick<PersonalContext, "organizations" | "teams">;
export type LoadMyTeams = (signal: AbortSignal) => Promise<MyTeams>;

export function MyTeamsPanel({ loadTeams, pathname }: {
  loadTeams?: LoadMyTeams; pathname?: string;
}) {
  const accountId = usePersonalAccount();
  if (loadTeams) return <ExampleTeams loadTeams={loadTeams} />;
  if (accountId === undefined) return <p role="status">Laddar dina lag…</p>;
  if (!accountId) return <p role="alert">Du måste logga in.</p>;
  return <AccountTeams accountId={accountId} pathname={pathname} />;
}

function AccountTeams({ accountId, pathname }: { accountId: string; pathname?: string }) {
  const query = usePersonalContext(accountId);
  return <TeamList data={query.data} failed={query.isError} retry={query.refetch} pathname={pathname} />;
}

function ExampleTeams({ loadTeams }: { loadTeams: LoadMyTeams }) {
  const query = useQuery({
    queryKey: ["example-teams"],
    queryFn: ({ signal }) => loadTeams(signal),
    gcTime: 0,
    structuralSharing: false,
  });
  return <TeamList data={query.isFetching ? undefined : query.data} failed={query.isError} retry={query.refetch} />;
}

function TeamList({ data, failed, retry, pathname }: {
  data?: MyTeams; failed: boolean; retry: () => void; pathname?: string;
}) {
  if (failed) return <div role="alert"><p>Dina lag kunde inte hämtas.</p>
    <button type="button" className="secondary" onClick={() => retry()}>Försök igen</button>
  </div>;
  if (!data) return <p role="status">Laddar dina lag…</p>;
  if (!data.teams.length) return <p>Du och barnen är inte anslutna till något lag ännu. Be din förening om en ansöknings- eller inbjudningslänk.</p>;

  return <nav className="my-teams-panel" aria-label="Dina och barnens lag">
    {data.organizations.map(organization => {
      const teams = data.teams.filter(team => team.organizationId === organization.id);
      if (!teams.length) return null;
      return <section key={organization.id}>
        <h3><Link prefetch={false} href={organization.href}>{organization.name}</Link></h3>
        {teams.map(team => <Link prefetch={false} key={team.id} href={team.href} className="my-teams-panel-link" aria-current={pathname === team.href ? "page" : undefined}>
          <span><strong>{team.name}</strong>{team.roles.length ? <small>{team.roles.join(" · ")}</small> : null}</span>
          <span aria-hidden="true">→</span>
        </Link>)}
      </section>;
    })}
  </nav>;
}
