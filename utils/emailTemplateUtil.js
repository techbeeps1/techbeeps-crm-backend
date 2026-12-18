const LEGACY_R2_LOGO = 'https://pub-5a1825f2dbec4d2eb0b6c533f4b0fa5f.r2.dev/logos/universal_movers_logo.png';
const LEGACY_R2_LOGO_REGEX = /https:\/\/pub-5a1825f2dbec4d2eb0b6c533f4b0fa5f\.r2\.dev\/logos\/universal_movers_logo\.png(\?[^"'\s>]*)?/gi;
const DEFAULT_LOCAL_LOGO = '/uploads/universal_movers_logo.png';
const DEFAULT_R2_LOGO = DEFAULT_LOCAL_LOGO;

function resolveLocalUploadPath(rawUrl) {
  const fs = require('fs');
  const path = require('path');
  if (!rawUrl || typeof rawUrl !== 'string') return null;
  const trimmed = rawUrl.trim();
  const effectiveUrl = trimmed === LEGACY_R2_LOGO || LEGACY_R2_LOGO_REGEX.test(trimmed)
    ? DEFAULT_LOCAL_LOGO
    : trimmed;
  LEGACY_R2_LOGO_REGEX.lastIndex = 0;

  const match = effectiveUrl.match(/\/uploads\/([^?#\s"']+)/i);
  if (match && match[1] && !match[1].includes('..')) {
    const filePath = path.join(__dirname, '..', 'uploads', match[1]);
    if (fs.existsSync(filePath)) {
      return filePath;
    }
  }
  return null;
}

/**
 * Rewrites local /uploads/ image src URLs inside outgoing SMTP HTML to cid:
 * references and attaches the files inline so Gmail/Outlook render logos even
 * when R2 is private or BACKEND_PUBLIC_URL points to localhost.
 */
function prepareSmtpInlineLogos(htmlContent) {
  const path = require('path');
  if (!htmlContent || typeof htmlContent !== 'string') {
    return { html: htmlContent || '', inlineAttachments: [] };
  }

  const inlineAttachments = [];
  const fileToCid = new Map();
  let cidSeq = 1;

  const html = htmlContent.replace(/(<img\b[^>]*?\bsrc\s*=\s*["'])([^"']+)(["'][^>]*>)/gi, (full, prefix, srcVal, suffix) => {
    const localPath = resolveLocalUploadPath(srcVal);
    if (!localPath) return full;

    let cid = fileToCid.get(localPath);
    if (!cid) {
      cid = `um-inline-logo-${cidSeq++}@universalmovers.local`;
      fileToCid.set(localPath, cid);
      inlineAttachments.push({
        filename: path.basename(localPath),
        path: localPath,
        cid,
        contentDisposition: 'inline',
      });
    }
    return `${prefix}cid:${cid}${suffix}`;
  });

  return { html, inlineAttachments };
}

function inlineLocalLogoDataUri(logoUrl) {
  const fs = require('fs');
  const path = require('path');
  const resolved = resolveCompanyLogoUrl(logoUrl);
  if (!resolved) return resolved;
  const match = resolved.match(/\/uploads\/([^?#]+)/i);
  if (match && match[1] && !match[1].includes('..')) {
    const localLogoPath = path.join(__dirname, '..', 'uploads', match[1]);
    if (fs.existsSync(localLogoPath)) {
      const ext = path.extname(localLogoPath).toLowerCase().replace('.', '') || 'png';
      const mime = ext === 'jpg' ? 'jpeg' : ext;
      return `data:image/${mime};base64,${fs.readFileSync(localLogoPath).toString('base64')}`;
    }
  }
  return resolved;
}
const TECHBEEPS_LOGO_REGEX = /https:\/\/assets\.unlayer\.com\/projects\/0\/1732090350147-logo\.png(\?[^"'\s>]*)?/gi;
const { formatAmsterdamDate, formatAmsterdamTime } = require('./timezoneUtil');

/**
 * Formats a Date or date string to Dutch statutory format DD-MM-YYYY in Europe/Amsterdam timezone.
 */
function formatDutchDate(val) {
  return formatAmsterdamDate(val);
}

/**
 * Formats a Date or time string to HH:mm format in Europe/Amsterdam timezone.
 */
function formatTime(val) {
  if (!val) return '';
  if (typeof val === 'string' && /^\d{1,2}:\d{2}/.test(val.trim())) {
    return val.trim().slice(0, 5);
  }
  return formatAmsterdamTime(val);
}

/**
 * Escapes unsafe HTML characters to prevent XSS/injection into emails.
 */
function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  const s = String(str);
  return s
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

/**
 * Helper to format address objects cleanly.
 */
function formatAddressString(addr) {
  if (!addr) return '';
  if (typeof addr === 'string') return addr;
  const parts = [];
  const streetWithNum = [addr.street, addr.houseNumber, addr.addition].filter(Boolean).join(' ').trim();
  if (streetWithNum) parts.push(streetWithNum);
  const postalWithCity = [addr.postcode, addr.city].filter(Boolean).join(' ').trim();
  if (postalWithCity) parts.push(postalWithCity);
  if (addr.country) parts.push(addr.country);
  return parts.join(', ');
}

/**
 * Normalizes company details object so both prefixed and standard keys resolve cleanly.
 */
function resolveCompanyLogoUrl(rawLogo) {
  let logo = (rawLogo || '').trim();
  if (!logo || logo === LEGACY_R2_LOGO) {
    logo = DEFAULT_LOCAL_LOGO;
  }
  if (/^(https?:\/\/|data:image\/)/i.test(logo)) return logo;
  const backendOrigin = (process.env.BACKEND_PUBLIC_URL || process.env.API_BASE_URL || '').replace(/\/+$/, '');
  if (logo.startsWith('/') && backendOrigin) {
    return `${backendOrigin}${logo}`;
  }
  return logo;
}

function normalizeCompany(company) {
  const c = company ? (company.toObject ? company.toObject() : { ...company }) : {};
  const name = c.companyName || c.name || 'Universal Movers B.V.';
  const email = c.companyEmail || c.email || process.env.SMTP_USER || '';
  const phone = c.companyPhone || c.phone || '';
  const address = c.companyAddress || c.address || '';
  const postalCode = c.companyPostalCode || c.postcode || c.postalCode || '';
  const state = c.companyState || c.state || '';
  const country = c.companyCountry || c.country || '';
  const website = c.companyWebsite || c.website || '';
  const taxNumber = c.companyTaxNumber || c.taxNumber || c.btwNumber || '';
  const vatNumber = c.companyVatNumber || c.vatNumber || taxNumber;
  const regNumber = c.companyRegNumber || c.regNumber || c.kvkNumber || '';
  const iban = c.iban || '';
  const bic = c.bic || '';
  const bankName = c.bankName || '';
  const logoUrl = resolveCompanyLogoUrl(c.logoUrl);

  return {
    ...c,
    companyName: name,
    name,
    companyEmail: email,
    email,
    companyPhone: phone,
    phone,
    companyAddress: address,
    address,
    companyPostalCode: postalCode,
    postcode: postalCode,
    companyState: state,
    state,
    companyCountry: country,
    country,
    companyWebsite: website,
    website,
    companyTaxNumber: taxNumber,
    taxNumber,
    companyVatNumber: vatNumber,
    vatNumber,
    companyRegNumber: regNumber,
    regNumber,
    iban,
    bic,
    bankName,
    logoUrl,
  };
}

/**
 * Normalizes customer details object.
 */
function normalizeCustomer(customer) {
  if (!customer) return {};
  const cust = customer.toObject ? customer.toObject() : { ...customer };
  const firstName = cust.firstName || '';
  const lastName = cust.lastName || '';
  const fullName = cust.name || `${firstName} ${lastName}`.trim() || cust.username || 'Valued Customer';
  const email = cust.email || '';
  const phone = cust.phone || cust.phoneNumber || cust.telephone || cust.mobile || '';
  const address = formatAddressString(cust.address);

  return {
    ...cust,
    firstName: firstName || fullName,
    lastName,
    name: fullName,
    fullName,
    email,
    phone,
    phoneNumber: phone,
    telephone: phone,
    mobile: phone,
    address,
  };
}

/**
 * Renders an email template by substituting dynamic variables and ensuring the Cloudflare R2 logo is used.
 * @param {string} htmlContent - Raw HTML of email template
 * @param {object} context - { company, customer, invoice, job, appointment, data, extraData, link, eventType }
 * @returns {string} Fully parsed and substituted HTML
 */
function renderEmailTemplate(htmlContent, context = {}) {
  if (!htmlContent || typeof htmlContent !== 'string') {
    return '';
  }

  const normalizedComp = normalizeCompany(context.company);
  const normalizedCust = normalizeCustomer(context.customer);
  const inv = context.invoice ? (context.invoice.toObject ? context.invoice.toObject() : { ...context.invoice }) : {};
  const jb = context.job ? (context.job.toObject ? context.job.toObject() : { ...context.job }) : {};
  const appt = context.appointment ? (context.appointment.toObject ? context.appointment.toObject() : { ...context.appointment }) : {};
  const ext = context.extraData || context.data || {};

  const activeLogo = normalizedComp.logoUrl || DEFAULT_R2_LOGO;

  // 1. Automatically replace hardcoded Techbeeps / disabled R2 logo URLs with active logo
  let rendered = htmlContent
    .replace(TECHBEEPS_LOGO_REGEX, activeLogo)
    .replace(LEGACY_R2_LOGO_REGEX, activeLogo);

  const invId = inv._id || inv.id || '';
  // Never expose raw database ObjectId in customer quote acceptance links (UM3-012)
  const tokenIdentifier = inv.capabilityToken || context.capabilityToken || '';
  const acceptQuoteUrl = context.acceptQuoteUrl || context.quoteUrl || context.link || (tokenIdentifier ? `https://universal-movers-front.vercel.app/quotes/accept/${tokenIdentifier}` : 'https://universal-movers-front.vercel.app');
  const otpVal = context.otp || ext.otp || (context.data && context.data.otp) || '';

  // Authoritative financial calculations
  const rawTotal = inv.total !== undefined ? Number(inv.total) : (inv.grandTotal !== undefined ? Number(inv.grandTotal) : 0);
  const balanceDue = inv.balanceDue !== undefined ? Number(inv.balanceDue) : rawTotal;
  const totalPaid = inv.totalPaid !== undefined ? Number(inv.totalPaid) : (inv.paid !== undefined ? Number(inv.paid) : 0);
  const totalCredited = inv.totalCredited !== undefined ? Number(inv.totalCredited) : (inv.credited !== undefined ? Number(inv.credited) : 0);

  // In invoice/payment email templates:
  // "The total balance due is {{currencySymbol}} {{invoice.total}}"
  // If partially paid or balanceDue is explicitly provided, invoice.total displays the outstanding balance due
  const displayedDue = inv.balanceDue !== undefined ? balanceDue.toFixed(2) : (rawTotal ? rawTotal.toFixed(2) : '0.00');
  const displayedOriginalTotal = rawTotal ? rawTotal.toFixed(2) : displayedDue;

  // 2. Prepare comprehensive merged data map
  const data = {
    company: normalizedComp,
    customer: normalizedCust,
    user: context.user || normalizedCust,
    otp: otpVal,
    acceptQuoteUrl: acceptQuoteUrl,
    quoteUrl: acceptQuoteUrl,
    link: acceptQuoteUrl,
    invoice: {
      ...inv,
      index: inv.index || inv.invoiceNumber || inv._id || '',
      id: invId,
      // Total in payment context shows reconciled balance due so template phrase "total balance due is {{invoice.total}}" is truthful
      total: displayedDue,
      amount: displayedDue,
      balanceDue: displayedDue,
      outstandingAmount: displayedDue,
      originalTotal: displayedOriginalTotal,
      totalPaid: totalPaid.toFixed(2),
      totalCredited: totalCredited.toFixed(2),
      paymentStatus: inv.paymentStatus || inv.payment || (balanceDue <= 0 ? 'paid' : (totalPaid > 0 ? 'partially_paid' : 'unpaid')),
      dueDate: formatDutchDate(inv.dueDate || inv.expire_date),
      date: formatDutchDate(inv.date || new Date()),
      acceptQuoteUrl: acceptQuoteUrl,
      quoteUrl: acceptQuoteUrl,
      acceptUrl: acceptQuoteUrl,
    },
    job: {
      ...jb,
      jobNumber: jb.jobNumber || jb.index || jb._id || '',
      jobDate: formatDutchDate(
        (appt.date || appt.appointmentDate || context.date) &&
        String(context.eventType || '').match(/^(SURVEY|MOVE)_(SCHEDULED|RESCHEDULED)$/)
          ? (appt.date || appt.appointmentDate || context.date)
          : (jb.jobDate || jb.date)
      ),
      status: jb.status || '',
      pickupAddress: formatAddressString(jb.load),
      deliveryAddress: formatAddressString(jb.unload),
    },
    appointment: {
      ...appt,
      date: formatDutchDate(appt.date || appt.appointmentDate || context.date),
      time: formatTime(appt.startTime || appt.time || appt.appointmentTime || context.time),
      endTime: formatTime(appt.endTime || context.endTime),
      appointmentType: appt.appointmentType || 'Consultation',
      location: formatAddressString(appt.departureLocation || appt.workLocation || appt.location),
    },
    date: formatDutchDate(appt.date || appt.appointmentDate || context.date || inv.date || jb.jobDate || jb.date),
    time: formatTime(appt.startTime || appt.time || appt.appointmentTime || context.time),
    data: ext,
    extraData: ext,
    code: context.code || (invId ? `/${invId}` : ''),
    currency: context.currency || 'EUR',
    currencySymbol: context.currencySymbol || '€',
  };

  // Direct quick replacements
  rendered = rendered.replace(/{{\s*company\.logoUrl\s*}}/gi, activeLogo);
  rendered = rendered.replace(/{{\s*logoUrl\s*}}/gi, activeLogo);
  rendered = rendered.replace(/{{\s*acceptQuoteUrl\s*}}/gi, acceptQuoteUrl);
  rendered = rendered.replace(/{{\s*quoteUrl\s*}}/gi, acceptQuoteUrl);
  if (otpVal) {
    rendered = rendered.replace(/{{\s*otp\s*}}/gi, otpVal);
    rendered = rendered.replace(/{{\s*data\.otp\s*}}/gi, otpVal);
    rendered = rendered.replace(/{{\s*extraData\.otp\s*}}/gi, otpVal);
  }

  // 3. Replace double curly braces: {{object.property}} or {{property}}
  rendered = rendered.replace(/{{\s*([\w.]+)\s*}}/g, (match, path) => {
    const value = path.split('.').reduce((obj, prop) => {
      if (obj === null || obj === undefined) return undefined;
      return obj[prop];
    }, data);

    if (value !== undefined && value !== null) {
      if (typeof value === 'string') {
        return escapeHtml(value);
      }
      return String(value);
    }
    return '';
  });

  // 4. Remove any unresolved ES6 template syntax like ${...}
  rendered = rendered.replace(/\$\{[^}]*\}/g, '');

  // 5. Eradicate duplicate currency marks like "€ € 881.00"
  rendered = rendered.replace(/([€$£]\s*)+([€$£])/g, '$2');

  return rendered;
}

module.exports = {
  resolveCompanyLogoUrl,
  inlineLocalLogoDataUri,
  prepareSmtpInlineLogos,
  DEFAULT_R2_LOGO,
  DEFAULT_LOCAL_LOGO,
  formatDutchDate,
  formatTime,
  formatAddressString,
  normalizeCompany,
  normalizeCustomer,
  renderEmailTemplate,
  escapeHtml,
};
