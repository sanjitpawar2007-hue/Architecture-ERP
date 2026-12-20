import { Resend } from 'resend';
import { env } from '../config/env.js';
import { query } from '../db/index.js';

let resendInstance = null;

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function isResendConfigured() {
  return Boolean(env.resend.apiKey && env.resend.fromEmail);
}

export function getEmailServiceStatus() {
  const missingEnvVars = [];
  if (!env.resend.apiKey) missingEnvVars.push('RESEND_API_KEY');
  if (!env.resend.fromEmail) missingEnvVars.push('RESEND_FROM_EMAIL');

  return {
    configured: isResendConfigured(),
    provider: 'resend',
    fromEmail: env.resend.fromEmail || '',
    fromName: env.resend.fromName || 'ArchitectERP Studio',
    missingEnvVars
  };
}

function getResendClient() {
  if (!isResendConfigured()) return null;
  if (!resendInstance) {
    resendInstance = new Resend(env.resend.apiKey);
  }
  return resendInstance;
}

export function buildPublicAppUrl(pathWithQuery = '') {
  const base = String(env.appPublicUrl || env.clientUrl || 'http://localhost:5173')
    .split(',')[0]
    .trim()
    .replace(/\/+$/, '');
  if (!pathWithQuery) return base;
  const suffix = pathWithQuery.startsWith('/') ? pathWithQuery : `/${pathWithQuery}`;
  return `${base}${suffix}`;
}

/**
 * Shared luxury Black Marble & Champagne Gold HTML email layout.
 */
export function renderArchitectEmailTemplate({
  preheader = 'ArchitectERP Studio Notification',
  badge = 'STUDIO DISPATCH',
  headline = '',
  greeting = 'Dear Architect,',
  introParagraphs = [],
  detailRows = [],
  ctaLabel = '',
  ctaUrl = '',
  secondaryNote = '',
  footerNote = 'Confidential internal communication for authorized architecture studio personnel.'
}) {
  const detailRowsHtml = detailRows.length
    ? `
      <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="margin:24px 0;background-color:#111111;border:1px solid #3D311B;border-radius:10px;overflow:hidden;">
        ${detailRows
          .map(
            (row, idx) => `
          <tr>
            <td style="padding:12px 18px;font-size:12px;text-transform:uppercase;letter-spacing:0.08em;color:#A8A29A;border-bottom:${
              idx === detailRows.length - 1 ? 'none' : '1px solid #24211A'
            };width:38%;">${escapeHtml(row.label)}</td>
            <td style="padding:12px 18px;font-size:14px;color:#F5F1E8;font-weight:600;border-bottom:${
              idx === detailRows.length - 1 ? 'none' : '1px solid #24211A'
            };">${escapeHtml(row.value)}</td>
          </tr>`
          )
          .join('')}
      </table>`
    : '';

  const ctaHtml =
    ctaLabel && ctaUrl
      ? `
      <table role="presentation" cellspacing="0" cellpadding="0" style="margin:28px 0 22px;">
        <tr>
          <td style="border-radius:8px;background-color:#D8B875;">
            <a href="${escapeHtml(ctaUrl)}" target="_blank" rel="noopener noreferrer"
              style="display:inline-block;padding:13px 28px;font-size:14px;font-weight:700;letter-spacing:0.03em;color:#090909;text-decoration:none;border-radius:8px;">
              ${escapeHtml(ctaLabel)}
            </a>
          </td>
        </tr>
      </table>
      <p style="margin:0 0 18px;font-size:12px;line-height:1.5;color:#A8A29A;word-break:break-all;">
        If the button above does not open cleanly, copy and paste this direct link into your browser:<br/>
        <span style="color:#D8B875;">${escapeHtml(ctaUrl)}</span>
      </p>`
      : '';

  const paragraphsHtml = introParagraphs
    .map(
      (p) =>
        `<p style="margin:0 0 16px;font-size:15px;line-height:1.65;color:#D8D2C8;">${escapeHtml(p)}</p>`
    )
    .join('');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(headline || 'ArchitectERP')}</title>
