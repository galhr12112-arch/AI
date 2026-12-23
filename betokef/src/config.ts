/** All runtime configuration. Optional integrations are off until configured, and the app says so instead of faking them. */
const env = process.env;
const str = (k: string, d = '') => (env[k] ?? d).trim();
const num = (k: string, d: number) => { const v = Number(str(k) || d); return Number.isFinite(v) ? v : d; };
const bool = (k: string, d = false) => (str(k) ? ['1', 'true', 'yes'].includes(str(k).toLowerCase()) : d);

const production = env.NODE_ENV === 'production';

export const config = {
  production,
  port: num('PORT', 8080),
  appUrl: (str('APP_URL') || str('RENDER_EXTERNAL_URL') || `http://localhost:${num('PORT', 8080)}`).replace(/\/$/, ''),
  databaseUrl: str('DATABASE_URL', 'postgres://postgres@127.0.0.1:5432/betokef'),
  databaseSsl: bool('DATABASE_SSL'),
  secret: str('APP_SECRET') || (production ? '' : 'dev-only-secret-dev-only-secret-dev-only'),
  adminEmail: str('ADMIN_EMAIL').toLowerCase(),
  adminPassword: str('ADMIN_PASSWORD'),
  runWorker: bool('RUN_WORKER', true),
  // How long an idle worker leaves the database alone. Raise it on hosts that bill or cap database activity.
  workerIdleMs: Math.max(1, num('WORKER_IDLE_SEC', 3)) * 1000,
  trustProxy: bool('TRUST_PROXY', Boolean(str('RENDER'))),
  // The operating legal entity. Shown on legal pages, invoices and e-mails.
  business: {
    legalName: str('BUSINESS_LEGAL_NAME'),
    taxId: str('BUSINESS_TAX_ID'),
    address: str('BUSINESS_ADDRESS'),
    phone: str('BUSINESS_PHONE'),
    email: str('BUSINESS_EMAIL'),
    vatRate: num('BUSINESS_VAT_RATE', 18) / 100,
    legalReviewed: bool('LEGAL_REVIEWED'),
  },
  ai: {
    enabled: Boolean(str('ANTHROPIC_API_KEY') && str('AI_MODEL')),
    model: str('AI_MODEL'),
    monthlyBudgetUsd: num('AI_MONTHLY_BUDGET_USD', 150),
    inputUsdPerM: num('AI_INPUT_USD_PER_M', 4),
    outputUsdPerM: num('AI_OUTPUT_USD_PER_M', 20),
  },
  mail: {
    smtpUrl: str('SMTP_URL'),
    // HTTPS alternative for hosts that block SMTP ports.
    brevoKey: str('BREVO_API_KEY'),
    brevoUrl: str('BREVO_BASE_URL', 'https://api.brevo.com').replace(/\/$/, ''),
    from: str('MAIL_FROM') || (production ? '' : 'בתוקף <no-reply@localhost>'),
  },
  cardcom: {
    terminal: num('CARDCOM_TERMINAL', 0),
    apiName: str('CARDCOM_API_NAME'),
    baseUrl: str('CARDCOM_BASE_URL', 'https://secure.cardcom.solutions').replace(/\/$/, ''),
    documents: bool('CARDCOM_DOCUMENTS', true),
    documentType: str('CARDCOM_DOCUMENT_TYPE', 'TaxInvoiceAndReceipt'),
    bit: bool('CARDCOM_BIT'),
  },
  bank: {
    bankName: str('BANK_NAME'), branch: str('BANK_BRANCH'), account: str('BANK_ACCOUNT'), holder: str('BANK_ACCOUNT_HOLDER'),
    ingestToken: str('BANK_INGEST_TOKEN'),
  },
  github: { token: str('OPS_GITHUB_TOKEN'), repo: str('OPS_GITHUB_REPO') },
};

export const integrations = {
  get ai() { return config.ai.enabled; },
  get mail() { return Boolean((config.mail.smtpUrl || config.mail.brevoKey) && config.mail.from); },
  get cardcom() { return Boolean(config.cardcom.terminal && config.cardcom.apiName); },
  get bank() { return Boolean(config.bank.account && config.bank.branch && config.bank.bankName && config.bank.holder); },
  get payments() { return this.cardcom || this.bank; },
  get entity() { return Boolean(config.business.legalName && config.business.taxId && config.business.email); },
};

export function assertConfig() {
  if (config.secret.length < 32) throw new Error('APP_SECRET must be set to at least 32 characters');
  if (production && !config.appUrl.startsWith('https://')) throw new Error('APP_URL must be https in production');
}
