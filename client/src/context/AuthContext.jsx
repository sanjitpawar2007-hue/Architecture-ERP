import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../services/api.js';
import { getRolePermissions } from '../utils/roles.js';
import { getBrowserSupabaseClient } from '../services/supabaseClient.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [studio, setStudio] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
      const supabase = getBrowserSupabaseClient();
      if (supabase) {
        const { data } = await supabase.auth.getSession();
        if (data?.session) {
          await supabase.auth.refreshSession().catch(() => {});
        }
      }
      const data = await api.auth.me();
      setUser(data.user);
      setStudio(data.studio);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshSession();
  }, [refreshSession]);

  const syncBrowserSupabase = async (data) => {
    const supabase = getBrowserSupabaseClient();
    if (supabase && data?.supabaseSession?.access_token && data?.supabaseSession?.refresh_token) {
      await supabase.auth
        .setSession({
          access_token: data.supabaseSession.access_token,
          refresh_token: data.supabaseSession.refresh_token
        })
        .catch(() => {});
    }
  };

  const login = async (email, password) => {
    const data = await api.auth.login({ email, password });
    await syncBrowserSupabase(data);
    setUser(data.user);
    setStudio(data.studio);
    return data;
  };

  const registerFirm = async (payload) => {
    const data = await api.auth.registerFirm(payload);
    await syncBrowserSupabase(data);
    setUser(data.user);
    setStudio(data.studio);
    return data;
  };

  const logout = async () => {
    try {
      const supabase = getBrowserSupabaseClient();
      if (supabase) {
        await supabase.auth.signOut().catch(() => {});
      }
      await api.auth.logout();
    } finally {
      setUser(null);
      setStudio(null);
    }
  };

  const permissions = useMemo(() => getRolePermissions(user), [user]);
  const currencySymbol = studio?.currency_symbol || '₹';

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        studio,
        setStudio,
        permissions,
        currencySymbol,
        loading,
        login,
        registerFirm,
        logout,
        refreshSession
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
