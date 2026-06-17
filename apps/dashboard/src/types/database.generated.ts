export interface Database {
  public: {
    Tables: {
      organization_members: {
        Row: {
          organization_id: string;
          user_id: string;
          role: 'super_admin' | 'admin' | 'station_manager';
          display_name: string | null;
          created_at: string;
        };
        Insert: {
          organization_id: string;
          user_id: string;
          role?: 'super_admin' | 'admin' | 'station_manager';
          display_name?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['organization_members']['Insert']>;
      };
      pods: {
        Row: {
          id: string;
          organization_id: string;
          name: string;
          launch_state: string;
          selected_experience: string;
          staged_experience_id: string | null;
          kiosk_mode: boolean;
          subtitle_enabled: boolean;
          subtitle_language: string | null;
          launched_at: string | null;
          eta_end_at: string | null;
          created_at: string;
          updated_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          name: string;
          launch_state?: string;
          selected_experience?: string;
          staged_experience_id?: string | null;
          kiosk_mode?: boolean;
          subtitle_enabled?: boolean;
          subtitle_language?: string | null;
          launched_at?: string | null;
          eta_end_at?: string | null;
          created_at?: string;
          updated_at?: string;
        };
        Update: Partial<Database['public']['Tables']['pods']['Insert']>;
      };
      pod_devices: {
        Row: {
          id: string;
          organization_id: string;
          pod_id: string | null;
          pair_code: string | null;
          auth_user_id: string | null;
          device_token_hash: string | null;
          serial: string | null;
          model: string;
          firmware_version: string | null;
          paired_at: string | null;
          last_seen_at: string | null;
          realtime_topic: string | null;
          realtime_enabled: boolean;
          status: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          pod_id?: string | null;
          pair_code?: string | null;
          auth_user_id?: string | null;
          device_token_hash?: string | null;
          serial?: string | null;
          model?: string;
          firmware_version?: string | null;
          paired_at?: string | null;
          last_seen_at?: string | null;
          realtime_topic?: string | null;
          realtime_enabled?: boolean;
          status?: string;
        };
        Update: Partial<Database['public']['Tables']['pod_devices']['Insert']>;
      };
      pod_device_telemetry: {
        Row: {
          device_id: string;
          organization_id: string;
          playback_state: string;
          battery_percent: number | null;
          is_charging: boolean | null;
          temperature_celsius: number | null;
          current_experience_id: string | null;
          playback_position_seconds: number;
          playback_duration_seconds: number;
          heartbeat_at: string | null;
        };
        Insert: {
          device_id: string;
          organization_id: string;
          playback_state?: string;
          battery_percent?: number | null;
          is_charging?: boolean | null;
          temperature_celsius?: number | null;
          current_experience_id?: string | null;
          playback_position_seconds?: number;
          playback_duration_seconds?: number;
          heartbeat_at?: string | null;
        };
        Update: Partial<Database['public']['Tables']['pod_device_telemetry']['Insert']>;
      };
      pod_device_commands: {
        Row: {
          id: string;
          device_id: string;
          organization_id: string;
          command: string;
          payload: Record<string, unknown>;
          requested_at: string;
          expires_at: string | null;
          requested_by: string | null;
          status: string;
        };
        Insert: {
          id?: string;
          device_id: string;
          organization_id: string;
          command: string;
          payload?: Record<string, unknown>;
          requested_at?: string;
          expires_at?: string | null;
          requested_by?: string | null;
          status?: string;
        };
        Update: Partial<Database['public']['Tables']['pod_device_commands']['Insert']>;
      };
      setup_requests: {
        Row: {
          id: string;
          organization_id: string;
          pod_id: string;
          guest_name: string;
          experience: string;
          notes: string;
          status: 'pending' | 'acknowledged' | 'completed' | 'cancelled';
          requested_by: string;
          requested_at: string;
          acknowledged_by: string | null;
          acknowledged_at: string | null;
          completed_by: string | null;
          completed_at: string | null;
          created_at: string;
        };
        Insert: {
          id?: string;
          organization_id: string;
          pod_id: string;
          guest_name: string;
          experience?: string;
          notes?: string;
          status?: 'pending' | 'acknowledged' | 'completed' | 'cancelled';
          requested_by: string;
          requested_at?: string;
          acknowledged_by?: string | null;
          acknowledged_at?: string | null;
          completed_by?: string | null;
          completed_at?: string | null;
          created_at?: string;
        };
        Update: Partial<Database['public']['Tables']['setup_requests']['Insert']>;
      };
    };
  };
}