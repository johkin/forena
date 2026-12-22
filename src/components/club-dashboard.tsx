"use client";

import type { TeamSignal } from "@/lib/capability-signals";

import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { ActivityEditorModal } from "@/components/activity-editor-modal";
import { LeaderCalendar } from "@/components/rotation-week";
import { TeamCalendar } from "@/components/team-calendar";
import { PersonalOverview } from "@/components/personal-overview";
import { TeamOverview } from "@/components/team-overview";
import { ActivityDetailModal } from "@/components/activity-detail-modal";
import { AttendanceModal } from "@/components/attendance-modal";
import { TeamMenu } from "@/components/team-menu";
import { AppShell } from "@/components/app-shell";
import type { ActivityDraft } from "@/lib/ai/activity-draft";
import {
  summarizeInvitations, type Activity, type DashboardView, type Invitation,
  type FamilyActivity, type Member, type Organization, type Section, type Team, type TeamPermission, type TeamTask, type Workspace,
} from "@/domain/club";

type Props = {
  initialPage?: "overview" | "calendar";
  organization: Organization; sections: Section[]; team: Team; activity: Activity | null; members: Member[]; rosterMembers: Member[]; upcomingActivities: Activity[];
  initialInvitations: Invitation[]; initialFamilyActivities: FamilyActivity[]; workspaces: Workspace[]; tasks: TeamTask[];
  signals?: TeamSignal[];
  canEvaluate?: boolean;
  teamPermissions: TeamPermission[];
  canAdministerOrganization: boolean;
  accountEmail?: string;
  respondablePersonIds: string[];
  referenceTime: string;
  missingAttendanceActivities: Activity[];
  source: "database" | "demo";
};



