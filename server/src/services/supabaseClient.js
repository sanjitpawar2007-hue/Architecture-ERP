import { createClient } from '@supabase/supabase-js';
import { env } from '../config/env.js';

let adminClient = null;
let anonClient = null;

export function isSupabaseConfigured() {
  return Boolean(env.supabase.url && (env.supabase.serviceRoleKey || env.supabase.anonKey));
}

export function isSupabaseAdminConfigured() {
  return Boolean(env.supabase.url && env.supabase.serviceRoleKey);
}

export function isSupabaseAnonConfigured() {
  return Boolean(env.supabase.url && env.supabase.anonKey);
}

export function getSupabaseAdmin() {
  if (!isSupabaseAdminConfigured()) return null;
  if (!adminClient) {
    adminClient = createClient(env.supabase.url, env.supabase.serviceRoleKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false
      }
    });
  }
  return adminClient;
}

export function getSupabaseAnon() {
  if (!isSupabaseAnonConfigured()) return null;
  if (!anonClient) {
    anonClient = createClient(env.supabase.url, env.supabase.anonKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
        detectSessionInUrl: false
      }
    });
  }
  return anonClient;
}

export function getSupabaseStatus() {
  const missingEnvVars = [];
  if (!env.supabase.url) missingEnvVars.push('SUPABASE_URL');
  if (!env.supabase.anonKey) missingEnvVars.push('SUPABASE_ANON_KEY');
  if (!env.supabase.serviceRoleKey) missingEnvVars.push('SUPABASE_SERVICE_ROLE_KEY');

  return {
    configured: isSupabaseConfigured(),
    adminConfigured: isSupabaseAdminConfigured(),
    anonConfigured: isSupabaseAnonConfigured(),
    authProvider: env.authProvider,
    storageBucket: env.supabase.storageBucket,
    missingEnvVars
  };
}

/**
 * Syncs or creates an internal architect staff user inside Supabase Auth (Admin API).
 * Never exposes public registration; requires SUPABASE_SERVICE_ROLE_KEY on backend.
 */
export async function syncUserWithSupabaseAuth({
  authUserId = null,
  email,
  password = '',
  fullName,
  firmId,
  role,
  emailConfirmed = false
}) {
  const admin = getSupabaseAdmin();
  if (!admin) {
    return { synced: false, reason: 'supabase_admin_not_configured', authUserId: authUserId || null };
  }

  try {
    const metadata = {
      full_name: fullName,
      firm_id: firmId,
      role,
      app: 'ArchitectERP'
    };

    if (authUserId) {
      const updatePayload = {
        email,
        email_confirm: emailConfirmed,
        user_metadata: metadata,
        ...(password ? { password } : {})
      };
      const { data, error } = await admin.auth.admin.updateUserById(authUserId, updatePayload);
      if (!error && data?.user?.id) {
        return { synced: true, authUserId: data.user.id };
      }
    }

    // Lookup existing user by email via paginated admin listing or direct create fallback
    if (password) {
      const { data, error } = await admin.auth.admin.createUser({
        email,
        password,
        email_confirm: Boolean(emailConfirmed),
        user_metadata: metadata,
        app_metadata: { firm_id: firmId, role }
      });

      if (!error && data?.user?.id) {
        return { synced: true, authUserId: data.user.id };
      }

      // If user already exists in Supabase Auth, attempt lookup + update
      if (error && /already|exists|registered/i.test(error.message || '')) {
        const listRes = await admin.auth.admin.listUsers({ page: 1, perPage: 200 });
        const matched = listRes?.data?.users?.find(
          (u) => String(u.email || '').toLowerCase() === email.toLowerCase()
        );
        if (matched) {
          await admin.auth.admin.updateUserById(matched.id, {
            password,
            email_confirm: Boolean(emailConfirmed),
            user_metadata: metadata,
            app_metadata: { firm_id: firmId, role }
          });
          return { synced: true, authUserId: matched.id };
        }
      }

      return { synced: false, reason: error?.message || 'supabase_sync_error', authUserId };
    }

    return { synced: false, reason: 'no_password_for_create', authUserId };
  } catch (err) {
    return { synced: false, reason: err.message, authUserId };
  }
}

export async function signInSupabaseUser(email, password) {
  const anon = getSupabaseAnon();
  if (!anon) return { signedIn: false, reason: 'supabase_anon_not_configured' };
  try {
    const { data, error } = await anon.auth.signInWithPassword({ email, password });
    if (error || !data?.user) {
      return { signedIn: false, error: error?.message || 'Invalid Supabase credentials' };
    }
    return {
      signedIn: true,
      user: data.user,
      session: data.session
    };
  } catch (err) {
    return { signedIn: false, error: err.message };
  }
}

export async function verifySupabaseAccessToken(accessToken) {
  const admin = getSupabaseAdmin();
  const client = admin || getSupabaseAnon();
  if (!client || !accessToken) return null;
  try {
    const { data, error } = await client.auth.getUser(accessToken);
    if (error || !data?.user) return null;
    return data.user;
  } catch {
    return null;
  }
}

export async function updateSupabasePasswordByAuthId(authUserId, newPassword) {
  const admin = getSupabaseAdmin();
  if (!admin || !authUserId || !newPassword) return { updated: false };
  try {
    const { error } = await admin.auth.admin.updateUserById(authUserId, { password: newPassword });
    return { updated: !error, error: error?.message || '' };
  } catch (err) {
    return { updated: false, error: err.message };
  }
}

export async function confirmSupabaseEmailByAuthId(authUserId) {
  const admin = getSupabaseAdmin();
  if (!admin || !authUserId) return { confirmed: false };
  try {
    const { error } = await admin.auth.admin.updateUserById(authUserId, { email_confirm: true });
    return { confirmed: !error, error: error?.message || '' };
  } catch (err) {
    return { confirmed: false, error: err.message };
  }
}
