import { createContext, useContext } from 'react';

export type AppRole = 'super_admin' | 'admin' | 'station_manager';
export type OperatorMode = 'central' | 'station';

export interface OrganizationMembership {
  organizationId: string;
  organizationName: string;
  role: AppRole;
  displayName: string | null;
}

export interface OrganizationContextValue {
  isLoading: boolean;
  isAuthenticated: boolean;
  userEmail: string | null;
  displayName: string | null;
  selectedOrganizationName: string | null;
  selectedMembership: OrganizationMembership | null;
  memberships: OrganizationMembership[];
  organizationId: string;
  allowedRole: AppRole | null;
  operatorMode: OperatorMode | null;
  canManagePods: boolean;
  canManageDevices: boolean;
  canManageCommands: boolean;
  setManualOrganizationId: (value: string) => void;
  selectOrganization: (value: string) => void;
  setOrganizationId: (value: string) => void;
  signIn: (email: string, password: string) => Promise<void>;
  signOut: () => Promise<void>;
}

export const OrganizationContext = createContext<OrganizationContextValue | null>(null);

export function useOrganizationId() {
  const context = useContext(OrganizationContext);
  if (!context) {
    throw new Error('useOrganizationId must be used within Providers.');
  }
  return context;
}