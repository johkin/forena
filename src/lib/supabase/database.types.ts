// Generated with `npm run db:types` once the local stack is running.
// This checked-in shape keeps application code typed before the first generation.
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Table<Row, Insert = Partial<Row>, Update = Partial<Insert>> = {
  Row: Row;
  Insert: Insert;
  Update: Update;
  Relationships: [];
};

type Timestamped = { created_at: string };
type OrganizationScoped = { organization_id: string };

export interface Database {
  public: {
    Tables: {
      organizations: Table<
        Timestamped & { id: string; slug: string; name: string; assistant_name: string; time_zone: string; discipline_id: string | null; created_by: string | null; updated_at: string },
        { id?: string; slug: string; name: string; assistant_name?: string; time_zone?: string; discipline_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
      >;
      profiles: Table<
        Timestamped & { id: string; display_name: string; updated_at: string },
        { id: string; display_name: string; created_at?: string; updated_at?: string }
      >;
      organization_members: Table<
        Timestamped & OrganizationScoped & { user_id: string; role: "owner" | "admin" | "leader" | "member" },
        OrganizationScoped & { user_id: string; role: "owner" | "admin" | "leader" | "member"; created_at?: string }
      >;
      sections: Table<
        Timestamped & OrganizationScoped & { id: string; slug: string; name: string; discipline_id: string | null; updated_at: string },
        OrganizationScoped & { id?: string; slug: string; name: string; discipline_id?: string | null; created_at?: string; updated_at?: string }
      >;
      teams: Table<
        Timestamped & OrganizationScoped & { id: string; section_id: string; slug: string; name: string; season: string; discipline_id: string | null; updated_at: string },
        OrganizationScoped & { id?: string; section_id: string; slug: string; name: string; season?: string; discipline_id?: string | null; created_at?: string; updated_at?: string }
      >;
      section_staff: Table<
        Timestamped & OrganizationScoped & { section_id: string; user_id: string; role: "section_admin" | "editor" },
        OrganizationScoped & { section_id: string; user_id: string; role: "section_admin" | "editor"; created_at?: string }
      >;
      team_permissions: Table<
        Timestamped & { key: string; description: string },
        { key: string; description: string; created_at?: string }
      >;
      team_access_profiles: Table<
        Timestamped & OrganizationScoped & { id: string; key: string; name: string; updated_at: string },
        OrganizationScoped & { id?: string; key: string; name: string; created_at?: string; updated_at?: string }
      >;
      team_access_profile_permissions: Table<
        Timestamped & OrganizationScoped & { access_profile_id: string; permission_key: string },
        OrganizationScoped & { access_profile_id: string; permission_key: string; created_at?: string }
      >;
      team_access_assignments: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; person_id: string; access_profile_id: string; starts_on: string; ends_on: string | null },
        OrganizationScoped & { id?: string; team_id: string; person_id: string; access_profile_id: string; starts_on?: string; ends_on?: string | null; created_at?: string }
      >;
      platform_roles: Table<
        Timestamped & { user_id: string; role: "system_admin" },
        { user_id: string; role: "system_admin"; created_at?: string }
      >;
      platform_admin_invites: Table<
        Timestamped & {
          id: string;
          email: string;
          token_hash: string;
          status: "pending" | "accepted" | "expired" | "failed" | "cancelled";
          source: "bootstrap" | "system_admin";
          invited_by: string | null;
          sent_at: string | null;
          expires_at: string;
          accepted_at: string | null;
          accepted_by: string | null;
        },
        {
          id?: string;
          email: string;
          token_hash: string;
          status?: "pending" | "accepted" | "expired" | "failed" | "cancelled";
          source?: "bootstrap" | "system_admin";
          invited_by?: string | null;
          sent_at?: string | null;
          expires_at?: string;
          accepted_at?: string | null;
          accepted_by?: string | null;
          created_at?: string;
        }
      >;
      discipline_categories: Table<{ key: string; name: string }, { key: string; name: string }>;
      disciplines: Table<
        Timestamped & { id: string; key: string; name: string; category: string | null; updated_at: string },
        { id?: string; key: string; name: string; category?: string | null; created_at?: string; updated_at?: string }
      >;
      assistant_memories: Table<
        Timestamped & {
          id: string;
          organization_id: string | null;
          discipline_id: string | null;
          scope: "system" | "organization" | "section" | "team" | "personal";
          scope_id: string | null;
          kind: "fact" | "preference" | "instruction" | "convention";
          subject: string;
          memory_key: string | null;
          content: string;
          structured_value: Json | null;
          created_by: string | null;
          updated_at: string;
          expires_at: string | null;
        },
        {
          id?: string;
          organization_id?: string | null;
          discipline_id?: string | null;
          scope: "system" | "organization" | "section" | "team" | "personal";
          scope_id?: string | null;
          kind?: "fact" | "preference" | "instruction" | "convention";
          subject?: string;
          memory_key?: string | null;
          content: string;
          structured_value?: Json | null;
          created_by?: string | null;
          created_at?: string;
          updated_at?: string;
          expires_at?: string | null;
        }
      >;
      team_member_invitations: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; email: string; role: "leader" | "guardian"; person_display_name: string | null; token_hash: string; invited_by: string; expires_at: string; accepted_at: string | null; accepted_by: string | null },
        OrganizationScoped & { id?: string; team_id: string; email: string; role: "leader" | "guardian"; person_display_name?: string | null; token_hash: string; invited_by: string; expires_at?: string; accepted_at?: string | null; accepted_by?: string | null; created_at?: string }
      >;
      membership_applications: Table<
        Timestamped & OrganizationScoped & { id: string; section_id: string; team_id: string; player_first_name: string; player_last_name: string; player_birth_date: string; address: string; postal_code: string; city: string; allergies: string; message: string; previous_club: string; photo_consent: boolean | null; review_status: "draft" | "submitted" | "approved" | "rejected"; activation_status: "not_started" | "invitation_sent" | "email_verified" | "activated"; reviewed_by: string | null; reviewed_at: string | null; rejection_reason: string | null; activated_person_id: string | null; submission_source: "legacy" | "public_form" | "verified_member"; email_verified_at: string | null; verified_email: string | null; updated_at: string },
        OrganizationScoped & { id?: string; section_id: string; team_id: string; player_first_name: string; player_last_name: string; player_birth_date: string; address?: string; postal_code?: string; city?: string; allergies?: string; message?: string; previous_club?: string; photo_consent?: boolean | null; review_status?: "draft" | "submitted" | "approved" | "rejected"; activation_status?: "not_started" | "invitation_sent" | "email_verified" | "activated"; reviewed_by?: string | null; reviewed_at?: string | null; rejection_reason?: string | null; activated_person_id?: string | null; submission_source?: "legacy" | "public_form" | "verified_member"; email_verified_at?: string | null; verified_email?: string | null; created_at?: string; updated_at?: string }
      >;
      membership_application_guardians: Table<
        Timestamped & OrganizationScoped & { id: string; application_id: string; position: 1 | 2; first_name: string; last_name: string; email: string; mobile: string },
        OrganizationScoped & { id?: string; application_id: string; position: 1 | 2; first_name: string; last_name: string; email: string; mobile?: string; created_at?: string }
      >;
      membership_application_tokens: Table<
        Timestamped & OrganizationScoped & { id: string; application_id: string; guardian_id: string; token_hash: string; expires_at: string; accepted_at: string | null; accepted_by: string | null },
        OrganizationScoped & { id?: string; application_id: string; guardian_id: string; token_hash: string; expires_at?: string; accepted_at?: string | null; accepted_by?: string | null; created_at?: string }
      >;
      people: Table<
        Timestamped & OrganizationScoped & { id: string; user_id: string | null; display_name: string; updated_at: string },
        OrganizationScoped & { id?: string; user_id?: string | null; display_name: string; created_at?: string; updated_at?: string }
      >;
      person_login_emails: Table<
        Timestamped & OrganizationScoped & { person_id: string; email: string; updated_at: string },
        OrganizationScoped & { person_id: string; email: string; created_at?: string; updated_at?: string }
      >;
      person_guardians: Table<
        Timestamped & OrganizationScoped & { person_id: string; guardian_user_id: string; contact_name: string | null; contact_phone: string | null },
        OrganizationScoped & { person_id: string; guardian_user_id: string; contact_name?: string | null; contact_phone?: string | null; created_at?: string }
      >;
      memberships: Table<
        Timestamped & OrganizationScoped & { id: string; person_id: string; team_id: string | null; role: "participant" | "leader"; leader_title: string | null; is_primary_contact: boolean; starts_on: string; ends_on: string | null },
        OrganizationScoped & { id?: string; person_id: string; team_id?: string | null; role: "participant" | "leader"; leader_title?: string | null; is_primary_contact?: boolean; starts_on?: string; ends_on?: string | null; created_at?: string }
      >;
      team_groups: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; name: string; updated_at: string },
        OrganizationScoped & { id?: string; team_id: string; name: string; created_at?: string; updated_at?: string }
      >;
      team_group_members: Table<
        Timestamped & OrganizationScoped & { group_id: string; person_id: string },
        OrganizationScoped & { group_id: string; person_id: string; created_at?: string }
      >;
      activities: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string | null; activity_type_id: string; series_exception: boolean; series_id: string | null; title: string; discipline_generation: number; description_markdown: string; reminder_send_ats: string[] | null; gathering_at: string | null; starts_at: string; ends_at: string; location: string; status: "draft" | "published" | "cancelled"; cancelled_at: string | null; cancellation_reason: string | null; invitation_send_at: string | null; response_due_at: string | null; reminder_send_at: string | null; invitation_audience_kind: "players" | "leaders" | "group" | "selection" | null; invitation_group_id: string | null; invitation_audience_roles: string[]; invitation_audience_group_ids: string[]; invitation_audience_responsibility_type_ids: string[]; invitation_materialized_at: string | null; invitation_notifications_queued_at: string | null; source_kind: "manual" | "imported"; external_source: string | null; external_id: string | null; created_by: string | null; updated_at: string },
        OrganizationScoped & { id?: string; team_id?: string | null; activity_type_id: string; series_exception?: boolean; series_id?: string | null; title: string; description_markdown?: string; reminder_send_ats?: string[] | null; gathering_at?: string | null; starts_at: string; ends_at: string; location?: string; status?: "draft" | "published" | "cancelled"; cancelled_at?: string | null; cancellation_reason?: string | null; invitation_send_at?: string | null; response_due_at?: string | null; reminder_send_at?: string | null; invitation_audience_kind?: "players" | "leaders" | "group" | "selection" | null; invitation_group_id?: string | null; invitation_audience_roles?: string[]; invitation_audience_group_ids?: string[]; invitation_audience_responsibility_type_ids?: string[]; invitation_materialized_at?: string | null; invitation_notifications_queued_at?: string | null; source_kind?: "manual" | "imported"; external_source?: string | null; external_id?: string | null; created_by?: string | null; created_at?: string; updated_at?: string }
      >;
      activity_types: Table<
        Timestamped & { id: string; organization_id: string | null; discipline_id: string | null; name: string; slug: string; system_category: "session" | "competition" | "work" | "meeting" | "education" | "other"; color: string | null; icon: string | null; active: boolean; updated_at: string },
        { id?: string; organization_id?: string | null; discipline_id?: string | null; name: string; slug: string; system_category: "session" | "competition" | "work" | "meeting" | "education" | "other"; color?: string | null; icon?: string | null; active?: boolean }
      >;
      section_discipline_defaults: Table<
        { id: string; organization_id: string; section_id: string; discipline_id: string; activity_type_id: string; version: string; revision: number; values: Json; updated_at: string }
      >;
      team_discipline_defaults: Table<
        { id: string; organization_id: string; team_id: string; discipline_id: string; activity_type_id: string; version: string; revision: number; values: Json; updated_at: string }
      >;
      activity_series: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; activity_type_id: string; title: string; location: string; recurrence_rule: Json; starts_on: string; ends_on: string | null; status: "draft" | "published" | "ended" | "cancelled"; created_by: string | null; updated_at: string },
        OrganizationScoped & { id?: string; team_id: string; activity_type_id: string; title: string; location?: string; recurrence_rule: Json; starts_on: string; ends_on?: string | null; status?: "draft" | "published" | "ended" | "cancelled"; created_by?: string | null; created_at?: string; updated_at?: string }
      >;
      activity_duty_series: Table<
        OrganizationScoped & { id: string; activity_id: string; duty_type_id: string; name: string; timing_kind: "interval" | "deadline" | "none"; starts_at: string | null; ends_at: string | null; due_at: string | null; interval_minutes: number | null; places: number; instructions: string; opening_instructions: string; closing_instructions: string; revision: number; cancelled_at: string | null; legacy_singleton: boolean; batch_id: string | null; follows_activity: boolean },
        OrganizationScoped & { id?: string; activity_id: string; duty_type_id: string; name: string; timing_kind: "interval" | "deadline" | "none"; starts_at?: string | null; ends_at?: string | null; due_at?: string | null; interval_minutes?: number | null; places: number; instructions?: string; opening_instructions?: string; closing_instructions?: string; revision?: number; cancelled_at?: string | null; legacy_singleton?: boolean; batch_id?: string | null; follows_activity?: boolean }
      >;
      activity_duty_types: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; name: string; active: boolean; revision: number },
        OrganizationScoped & { id?: string; team_id: string; name: string }
      >;
      invitations: Table<
        Timestamped & OrganizationScoped & { id: string; activity_id: string; person_id: string; activity_role: "participant" | "leader" | "guardian" | "volunteer"; duty_type_id: string | null; duty_completed_at: string | null; registered_by: string | null; response: "pending" | "accepted" | "declined"; responded_at: string | null; response_comment: string | null },
        OrganizationScoped & { id?: string; activity_id: string; person_id: string; activity_role?: "participant" | "leader" | "guardian" | "volunteer"; duty_type_id?: string | null; duty_completed_at?: string | null; registered_by?: string | null; response?: "pending" | "accepted" | "declined"; responded_at?: string | null; response_comment?: string | null; created_at?: string }
      >;
      activity_reminder_schedules: Table<
        Timestamped & OrganizationScoped & { id: string; activity_id: string; send_at: string; materialized_at: string | null; created_by: string | null },
        OrganizationScoped & { id?: string; activity_id: string; send_at: string; materialized_at?: string | null; created_by?: string | null; created_at?: string }
      >;
      activity_attendance_reports: Table<
        Timestamped & OrganizationScoped & { id: string; activity_id: string; partial: boolean; needs_review: boolean; reported_by: string; reported_at: string; updated_at: string },
        OrganizationScoped & { id?: string; activity_id: string; partial?: boolean; needs_review?: boolean; reported_by: string; reported_at?: string; updated_at?: string; created_at?: string }
      >;
      activity_attendance_exceptions: Table<OrganizationScoped & { report_id: string; person_id: string; attendance: "absent" | "unknown" }>;
      activity_attendance_records: Table<
        Timestamped & OrganizationScoped & { report_id: string; person_id: string },
        OrganizationScoped & { report_id: string; person_id: string; created_at?: string }
      >;
      activity_events: Table<
        Timestamped & OrganizationScoped & {
          id: string;
          activity_id: string;
          invitation_id: string | null;
          event_type: "invitation_scheduled" | "invitation_queued" | "invitation_sent" | "invitation_delivery_failed" | "reminder_scheduled" | "reminder_sent" | "invitation_response_changed" | "activity_updated" | "activity_cancelled";
          channel: "push" | "email" | "telegram" | "sms" | "in_app" | null;
          recipient_count: number | null;
          metadata: Json;
          created_by: string | null;
        },
        OrganizationScoped & {
          id?: string;
          activity_id: string;
          invitation_id?: string | null;
          event_type: "invitation_scheduled" | "invitation_queued" | "invitation_sent" | "invitation_delivery_failed" | "reminder_scheduled" | "reminder_sent" | "invitation_response_changed" | "activity_updated" | "activity_cancelled";
          channel?: "push" | "email" | "telegram" | "sms" | "in_app" | null;
          recipient_count?: number | null;
          metadata?: Json;
          created_by?: string | null;
          created_at?: string;
        }
      >;
      capability_signals: Table<
        OrganizationScoped & { id: string; team_id: string; activity_id: string; discipline_key: string; discipline_version: string;
          capability_id: string; type: string; status: "active" | "resolved" | "dismissed"; severity: "info" | "warning";
          title: string; message: string; facts: Json; actions: Json; episode: number; revision: number;
          detected_at: string; evaluated_at: string; resolved_at: string | null; dismissed_at: string | null; dismissed_by: string | null }
      >;
      signal_actions: Table<
        Timestamped & OrganizationScoped & { id: string; signal_id: string; episode: number; action_id: string;
          actor_user_id: string | null; result: Json; source_key: string | null }
      >;
      team_tasks: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; title: string; description: string; due_at: string; status: "open" | "completed"; created_by: string | null; completed_by: string | null; completed_at: string | null; updated_at: string },
        OrganizationScoped & { id?: string; team_id: string; title: string; description?: string; due_at: string; status?: "open" | "completed"; created_by?: string | null; completed_by?: string | null; completed_at?: string | null; created_at?: string; updated_at?: string }
      >;
      contextual_documents: Table<
        Timestamped & OrganizationScoped & { id: string; title: string; summary: string; content_markdown: string; audience: string[]; created_by: string | null; updated_at: string },
        OrganizationScoped & { id?: string; title: string; summary: string; content_markdown?: string; audience?: string[]; created_by?: string | null; created_at?: string; updated_at?: string }
      >;
      contextual_document_secrets: Table<
        OrganizationScoped & { document_id: string; values: Json; updated_at: string },
        OrganizationScoped & { document_id: string; values?: Json; updated_at?: string }
      >;
      activity_type_documents: Table<
        Timestamped & OrganizationScoped & { activity_type_id: string; document_id: string; visible_from_offset: string; visible_until_offset: string },
        OrganizationScoped & { activity_type_id: string; document_id: string; visible_from_offset?: string; visible_until_offset?: string; created_at?: string }
      >;
      responsibility_types: Table<
        Timestamped & OrganizationScoped & { id: string; name: string; slug: string; updated_at: string },
        OrganizationScoped & { id?: string; name: string; slug: string; created_at?: string; updated_at?: string }
      >;
      team_responsibilities: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; person_id: string; responsibility_type_id: string; starts_on: string; ends_on: string | null },
        OrganizationScoped & { id?: string; team_id: string; person_id: string; responsibility_type_id: string; starts_on?: string; ends_on?: string | null; created_at?: string }
      >;
      ai_generation_runs: Table<
        Timestamped & OrganizationScoped & { id: string; team_id: string; requested_by: string | null; feature: "team_briefing"; model: string; status: "success" | "fallback"; input_tokens: number | null; output_tokens: number | null; latency_ms: number; signal_count: number; error_code: string | null },
        OrganizationScoped & { id?: string; team_id: string; requested_by?: string | null; feature: "team_briefing"; model: string; status: "success" | "fallback"; input_tokens?: number; output_tokens?: number; latency_ms: number; signal_count: number; error_code?: string | null; created_at?: string }
      >;
      ai_team_briefing_cache: Table<
        OrganizationScoped & { team_id: string; signal_hash: string; briefing: Json; model: string; input_tokens: number | null; output_tokens: number | null; generated_at: string; expires_at: string },
        OrganizationScoped & { team_id: string; signal_hash: string; briefing: Json; model: string; input_tokens?: number | null; output_tokens?: number | null; generated_at?: string; expires_at: string }
      >;
      push_subscriptions: Table<
        Timestamped & { id: string; user_id: string; endpoint: string; p256dh: string; auth: string; user_agent: string | null; last_used_at: string | null; disabled_at: string | null },
        { id?: string; user_id: string; endpoint: string; p256dh: string; auth: string; user_agent?: string | null; created_at?: string; last_used_at?: string | null; disabled_at?: string | null }
      >;
      notification_outbox: Table<
        Timestamped & OrganizationScoped & { id: string; user_id: string; type: string; payload: Json; message: Json; scheduled_at: string; sent_at: string | null; status: "pending" | "processing" | "sent" | "failed" | "cancelled"; attempts: number; last_error: string | null },
        OrganizationScoped & { id?: string; user_id: string; type: string; payload?: Json; message?: Json; scheduled_at?: string; sent_at?: string | null; status?: "pending" | "processing" | "sent" | "failed" | "cancelled"; attempts?: number; last_error?: string | null; created_at?: string }
      >;
      notification_deliveries: Table<
        Timestamped & OrganizationScoped & { id: string; outbox_id: string; user_id: string; channel: "email" | "push" | "telegram"; status: "pending" | "sent" | "failed" | "skipped"; provider: string | null; provider_message_id: string | null; attempts: number; last_error: string | null; attempted_at: string | null; sent_at: string | null },
        OrganizationScoped & { id?: string; outbox_id: string; user_id: string; channel: "email" | "push" | "telegram"; status?: "pending" | "sent" | "failed" | "skipped"; provider?: string | null; provider_message_id?: string | null; attempts?: number; last_error?: string | null; attempted_at?: string | null; sent_at?: string | null; created_at?: string }
      >;
      audit_log: Table<
        Timestamped & OrganizationScoped & { id: number; actor_user_id: string | null; action: string; entity_type: string; entity_id: string; details: Json },
        OrganizationScoped & { actor_user_id?: string | null; action: string; entity_type: string; entity_id: string; details?: Json; created_at?: string }
      >;
    };
    Views: Record<never, never>;
    Functions: {
      can_evaluate_players: { Args: { target_team_id: string }; Returns: boolean };
      player_evaluation: { Args: { target_team_id: string; command?: Json; training_id?: string }; Returns: Json };
      edit_team_activity: { Args: { target_team_id: string; target_activity_id: string; changes: Json }; Returns: Json };
      create_team_activities: { Args: { target_team_id: string; activity_type: string; fields: Json; occurrences: Json; recurrence?: Json }; Returns: Json };
      notification_invitation_deadline: { Args: { target_outbox_id: string }; Returns: string | null };
      my_activity_places: { Args: Record<never, never>; Returns: Json };
      read_activity_places: { Args: { target_team_id: string }; Returns: Json };
      command_activity_places: { Args: { target_team_id: string; command: Json }; Returns: Json };
      activity_place_history: { Args: { target_team_id: string; target_group_id: string; target_type_id: string }; Returns: Json };
      read_rotation: { Args: { target_team_id: string }; Returns: Json };
      command_rotation: { Args: { target_team_id: string; command: Json }; Returns: undefined };
      read_activity_attendance: { Args: { target_team_id: string; target_activity_id: string; page_offset?: number }; Returns: Json };
      replace_activity_attendance: { Args: { target_team_id: string; target_activity_id: string; person_ids: string[]; expected_reported_at?: string; check_version?: boolean; expected_roster_version?: string }; Returns: Json };
      save_activity_attendance_marks: { Args: { target_team_id: string; target_activity_id: string; request_id: string; changes: Json }; Returns: Json };
      apply_activity_review: { Args: { namespace: string; review_id: string }; Returns: Json };
      apply_activity_place_review: { Args: { namespace: string; review_id: string }; Returns: Json };
      activity_review_receipt: { Args: { namespace: string; review_id: string }; Returns: Json };
      activity_review_effects: { Args: { target_team_id: string; activity_ids: string[] }; Returns: Json };
      claim_telegram_assistant: {
        Args: { sender: string; event_at: string; message_id: string }
        Returns: Json
      }
      telegram_assistant_identity: {
        Args: { sender: string; event_at: string }
        Returns: string | null
      }

      telegram_group_settings: { Args: { operation?: string; target_team_id?: string; chat_kind?: string; pairing_hash?: string }; Returns: Json };
      bind_telegram_group: { Args: { pairing_hash: string; sender: string; target_chat: string; event_at: string }; Returns: boolean };
      telegram_group_link: { Args: { target_chat: string; sender: string; message_id: string }; Returns: string | null };
      remove_telegram_chat: { Args: { target_chat: string; event_at: string }; Returns: undefined };
      telegram_reply_message: { Args: { reply_id: string; sender: string }; Returns: Json };
      telegram_delivery_failure: { Args: { target_chat: string; retry_seconds?: number; blocked?: boolean }; Returns: undefined };
      telegram_invitation_messages: { Args: { target_outbox_id: string }; Returns: Json };
      record_telegram_invitation: { Args: { target_message_id: string; provider_id: string }; Returns: undefined };
      respond_telegram: { Args: { message_id: string; sender: string; event_at: string; reply_id: string; answer: string }; Returns: string | null };
      telegram_settings: { Args: { operation?: string; pairing_hash?: string }; Returns: Json };
      receive_telegram: { Args: { message_id: string; sender: string; event_at: string; operation: string; pairing_hash?: string }; Returns: boolean };
      telegram_recipient: { Args: { target_user_id: string }; Returns: string | null };
      create_club_workspace: { Args: { input: Json; managed?: boolean }; Returns: Json };
      system_club_admins: { Args: { target: string; operation?: string; payload?: Json }; Returns: Json };
      club_admin_invite_context: { Args: { invitation_token_hash: string }; Returns: Json };
      accept_club_admin_invite: { Args: { invitation_token_hash: string }; Returns: Json };
      system_clubs: { Args: { search_query?: string; page_number?: number }; Returns: Json };
      club_setup_status: { Args: { requested_slug: string }; Returns: Json };
      club_structure: { Args: { target: string }; Returns: Json };
      club_slug_available: { Args: { requested_slug: string; target?: string | null }; Returns: boolean };
      save_club_metadata: { Args: { target: string; input: Json }; Returns: undefined };
      can_administer_section_teams: { Args: { target_section_id: string }; Returns: boolean };
      section_team_structure: { Args: { target: string; section_id: string }; Returns: Json };
      save_section_team: { Args: { target: string; section_id: string; team_id: string | null; input: Json }; Returns: string };
      delete_section_team: { Args: { target: string; section_id: string; team_id: string }; Returns: undefined };
      save_club_section: { Args: { target: string; section_id: string | null; input: Json }; Returns: string };
      delete_club_section: { Args: { target: string; section_id: string }; Returns: undefined };
      system_discipline_usage: { Args: Record<string, never>; Returns: { id: string; in_use: boolean }[] };
      read_team_signals: { Args: { target_team_id: string }; Returns: Json };
      read_rotation_calendar: { Args: { target_team_id: string; first_day?: string }; Returns: Json };
      consume_signal_domain_events: { Args: { batch_size?: number }; Returns: number };
      dismiss_capability_signal: { Args: { target_signal_id: string; expected_revision: number }; Returns: undefined };
      capability_signal_action_context: { Args: { target_signal_id: string }; Returns: Json };
      remind_capability_signal: { Args: { target_signal_id: string; expected_signal_revision: number; expected_input_revision: number }; Returns: number };

      discipline_fields: {
        Args: { target_team_id:string; target_scope:string; target_activity_id?:string|null; target_person_id?:string|null; new_values?:Json; expected_revision?:number; expected_discipline_key?:string };
        Returns:Json;
      };
      claim_capability_contexts: { Args:{batch_size?:number};Returns:Json };
      claim_discipline_activity_events: { Args:{batch_size?:number};Returns:Json };
      apply_discipline_activity_event: { Args:{event_id:number;lease_token:string;operations:Json};Returns:boolean };
      fail_discipline_activity_event: { Args:{event_id:number;lease_token:string};Returns:boolean };
      football_fields: {
        Args: { target_team_id: string; target_scope: string; target_activity_id?: string | null; target_person_id?: string | null; new_values?: Json; expected_revision?: number; selected_source?: string };
        Returns: Json;
      };
      delete_activity_series_from: { Args: { target_activity_id:string; preview_only?:boolean; expected_token?:string }; Returns:Json };
      edit_activity_series_from: { Args: { target_activity_id:string; changes:Json; preview_only?:boolean; expected_token?:string }; Returns:Json };
      activity_history_teams: { Args: { target_organization_id: string }; Returns: Json };
      read_activity_history: { Args: { target_team_id: string; from_date: string; through_date: string; category: string; guests_only?: boolean }; Returns: Json };
      team_contact_directory: { Args: { target_team_id: string }; Returns: Json };
      activity_duty_fairness: { Args: { target_activity_id: string; from_date: string }; Returns: Json };
      my_activity_duty_links: { Args: { target_organization_id: string }; Returns: { activity_id: string; team_id: string; person_id: string }[] };
      get_activity_duty_schedule: { Args: { target_activity_id: string }; Returns: Json };
      command_activity_duty_series: { Args: { target_activity_id: string; command: Json }; Returns: Json };
      list_activity_duty_targets: { Args: { target_team_id: string; from_time: string | null; through_time: string | null }; Returns: Json };
      preview_activity_duty_batch: { Args: { target_team_id: string; command: Json }; Returns: Json };
      confirm_activity_duty_batch: { Args: { target_team_id: string; command: Json; expected_fingerprint: string }; Returns: Json };
      cancel_activity_duties: { Args: { target_activity_id: string; duties: Json }; Returns: Json };
      command_activity_duty: { Args: { target_activity_id: string; command: Json }; Returns: Json };
      activity_duty_history: { Args: { target_team_id: string; target_person_id: string }; Returns: { activity_title: string; starts_at: string; duty_name: string | null; completed_at: string | null; response: string }[] };
      add_activity_participants: { Args: { target_activity_id: string; participants: Json; register_accepted?: boolean }; Returns: number };
      set_activity_discipline: { Args: { target_scope: string; target_organization_id: string; target_scope_id: string; target_discipline_id: string | null }; Returns: undefined };

      can_manage_discipline_defaults: { Args: { target_scope: string; target_organization_id: string | null; target_scope_id: string | null }; Returns: boolean };
      save_discipline_defaults: { Args: { target_type_id: string; target_scope: string; target_organization_id: string | null; target_scope_id: string | null; expected_revision: number; expected_discipline_id: string; expected_version: string; patch: Json }; Returns: string };

      is_organization_member: { Args: { target_organization_id: string; target_user_id?: string }; Returns: boolean };
      has_organization_role: { Args: { target_organization_id: string; allowed_roles: string[]; target_user_id?: string }; Returns: boolean };
      has_platform_role: { Args: { allowed_roles: string[]; target_user_id?: string }; Returns: boolean };
      claim_platform_admin_invite: { Args: { invitation_token_hash: string }; Returns: boolean };
      upsert_assistant_memory: { Args: { target_organization_id: string; target_discipline_id: string | null; target_scope: string; target_scope_id: string; target_kind: string; target_subject: string; target_memory_key: string; target_content: string }; Returns: string };
      list_platform_admins: { Args: Record<never, never>; Returns: { user_id: string; email: string | null; created_at: string }[] };
      has_section_role: { Args: { target_section_id: string; allowed_roles: string[]; target_user_id?: string }; Returns: boolean };
      has_team_permission: { Args: { target_team_id: string; target_permission: string }; Returns: boolean };
      has_calendar_subscription: { Args: Record<never, never>; Returns: boolean };
      create_calendar_subscription: { Args: { token_hash: string }; Returns: boolean };
      set_calendar_subscription: { Args: { token_hash: string | null }; Returns: undefined };
      read_calendar_subscription: { Args: { token_hash: string }; Returns: Json };
      read_personal_calendar: { Args: Record<never, never>; Returns: Json };
      calendar_activity_audiences: { Args: { target_activity_ids: string[] }; Returns: { activity_id: string; leaders_only: boolean }[] };
      activity_deletion_options: { Args: { target_activity_id: string }; Returns: boolean };
      set_activity_disposition: { Args: { target_activity_id: string; target_action: string; target_cancellation_reason?: string | null }; Returns: "deleted" | "cancelled" };
      delete_or_cancel_activity: { Args: { target_activity_id: string; target_cancellation_reason?: string | null }; Returns: "deleted" | "cancelled" };
      can_manage_team: { Args: { target_team_id: string; target_user_id?: string }; Returns: boolean };
      assign_existing_guardian_team_access: { Args: { target_organization_id: string; target_team_id: string; target_user_id: string; target_responsibility_slug: string; target_access_profile_key: string }; Returns: undefined };
      get_team_briefing_context: { Args: { target_team_id: string }; Returns: Json };
      accept_team_member_invitation: { Args: { invitation_token_hash: string }; Returns: { organization_slug: string; team_slug: string; invitation_role: string }[] };
      get_join_options: { Args: { requested_organization_slug: string }; Returns: { organization_id: string; organization_name: string; organization_slug: string; section_id: string; section_name: string; section_slug: string; team_id: string; team_name: string; team_slug: string }[] };
      membership_application_verification_context: { Args: { verification_token_hash: string }; Returns: { application_id: string; organization_slug: string }[] };
      start_membership_application: { Args: { payload: Json; verification_token_hash: string; submitting_user_id?: string | null }; Returns: { application_id: string; email_verified: boolean }[] };
      prepare_membership_application_verification: { Args: { requested_application_id: string; requested_email: string; verification_token_hash: string }; Returns: boolean };
      verify_membership_application_email: { Args: { verification_token_hash: string }; Returns: string };
      submit_membership_application: { Args: { payload: Json }; Returns: string };
      accept_membership_application_invitation: { Args: { invitation_token_hash: string }; Returns: { organization_slug: string; team_slug: string }[] };
      claim_person_account: { Args: Record<never, never>; Returns: number };
      queue_activity_reminder: { Args: { target_activity_id: string }; Returns: number };
      queue_activity_invitation: { Args: { target_activity_id: string; target_person_ids: string[] }; Returns: number };
      materialize_due_activity_invitations: { Args: { batch_size?: number }; Returns: number };
      queue_due_activity_invitations: { Args: { batch_size?: number }; Returns: number };
      schedule_task: { Args: { task_key: string; task_kind: string; scheduled_for: string; recurrence_seconds?: number }; Returns: string };
      load_capability_contexts: { Args: { after_activity_id?: string | null; after_capability_id?: string; batch_size?: number }; Returns: Json };
      run_due_scheduled_tasks: { Args: { profiles: Json; batch_size?: number }; Returns: Json };
      claim_notification_outbox: { Args: { batch_size?: number }; Returns: Database["public"]["Tables"]["notification_outbox"]["Row"][] };
      get_activity_delivery_status: { Args: { target_activity_id: string }; Returns: Json };
    };
    Enums: Record<never, never>;
    CompositeTypes: Record<never, never>;
  };
}