</head>
<body style="margin:0;padding:0;background-color:#090909;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;color:#F5F1E8;">
  <span style="display:none;max-height:0;overflow:hidden;opacity:0;">${escapeHtml(preheader)}</span>
  <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="background-color:#090909;padding:32px 16px;">
    <tr>
      <td align="center">
        <table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:600px;background-color:#151515;border:1px solid #8C6B3D;border-radius:14px;overflow:hidden;">
          <tr>
            <td style="padding:26px 32px;background:linear-gradient(135deg,#0B0B0B 0%,#171717 100%);border-bottom:1px solid #3D311B;">
              <table role="presentation" width="100%" cellspacing="0" cellpadding="0">
                <tr>
                  <td>
                    <div style="font-size:11px;letter-spacing:0.22em;text-transform:uppercase;color:#C9A45C;font-weight:700;margin-bottom:6px;">
                      ARCHITECTERP LUXURY STUDIO PLATFORM
                    </div>
                    <div style="font-size:22px;font-weight:700;letter-spacing:0.02em;color:#F5F1E8;">
                      Architect<span style="color:#D8B875;">ERP</span>
                    </div>
                  </td>
                  <td align="right" valign="middle">
                    <span style="display:inline-block;padding:5px 11px;font-size:11px;font-weight:700;letter-spacing:0.08em;text-transform:uppercase;color:#D8B875;border:1px solid #8C6B3D;border-radius:999px;background-color:#1A1610;">
                      ${escapeHtml(badge)}
                    </span>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:32px;">
              <h1 style="margin:0 0 18px;font-size:22px;line-height:1.3;font-weight:700;color:#F5F1E8;">
                ${escapeHtml(headline)}
              </h1>
              <p style="margin:0 0 16px;font-size:15px;font-weight:600;color:#D8B875;">
                ${escapeHtml(greeting)}
              </p>
              ${paragraphsHtml}
              ${detailRowsHtml}
              ${ctaHtml}
              ${
                secondaryNote
                  ? `<div style="margin-top:20px;padding:14px 16px;background-color:#111111;border-left:3px solid #C9A45C;border-radius:6px;font-size:13px;line-height:1.55;color:#A8A29A;">${escapeHtml(secondaryNote)}</div>`
                  : ''
              }
            </td>
          </tr>
          <tr>
            <td style="padding:20px 32px;background-color:#0E0E0E;border-top:1px solid #2A2316;">
              <p style="margin:0 0 6px;font-size:12px;line-height:1.5;color:#A8A29A;">
                ${escapeHtml(footerNote)}
              </p>
              <p style="margin:0;font-size:11px;color:#6E685F;">
                ArchitectERP • Authorized Architecture Studio Personnel Only
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

async function logEmailDispatch({
  firmId = null,
  userId = null,
  to,
  templateType,
  subject,
  status,
  providerMessageId = '',
  errorMessage = '',
  metadata = {}
}) {
  try {
    await query(
      `INSERT INTO email_logs
       (firm_id, user_id, recipient_email, template_type, subject, provider, provider_message_id, status, error_message, metadata)
       VALUES ($1, $2, $3, $4, $5, 'resend', $6, $7, $8, $9::jsonb)`,
      [
        firmId,
        userId,
        String(to || '').toLowerCase(),
        templateType,
        subject,
        providerMessageId,
        status,
        errorMessage,
        JSON.stringify(metadata || {})
      ]
    );
  } catch {
    // Email logging never breaks the transactional flow
  }
}

export async function sendTransactionalEmail({
  firmId = null,
  userId = null,
  to,
  subject,
  html,
  text,
  templateType = 'general',
  metadata = {},
  throwIfUnconfigured = false
}) {
  const recipient = String(to || '').trim().toLowerCase();
  if (!recipient) {
    throw new Error('Recipient email address is required.');
  }

  const client = getResendClient();
  if (!client) {
    const missing = getEmailServiceStatus().missingEnvVars;
    const reason = `Resend email service is not configured (missing: ${missing.join(', ')})`;
    await logEmailDispatch({
      firmId,
      userId,
      to: recipient,
      templateType,
      subject,
      status: 'skipped',
      errorMessage: reason,
      metadata
    });
    if (throwIfUnconfigured) {
      const err = new Error(reason);
      err.statusCode = 503;
      throw err;
    }
    return { sent: false, skipped: true, reason, templateType, recipient };
  }

  const fromHeader = env.resend.fromName
    ? `${env.resend.fromName} <${env.resend.fromEmail}>`
    : env.resend.fromEmail;

  try {
    const { data, error } = await client.emails.send({
      from: fromHeader,
      to: [recipient],
      subject,
      html,
      text,
      ...(env.resend.replyTo ? { replyTo: env.resend.replyTo } : {})
    });

    if (error) {
      const errMsg = error.message || 'Resend rejected the email request';
      await logEmailDispatch({
        firmId,
        userId,
        to: recipient,
        templateType,
        subject,
        status: 'failed',
        errorMessage: errMsg,
        metadata
      });
      return { sent: false, error: errMsg, templateType, recipient };
    }

    await logEmailDispatch({
      firmId,
      userId,
      to: recipient,
      templateType,
      subject,
      status: 'sent',
      providerMessageId: data?.id || '',
      metadata
    });

    return {
      sent: true,
      id: data?.id || '',
      templateType,
      recipient
    };
  } catch (err) {
    await logEmailDispatch({
      firmId,
      userId,
      to: recipient,
      templateType,
      subject,
      status: 'failed',
      errorMessage: err.message,
      metadata
    });
    return { sent: false, error: err.message, templateType, recipient };
  }
}

