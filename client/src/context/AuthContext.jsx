import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { api } from '../services/api.js';

const AuthContext = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [studio, setStudio] = useState(null);
  const [loading, setLoading] = useState(true);

  const refreshSession = useCallback(async () => {
    try {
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

  const login = async (email, password) => {
    const data = await api.auth.login({ email, password });
    setUser(data.user);
    setStudio(data.studio);
    return data;
  };

  const registerFirm = async (payload) => {
    const data = await api.auth.registerFirm(payload);
    setUser(data.user);
    setStudio(data.studio);
    return data;
  };

  const logout = async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
    }
  };

  const currencySymbol = studio?.currency_symbol || '₹';

  return (
    <AuthContext.Provider
      value={{
        user,
        setUser,
        studio,
        setStudio,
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
