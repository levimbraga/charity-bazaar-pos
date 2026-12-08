import { createContext, useContext } from 'react';

export interface AdminSession {
  /** Ends the session on the server and goes back to the password screen. */
  signOut: () => Promise<void>;
}

export const AdminSessionContext = createContext<AdminSession | null>(null);

export function useAdminSession(): AdminSession {
  const session = useContext(AdminSessionContext);
  if (!session) throw new Error('useAdminSession must be used inside the admin panel');
  return session;
}