export async function sendWelcomeEmail({
  firmId,
  userId,
  to,
  fullName,
  firmName,
  role,
  verifyUrl = ''
}) {
  const loginUrl = buildPublicAppUrl('/login');
  const html = renderArchitectEmailTemplate({
    preheader: `Welcome to ${firmName} on ArchitectERP`,
    badge: 'STUDIO ONBOARDED',
    headline: `Welcome to ${firmName}`,
    greeting: `Hello ${fullName},`,
    introParagraphs: [
      `Your authorized ArchitectERP studio workspace for ${firmName} has been provisioned with enterprise project folders, payment ledger tools, and curated design libraries.`,
      verifyUrl
        ? 'Please verify your work email address below to activate full security protections on your architect account.'
        : 'You may sign in immediately using your registered studio credentials.'
    ],
    detailRows: [
      { label: 'Architecture Studio', value: firmName },
      { label: 'Account Holder', value: fullName },
      { label: 'Assigned Role', value: role },
      { label: 'Work Email', value: to }
    ],
    ctaLabel: verifyUrl ? 'Verify Studio Email' : 'Open ArchitectERP',
    ctaUrl: verifyUrl || loginUrl,
    secondaryNote:
      'Access is strictly reserved for authorized studio personnel. Clients and external vendors never receive direct portal credentials.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject: `Welcome to ${firmName} — ArchitectERP Studio Access`,
    html,
    text: `Welcome to ${firmName}, ${fullName}. Role: ${role}. Access ArchitectERP: ${verifyUrl || loginUrl}`,
    templateType: 'welcome',
    metadata: { firmName, role }
  });
}

export async function sendVerificationEmail({ firmId, userId, to, fullName, firmName, verifyUrl }) {
  const html = renderArchitectEmailTemplate({
    preheader: 'Verify your ArchitectERP email address',
    badge: 'EMAIL VERIFICATION',
    headline: 'Verify Your Studio Email Address',
    greeting: `Hello ${fullName},`,
    introParagraphs: [
      `To confirm your identity for ${firmName} inside ArchitectERP, please verify this email address.`,
      'This verification link remains valid for 24 hours.'
    ],
    detailRows: [
      { label: 'Studio', value: firmName },
      { label: 'Verified Email', value: to }
    ],
    ctaLabel: 'Confirm Email Address',
    ctaUrl: verifyUrl,
    secondaryNote:
      'If you did not initiate this verification request, notify your Studio Owner immediately.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject: `Verify your ArchitectERP email — ${firmName}`,
    html,
    text: `Hello ${fullName}, confirm your email for ${firmName} at: ${verifyUrl}`,
    templateType: 'email_verification',
    metadata: { firmName }
  });
}

export async function sendPasswordResetEmail({
  firmId,
  userId,
  to,
  fullName,
  resetUrl,
  expiresMinutes = 30
}) {
  const html = renderArchitectEmailTemplate({
    preheader: 'Reset your ArchitectERP studio password',
    badge: 'SECURITY RESET',
    headline: 'Password Reset Request',
    greeting: `Hello ${fullName},`,
    introParagraphs: [
      'A password reset was requested for your ArchitectERP studio account.',
      `Use the secure action link below to set a new password. For studio security, this link expires in ${expiresMinutes} minutes and invalidates all existing login sessions upon completion.`
    ],
    detailRows: [
      { label: 'Account Email', value: to },
      { label: 'Link Validity', value: `${expiresMinutes} Minutes` }
    ],
    ctaLabel: 'Reset Account Password',
    ctaUrl: resetUrl,
    secondaryNote:
      'If you did not request a password reset, you can safely ignore this message — your current password and sessions remain unchanged.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject: 'ArchitectERP Password Reset Instructions',
    html,
    text: `Reset your ArchitectERP password within ${expiresMinutes} minutes: ${resetUrl}`,
    templateType: 'password_reset',
    metadata: { expiresMinutes }
  });
}

