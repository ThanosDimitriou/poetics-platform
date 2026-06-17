export type PodStatus = 'Active' | 'Inactive' | 'Error';
export type OperatorMode = 'central' | 'station';
export type SetupRequestStatus = 'pending' | 'acknowledged' | 'completed' | 'cancelled';
export type PodHealthStatus = 'excellent' | 'good' | 'bad';

export interface Pod {
  id: string;
  name: string;
  selected_experience: string;
  status: PodStatus;
  notes: string;
  updated_at: string;
  updated_by: string;
  sort_order: number;
  created_at: string;
  // Floor map position (percentage-based)
  x_position: number;
  y_position: number;
  // Launch state
  launch_state: string;
  launch_requested_at: string | null;
  launched_at: string | null;
  launched_by: string | null;
  duration_minutes: number | null;
  eta_end_at: string | null;
  last_experience_change_at: string | null;
  last_experience_change_by: string | null;
  // Asset / inventory details
  headset_serial: string | null;
  pod_code: string | null;
  in_service_since: string | null;
  health_status: PodHealthStatus | null;
  // Kiosk mode — headset auto-plays on wake
  kiosk_mode: boolean;
  staged_experience_id: string | null;
  // Subtitle preferences (per pod). When disabled, no subtitle track is applied.
  // When enabled, the headset applies subtitle_language if available, otherwise
  // falls back to auto/default. `null`/empty language means auto/default track.
  subtitle_enabled: boolean;
  subtitle_language: string | null;
}

export interface SetupRequest {
  id: string;
  pod_id: string;
  guest_name: string;
  experience: string;
  notes: string;
  status: SetupRequestStatus;
  requested_by: string;
  requested_at: string;
  acknowledged_by: string | null;
  acknowledged_at: string | null;
  completed_by: string | null;
  completed_at: string | null;
  created_at: string;
}

export interface AppSettings {
  id: string;
  key: string;
  value: string;
  created_at: string;
  updated_at: string;
}