export function ClubDashboard({ initialPage = "overview", organization, sections, team, activity, members, rosterMembers, upcomingActivities, initialInvitations, initialFamilyActivities, workspaces, tasks, signals = [], canEvaluate, teamPermissions, canAdministerOrganization, accountEmail, respondablePersonIds, referenceTime, missingAttendanceActivities, source }: Props) {
  const router = useRouter();
  const currentActivity = activity;
  const canViewTeam = teamPermissions.includes("team.view");
  const canManageActivities = teamPermissions.includes("activity.manage");
  const canManageInvitations = teamPermissions.includes("invitation.manage");
  const canManageAttendance = teamPermissions.includes("attendance.manage");
  const canManageRoster = teamPermissions.includes("roster.manage");
  const invitations = initialInvitations;
  const view: DashboardView = canViewTeam ? "leader" : "family";
  const familyActivities = initialFamilyActivities;
  const [notice, setNotice] = useState<string>();
  const [activityEditorMode, setActivityEditorMode] = useState<"create" | "edit" | null>(null);
  const [activityDraft, setActivityDraft] = useState<ActivityDraft>();
  const [activePage, setActivePage] = useState<"overview" | "calendar">(initialPage);
  const [selectedActivity, setSelectedActivity] = useState<Activity>();
  const [attendanceActivity, setAttendanceActivity] = useState<Activity>();
  const [pendingAttendance, setPendingAttendance] = useState(missingAttendanceActivities);
  const [editingActivity, setEditingActivity] = useState<Activity>();
  const [sendingReminder, setSendingReminder] = useState(false);
  const summary = useMemo(() => summarizeInvitations(invitations), [invitations]);
  const memberById = useMemo(() => new Map(members.map((member) => [member.id, member])), [members]);
  const familyInvitation = invitations.find((item) => respondablePersonIds.includes(item.memberId));
  const familyMember = familyInvitation ? memberById.get(familyInvitation.memberId) : undefined;

  const timeZone = organization.timeZone ?? "Europe/Stockholm";
  const month = <TeamCalendar activities={upcomingActivities} timeZone={timeZone} onSelectActivity={setSelectedActivity} />;
  const calendar = source === "database" && canViewTeam && canManageInvitations
    ? <LeaderCalendar key={team.id} teamId={team.id} timeZone={timeZone} referenceTime={referenceTime} month={month} />
    : month;

  async function sendReminder(activity: Activity) {
    setSendingReminder(true);
    const response = await fetch(`/api/activities/${activity.id}/remind`, { method: "POST" });
    const result = await response.json();
    setSendingReminder(false);
    if (!response.ok) {
      setNotice(result.error ?? "Påminnelsen kunde inte köas.");
      return;
    }
    setNotice(result.queuedRecipients > 0
      ? `Påminnelsen köades till ${result.queuedRecipients} mottagare.`
      : "Det finns inga nåbara mottagare för de obesvarade kallelserna.");
  }

  return (
    <>
      <AppShell
        assistantOptions={{ demo: source === "demo", canCreateActivity: canManageActivities, pageTitle: activePage === "calendar" ? "Lagkalender" : "Lagöversikt", onActivityDraft: draft => { setActivityDraft(draft); setEditingActivity(undefined); setActivityEditorMode("create"); } }}
        homeHref={`/o/${organization.slug}/t/${team.slug}`}
        navigation={<TeamMenu canEvaluate={canEvaluate} organizationSlug={organization.slug} teamSlug={team.slug} teamName={team.name} canManageRoster={canManageRoster} leaderView={view === "leader"} canManagePlaces={canViewTeam && canManageInvitations} activeItem={activePage} onSelectView={setActivePage} navigationOnly />}
        accountEmail={accountEmail}
        organization={organization} team={team} workspaces={workspaces}
        logoutDestination={`/o/${organization.slug}/t/${team.slug}`}
        adminHref={canAdministerOrganization ? `/o/${organization.slug}/admin/roles` : undefined}
      >
        <main className="content" id={activePage}>
          <div className="welcome"><div><p className="eyebrow">{sections.length > 1 ? `${sections.find((item) => item.id === team.sectionId)?.name ?? "Sektion"} · ` : ""}{organization.name}</p><h1>{team.name}</h1><p>{activePage === "calendar" ? "Alla aktiviteter för laget." : view === "leader" ? "Det laget behöver från dig just nu." : `Det viktigaste för ${familyMember?.displayName ?? "spelaren"} just nu.`}</p></div>{canManageActivities && <div className="welcome-actions"><button className="primary" onClick={() => { setActivityDraft(undefined); setActivityEditorMode("create"); }} type="button">+ Ny aktivitet</button></div>}</div>
          {notice && <div className="toast" role="status">✓ {notice}</div>}
          {source === "demo" && <div className="demo-notice">Demoläge</div>}

          {activePage === "calendar"
            ? calendar
            : <>
                <div className="overview-layout">
                  <div className="overview-main">
                    <PersonalOverview
                      activities={familyActivities}
                      demo={source === "demo"}
                      referenceTime={referenceTime}
                      onAnswered={() => router.refresh()}
                      timeZone={organization.timeZone ?? "Europe/Stockholm"}
                      onOpenActivity={(item) => setSelectedActivity(item.activity)}
                    />
                    {view === "leader" ? <TeamOverview
                      teamName={team.name}
                      activity={currentActivity}
                      summary={summary}
                      upcomingActivities={upcomingActivities}
                      tasks={tasks}
                      signals={signals}
                      timeZone={organization.timeZone ?? "Europe/Stockholm"}
                      referenceTime={referenceTime}
                      reminderPending={sendingReminder}
                      onOpenActivity={setSelectedActivity}
                      onOpenAttendance={setAttendanceActivity}
                      onSendReminder={(item) => void sendReminder(item)}
                      canManageInvitations={canManageInvitations}
                      canManageAttendance={canManageAttendance}
                      missingAttendanceActivities={canManageAttendance ? pendingAttendance : []}
                    /> : null}
                  </div>

                </div>
              </>}
        </main>
      </AppShell>
      {activityEditorMode && canManageActivities ? <ActivityEditorModal mode={activityEditorMode} organization={organization} team={team} members={rosterMembers} activity={activityEditorMode === "edit" ? (editingActivity ?? currentActivity ?? undefined) : undefined} draft={activityEditorMode === "create" ? activityDraft : undefined} source={source} canManageInvitations={canManageInvitations} onClose={() => { setActivityEditorMode(null); setActivityDraft(undefined); }} onNotice={setNotice} /> : null}
      {selectedActivity ? <ActivityDetailModal activity={selectedActivity} organization={organization} team={familyActivities.find(item => item.activity.id === selectedActivity.id)?.team ?? team} canManageActivity={selectedActivity.teamId === team.id && canManageActivities} canManageInvitations={selectedActivity.teamId === team.id && canManageInvitations} canManagePlaces={selectedActivity.teamId === team.id && canViewTeam && canManageInvitations} canManageAttendance={selectedActivity.teamId === team.id && canManageAttendance} rosterMembers={rosterMembers} onClose={() => { setSelectedActivity(undefined); router.refresh(); }} onEdit={(item) => { setActivityDraft(undefined); setEditingActivity(item); setSelectedActivity(undefined); setActivityEditorMode("edit"); }} /> : null}
      {attendanceActivity && canManageAttendance ? <AttendanceModal activityId={attendanceActivity.id} onClose={() => setAttendanceActivity(undefined)} onSaved={() => setPendingAttendance((current) => current.filter((item) => item.id !== attendanceActivity.id))} /> : null}
    </>
  );
}

