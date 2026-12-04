// Emails Sheuli itself sends: password reset, email check and alerts to the
// super admin. Plain SMTP (Gmail app password, Amazon SES, Zoho, Brevo…), set
// in .env. Without SMTP_HOST nothing is sent, and the flows that need email
// fall back (see security notes in README).
import nodemailer from 'nodemailer';

export function mailConfig(env = process.env) {
  const host = String(env.SMTP_HOST || '').trim();
  const port = Number(env.SMTP_PORT) || 587;
  const from = String(env.MAIL_FROM || env.SMTP_USER || '').trim();
  return {
    enabled: Boolean(host && from),
    host,
    port,
    secure: env.SMTP_SECURE ? env.SMTP_SECURE === 'true' : port === 465,
    user: String(env.SMTP_USER || ''),
    pass: String(env.SMTP_PASS || ''),
    from
  };
}

let transport = null;
let transportKey = '';

function transportFor(cfg) {
  const key = `${cfg.host}:${cfg.port}:${cfg.user}`;
  if (!transport || key !== transportKey) {
    transport = nodemailer.createTransport({
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      auth: cfg.user ? { user: cfg.user, pass: cfg.pass } : undefined,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 20_000
    });
    transportKey = key;
  }
  return transport;
}

// Tests swap the sender.
let sender = null;
export function setMailSender(fn) {
  sender = fn;
}

export async function sendMail({ to, subject, text, html }, env = process.env) {
  const cfg = mailConfig(env);
  if (sender) return sender({ to, subject, text, html, from: cfg.from || 'test@sheuli' });
  if (!cfg.enabled) throw new Error('Email is not set up on this server');
  return transportFor(cfg).sendMail({ from: `Sheuli <${cfg.from.replace(/^.*<|>.*$/g, '')}>`, to, subject, text, html });
}

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// A small, plain email with one button. All text is escaped.
export function brandedEmail({ title, lines = [], button = null, footer = '' }) {
  const paragraphs = lines.map((l) => `<p style="margin:0 0 14px;font-size:15px;line-height:1.6;color:#33302c">${esc(l)}</p>`).join('');
  const action = button
    ? `<p style="margin:22px 0"><a href="${esc(button.url)}" style="display:inline-block;background:#c2410c;color:#ffffff;text-decoration:none;font-weight:600;padding:12px 22px;border-radius:10px;font-size:15px">${esc(button.label)}</a></p>
       <p style="margin:0 0 14px;font-size:12px;line-height:1.5;color:#7a746c;word-break:break-all">${esc(button.url)}</p>`
    : '';
  const html = `<!doctype html><html><body style="margin:0;background:#f6f4f0;font-family:'Hind Siliguri','Noto Sans Bengali',Arial,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:28px 12px">
<table role="presentation" width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;border:1px solid #e8e3dc" cellpadding="0" cellspacing="0"><tr><td style="padding:28px">
<p style="margin:0 0 18px;font-size:18px;font-weight:700;color:#c2410c">Sheuli</p>
<h1 style="margin:0 0 16px;font-size:20px;line-height:1.4;color:#1c1a17">${esc(title)}</h1>
${paragraphs}${action}
<p style="margin:22px 0 0;font-size:12px;color:#7a746c">${esc(footer || 'Sheuli · Bornosoft')}</p>
</td></tr></table></td></tr></table></body></html>`;
  const text = [title, '', ...lines, ...(button ? ['', `${button.label}: ${button.url}`] : []), '', footer || 'Sheuli · Bornosoft'].join('\n');
  return { html, text };
}

const COPY = {
  reset: {
    en: {
      subject: 'Reset your Sheuli password',
      title: 'Reset your password',
      lines: ['Someone (hopefully you) asked to reset the password of your Sheuli account.', 'The link works once and for 1 hour. If you did not ask, ignore this email: your password stays the same.'],
      button: 'Set a new password'
    },
    bn: {
      subject: 'শিউলি পাসওয়ার্ড রিসেট',
      title: 'পাসওয়ার্ড রিসেট করুন',
      lines: ['আপনার শিউলি অ্যাকাউন্টের পাসওয়ার্ড রিসেট করার অনুরোধ এসেছে।', 'লিংকটা একবারই, ১ ঘণ্টার জন্য কাজ করবে। আপনি অনুরোধ না করে থাকলে এই ইমেইল উপেক্ষা করুন, পাসওয়ার্ড বদলাবে না।'],
      button: 'নতুন পাসওয়ার্ড দিন'
    }
  },
  verify: {
    en: {
      subject: 'Confirm your email for Sheuli',
      title: 'Confirm your email',
      lines: ['Welcome to Sheuli! Confirm this email address to finish setting up your account and get your free points.', 'The link works for 2 days.'],
      button: 'Confirm email'
    },
    bn: {
      subject: 'শিউলি: আপনার ইমেইল নিশ্চিত করুন',
      title: 'ইমেইল নিশ্চিত করুন',
      lines: ['শিউলিতে স্বাগতম! অ্যাকাউন্ট চালু করা শেষ করতে আর ফ্রি পয়েন্ট পেতে এই ইমেইলটা নিশ্চিত করুন।', 'লিংকটা ২ দিন কাজ করবে।'],
      button: 'ইমেইল নিশ্চিত করুন'
    }
  }
};

export function accountEmail(kind, { url, lang = 'en' }) {
  const copy = COPY[kind][lang === 'bn' ? 'bn' : 'en'];
  const { html, text } = brandedEmail({ title: copy.title, lines: copy.lines, button: { label: copy.button, url } });
  return { subject: copy.subject, html, text };
}
