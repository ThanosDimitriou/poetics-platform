/* eslint-disable react-refresh/only-export-components */
import { createContext, useContext } from 'react';

const OrganizationContext = createContext<string | null>(null);

export const OrganizationProvider = OrganizationContext.Provider;

export function useOrganizationId(): string | null {
  return useContext(OrganizationContext);
}
