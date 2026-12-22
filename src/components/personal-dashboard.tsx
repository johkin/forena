"use client";

import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import type { PersonalActivity, PersonalDashboardData } from "@/data/personal-dashboard";
import { personalAgenda } from "@/lib/personal-context";
import { agendaQuery, loadPersonalMonth, personalKeys } from "@/lib/personal-queries";
import { usePersonalAccount, usePersonalContext } from "./personal-query-provider";
import { AppShell } from "./app-shell";
import { PersonalHome } from "./personal-home";
import { ActivityDetailModal } from "./activity-detail-modal";

type DashboardProps = { data: PersonalDashboardData; administrationError?: string };

export function PersonalDashboard(props: DashboardProps) {
  const accountId = usePersonalAccount();
  if (accountId !== undefined && accountId !== props.data.accountId) {
    return <p role="alert">Kontot har ändrats. <button type="button" className="secondary" onClick={() => window.location.reload()}>Ladda om översikten</button></p>;
  }
  return <AccountDashboard key={props.data.accountId} {...props} />;
}

function AccountDashboard({ data, administrationError }: DashboardProps) {
  const { accountId } = data;
  const client = useQueryClient();
  const [selection, setSelected] = useState<PersonalActivity>();
  const initial = useMemo(() => personalAgenda(data), [data]);
  const agenda = useQuery({
    ...agendaQuery(accountId),
    initialData: initial,
    initialDataUpdatedAt: Date.parse(data.referenceTime),
  });
  // Next can supply a newer server snapshot when returning to an already cached route.
  useEffect(() => {
    const key = personalKeys.agenda(accountId);
    const updatedAt = Date.parse(initial.context.referenceTime);
    if ((client.getQueryState(key)?.dataUpdatedAt ?? 0) < updatedAt) {
      client.setQueryData(key, initial, { updatedAt });
    }
  }, [accountId, client, initial]);

  const { context, items } = agenda.data;
  const selected = selection?.placeStatus === "reserved"
    ? items.find(item => item.activity.id === selection.activity.id && item.member.id === selection.member.id) ?? selection
    : selection;
  const navigation = usePersonalContext(accountId, context);
  const { organizations, teams } = navigation.data ?? context;
  const activities = useMemo(() => [...new Map(items.map(item => [item.activity.id, item.activity])).values()], [items]);

  return <AppShell accountEmail={data.accountEmail}>
    <main className="content personal-dashboard">
      {administrationError ? <p role="alert" className="auth-error">{administrationError}</p> : null}
      {agenda.isError ? <div role="alert"><p>Din översikt kunde inte hämtas.</p>
        <button type="button" className="secondary" onClick={() => void agenda.refetch()}>Försök igen</button>
      </div> : <>
        <PersonalHome items={items} activities={activities} referenceTime={context.referenceTime}
          accountId={accountId} calendarScope={context.calendarScope}
          loadCalendarMonth={(month, signal) => loadPersonalMonth(accountId, month, signal)}
          onOpenActivity={setSelected} organizations={organizations} teams={teams} />
        {!organizations.length ? <a href="/setup">Skapa en förening</a> : null}
      </>}
    </main>
    {selected && !agenda.isError ? <ActivityDetailModal key={selected.activity.id} activity={selected.activity} placeStatus={selected.placeStatus} organization={selected.organization} team={selected.team} canManageActivity={false} canManageInvitations={false} canManageAttendance={false} rosterMembers={[]} onEdit={() => {}} onClose={() => setSelected(undefined)} /> : null}
  </AppShell>;
}