export async function sendStaffInvitationEmail({
  firmId,
  userId,
  to,
  fullName,
  firmName,
  role,
  invitedByName,
  setupUrl,
  temporaryPasswordProvided = true
}) {
  const html = renderArchitectEmailTemplate({
    preheader: `${invitedByName} invited you to ${firmName} on ArchitectERP`,
    badge: 'TEAM INVITATION',
    headline: `You Are Invited to ${firmName}`,
    greeting: `Hello ${fullName},`,
    introParagraphs: [
      `${invitedByName} has provisioned an internal architect account for you in ${firmName}'s private ArchitectERP studio workspace.`,
      temporaryPasswordProvided
        ? 'Your initial credentials were configured by your administrator. Please verify your email and set your permanent password upon first sign-in.'
        : 'Confirm your email and configure your studio password using the invitation link below.'
    ],
    detailRows: [
      { label: 'Studio Workspace', value: firmName },
      { label: 'Invited By', value: invitedByName },
      { label: 'Assigned Role', value: role },
      { label: 'Work Email', value: to }
    ],
    ctaLabel: 'Accept Studio Invitation',
    ctaUrl: setupUrl,
    secondaryNote:
      'For security compliance, never share your ArchitectERP password with clients, contractors, or external vendors.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject: `Studio Invitation: Join ${firmName} on ArchitectERP`,
    html,
    text: `${invitedByName} invited you to ${firmName} (${role}). Continue at: ${setupUrl}`,
    templateType: 'staff_invitation',
    metadata: { firmName, role, invitedByName }
  });
}

export async function sendSecurityNotificationEmail({
  firmId,
  userId,
  to,
  fullName,
  eventTitle,
  eventDetails,
  detailRows = []
}) {
  const settingsUrl = buildPublicAppUrl('/settings');
  const html = renderArchitectEmailTemplate({
    preheader: `Security Alert: ${eventTitle}`,
    badge: 'SECURITY NOTICE',
    headline: eventTitle,
    greeting: `Hello ${fullName},`,
    introParagraphs: [eventDetails],
    detailRows: [
      ...detailRows,
      { label: 'Timestamp (UTC)', value: new Date().toISOString().replace('T', ' ').slice(0, 19) }
    ],
    ctaLabel: 'Review Studio Security Settings',
    ctaUrl: settingsUrl,
    secondaryNote:
      'If you did not perform or authorize this change, reset your password immediately and contact your Studio Owner.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject: `ArchitectERP Security Alert: ${eventTitle}`,
    html,
    text: `${eventTitle}: ${eventDetails}. Review at ${settingsUrl}`,
    templateType: 'security_notification',
    metadata: { eventTitle }
  });
}

export async function sendStudioNotificationEmail({
  firmId,
  userId = null,
  to,
  recipientName = 'Studio Admin',
  category = 'STUDIO ALERT',
  subject,
  headline,
  summary,
  detailRows = [],
  actionPath = '/dashboard',
  actionLabel = 'View in ArchitectERP'
}) {
  const actionUrl = buildPublicAppUrl(actionPath);
  const html = renderArchitectEmailTemplate({
    preheader: headline || subject,
    badge: category,
    headline: headline || subject,
    greeting: `Hello ${recipientName},`,
    introParagraphs: [summary],
    detailRows,
    ctaLabel: actionLabel,
    ctaUrl: actionUrl,
    secondaryNote:
      'This internal studio notification is delivered exclusively to authorized ArchitectERP recipients.'
  });

  return sendTransactionalEmail({
    firmId,
    userId,
    to,
    subject,
    html,
    text: `${headline || subject} — ${summary} (${actionUrl})`,
    templateType: 'studio_notification',
    metadata: { category, actionPath }
  });
}
