'use client';

import { createContext, useContext, useMemo, ReactNode } from 'react';

/**
 * This build has no Readest account: nobody can sign in, so the user and token
 * are always null. The hook stays so that code written for the account-backed
 * app keeps compiling while it is removed.
 */
interface AuthContextType {
  token: string | null;
  user: null;
  login: () => void;
  logout: () => void;
  refresh: () => void;
}

const noop = () => {};
const AuthContext = createContext<AuthContextType | undefined>(undefined);

export const AuthProvider = ({ children }: { children: ReactNode }) => {
  const value = useMemo(
    () => ({ token: null, user: null, login: noop, logout: noop, refresh: noop }),
    [],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
};

export const useAuth = (): AuthContextType => {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used within AuthProvider');
  return context;
};
