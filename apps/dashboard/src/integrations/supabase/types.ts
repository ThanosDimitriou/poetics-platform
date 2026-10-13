// Additive synchronization with unapplied migrations 20261013041627 and
// 20261013044622: event/booking timezone columns, assignment revision and
// dashboard scheduling RPC signatures.
// Full CLI regeneration requires a running local Supabase database (unavailable
// during this repair); regenerate all types after applying migrations locally.
export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "14.1"
  }
  public: {
    Tables: {
      access_requests: {
        Row: {
          created_at: string
          email: string
          full_name: string
          id: string
          message: string | null
          requested_org_name: string | null
          review_notes: string | null
          reviewed_at: string | null
          reviewed_by: string | null
          status: string
        }
        Insert: {
          created_at?: string
          email: string
          full_name: string
          id?: string
          message?: string | null
          requested_org_name?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Update: {
          created_at?: string
          email?: string
          full_name?: string
          id?: string
          message?: string | null
          requested_org_name?: string | null
          review_notes?: string | null
          reviewed_at?: string | null
          reviewed_by?: string | null
          status?: string
        }
        Relationships: []
      }
      app_settings: {
        Row: {
          created_at: string
          id: string
          key: string
          organization_id: string | null
          updated_at: string
          value: string
        }
        Insert: {
          created_at?: string
          id?: string
          key: string
          organization_id?: string | null
          updated_at?: string
          value: string
        }
        Update: {
          created_at?: string
          id?: string
          key?: string
          organization_id?: string | null
          updated_at?: string
          value?: string
        }
        Relationships: [
          {
            foreignKeyName: "app_settings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      booking_tokens: {
        Row: {
          created_at: string
          event_id: string
          id: string
          is_active: boolean
          organization_id: string | null
          token: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          is_active?: boolean
          organization_id?: string | null
          token: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          is_active?: boolean
          organization_id?: string | null
          token?: string
        }
        Relationships: [
          {
            foreignKeyName: "booking_tokens_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "booking_tokens_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      customer_bookings: {
        Row: {
          booking_code: string
          checked_in_at: string | null
          client_local_date: string | null
          client_local_time: string | null
          created_at: string
          event_id: string
          experience_id: string
          guest_email: string
          guest_name: string
          id: string
          organization_id: string | null
          pod_id: string | null
          reservation_id: string | null
          slot_starts_at: string | null
          status: string
          timeslot: string
        }
        Insert: {
          booking_code: string
          checked_in_at?: string | null
          client_local_date?: string | null
          client_local_time?: string | null
          created_at?: string
          event_id: string
          experience_id: string
          guest_email: string
          guest_name: string
          id?: string
          organization_id?: string | null
          pod_id?: string | null
          reservation_id?: string | null
          slot_starts_at?: string | null
          status?: string
          timeslot: string
        }
        Update: {
          booking_code?: string
          checked_in_at?: string | null
          client_local_date?: string | null
          client_local_time?: string | null
          created_at?: string
          event_id?: string
          experience_id?: string
          guest_email?: string
          guest_name?: string
          id?: string
          organization_id?: string | null
          pod_id?: string | null
          reservation_id?: string | null
          slot_starts_at?: string | null
          status?: string
          timeslot?: string
        }
        Relationships: [
          {
            foreignKeyName: "customer_bookings_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_bookings_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_bookings_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_bookings_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "customer_bookings_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "timeslot_reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      email_send_log: {
        Row: {
          created_at: string
          error_message: string | null
          id: string
          message_id: string | null
          metadata: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Insert: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email: string
          status: string
          template_name: string
        }
        Update: {
          created_at?: string
          error_message?: string | null
          id?: string
          message_id?: string | null
          metadata?: Json | null
          recipient_email?: string
          status?: string
          template_name?: string
        }
        Relationships: []
      }
      email_send_state: {
        Row: {
          auth_email_ttl_minutes: number
          batch_size: number
          id: number
          retry_after_until: string | null
          send_delay_ms: number
          transactional_email_ttl_minutes: number
          updated_at: string
        }
        Insert: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Update: {
          auth_email_ttl_minutes?: number
          batch_size?: number
          id?: number
          retry_after_until?: string | null
          send_delay_ms?: number
          transactional_email_ttl_minutes?: number
          updated_at?: string
        }
        Relationships: []
      }
      email_unsubscribe_tokens: {
        Row: {
          created_at: string
          email: string
          id: string
          token: string
          used_at: string | null
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          token: string
          used_at?: string | null
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          token?: string
          used_at?: string | null
        }
        Relationships: []
      }
      event_experiences: {
        Row: {
          created_at: string
          event_id: string
          experience_id: string
          id: string
          organization_id: string | null
        }
        Insert: {
          created_at?: string
          event_id: string
          experience_id: string
          id?: string
          organization_id?: string | null
        }
        Update: {
          created_at?: string
          event_id?: string
          experience_id?: string
          id?: string
          organization_id?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "event_experiences_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_experiences_experience_id_fkey"
            columns: ["experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_experiences_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      event_pods: {
        Row: {
          created_at: string
          event_id: string
          id: string
          organization_id: string | null
          pod_id: string
        }
        Insert: {
          created_at?: string
          event_id: string
          id?: string
          organization_id?: string | null
          pod_id: string
        }
        Update: {
          created_at?: string
          event_id?: string
          id?: string
          organization_id?: string | null
          pod_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "event_pods_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_pods_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "event_pods_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
        ]
      }
      experiences: {
        Row: {
          created_at: string
          duration_minutes: number
          duration_seconds: number
          id: string
          interactive: boolean
          name: string
          organization_id: string | null
          sort_order: number
          status: string
          video_file_name: string | null
        }
        Insert: {
          created_at?: string
          duration_minutes?: number
          duration_seconds?: number
          id?: string
          interactive?: boolean
          name: string
          organization_id?: string | null
          sort_order?: number
          status?: string
          video_file_name?: string | null
        }
        Update: {
          created_at?: string
          duration_minutes?: number
          duration_seconds?: number
          id?: string
          interactive?: boolean
          name?: string
          organization_id?: string | null
          sort_order?: number
          status?: string
          video_file_name?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "experiences_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organization_members: {
        Row: {
          created_at: string
          display_name: string | null
          id: string
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          updated_at: string
          user_id: string
        }
        Insert: {
          created_at?: string
          display_name?: string | null
          id?: string
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          display_name?: string | null
          id?: string
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "organization_members_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      organizations: {
        Row: {
          created_at: string
          id: string
          name: string
          slug: string
          updated_at: string
        }
        Insert: {
          created_at?: string
          id?: string
          name: string
          slug: string
          updated_at?: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          slug?: string
          updated_at?: string
        }
        Relationships: []
      }
      pending_invitations: {
        Row: {
          claimed_at: string | null
          created_at: string
          created_via: string
          display_name: string | null
          email: string
          expires_at: string | null
          id: string
          invited_by: string | null
          organization_id: string
          role: Database["public"]["Enums"]["app_role"]
          token: string | null
        }
        Insert: {
          claimed_at?: string | null
          created_at?: string
          created_via?: string
          display_name?: string | null
          email: string
          expires_at?: string | null
          id?: string
          invited_by?: string | null
          organization_id: string
          role?: Database["public"]["Enums"]["app_role"]
          token?: string | null
        }
        Update: {
          claimed_at?: string | null
          created_at?: string
          created_via?: string
          display_name?: string | null
          email?: string
          expires_at?: string | null
          id?: string
          invited_by?: string | null
          organization_id?: string
          role?: Database["public"]["Enums"]["app_role"]
          token?: string | null
        }
        Relationships: [
          {
            foreignKeyName: "pending_invitations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      platform_admins: {
        Row: {
          created_at: string
          role: string
          user_id: string
        }
        Insert: {
          created_at?: string
          role?: string
          user_id: string
        }
        Update: {
          created_at?: string
          role?: string
          user_id?: string
        }
        Relationships: []
      }
      pod_device_commands: {
        Row: {
          acked_at: string | null
          command: string
          created_at: string
          device_id: string
          error: string | null
          expires_at: string | null
          id: string
          organization_id: string
          payload: Json
          requested_at: string
          requested_by: string | null
          status: string
          updated_at: string
        }
        Insert: {
          acked_at?: string | null
          command: string
          created_at?: string
          device_id: string
          error?: string | null
          expires_at?: string | null
          id?: string
          organization_id: string
          payload?: Json
          requested_at?: string
          requested_by?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          acked_at?: string | null
          command?: string
          created_at?: string
          device_id?: string
          error?: string | null
          expires_at?: string | null
          id?: string
          organization_id?: string
          payload?: Json
          requested_at?: string
          requested_by?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pod_device_commands_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: false
            referencedRelation: "pod_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      pod_device_telemetry: {
        Row: {
          battery_percent: number | null
          current_experience_id: string | null
          device_id: string
          heartbeat_at: string
          is_charging: boolean
          organization_id: string
          playback_duration_seconds: number
          playback_position_seconds: number
          playback_state: string
          subtitle_tracks: string[]
          temperature_celsius: number | null
          updated_at: string
        }
        Insert: {
          battery_percent?: number | null
          current_experience_id?: string | null
          device_id: string
          heartbeat_at?: string
          is_charging?: boolean
          organization_id: string
          playback_duration_seconds?: number
          playback_position_seconds?: number
          playback_state?: string
          subtitle_tracks?: string[]
          temperature_celsius?: number | null
          updated_at?: string
        }
        Update: {
          battery_percent?: number | null
          current_experience_id?: string | null
          device_id?: string
          heartbeat_at?: string
          is_charging?: boolean
          organization_id?: string
          playback_duration_seconds?: number
          playback_position_seconds?: number
          playback_state?: string
          subtitle_tracks?: string[]
          temperature_celsius?: number | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pod_device_telemetry_current_experience_id_fkey"
            columns: ["current_experience_id"]
            isOneToOne: false
            referencedRelation: "experiences"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "pod_device_telemetry_device_id_fkey"
            columns: ["device_id"]
            isOneToOne: true
            referencedRelation: "pod_devices"
            referencedColumns: ["id"]
          },
        ]
      }
      pod_devices: {
        Row: {
          auth_user_id: string | null
          created_at: string
          device_token_hash: string | null
          firmware_version: string | null
          id: string
          last_seen_at: string | null
          model: string
          organization_id: string
          pair_code: string | null
          pair_code_expires_at: string | null
          pairing_pod_id: string | null
          retired_at: string | null
          replaced_by_device_id: string | null
          paired_at: string | null
          pod_id: string | null
          serial: string | null
          status: string
          updated_at: string
        }
        Insert: {
          auth_user_id?: string | null
          created_at?: string
          device_token_hash?: string | null
          firmware_version?: string | null
          id?: string
          last_seen_at?: string | null
          model?: string
          organization_id: string
          pair_code?: string | null
          pair_code_expires_at?: string | null
          pairing_pod_id?: string | null
          retired_at?: string | null
          replaced_by_device_id?: string | null
          paired_at?: string | null
          pod_id?: string | null
          serial?: string | null
          status?: string
          updated_at?: string
        }
        Update: {
          auth_user_id?: string | null
          created_at?: string
          device_token_hash?: string | null
          firmware_version?: string | null
          id?: string
          last_seen_at?: string | null
          model?: string
          organization_id?: string
          pair_code?: string | null
          pair_code_expires_at?: string | null
          pairing_pod_id?: string | null
          retired_at?: string | null
          replaced_by_device_id?: string | null
          paired_at?: string | null
          pod_id?: string | null
          serial?: string | null
          status?: string
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "pod_devices_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
        ]
      }
      pods: {
        Row: {
          created_at: string
          duration_minutes: number | null
          eta_end_at: string | null
          headset_serial: string | null
          health_status: string | null
          id: string
          in_service_since: string | null
          kiosk_mode: boolean
          last_experience_change_at: string | null
          last_experience_change_by: string | null
          launch_requested_at: string | null
          launch_state: string
          launched_at: string | null
          launched_by: string | null
          name: string
          notes: string | null
          organization_id: string | null
          pod_code: string | null
          selected_experience: string | null
          sort_order: number
          staged_experience_id: string | null
          status: string
          subtitle_enabled: boolean
          subtitle_language: string | null
          updated_at: string
          updated_by: string | null
          x_position: number | null
          y_position: number | null
        }
        Insert: {
          created_at?: string
          duration_minutes?: number | null
          eta_end_at?: string | null
          headset_serial?: string | null
          health_status?: string | null
          id?: string
          in_service_since?: string | null
          kiosk_mode?: boolean
          last_experience_change_at?: string | null
          last_experience_change_by?: string | null
          launch_requested_at?: string | null
          launch_state?: string
          launched_at?: string | null
          launched_by?: string | null
          name: string
          notes?: string | null
          organization_id?: string | null
          pod_code?: string | null
          selected_experience?: string | null
          sort_order?: number
          staged_experience_id?: string | null
          status?: string
          subtitle_enabled?: boolean
          subtitle_language?: string | null
          updated_at?: string
          updated_by?: string | null
          x_position?: number | null
          y_position?: number | null
        }
        Update: {
          created_at?: string
          duration_minutes?: number | null
          eta_end_at?: string | null
          headset_serial?: string | null
          health_status?: string | null
          id?: string
          in_service_since?: string | null
          kiosk_mode?: boolean
          last_experience_change_at?: string | null
          last_experience_change_by?: string | null
          launch_requested_at?: string | null
          launch_state?: string
          launched_at?: string | null
          launched_by?: string | null
          name?: string
          notes?: string | null
          organization_id?: string | null
          pod_code?: string | null
          selected_experience?: string | null
          sort_order?: number
          staged_experience_id?: string | null
          status?: string
          subtitle_enabled?: boolean
          subtitle_language?: string | null
          updated_at?: string
          updated_by?: string | null
          x_position?: number | null
          y_position?: number | null
        }
        Relationships: [
          {
            foreignKeyName: "pods_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          avatar_url: string | null
          created_at: string
          display_name: string | null
          email: string | null
          id: string
          updated_at: string
        }
        Insert: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id: string
          updated_at?: string
        }
        Update: {
          avatar_url?: string | null
          created_at?: string
          display_name?: string | null
          email?: string | null
          id?: string
          updated_at?: string
        }
        Relationships: []
      }
      setup_requests: {
        Row: {
          acknowledged_at: string | null
          acknowledged_by: string | null
          completed_at: string | null
          completed_by: string | null
          created_at: string
          experience: string | null
          guest_name: string
          id: string
          notes: string | null
          organization_id: string | null
          pod_id: string
          requested_at: string
          requested_by: string
          status: string
        }
        Insert: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          experience?: string | null
          guest_name: string
          id?: string
          notes?: string | null
          organization_id?: string | null
          pod_id: string
          requested_at?: string
          requested_by: string
          status?: string
        }
        Update: {
          acknowledged_at?: string | null
          acknowledged_by?: string | null
          completed_at?: string | null
          completed_by?: string | null
          created_at?: string
          experience?: string | null
          guest_name?: string
          id?: string
          notes?: string | null
          organization_id?: string | null
          pod_id?: string
          requested_at?: string
          requested_by?: string
          status?: string
        }
        Relationships: [
          {
            foreignKeyName: "setup_requests_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "setup_requests_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
        ]
      }
      suppressed_emails: {
        Row: {
          created_at: string
          email: string
          id: string
          metadata: Json | null
          reason: string
        }
        Insert: {
          created_at?: string
          email: string
          id?: string
          metadata?: Json | null
          reason: string
        }
        Update: {
          created_at?: string
          email?: string
          id?: string
          metadata?: Json | null
          reason?: string
        }
        Relationships: []
      }
      timeslot_assignments: {
        Row: {
          revision: number
          created_at: string
          event_id: string | null
          id: string
          organization_id: string | null
          pod_id: string
          reservation_id: string
          ticket_price: number | null
          timeslot: string
        }
        Insert: {
          revision?: number
          created_at?: string
          event_id?: string | null
          id?: string
          organization_id?: string | null
          pod_id: string
          reservation_id: string
          ticket_price?: number | null
          timeslot: string
        }
        Update: {
          revision?: number
          created_at?: string
          event_id?: string | null
          id?: string
          organization_id?: string | null
          pod_id?: string
          reservation_id?: string
          ticket_price?: number | null
          timeslot?: string
        }
        Relationships: [
          {
            foreignKeyName: "timeslot_assignments_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_assignments_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_assignments_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_assignments_reservation_id_fkey"
            columns: ["reservation_id"]
            isOneToOne: false
            referencedRelation: "timeslot_reservations"
            referencedColumns: ["id"]
          },
        ]
      }
      timeslot_blocked_slots: {
        Row: {
          created_at: string
          event_id: string | null
          id: string
          organization_id: string | null
          pod_id: string
          timeslot: string
        }
        Insert: {
          created_at?: string
          event_id?: string | null
          id?: string
          organization_id?: string | null
          pod_id: string
          timeslot: string
        }
        Update: {
          created_at?: string
          event_id?: string | null
          id?: string
          organization_id?: string | null
          pod_id?: string
          timeslot?: string
        }
        Relationships: [
          {
            foreignKeyName: "timeslot_blocked_slots_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_blocked_slots_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_blocked_slots_pod_id_fkey"
            columns: ["pod_id"]
            isOneToOne: false
            referencedRelation: "pods"
            referencedColumns: ["id"]
          },
        ]
      }
      timeslot_events: {
        Row: {
          booking_mode: string
          created_at: string
          default_ticket_price: number | null
          end_time: string
          event_date: string
          flat_fee_amount: number | null
          id: string
          is_active: boolean
          is_flat_fee: boolean
          kiosk_mode: boolean
          name: string
          organization_id: string | null
          requires_prepayment: boolean
          series_id: string | null
          series_name: string | null
          slot_duration_minutes: number
          start_time: string
          status: string
          time_zone: string | null
          updated_at: string
        }
        Insert: {
          booking_mode?: string
          created_at?: string
          default_ticket_price?: number | null
          end_time: string
          event_date: string
          flat_fee_amount?: number | null
          id?: string
          is_active?: boolean
          is_flat_fee?: boolean
          kiosk_mode?: boolean
          name: string
          organization_id?: string | null
          requires_prepayment?: boolean
          series_id?: string | null
          series_name?: string | null
          slot_duration_minutes?: number
          start_time: string
          status?: string
          time_zone?: string | null
          updated_at?: string
        }
        Update: {
          booking_mode?: string
          created_at?: string
          default_ticket_price?: number | null
          end_time?: string
          event_date?: string
          flat_fee_amount?: number | null
          id?: string
          is_active?: boolean
          is_flat_fee?: boolean
          kiosk_mode?: boolean
          name?: string
          organization_id?: string | null
          requires_prepayment?: boolean
          series_id?: string | null
          series_name?: string | null
          slot_duration_minutes?: number
          start_time?: string
          status?: string
          time_zone?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "timeslot_events_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
      timeslot_reservations: {
        Row: {
          created_at: string
          event_id: string | null
          film: string
          guest_name: string
          id: string
          organization_id: string | null
          updated_at: string
        }
        Insert: {
          created_at?: string
          event_id?: string | null
          film: string
          guest_name: string
          id?: string
          organization_id?: string | null
          updated_at?: string
        }
        Update: {
          created_at?: string
          event_id?: string | null
          film?: string
          guest_name?: string
          id?: string
          organization_id?: string | null
          updated_at?: string
        }
        Relationships: [
          {
            foreignKeyName: "timeslot_reservations_event_id_fkey"
            columns: ["event_id"]
            isOneToOne: false
            referencedRelation: "timeslot_events"
            referencedColumns: ["id"]
          },
          {
            foreignKeyName: "timeslot_reservations_organization_id_fkey"
            columns: ["organization_id"]
            isOneToOne: false
            referencedRelation: "organizations"
            referencedColumns: ["id"]
          },
        ]
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      issue_device_pair_code: {
        Args: { p_organization_id: string; p_pod_id?: string | null; p_model?: string; p_device_id?: string | null }
        Returns: Json
      }
      // Additive synchronization with 20261013044622_atomic_dashboard_scheduling.
      set_schedule_assignment: {
        Args: {
          p_organization_id: string
          p_event_id: string
          p_reservation_id: string
          p_from_pod_id: string
          p_to_pod_id: string
          p_timeslot: string | null
          p_expected_id: string | null
          p_expected_revision: number | null
        }
        Returns: Json
      }
      clear_event_schedule: {
        Args: { p_organization_id: string; p_event_id: string }
        Returns: undefined
      }
      delete_email: {
        Args: { message_id: number; queue_name: string }
        Returns: boolean
      }
      enqueue_email: {
        Args: { payload: Json; queue_name: string }
        Returns: number
      }
      get_consent_settings: {
        Args: { _organization_id?: string }
        Returns: {
          key: string
          value: string
        }[]
      }
      get_org_member_providers: {
        Args: { _org_id: string }
        Returns: {
          last_sign_in_at: string
          providers: string[]
          user_id: string
        }[]
      }
      has_org_role: {
        Args: {
          _org_id: string
          _role: Database["public"]["Enums"]["app_role"]
          _user_id: string
        }
        Returns: boolean
      }
      is_org_admin_or_above: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      is_org_member: {
        Args: { _org_id: string; _user_id: string }
        Returns: boolean
      }
      is_platform_owner: { Args: { _user_id: string }; Returns: boolean }
      move_to_dlq: {
        Args: {
          dlq_name: string
          message_id: number
          payload: Json
          source_queue: string
        }
        Returns: number
      }
      read_email_batch: {
        Args: { batch_size: number; queue_name: string; vt: number }
        Returns: {
          message: Json
          msg_id: number
          read_ct: number
        }[]
      }
      sweep_pod_device_presence: { Args: never; Returns: undefined }
    }
    Enums: {
      app_role: "super_admin" | "admin" | "station_manager"
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  public: {
    Enums: {
      app_role: ["super_admin", "admin", "station_manager"],
    },
  },
} as const
