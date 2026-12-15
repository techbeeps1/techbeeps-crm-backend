/*
 * Universal Movers - price engine, version 3 (reference implementation)
 * ---------------------------------------------------------------------
 * Plain JavaScript, no dependencies. Same engine as the Universal Movers Price Calculator (English).
 * Purpose: reference for the CRM backend pricing service. Port the logic to the backend;
 * every number must come from the settings (see settings-v3.json), never from code.
 *
 * Main functions:
 *   calc(settings, job)    -> fixed price, hourly-rate indication, cost price, margins, hours, days, warnings
 *   advies(settings, job)  -> advice: best truck type, number of trucks and crew size
 *
 * Settings and job keys are in Dutch (e.g. ploeg = crew, wagen = truck, klus = job, vast = fixed,
 * afgeleid = derived, verkoop = selling price, kosten = cost). The specification lists every key
 * with its English meaning. Keep the keys as they are, so settings JSON stays compatible.
 *
 * Run the tests: node run-tests.js
 */
const DEFAULTS = {
  arbeid: { loon: 16.5, wgl: 30, factor_nd: 1.15, overhead_maand: 2500, decl_uren: 500, kost_modus: 'vast', kost_vast: 30,
    dag_norm: 8, overwerk_pct: 30, overwerk_doorberekenen: true, max_werkdag: 12,
    kost_toeslag: { doordeweeks: 0, zaterdag: 0, zondag: 0, feestdag: 0, avond: 0 } },
  ploeg: { min: 2, max: 6, special_tekort: 'hulp', hulp_uren: 2 },
  tarief: { verhuizer_modus: 'afgeleid', verhuizer_vast: 37.5 },
  prod: { m3_per_manuur: 1.2 },
  adres: { trap_pct: 10, inpandig_pct: 5, verhuislift_pct: 0, loop_drempel: 20, loop_pct: 10, parkeer_pct: 0, smal_pct: 0 },
  extra: { inpak_min: 6, uitpak_min: 5, doos_m3: 0.1 },
  meubels: [
    { id: 'std', naam: 'Standard item', dem: 15, mon: 15 },
    { id: 'bed', naam: 'Double bed', dem: 20, mon: 25 },
    { id: 'kast', naam: 'Large wardrobe', dem: 30, mon: 45 },
    { id: 'bureau', naam: 'Desk', dem: 15, mon: 15 }
  ],
  reis: { per_man: true, voorrij: 0, gratis_km: 0, stop_min: 20, spits_pct: 20,
    max_rijtijd_min: 540, pauze_na_min: 270, pauze_min: 45, pauze_betaald: false,
    hotel: 90, dagvergoeding: 35, marge_op_doorbelast: false },
  internationaal: { douane_kost: 0, douane_verkoop_modus: 'afgeleid', douane_vast: 0, grens_wacht_min: 60 },
  wagens: [
    { id: 'bak', naam: 'Box truck 22 m³', m3: 22, kost_dag: 0, kost_uur: 14, kost_km: 0.30, verkoop_modus: 'afgeleid', verkoop_uur: 25, verkoop_km: 0.5, verkoop_inzet: 103.31, km_incl: 50 },
    { id: 'bak40', naam: 'Box truck 40 m³', m3: 40, kost_dag: 0, kost_uur: 18, kost_km: 0.35, verkoop_modus: 'per_inzet', verkoop_uur: 30, verkoop_km: 0.5, verkoop_inzet: 206.61, km_incl: 50 },
    { id: 'bak60', naam: 'Box truck 60 m³', m3: 60, kost_dag: 0, kost_uur: 22, kost_km: 0.40, verkoop_modus: 'per_inzet', verkoop_uur: 35, verkoop_km: 0.5, verkoop_inzet: 309.92, km_incl: 50 },
    { id: 'bus', naam: 'Van 12 m³', m3: 12, kost_dag: 0, kost_uur: 9, kost_km: 0.20, verkoop_modus: 'afgeleid', verkoop_uur: 15, verkoop_km: 0.35, verkoop_inzet: 60, km_incl: 30 }
  ],
  lift: { kost_uur: 50, verkoop_modus: 'afgeleid', eerste_uur: 139, per_halfuur: 60 },
  materiaal: [ { id: 'autolock', naam: 'Autolock moving box', kost: 2.5, verkoop_modus: 'afgeleid', verkoop: 2.5 } ],
  dozen: { rit_min: 60, rit_km: 30, mannen: 1, wagen: 'bus', verkoop_modus: 'afgeleid', vast_rit: 45 },
  specials: [
    { id: 'piano', naam: 'Upright piano', manuren: 2, mat: 15, min_ploeg: 3, verkoop_modus: 'afgeleid', vast: 150 },
    { id: 'vleugel', naam: 'Grand piano', manuren: 6, mat: 40, min_ploeg: 4, verkoop_modus: 'afgeleid', vast: 450 },
    { id: 'kluis', naam: 'Safe up to 200 kg', manuren: 2, mat: 10, min_ploeg: 3, verkoop_modus: 'afgeleid', vast: 125 },
    { id: 'koelkast', naam: 'American fridge', manuren: 1, mat: 0, min_ploeg: 2, verkoop_modus: 'afgeleid', vast: 60 },
    { id: 'aquarium', naam: 'Large aquarium', manuren: 1.5, mat: 20, min_ploeg: 2, verkoop_modus: 'afgeleid', vast: 95 }
  ],
  diensten: [
    { id: 'lamp', naam: 'Hang a lamp', min: 20, mat: 0, verkoop_modus: 'afgeleid', vast: 25 },
    { id: 'tv', naam: 'Mount a TV on the wall', min: 45, mat: 0, verkoop_modus: 'afgeleid', vast: 60 },
    { id: 'rail', naam: 'Hang a curtain rail', min: 30, mat: 0, verkoop_modus: 'afgeleid', vast: 35 },
    { id: 'afval', naam: 'Waste disposal, per m³', min: 15, mat: 35, verkoop_modus: 'afgeleid', vast: 60 }
  ],
  verzekering: { reserve_pct: 1, premie_pct: 0, certificaat_prijs: 0 },
  taxatie: { meerekenen: true, min_fysiek: 75, min_video: 30, min_foto: 15, km_fysiek: 25, km_kost: 0.25, conversie_pct: 50 },
  toeslag: { doordeweeks: 0, zaterdag: 25, zondag: 75, feestdag: 75, avond: 0, spoed: 0 },
  opslag: { per_m3_maand: 10, handling_m3: 0, min_maanden: 1 },
  comm: { marge: 15, marge_drempel: 10, buffer_fysiek: 5, buffer_video: 10, buffer_foto: 15, min_prijs: 0, min_uren: 3, afronding: 5, btw: 21 },
  profielen: [ { id: 'part', naam: 'Private', incl: true, marge: '' }, { id: 'zak', naam: 'Business', incl: false, marge: '' } ],
  meerwerk: { tolerantie: 10, extra_m3_modus: 'afgeleid', extra_m3_vast: 35, wacht_gratis: 15, wacht_modus: 'afgeleid', wacht_vast: 10, extra_stop: 0 }
};

// Fields every job has, even when not filled in.
// stops: [{ naam (name), soort (type): 'laad' (load) | 'los' (unload), m3, trap (floors via stairs), lift, loop (walking distance m), parkeer (no parking), smal (narrow stairs), omrij_min / omrij_km (detour), kosten (costs €) }]
// venster (time windows): times as 'HH:MM'; empty = no window. land_van / land_naar (origin / destination): 'nl' | 'eu' | 'buiten' (outside the EU).
const KLUS_EXTRA = { extra_stops: 0, stops: [], spits: false, wacht_min: 0, tol: 0, nachten: 0, overnachten: 'auto',
  dozen_leveren: false, dozen_ophalen: false, specials: [], diensten: [], verz_waarde: 0, certificaat: false,
  venster: { laden: { van: '', tot: '' }, lossen: { van: '', tot: '' }, dag: { van: '', tot: '' } },
  land_van: 'nl', land_naar: 'nl', btw_regime: 'auto', btw_buitenland: 21 };

function maakKlus(basis, extra) { return Object.assign(clone(KLUS_EXTRA), basis, extra ? clone(extra) : {}); }
const LEEG_ADRES = { trap: 0, lift: 'geen', loop: 0, parkeer: false, smal: false };

const PRESETS = {
  A: maakKlus({ naam: 'A. Studio, 12 m³', profiel: 'part', taxatie: 'video', tijdstip: 'doordeweeks', spoed: false, m3: 12, ploeg: 2, wagen: 'bak', wagens: 1,
    laad: { trap: 0, lift: 'geen', loop: 0, parkeer: false, smal: false }, los: { trap: 0, lift: 'inpandig', loop: 0, parkeer: false, smal: false },
    meubels: [{ type: 'std', dem: 2, mon: 2 }], inpak: 0, uitpak: 0, route_min: 50, route_km: 30, lift_inzet: false, lift_uren: 2,
    materiaal: [{ id: 'autolock', n: 0 }], derden: 0, opslag_m3: 0, opslag_maanden: 0 }),
  B: maakKlus({ naam: 'B. 3-room apartment, 30 m³', profiel: 'part', taxatie: 'video', tijdstip: 'doordeweeks', spoed: false, m3: 30, ploeg: 3, wagen: 'bak', wagens: 1,
    laad: { trap: 0, lift: 'verhuislift', loop: 0, parkeer: false, smal: false }, los: { trap: 1, lift: 'geen', loop: 0, parkeer: false, smal: false },
    meubels: [{ type: 'std', dem: 4, mon: 4 }], inpak: 0, uitpak: 0, route_min: 60, route_km: 40, lift_inzet: true, lift_uren: 2,
    materiaal: [{ id: 'autolock', n: 0 }], derden: 0, opslag_m3: 0, opslag_maanden: 0 }),
  C: maakKlus({ naam: 'C. Family house, 50 m³', profiel: 'part', taxatie: 'video', tijdstip: 'doordeweeks', spoed: false, m3: 50, ploeg: 4, wagen: 'bak', wagens: 1,
    laad: { trap: 1, lift: 'geen', loop: 0, parkeer: false, smal: false }, los: { trap: 1, lift: 'geen', loop: 25, parkeer: false, smal: false },
    meubels: [{ type: 'std', dem: 6, mon: 6 }], inpak: 20, uitpak: 20, route_min: 75, route_km: 50, lift_inzet: false, lift_uren: 2,
    materiaal: [{ id: 'autolock', n: 20 }], derden: 0, opslag_m3: 0, opslag_maanden: 0 }),
  D: maakKlus({ naam: 'D. Amsterdam → London, 25 m³, with storage', profiel: 'part', taxatie: 'video', tijdstip: 'doordeweeks', spoed: false, m3: 25, ploeg: 3, wagen: 'bak40', wagens: 1,
    laad: { trap: 2, lift: 'geen', loop: 0, parkeer: false, smal: false }, los: { trap: 0, lift: 'geen', loop: 15, parkeer: false, smal: false },
    meubels: [{ type: 'std', dem: 4, mon: 4 }], inpak: 0, uitpak: 0, route_min: 840, route_km: 1080, lift_inzet: false, lift_uren: 2,
    materiaal: [{ id: 'autolock', n: 0 }], derden: 0, opslag_m3: 0, opslag_maanden: 0 },
    { stops: [Object.assign({ naam: 'Storage unit Amstelveen', soort: 'laad', m3: 5, omrij_min: 30, omrij_km: 20, kosten: 0 }, LEEG_ADRES, { loop: 30 })],
      land_van: 'nl', land_naar: 'buiten', tol: 400, venster: { laden: { van: '', tot: '' }, lossen: { van: '09:00', tot: '17:00' }, dag: { van: '', tot: '' } } })
};

const FASE = { laden: 'Loading', lossen: 'Unloading', dag: 'Working day' };
const MSG = {
  marge: (m, d) => `Fixed-price margin ${m}% is below the threshold of ${d}%.`,
  tarief: 'The hourly rate per mover is below the cost price per man-hour.',
  wagen: 'The selling rate of the truck is below its cost price.',
  min: 'The calculated price was below the minimum price; the minimum price has been applied.',
  past: (m3, n, naam, cap) => `The volume (${m3} m³) does not fit in ${n} × ${naam} (${cap} m³). Choose a larger truck, more trucks or charge an extra trip.`,
  dag: (u, max, dagen) => `The job takes ${u} hours, longer than the working day of ${max} hours: plan for ${dagen} days or a larger crew.`,
  rij: (min, max) => `The driving time (${min} min) is longer than the maximum driving time per day (${max} min): choose an overnight stay or plan a second driver.`,
  lokaal: 'Driving there and back every day does not fit within the driving time or the working day. Set Overnight stay to "Automatic" or "Yes".',
  lang: (dagen, nachten, rij) => `Long trip: ${dagen} days and ${nachten} ${nachten === 1 ? 'night' : 'nights'} based on ${rij} ${rij === '1' ? 'hour' : 'hours'} of driving, the maximum driving time per day and the breaks. Hotel and daily allowance are included.`,
  overwerk: (u) => `${u} overtime hours in this job; the overtime rate is included in the cost price.`,
  stopsM3: (s, t, soort) => `The volume at extra ${soort === 'los' ? 'unloading addresses' : 'loading addresses'} (${s} m³) is larger than the total volume (${t} m³).`,
  special: (naam, n, p, hulp, uren) => hulp
    ? `${naam} needs at least ${n} people; the crew is ${p}. ${n - p} ${n - p === 1 ? 'helper' : 'helpers'} × ${uren} ${uren === '1' ? 'hour' : 'hours'} ${n - p === 1 ? 'is' : 'are'} included.`
    : `${naam} needs at least ${n} people; the crew is ${p}. Choose a crew of at least ${n}.`,
  venster: (fase, van, tot, nodig, h, pn, max) => `${fase} does not fit in the time window ${van}–${tot}: ${nodig} ${nodig === '1' ? 'hour' : 'hours'} needed, ${h} ${h === '1' ? 'hour' : 'hours'} available. ` +
    (pn <= max ? `Use a crew of at least ${pn}.` : `Even the largest crew (${max} people) cannot make it: plan a second crew or agree a wider time window.`),
  douane0: 'Customs clearance is needed, but customs costs are set to €0. Enter your customs agent\'s costs under International and customs.',
  tacho: 'International trip: since 1 July 2026 the tachograph and the driving and rest time rules also apply to vans from 2.5 tonnes when transporting for customers.',
  btw: {
    nul: 'VAT 0%: transport from or to a country outside the EU. Keep proof that the goods crossed the border and have your accountant confirm this.',
    verlegd: 'VAT reverse charge: business customer in another EU country. Put the customer\'s VAT number and "VAT reverse charge" on the invoice.',
    buitenland: (p) => `VAT of the country of departure (${p}%), declared through OSS (One-Stop Shop). Have your accountant confirm this.`
  }
};

function clone(o) { return JSON.parse(JSON.stringify(o)); }
function deepMerge(base, over) {
  if (Array.isArray(base)) return Array.isArray(over) ? clone(over) : clone(base);
  if (base && typeof base === 'object') {
    const out = {};
    for (const k of Object.keys(base)) out[k] = deepMerge(base[k], over && typeof over === 'object' ? over[k] : undefined);
    return out;
  }
  return over === undefined ? base : over;
}
const num = v => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const fmt1 = v => (Math.round(v * 10) / 10).toString();

class PricingValidationError extends Error {
  constructor(message, { code = 'VALIDATION_ERROR', field = null, probe = null } = {}) {
    super(message);
    this.name = 'PricingValidationError';
    this.isValidationError = true;
    this.code = code;
    this.field = field;
    this.probe = probe;
  }
}

function isValidClockTime(t) {
  if (t === '' || t === null || t === undefined) return true;
  if (typeof t !== 'string') return false;
  const match = t.match(/^([01]\d|2[0-3]):[0-5]\d$/);
  return !!match;
}

function normalizeStopItem(s) {
  if (!s || typeof s !== 'object') return null;
  const rawType = String(s.soort ?? s.type ?? '').trim().toLowerCase();
  let soort = 'laad';
  if (rawType === 'los' || rawType === 'unload' || rawType === 'unloading') {
    soort = 'los';
  } else if (rawType === 'laad' || rawType === 'load' || rawType === 'loading') {
    soort = 'laad';
  }
  return {
    ...s,
    naam: s.naam ?? s.name ?? s.adres ?? '',
    soort,
    m3: s.m3 ?? 0,
    trap: s.trap ?? s.floor ?? 0,
    lift: s.lift !== undefined ? s.lift : (s.hasElevator ? 'inpandig' : 'geen'),
    loop: s.loop ?? s.walkingDistance ?? 0,
    parkeer: s.parkeer !== undefined ? s.parkeer : Boolean(s.parkingDifficult),
    smal: s.smal !== undefined ? s.smal : Boolean(s.narrowStairs),
    omrij_min: s.omrij_min ?? s.detour_min ?? s.detourMinutes ?? 0,
    omrij_km: s.omrij_km ?? s.detour_km ?? s.detourKm ?? 0,
    kosten: s.kosten ?? s.costs ?? 0,
  };
}

function normalizeJobStops(job) {
  if (!job || typeof job !== 'object') return job;
  const hasStopsArray = Array.isArray(job.stops) && job.stops.length > 0;
  const rawStops = hasStopsArray
    ? job.stops
    : (Array.isArray(job.extra_stops) ? job.extra_stops : []);
  const normalizedStops = rawStops.map(normalizeStopItem).filter(Boolean);
  const extraStopsCount = Array.isArray(job.extra_stops) ? 0 : num(job.extra_stops);
  return {
    ...job,
    stops: normalizedStops,
    extra_stops: extraStopsCount,
  };
}

function normalizeWindowEndpoint(raw, fieldContext = 'venster') {
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return { van: '', tot: '' };
    const m = trimmed.match(/^(.+?)\s*[-–]\s*(.+)$/);
    if (m) {
      return { van: m[1].trim(), tot: m[2].trim() };
    }
    throw new PricingValidationError(
      `Invalid time window format for "${fieldContext}": "${trimmed}". Expected "HH:MM - HH:MM" or { van, tot }.`,
      { code: 'INVALID_TIME_WINDOW', field: fieldContext, probe: 'N16-07' }
    );
  }
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    return {
      van: raw.van ?? raw.from ?? raw.start ?? '',
      tot: raw.tot ?? raw.to ?? raw.end ?? '',
    };
  }
  if (raw !== undefined && raw !== null && raw !== '') {
    throw new PricingValidationError(
      `Invalid time window value for "${fieldContext}". Expected "HH:MM - HH:MM" or { van, tot }.`,
      { code: 'INVALID_TIME_WINDOW', field: fieldContext, probe: 'N16-07' }
    );
  }
  return { van: '', tot: '' };
}

function hasWindowValue(ep) {
  return Boolean(ep && (String(ep.van ?? '').trim() !== '' || String(ep.tot ?? '').trim() !== ''));
}

function assertWindowEndpointValid(ep, fieldContext) {
  if (!ep || typeof ep !== 'object') return;
  if (!isValidClockTime(ep.van)) {
    throw new PricingValidationError(
      `Invalid clock time for window "${fieldContext}.van": "${ep.van}". Expected valid 24h format HH:MM (00:00 to 23:59).`,
      { code: 'INVALID_TIME_WINDOW', field: `${fieldContext}.van`, probe: 'N16-07' }
    );
  }
  if (!isValidClockTime(ep.tot)) {
    throw new PricingValidationError(
      `Invalid clock time for window "${fieldContext}.tot": "${ep.tot}". Expected valid 24h format HH:MM (00:00 to 23:59).`,
      { code: 'INVALID_TIME_WINDOW', field: `${fieldContext}.tot`, probe: 'N16-07' }
    );
  }
}

const KNOWN_WINDOW_OBJECT_KEYS = new Set([
  'laden', 'loading', 'load',
  'lossen', 'unloading', 'unload',
  'dag', 'workingDay', 'working_day', 'workday', 'day',
  'van', 'tot', 'from', 'to', 'start', 'end',
]);

function extractAddressWindow(addrObj, fieldPrefix) {
  if (!addrObj || typeof addrObj !== 'object') return null;
  const rawWin = addrObj.venster ?? addrObj.time_window ?? addrObj.timeWindow ?? addrObj.window;
  if (rawWin === undefined || rawWin === null || rawWin === '') return null;
  const ep = normalizeWindowEndpoint(rawWin, fieldPrefix);
  return hasWindowValue(ep) ? ep : null;
}

function normalizeJobTimeWindows(job) {
  if (!job || typeof job !== 'object') return job;
  const sources = [
    job.time_windows,
    job.timeWindows,
    job.tijdvenster,
    job.vensters,
    job.venster,
  ];

  let laden = { van: '', tot: '' };
  let lossen = { van: '', tot: '' };
  let dag = { van: '', tot: '' };

  for (const [srcName, srcObj] of [
    ['laadadres', job.laadadres],
    ['laad', job.laad],
    ['loadingAddress', job.loadingAddress],
    ['load', job.load],
  ]) {
    const ep = extractAddressWindow(srcObj, `${srcName}.venster`);
    if (ep) laden = ep;
  }

  for (const [srcName, srcObj] of [
    ['losadres', job.losadres],
    ['los', job.los],
    ['unloadingAddress', job.unloadingAddress],
    ['unload', job.unload],
  ]) {
    const ep = extractAddressWindow(srcObj, `${srcName}.venster`);
    if (ep) lossen = ep;
  }

  for (const rawSource of sources) {
    if (!rawSource) continue;
    if (Array.isArray(rawSource)) {
      for (const item of rawSource) {
        if (!item || typeof item !== 'object') continue;
        const k = String(item.key ?? item.type ?? item.phase ?? item.fase ?? '').trim().toLowerCase();
        const ep = normalizeWindowEndpoint(item, k ? `time_windows.${k}` : 'time_windows');
        if (!hasWindowValue(ep)) continue;
        if (k === 'laden' || k === 'loading' || k === 'load') laden = ep;
        else if (k === 'lossen' || k === 'unloading' || k === 'unload') lossen = ep;
        else if (k === 'dag' || k === 'workingday' || k === 'working_day' || k === 'workday' || k === 'day') dag = ep;
        else assertWindowEndpointValid(ep, k ? `time_windows.${k}` : 'time_windows');
      }
    } else if (typeof rawSource === 'string') {
      if (rawSource.trim() !== '') {
        const ep = normalizeWindowEndpoint(rawSource, 'venster');
        if (hasWindowValue(ep)) dag = ep;
      }
    } else if (typeof rawSource === 'object') {
      const rawLaden = rawSource.laden ?? rawSource.loading ?? rawSource.load;
      const rawLossen = rawSource.lossen ?? rawSource.unloading ?? rawSource.unload;
      const rawDag = rawSource.dag ?? rawSource.workingDay ?? rawSource.working_day ?? rawSource.workday ?? rawSource.day;
      if (rawLaden !== undefined) {
        const ep = normalizeWindowEndpoint(rawLaden, 'venster.laden');
        if (hasWindowValue(ep)) laden = ep;
      }
      if (rawLossen !== undefined) {
        const ep = normalizeWindowEndpoint(rawLossen, 'venster.lossen');
        if (hasWindowValue(ep)) lossen = ep;
      }
      if (rawDag !== undefined) {
        const ep = normalizeWindowEndpoint(rawDag, 'venster.dag');
        if (hasWindowValue(ep)) dag = ep;
      }

      const hasDirectEndpoint = ['van', 'tot', 'from', 'to', 'start', 'end'].some(
        (field) => rawSource[field] !== undefined
      );
      if (hasDirectEndpoint && rawLaden === undefined && rawLossen === undefined && rawDag === undefined) {
        const ep = normalizeWindowEndpoint(rawSource, 'venster');
        if (hasWindowValue(ep)) dag = ep;
      }

      for (const [subKey, subVal] of Object.entries(rawSource)) {
        if (KNOWN_WINDOW_OBJECT_KEYS.has(subKey) || subVal === undefined || subVal === null || subVal === '') {
          continue;
        }
        const isEndpointLike =
          typeof subVal === 'string' ||
          (typeof subVal === 'object' &&
            ['van', 'tot', 'from', 'to', 'start', 'end'].some((field) => subVal[field] !== undefined));
        if (isEndpointLike) {
          const ep = normalizeWindowEndpoint(subVal, `venster.${subKey}`);
          if (hasWindowValue(ep)) {
            assertWindowEndpointValid(ep, `venster.${subKey}`);
          }
        }
      }
    }
  }

  let overnachten = job.overnachten;
  if (overnachten === undefined && job.overnight !== undefined) {
    if (job.overnight === true || String(job.overnight).toLowerCase() === 'yes' || String(job.overnight).toLowerCase() === 'ja') {
      overnachten = 'ja';
    } else if (job.overnight === false || String(job.overnight).toLowerCase() === 'no' || String(job.overnight).toLowerCase() === 'nee') {
      overnachten = 'nee';
    } else if (String(job.overnight).toLowerCase() === 'auto') {
      overnachten = 'auto';
    }
  }

  const out = {
    ...job,
    venster: { laden, lossen, dag },
  };
  if (overnachten !== undefined) {
    out.overnachten = overnachten;
  }
  return out;
}

function normalizeJobPayload(job) {
  return normalizeJobTimeWindows(normalizeJobStops(job));
}

/**
 * Step 1: Volume Calculation (V)
 * Formula per PDF (Page 6):
 * V = sum of the furniture (m³ per furniture type, group 6) + boxes × volume per box (group 6: S.extra.doos_m3)
 * or the m³ from the AI scan or from the surveyor.
 *
 * @param {Object} input Job payload or item configuration
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Volume breakdown: { volume, source, furnitureVolume, boxesVolume, boxCount, boxVolumeRate }
 */
function calculateVolume(input, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!input || typeof input !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate volume.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'input',
    });
  }

  // If explicit m3 is provided (surveyor / AI scan / direct input)
  if (input.m3 !== undefined && input.m3 !== null && input.m3 !== '') {
    if (typeof input.m3 === 'string' && (input.m3.trim() === '' || isNaN(Number(input.m3)))) {
      throw new PricingValidationError(`Volume (m3) must be a valid number, received: "${input.m3}"`, {
        code: 'INVALID_VOLUME',
        field: 'm3',
        probe: 'N16-01',
      });
    }
    const val = Number(input.m3);
    if (isNaN(val) || !isFinite(val)) {
      throw new PricingValidationError(`Volume (m3) must be a numeric value, received: ${input.m3}`, {
        code: 'INVALID_VOLUME',
        field: 'm3',
        probe: 'N16-01',
      });
    }
    if (val < 0) {
      throw new PricingValidationError(`Volume (m3) cannot be negative, received: ${val}`, {
        code: 'INVALID_VOLUME',
        field: 'm3',
        probe: 'N16-05',
      });
    }
    return {
      volume: val,
      source: input.volumeSource || 'surveyor_or_ai_scan',
      furnitureVolume: 0,
      boxesVolume: 0,
      boxCount: 0,
      boxVolumeRate: Number(S.extra && S.extra.doos_m3 !== undefined ? S.extra.doos_m3 : 0.1),
    };
  }

  // Otherwise calculate from furniture items + boxes
  let furnitureVolume = 0;
  if (Array.isArray(input.meubels)) {
    for (const item of input.meubels) {
      if (!item) continue;
      let itemM3 = 0;
      if (typeof item.m3 === 'number') {
        itemM3 = item.m3;
      } else {
        const cat = (S.meubels || []).find(m => m.id === item.id || m.id === item.type);
        itemM3 = cat && typeof cat.m3 === 'number' ? cat.m3 : (item.m3 ? Number(item.m3) : 0);
      }
      const count = Number(item.n || item.count || item.qty || 1);
      if (itemM3 > 0 && count > 0) {
        furnitureVolume += itemM3 * count;
      }
    }
  }

  const boxCount = Number(input.inpak || input.dozen || input.boxes || 0);
  const boxVolumeRate = Number(S.extra && S.extra.doos_m3 !== undefined ? S.extra.doos_m3 : 0.1);
  const boxesVolume = Math.max(0, boxCount * boxVolumeRate);

  const totalVolume = Math.round((furnitureVolume + boxesVolume) * 100) / 100;
  return {
    volume: totalVolume,
    source: 'calculated_items_and_boxes',
    furnitureVolume: Math.round(furnitureVolume * 100) / 100,
    boxesVolume: Math.round(boxesVolume * 100) / 100,
    boxCount,
    boxVolumeRate,
  };
}

// 'HH:MM' -> hours as a number; empty or invalid -> null
function tijdU(t) { if (t === '' || t === null || t === undefined) return null; if (typeof t === 'number') return t; const m = String(t).match(/^(\d{1,2}):(\d{2})/); return m ? Number(m[1]) + Number(m[2]) / 60 : null; }
function vensterU(v) { if (!v) return null; const a = tijdU(v.van), b = tijdU(v.tot); if (a === null || b === null || a === b) return null; return b > a ? b - a : b + 24 - a; }

/**
 * Validates a job configuration against the active pricing settings.
 * Enforces all 12 validation probe rules (N16-01 to N16-12) to prevent silent fallbacks or corruption.
 */
function validateJobInput(job, settings, options = {}) {
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job configuration must be a non-null object', {
      code: 'INVALID_JOB_PAYLOAD',
    });
  }

  const S = settings || DEFAULTS;

  // Probe N16-01 & N16-05: Volume (m3) validation
  if (job.m3 === undefined || job.m3 === null || (typeof job.m3 === 'string' && isNaN(Number(job.m3)))) {
    throw new PricingValidationError(
      `Volume (m3) must be a valid number, received: ${JSON.stringify(job.m3)}`,
      { code: 'INVALID_VOLUME', field: 'm3', probe: 'N16-01' }
    );
  }
  const m3Num = Number(job.m3);
  if (!Number.isFinite(m3Num) || isNaN(m3Num)) {
    throw new PricingValidationError(
      `Volume (m3) must be a finite number, received: ${job.m3}`,
      { code: 'INVALID_VOLUME', field: 'm3', probe: 'N16-01' }
    );
  }
  if (m3Num < 0) {
    throw new PricingValidationError(
      `Volume (m3) cannot be negative, received: ${m3Num}`,
      { code: 'INVALID_VOLUME', field: 'm3', probe: 'N16-05' }
    );
  }

  // Probe N16-02 & N16-06: Crew (ploeg) validation
  const checkCrew = !options.skipTruckAndCrew || job.ploeg !== undefined;
  if (checkCrew) {
    if (job.ploeg === undefined || job.ploeg === null || isNaN(Number(job.ploeg))) {
      throw new PricingValidationError(
        `Crew size (ploeg) must be a valid number, received: ${JSON.stringify(job.ploeg)}`,
        { code: 'INVALID_CREW', field: 'ploeg', probe: 'N16-02' }
      );
    }
    const ploegNum = Number(job.ploeg);
    if (!Number.isInteger(ploegNum)) {
      throw new PricingValidationError(
        `Crew size (ploeg) must be an integer, received fractional: ${ploegNum}`,
        { code: 'INVALID_CREW_INTEGER', field: 'ploeg', probe: 'N16-06' }
      );
    }
    if (ploegNum < 1) {
      throw new PricingValidationError(
        `Crew size (ploeg) must be at least 1, received: ${ploegNum}`,
        { code: 'INVALID_CREW', field: 'ploeg', probe: 'N16-02' }
      );
    }
  }

  // Probe N16-03: Truck (wagen) validation
  const checkTruck = !options.skipTruckAndCrew || job.wagen !== undefined;
  if (checkTruck) {
    if (!job.wagen || typeof job.wagen !== 'string') {
      throw new PricingValidationError(
        `Truck ID (wagen) is required and must be a string`,
        { code: 'INVALID_TRUCK', field: 'wagen', probe: 'N16-03' }
      );
    }
    const truckList = Array.isArray(S.wagens) ? S.wagens : [];
    const matchedTruck = truckList.find(w => w.id === job.wagen);
    if (!matchedTruck) {
      throw new PricingValidationError(
        `Unknown truck id: "${job.wagen}". Available trucks: ${truckList.map(w => w.id).join(', ')}`,
        { code: 'UNKNOWN_TRUCK', field: 'wagen', probe: 'N16-03' }
      );
    }
  }

  // Probe N16-04: VAT Regime (btw_regime) validation
  if (job.btw_regime !== undefined && job.btw_regime !== null) {
    const allowedRegimes = ['auto', 'nl', 'nul', 'verlegd', 'buitenland'];
    if (!allowedRegimes.includes(job.btw_regime)) {
      throw new PricingValidationError(
        `Unknown VAT regime: "${job.btw_regime}". Allowed regimes: ${allowedRegimes.join(', ')}`,
        { code: 'UNKNOWN_VAT_REGIME', field: 'btw_regime', probe: 'N16-04' }
      );
    }
  }

  // Probe N16-07: Clock format validation in time windows (HH:MM 00:00 - 23:59)
  if (job.venster && typeof job.venster === 'object') {
    for (const key of ['laden', 'lossen', 'dag']) {
      const win = job.venster[key];
      if (win && typeof win === 'object') {
        if (!isValidClockTime(win.van)) {
          throw new PricingValidationError(
            `Invalid clock time for window "${key}.van": "${win.van}". Expected valid 24h format HH:MM (00:00 to 23:59).`,
            { code: 'INVALID_TIME_WINDOW', field: `venster.${key}.van`, probe: 'N16-07' }
          );
        }
        if (!isValidClockTime(win.tot)) {
          throw new PricingValidationError(
            `Invalid clock time for window "${key}.tot": "${win.tot}". Expected valid 24h format HH:MM (00:00 to 23:59).`,
            { code: 'INVALID_TIME_WINDOW', field: `venster.${key}.tot`, probe: 'N16-07' }
          );
        }
      }
    }
  }

  // Probe N16-08: Same-day booking chronological window feasibility
  if (job.venster && job.venster.laden && job.venster.lossen) {
    const lVan = tijdU(job.venster.laden.van);
    const lTot = tijdU(job.venster.laden.tot);
    const uVan = tijdU(job.venster.lossen.van);
    const uTot = tijdU(job.venster.lossen.tot);
    const isExplicitMultiDay = job.overnachten === 'ja' || (Number(job.nachten) > 0);
    if (!isExplicitMultiDay && lVan !== null && uVan !== null) {
      if (uVan < lVan || (lTot !== null && uVan < lTot)) {
        throw new PricingValidationError(
          `Same-day booking requires chronological feasibility: unloading window (${job.venster.lossen.van || ''}-${job.venster.lossen.tot || ''}) cannot precede loading window (${job.venster.laden.van || ''}-${job.venster.laden.tot || ''}).`,
          { code: 'CHRONOLOGICAL_WINDOW_CONFLICT', field: 'venster', probe: 'N16-08' }
        );
      }
    }
  }

  // Probe N16-11: Catalogue material ID validation
  if (Array.isArray(job.materiaal)) {
    const matList = Array.isArray(S.materiaal) ? S.materiaal : [];
    for (let i = 0; i < job.materiaal.length; i++) {
      const item = job.materiaal[i];
      if (item && item.id && (item.n === undefined || Number(item.n) > 0)) {
        const found = matList.find(m => m.id === item.id);
        if (!found) {
          throw new PricingValidationError(
            `Unknown material item ID: "${item.id}" at index ${i}. Available materials: ${matList.map(m => m.id).join(', ')}`,
            { code: 'UNKNOWN_MATERIAL', field: `materiaal[${i}].id`, probe: 'N16-11' }
          );
        }
      }
    }
  }

  // Probe N16-12: Commercial profile validation
  if (job.profiel !== undefined && job.profiel !== null) {
    const profList = Array.isArray(S.profielen) ? S.profielen : [];
    const foundProf = profList.find(p => p.id === job.profiel);
    if (!foundProf) {
      throw new PricingValidationError(
        `Unknown commercial profile id: "${job.profiel}". Available profiles: ${profList.map(p => p.id).join(', ')}`,
        { code: 'UNKNOWN_PROFILE', field: 'profiel', probe: 'N16-12' }
      );
    }
  }

  return true;
}

function kostManuur(S) {
  const a = S.arbeid;
  const afg = num(a.loon) * (1 + num(a.wgl) / 100) * num(a.factor_nd) + (num(a.decl_uren) > 0 ? num(a.overhead_maand) / num(a.decl_uren) : 0);
  return { afgeleid: afg, waarde: a.kost_modus === 'vast' ? num(a.kost_vast) : afg };
}
function loonkostUur(S) { return num(S.arbeid.loon) * (1 + num(S.arbeid.wgl) / 100); }
function margeVan(S, profielId) {
  const p = S.profielen.find(x => x.id === profielId) || S.profielen[0];
  const m = (p && p.marge !== '' && p.marge !== null && p.marge !== undefined) ? num(p.marge) : num(S.comm.marge);
  return Math.min(m, 95) / 100;
}
function tariefVerhuizer(S, profielId) {
  const m = margeVan(S, profielId);
  return S.tarief.verhuizer_modus === 'vast' ? num(S.tarief.verhuizer_vast) : kostManuur(S).waarde / (1 - m);
}
function adresFactor(ad, S) {
  const f = S.adres; ad = ad || {}; let x = 1 + num(f.trap_pct) / 100 * num(ad.trap);
  if (ad.lift === 'inpandig') x += num(f.inpandig_pct) / 100;
  if (ad.lift === 'verhuislift') x += num(f.verhuislift_pct) / 100;
  if (num(ad.loop) > num(f.loop_drempel)) x += num(f.loop_pct) / 100;
  if (ad.parkeer) x += num(f.parkeer_pct) / 100;
  if (ad.smal) x += num(f.smal_pct) / 100;
  return x;
}

/**
 * Step 2: Loading and Unloading Hours
 * Formula per PDF (Page 7):
 * Each address counts with the volume loaded or unloaded there, times that address's factor (5).
 * Main loading address = V − the volume at extra loading addresses;
 * Main unloading address = V − the volume at extra unloading addresses.
 * Working hours = (sum of the loading side + sum of the unloading side) ÷ 2 ÷ productivity (4).
 * Without extra stops this equals V ÷ productivity × the average of the two address factors.
 * Address factor = 1 + stairs per floor × floors + lift + walking distance + parking + narrow stairs (5).
 *
 * @param {Object} job Job payload with laad, los, stops, m3
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Detailed breakdown of address factors, weighted volumes and loading/unloading hours
 */
function calculateLoadingUnloadingHours(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  job = normalizeJobStops(job);
  const volInfo = calculateVolume(job, S);
  const m3 = volInfo.volume;
  const P = Math.max(num(S.prod.m3_per_manuur), 0.01);

  const fA = adresFactor(job.laad, S);
  const fB = adresFactor(job.los, S);

  let stopLaadM3 = 0, stopLosM3 = 0, stopLaadW = 0, stopLosW = 0;
  const stops = (job.stops || []).filter(Boolean);
  const stopsDetails = [];

  for (const s of stops) {
    const fs = adresFactor(s, S);
    const v = Math.max(0, num(s.m3));
    if (s.soort === 'los') {
      stopLosM3 += v;
      stopLosW += v * fs;
    } else {
      stopLaadM3 += v;
      stopLaadW += v * fs;
    }
    stopsDetails.push({
      naam: s.naam || '',
      soort: s.soort || 'laad',
      m3: v,
      factor: Math.round(fs * 1000) / 1000,
      weightedVolume: Math.round(v * fs * 100) / 100,
    });
  }

  const hoofdLaad = Math.max(0, m3 - stopLaadM3);
  const hoofdLos = Math.max(0, m3 - stopLosM3);

  const laadW = hoofdLaad * fA + stopLaadW;
  const losW = hoofdLos * fB + stopLosW;

  const totalWeightedVolume = (laadW + losW) / 2;
  const workingHours = totalWeightedVolume / P;

  const averageFactor = stops.length === 0 ? (fA + fB) / 2 : totalWeightedVolume / (m3 || 1);

  return {
    volume: m3,
    productivity: P,
    factorLoading: Math.round(fA * 1000) / 1000,
    factorUnloading: Math.round(fB * 1000) / 1000,
    averageFactor: Math.round(averageFactor * 1000) / 1000,
    mainLoadingVolume: Math.round(hoofdLaad * 100) / 100,
    mainUnloadingVolume: Math.round(hoofdLos * 100) / 100,
    loadingSideWeighted: Math.round(laadW * 100) / 100,
    unloadingSideWeighted: Math.round(losW * 100) / 100,
    workingHours: Math.round(workingHours * 1000) / 1000,
    stops: stopsDetails,
  };
}

/**
 * Step 3: Extra Hours (Disassembly, Assembly & Packing)
 * Formula per PDF (Page 7):
 * (Disassembly and assembly minutes per furniture type × pieces + packing and unpacking minutes × boxes) ÷ 60 (group 6).
 *
 * @param {Object} job Job payload with meubels, inpak, uitpak
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Detailed breakdown: disassemblyMinutes, assemblyMinutes, packingMinutes, unpackingMinutes, totalMinutes, extraHours
 */
function calculateExtraHours(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate extra hours.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  let disassemblyMinutes = 0;
  let assemblyMinutes = 0;
  const furnitureBreakdown = [];

  for (const item of (job.meubels || [])) {
    if (!item) continue;
    const cat = (S.meubels || []).find(y => y.id === item.type || y.id === item.id);
    const demMinutesPerPiece = cat ? num(cat.dem) : (item.demMin ? num(item.demMin) : 0);
    const monMinutesPerPiece = cat ? num(cat.mon) : (item.monMin ? num(item.monMin) : 0);

    const demCount = num(item.dem);
    const monCount = num(item.mon);

    const itemDemMin = demCount * demMinutesPerPiece;
    const itemMonMin = monCount * monMinutesPerPiece;

    disassemblyMinutes += itemDemMin;
    assemblyMinutes += itemMonMin;

    furnitureBreakdown.push({
      id: item.type || item.id,
      name: cat ? cat.naam : (item.name || item.id || 'Custom item'),
      disassemblyPieces: demCount,
      disassemblyRateMinutes: demMinutesPerPiece,
      disassemblyMinutes: itemDemMin,
      assemblyPieces: monCount,
      assemblyRateMinutes: monMinutesPerPiece,
      assemblyMinutes: itemMonMin,
    });
  }

  const packingRate = S.extra && S.extra.inpak_min !== undefined ? num(S.extra.inpak_min) : 6;
  const unpackingRate = S.extra && S.extra.uitpak_min !== undefined ? num(S.extra.uitpak_min) : 5;

  const packingBoxes = num(job.inpak);
  const unpackingBoxes = num(job.uitpak);

  const packingMinutes = packingBoxes * packingRate;
  const unpackingMinutes = unpackingBoxes * unpackingRate;

  const totalMinutes = disassemblyMinutes + assemblyMinutes + packingMinutes + unpackingMinutes;
  const extraHours = totalMinutes / 60;

  return {
    disassemblyMinutes,
    assemblyMinutes,
    packingMinutes,
    unpackingMinutes,
    packingBoxes,
    unpackingBoxes,
    packingRateMinutesPerBox: packingRate,
    unpackingRateMinutesPerBox: unpackingRate,
    totalMinutes,
    extraHours,
    furnitureBreakdown,
  };
}
function wagenModus(w) { return w.verkoop_modus === 'vast' ? 'uur_km' : (w.verkoop_modus || 'afgeleid'); }
// truck cost and selling price: hours = deployed hours per truck, km per truck, days = deployment days
function wagenPrijs(w, n, uren, urenB, km, kmVerkoop, dagen, m) {
  const kost = n * (num(w.kost_dag) * dagen + num(w.kost_uur) * uren + num(w.kost_km) * km);
  const mod = wagenModus(w);
  let verkoopVast, verkoopUur;
  if (mod === 'uur_km') {
    verkoopVast = n * (num(w.verkoop_uur) * uren + num(w.verkoop_km) * kmVerkoop);
    verkoopUur = n * (num(w.verkoop_uur) * urenB + num(w.verkoop_km) * kmVerkoop);
  } else if (mod === 'per_inzet') {
    verkoopVast = verkoopUur = n * (num(w.verkoop_inzet) * dagen + Math.max(0, km - num(w.km_incl)) * num(w.verkoop_km));
  } else {
    verkoopVast = kost / (1 - m);
    verkoopUur = n * (num(w.kost_dag) * dagen + num(w.kost_uur) * urenB + num(w.kost_km) * kmVerkoop) / (1 - m);
  }
  return { kost, verkoopVast, verkoopUur, modus: mod };
}
// largest minimum crew required by the special items in this job
function minPloegSpecials(S, K) {
  let n = 0, naam = '';
  for (const x of (K.specials || [])) { const t = (S.specials || []).find(y => y.id === x.id); if (!t || !num(x.n)) continue; if (num(t.min_ploeg) > n) { n = num(t.min_ploeg); naam = t.naam; } }
  return { n, naam };
}

/**
 * Step 4: Special Items, Handyman Services & Auto-Helpers
 * Formula per PDF (Page 7):
 * Pieces × man-hours per special item (group 7) + pieces × minutes per service ÷ 60 (group 8).
 * These hours count towards the duration; cost and price are listed separately.
 * If an item needs more people than the crew (minimum crew, group 7), the engine adds helpers:
 * shortfall × hours per job (group 2: S.ploeg.hulp_uren).
 * If group 2 is set to warn only, there is no helper, only a warning.
 *
 * @param {Object} job Job payload with specials, diensten, ploeg, profiel
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete breakdown of specials, services, auto-helpers, minimum crew and costs
 */
function calculateSpecialItemsAndServices(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate special items and services.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const prof = S.profielen.find(p => p.id === job.profiel) || S.profielen[0];
  const m = margeVan(S, prof ? prof.id : 'part');
  const kM = kostManuur(S).waarde;
  const ploeg = Math.max(1, Math.round(num(job.ploeg || 2)));

  let spU = 0, spKost = 0, spVerkoop = 0;
  const spLijst = [];

  for (const x of (job.specials || [])) {
    if (!x || !num(x.n)) continue;
    const t = (S.specials || []).find(y => y.id === x.id);
    if (!t) continue;

    const count = num(x.n);
    const u = count * num(t.manuren);
    spU += u;

    const kost = u * kM + count * num(t.mat);
    const vk = t.verkoop_modus === 'vast' ? count * num(t.vast) : kost / (1 - m);

    spKost += kost;
    spVerkoop += vk;
    spLijst.push({
      id: t.id,
      name: t.naam,
      count,
      hours: u,
      minCrew: num(t.min_ploeg),
      materialCost: count * num(t.mat),
      cost: Math.round(kost * 100) / 100,
      selling: Math.round(vk * 100) / 100,
      mode: t.verkoop_modus || 'afgeleid',
    });
  }

  let dnU = 0, dnKost = 0, dnVerkoop = 0;
  const dnLijst = [];

  for (const x of (job.diensten || [])) {
    if (!x || !num(x.n)) continue;
    const t = (S.diensten || []).find(y => y.id === x.id);
    if (!t) continue;

    const count = num(x.n);
    const u = count * num(t.min) / 60;
    dnU += u;

    const kost = u * kM + count * num(t.mat);
    const vk = t.verkoop_modus === 'vast' ? count * num(t.vast) : kost / (1 - m);

    dnKost += kost;
    dnVerkoop += vk;
    dnLijst.push({
      id: t.id,
      name: t.naam,
      count,
      minutes: count * num(t.min),
      hours: Math.round(u * 1000) / 1000,
      materialCost: count * num(t.mat),
      cost: Math.round(kost * 100) / 100,
      selling: Math.round(vk * 100) / 100,
      mode: t.verkoop_modus || 'afgeleid',
    });
  }

  // Check largest minimum crew requirement
  const minSp = minPloegSpecials(S, job);
  const shortfall = Math.max(0, minSp.n - ploeg);
  const isWarnOnly = S.ploeg.special_tekort === 'waarschuw';
  const helperHours = (!isWarnOnly && shortfall > 0) ? shortfall * num(S.ploeg.hulp_uren) : 0;
  const helperCost = helperHours * kM;
  const helperSelling = helperCost / (1 - m);

  return {
    specialItems: spLijst,
    totalSpecialHours: spU,
    totalSpecialCost: spKost,
    totalSpecialSelling: spVerkoop,
    services: dnLijst,
    totalServiceHours: dnU,
    totalServiceCost: dnKost,
    totalServiceSelling: dnVerkoop,
    largestMinimumCrewItem: minSp.naam || null,
    minimumCrewRequired: minSp.n,
    crew: ploeg,
    crewShortfall: shortfall,
    isWarnOnly,
    helpersCount: !isWarnOnly ? shortfall : 0,
    helperHoursPerShortfall: num(S.ploeg.hulp_uren),
    helperHours: Math.round(helperHours * 1000) / 1000,
    helperCost: Math.round(helperCost * 100) / 100,
    helperSelling: Math.round(helperSelling * 100) / 100,
  };
}

/**
 * Step 5: Waiting, Stops, Detours, Customs Border & Rush Hour
 * Formula per PDF (Page 7):
 * Waiting time = waiting minutes + number of extra stops × fixed time per stop (group 9)
 *               + border crossings with customs × waiting time at the border (group 11).
 * Drive time = (route minutes + detour minutes of the stops) × 1.2 in rush hour (group 9).
 * Route km = route km + detour km of the stops.
 *
 * @param {Object} job Job payload with wacht_min, extra_stops, stops, land_van, land_naar, route_min, route_km, spits
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete breakdown of stops, detours, waiting hours, rush hour driving and total route km
 */
function calculateTravelWaitingAndStops(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate travel and stops.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }
  job = normalizeJobStops(job);

  const stops = (job.stops || []).filter(Boolean);
  const nStops = stops.length + num(job.extra_stops);

  let omrijMin = 0;
  let omrijKm = 0;
  let stopKosten = 0;
  for (const s of stops) {
    omrijMin += num(s.omrij_min);
    omrijKm += num(s.omrij_km);
    stopKosten += num(s.kosten);
  }

  const intl = S.internationaal || {};
  const douaneN = (job.land_van === 'buiten' ? 1 : 0) + (job.land_naar === 'buiten' ? 1 : 0);
  const borderWaitingMinutesPerCrossing = num(intl.grens_wacht_min !== undefined ? intl.grens_wacht_min : 60);
  const grensMin = douaneN * borderWaitingMinutesPerCrossing;
  const grensU = grensMin / 60;

  const fixedTimePerStopMin = num(S.reis && S.reis.stop_min !== undefined ? S.reis.stop_min : 20);
  const stopsWaitingMin = nStops * fixedTimePerStopMin;
  const clientWaitingMin = num(job.wacht_min);

  const totalWaitingMinutes = clientWaitingMin + stopsWaitingMin + grensMin;
  const totalWaitingHours = totalWaitingMinutes / 60;

  const spitsPct = num(S.reis && S.reis.spits_pct !== undefined ? S.reis.spits_pct : 20);
  const spitsMultiplier = job.spits ? 1 + spitsPct / 100 : 1.0;

  const baseRouteMinutes = num(job.route_min);
  const effectiveDrivingMinutes = (baseRouteMinutes + omrijMin) * spitsMultiplier;
  const effectiveDrivingHours = effectiveDrivingMinutes / 60;

  const baseRouteKm = num(job.route_km);
  const totalRouteKm = baseRouteKm + omrijKm;

  return {
    clientWaitingMinutes: clientWaitingMin,
    extraStopsCount: nStops,
    fixedTimePerStopMinutes: fixedTimePerStopMin,
    stopsWaitingMinutes: stopsWaitingMin,
    borderCrossingsCount: douaneN,
    borderWaitingMinutesPerCrossing,
    borderWaitingMinutes: grensMin,
    borderWaitingHours: grensU,
    totalWaitingMinutes,
    totalWaitingHours,
    baseRouteMinutes,
    detourMinutes: omrijMin,
    isRushHour: !!job.spits,
    rushHourMultiplier: spitsMultiplier,
    effectiveDrivingMinutes,
    effectiveDrivingHours,
    baseRouteKm,
    detourKm: omrijKm,
    totalRouteKm: Math.round(totalRouteKm * 100) / 100,
    stopCosts: stopKosten,
  };
}

/**
 * Step 6: Driver Rest & Breaks (EU Regulation 561/2006)
 * Formula per PDF (Page 7):
 * Per driving day a 45-minute break for each started block of 4.5 hours of driving, the last block not counted (group 10).
 * A driving day of 4.8 hours therefore has one break.
 * Breaks count as man-hours only if pay breaks is ON (group 10: S.reis.pauze_betaald).
 *
 * @param {number} drivingMinutes Total driving minutes
 * @param {number} [days=1] Number of operating driving days
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete breakdown of breaks per day, total break hours, and paid/unpaid status
 */
function calculateDriverBreaks(drivingMinutes, days = 1, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  const totalMin = Math.max(0, num(drivingMinutes));
  const numDays = Math.max(1, Math.round(num(days || 1)));
  const minPerDay = totalMin / numDays;

  const pauzeNa = Math.max(30, num(S.reis && S.reis.pauze_na_min !== undefined ? S.reis.pauze_na_min : 270));
  const pauzeDuurMin = num(S.reis && S.reis.pauze_min !== undefined ? S.reis.pauze_min : 45);
  const pauzeDuurHours = pauzeDuurMin / 60;

  // EU Reg 561/2006: started block of pauzeNa (4.5h), last block not counted
  const breaksPerDay = Math.max(0, Math.ceil(minPerDay / pauzeNa - 1e-9) - 1);
  const totalBreaks = breaksPerDay * numDays;
  const breakHoursPerDay = breaksPerDay * pauzeDuurHours;
  const totalBreakHours = totalBreaks * pauzeDuurHours;

  const isPaid = !!(S.reis && S.reis.pauze_betaald);

  return {
    totalDrivingMinutes: Math.round(totalMin * 100) / 100,
    totalDrivingHours: Math.round((totalMin / 60) * 1000) / 1000,
    days: numDays,
    drivingMinutesPerDay: Math.round(minPerDay * 100) / 100,
    drivingHoursPerDay: Math.round((minPerDay / 60) * 1000) / 1000,
    breakIntervalMinutes: pauzeNa,
    breakDurationMinutes: pauzeDuurMin,
    breakDurationHours: pauzeDuurHours,
    breaksPerDay,
    totalBreaks,
    breakHoursPerDay: Math.round(breakHoursPerDay * 1000) / 1000,
    totalBreakHours: Math.round(totalBreakHours * 1000) / 1000,
    isPaid,
  };
}
// VAT treatment: 'nl' (Dutch rate) | 'nul' (0%) | 'verlegd' (reverse charge) | 'buitenland' (country of departure, OSS)
function btwRegime(K, prof) {
  if (K.btw_regime && K.btw_regime !== 'auto') return K.btw_regime;
  if (K.land_van === 'buiten' || K.land_naar === 'buiten') return 'nul';
  if (K.land_van === 'eu' && prof.incl) return 'buitenland';
  return 'nl';
}

// modus: 'nee' = return every day, 'ja' = drive the route once with overnight stays
function calcCore(S, K, f, modus) {
  K = normalizeJobPayload(K);
  modus = modus === 'ja' ? 'ja' : 'nee';
  const prof = S.profielen.find(p => p.id === K.profiel) || S.profielen[0];
  const m = margeVan(S, prof.id);
  const regime = btwRegime(K, prof);
  const btw = regime === 'nl' ? num(S.comm.btw) / 100 : regime === 'buitenland' ? num(K.btw_buitenland) / 100 : 0;
  const incl = !!prof.incl;
  const P = Math.max(num(S.prod.m3_per_manuur), 0.01);
  const ploeg = Math.max(1, Math.round(num(K.ploeg)));
  const fA = adresFactor(K.laad, S), fB = adresFactor(K.los, S);
  // loading and unloading, per address in proportion to the volume loaded or unloaded there
  const volInfo = calculateVolume(K, S);
  const m3 = volInfo.volume;
  let stopLaadM3 = 0, stopLosM3 = 0, stopLaadW = 0, stopLosW = 0, omrijMin = 0, omrijKm = 0, stopKosten = 0;
  const stops = (K.stops || []).filter(Boolean);
  for (const s of stops) {
    const fs = adresFactor(s, S), v = Math.max(0, num(s.m3));
    if (s.soort === 'los') { stopLosM3 += v; stopLosW += v * fs; } else { stopLaadM3 += v; stopLaadW += v * fs; }
    omrijMin += num(s.omrij_min); omrijKm += num(s.omrij_km); stopKosten += num(s.kosten);
  }
  const hoofdLaad = Math.max(0, m3 - stopLaadM3), hoofdLos = Math.max(0, m3 - stopLosM3);
  const laadW = hoofdLaad * fA + stopLaadW, losW = hoofdLos * fB + stopLosW;
  const ll = (laadW + losW) / 2 / P * f;
  const nStops = stops.length + num(K.extra_stops);
  const extraInfo = calculateExtraHours(K, S);
  const extra = extraInfo.extraHours;
  const { disassemblyMinutes: demMin, assemblyMinutes: monMin, packingMinutes: inpakMin, unpackingMinutes: uitpakMin } = extraInfo;
  const kM = kostManuur(S).waarde, loonK = loonkostUur(S);
  // special items and services: own time and own price
  const specialsInfo = calculateSpecialItemsAndServices(K, S);
  const spU = specialsInfo.totalSpecialHours, spKost = specialsInfo.totalSpecialCost, spVerkoop = specialsInfo.totalSpecialSelling, spLijst = specialsInfo.specialItems;
  const dnU = specialsInfo.totalServiceHours, dnKost = specialsInfo.totalServiceCost, dnVerkoop = specialsInfo.totalServiceSelling, dnLijst = specialsInfo.services;
  const minSp = { n: specialsInfo.minimumCrewRequired, naam: specialsInfo.largestMinimumCrewItem };
  const tekort = specialsInfo.crewShortfall;
  const hulpU = specialsInfo.helperHours, hulpKost = specialsInfo.helperCost, hulpVerkoop = specialsInfo.helperSelling;
  // international: customs and waiting at the border
  const intl = S.internationaal || {};
  const travelStopsInfo = calculateTravelWaitingAndStops(K, S);
  const douaneN = travelStopsInfo.borderCrossingsCount;
  const douaneKost = douaneN * num(intl.douane_kost);
  const douaneVerkoop = intl.douane_verkoop_modus === 'vast' ? douaneN * num(intl.douane_vast) : douaneKost / (1 - m);
  const grensU = travelStopsInfo.borderWaitingHours;
  // time on site (crew elapsed time, without driving)
  const wachtU = travelStopsInfo.totalWaitingHours;
  const werk = ll + extra;
  const werkU = (werk + spU + dnU) / ploeg + wachtU;
  // driving, breaks and days
  const rijMin = travelStopsInfo.effectiveDrivingMinutes;
  const rijU = travelStopsInfo.effectiveDrivingHours;
  const routeKm = travelStopsInfo.totalRouteKm;
  const pauzeNa = Math.max(30, num(S.reis.pauze_na_min)), pauzeDuur = num(S.reis.pauze_min) / 60;
  const pauzesPerDag = minDag => Math.max(0, Math.ceil(minDag / pauzeNa - 1e-9) - 1);
  const maxRij = Math.max(60, num(S.reis.max_rijtijd_min));
  const V = K.venster || {};
  const hDag = vensterU(V.dag);
  const maxDag = Math.max(1, Math.min(num(S.arbeid.max_werkdag) || 24, hDag || Infinity));
  let dagen, doorloop, reisU, pauzeU, km, lokaalOnhaalbaar = false;
  if (modus === 'ja') {
    let d = Math.max(1, Math.ceil(rijMin / maxRij - 1e-9), Math.ceil((werkU + rijU) / maxDag - 1e-9));
    for (let i = 0; i < 5; i++) { const pz = d * pauzesPerDag(rijMin / d) * pauzeDuur; const d2 = Math.max(d, Math.ceil((werkU + rijU + pz) / maxDag - 1e-9)); if (d2 === d) break; d = d2; }
    dagen = d; pauzeU = dagen * pauzesPerDag(rijMin / dagen) * pauzeDuur;
    reisU = rijU; doorloop = werkU + rijU + pauzeU; km = routeKm;
  } else {
    const pzDag = pauzesPerDag(rijMin) * pauzeDuur;
    const cap = maxDag - rijU - pzDag;
    lokaalOnhaalbaar = rijMin > maxRij || cap < 1;
    dagen = Math.max(1, Math.ceil(werkU / Math.max(cap, 1) - 1e-9));
    pauzeU = dagen * pzDag; reisU = rijU * dagen; doorloop = werkU + dagen * (rijU + pzDag); km = routeKm * dagen;
  }
  const reis = reisU * (S.reis.per_man ? ploeg : 1);
  const pauzeMan = S.reis.pauze_betaald ? pauzeU * ploeg : 0;
  const betaald = doorloop - (S.reis.pauze_betaald ? 0 : pauzeU);
  const overPerManDag = Math.max(0, betaald / dagen - num(S.arbeid.dag_norm));
  const overU = overPerManDag * ploeg * dagen;
  const manBasis = werk + wachtU * ploeg + reis + pauzeMan;
  const man = manBasis + spU + dnU + hulpU;
  // time windows: loading and unloading at the main address must fit in their window
  const laadManU = hoofdLaad * fA / 2 / P * f + demMin / 60 + inpakMin / 60 + spU / 2;
  const losManU = hoofdLos * fB / 2 / P * f + monMin / 60 + uitpakMin / 60 + spU / 2 + dnU;
  const vensters = [];
  for (const [key, manU] of [['laden', laadManU], ['lossen', losManU]]) {
    const h = vensterU(V[key]); if (h === null) continue;
    const nodig = manU / ploeg;
    vensters.push({ key, van: V[key].van, tot: V[key].tot, h, nodig, ok: nodig <= h + 1e-9, ploegNodig: Math.max(1, Math.ceil(manU / h - 1e-9)) });
  }
  if (hDag !== null) vensters.push({ key: 'dag', van: V.dag.van, tot: V.dag.tot, h: hDag, nodig: doorloop / dagen, ok: true, ploegNodig: 0 });
  // labour (base, without special items, services and helpers)
  const tKost = num((S.arbeid.kost_toeslag || {})[K.tijdstip]) / 100;
  const kArbeid = manBasis * kM;
  const kOverwerk = overU * loonK * num(S.arbeid.overwerk_pct) / 100;
  const kTijdToeslag = man * loonK * tKost;
  // trucks
  const w = S.wagens.find(x => x.id === K.wagen) || S.wagens[0];
  const nW = Math.max(1, Math.round(num(K.wagens || 1)));
  const kmVerkoop = Math.max(0, km - num(S.reis.gratis_km));
  const wagUren = doorloop;
  const wagUrenB = Math.max(wagUren, num(S.comm.min_uren));
  const wg = wagenPrijs(w, nW, wagUren, wagUrenB, km, kmVerkoop, dagen, m);
  // furniture lift
  const liftU = K.lift_inzet ? num(K.lift_uren) : 0;
  const liftKost = liftU * num(S.lift.kost_uur);
  const halfHours = Math.ceil(Math.max(0, liftU - 1) * 2 - 1e-9);
  const liftVerkoop = !K.lift_inzet ? 0 : (S.lift.verkoop_modus === 'vast' ? num(S.lift.eerste_uur) + halfHours * num(S.lift.per_halfuur) : liftKost / (1 - m));
  // materials
  let matKost = 0, matVerkoop = 0;
  for (const x of (K.materiaal || [])) { const it = S.materiaal.find(y => y.id === x.id); if (!it) continue; matKost += num(x.n) * num(it.kost); matVerkoop += num(x.n) * (it.verkoop_modus === 'vast' ? num(it.verkoop) : num(it.kost) / (1 - m)); }
  // box delivery and collection
  const ritten = (K.dozen_leveren ? 1 : 0) + (K.dozen_ophalen ? 1 : 0);
  const dz = S.dozen || {}; const bus = S.wagens.find(x => x.id === dz.wagen) || w;
  const dozenKost = ritten * (num(dz.mannen) * num(dz.rit_min) / 60 * kM + num(bus.kost_uur) * num(dz.rit_min) / 60 + num(bus.kost_km) * num(dz.rit_km));
  const dozenVerkoop = dz.verkoop_modus === 'vast' ? ritten * num(dz.vast_rit) : dozenKost / (1 - m);
  // pass-through costs: third parties, costs per stop, tolls and ferry, accommodation, insurance premium
  const nachten = num(K.nachten) > 0 ? num(K.nachten) : (modus === 'ja' ? dagen - 1 : 0);
  const verblijf = nachten * ploeg * num(S.reis.hotel) + (nachten > 0 ? (nachten + 1) * ploeg * num(S.reis.dagvergoeding) : 0);
  const premie = num(K.verz_waarde) * num(S.verzekering.premie_pct) / 100;
  const doorbelast = num(K.derden) + stopKosten + num(K.tol) + verblijf + premie;
  const doorbelastVerkoop = S.reis.marge_op_doorbelast ? doorbelast / (1 - m) : doorbelast;
  const certificaat = K.certificaat ? num(S.verzekering.certificaat_prijs) : 0;
  // survey: acquisition cost per won job
  const tx = S.taxatie || {};
  const txMin = num(tx['min_' + K.taxatie]);
  const txKost = tx.meerekenen ? (txMin / 60 * kM + (K.taxatie === 'fysiek' ? num(tx.km_fysiek) * num(tx.km_kost) : 0)) / Math.max(0.05, num(tx.conversie_pct) / 100) : 0;
  // cost price
  const kostZonderReserve = kArbeid + kOverwerk + kTijdToeslag + hulpKost + wg.kost + liftKost + matKost + dozenKost + spKost + dnKost + douaneKost + doorbelast + txKost;
  const reserve = kostZonderReserve * num(S.verzekering.reserve_pct) / 100;
  const kost = kostZonderReserve + reserve;
  // risk buffer on the uncertain working hours
  const kWerk = werk * kM + werk / ploeg * num(w.kost_uur) * nW;
  const bufPct = num(S.comm['buffer_' + K.taxatie]);
  const buffer = bufPct / 100 * kWerk;
  // timing surcharge (selling price)
  const tPct = num(S.toeslag[K.tijdstip]) + (K.spoed ? num(S.toeslag.spoed) : 0), t = tPct / 100;
  const voorrij = num(S.reis.voorrij);
  // fixed price: labour with buffer and margin + every component at its own selling price
  const arbeidVast = (kArbeid + kOverwerk + kTijdToeslag + buffer) / (1 - m);
  const toeslagVast = t * kArbeid / (1 - m);
  const overigVast = (txKost + reserve) / (1 - m);
  const onderdelen = wg.verkoopVast + liftVerkoop + matVerkoop + dozenVerkoop + spVerkoop + dnVerkoop + hulpVerkoop + douaneVerkoop + doorbelastVerkoop + certificaat + voorrij;
  const vastExRaw = arbeidVast + toeslagVast + overigVast + onderdelen;
  // hourly rate
  const tm = tariefVerhuizer(S, prof.id);
  const manB = Math.max(manBasis, num(S.comm.min_uren) * ploeg);
  const overVerkoop = S.arbeid.overwerk_doorberekenen ? overU * tm * num(S.arbeid.overwerk_pct) / 100 : 0;
  const uurArbeid = manB * tm * (1 + t) + overVerkoop + hulpU * tm;
  const uurEx = uurArbeid + wg.verkoopUur + liftVerkoop + matVerkoop + dozenVerkoop + spVerkoop + dnVerkoop + douaneVerkoop + doorbelastVerkoop + certificaat + voorrij;
  return { prof, m, regime, btw, incl, P, ploeg, fA, fB, ll, extra, werk, spU, dnU, wachtU, werkU, rijMin, rijU, routeKm, reis, man, manBasis, doorloop, dagen, overU, kM, loonK,
    modus, overnacht: modus === 'ja', lokaalOnhaalbaar, pauzeU, maxDag, stops, nStops, stopLaadM3, stopLosM3, stopKosten, omrijMin, omrijKm, vensters,
    minSp, tekort, hulpU, hulpKost, hulpVerkoop, douaneN, douaneKost, douaneVerkoop, grensU,
    kArbeid, kOverwerk, kTijdToeslag, w, nW, km, kmVerkoop, wg, wagUren, liftU, liftKost, liftVerkoop, matKost, matVerkoop,
    ritten, dozenKost, dozenVerkoop, spKost, spVerkoop, spLijst, dnKost, dnVerkoop, dnLijst, nachten, verblijf, premie, doorbelast, doorbelastVerkoop, certificaat,
    txKost, reserve, kost, kWerk, bufPct, buffer, tPct, t, voorrij, arbeidVast, toeslagVast, overigVast, onderdelen, vastExRaw, tm, manB, overVerkoop, uurArbeid, uurEx,
    volumeInfo: volInfo, m3 };
}

/**
 * Step 7: Duration, Days and Overnight Stays
 * Formula per PDF (Page 7):
 * Time on site = (working hours + extra hours + special items + services) ÷ crew + waiting time.
 * Working day = maximum working day (12 h, group 1), or shorter if the job has a time window for the whole working day.
 * Two ways of working:
 * a. Return every day: days = time on site ÷ (working day − drive time − breaks), rounded up. Drive time, breaks and km count every day.
 * b. Drive through with overnight stays: the route once. Days = larger of drive time ÷ max driving time per day (9 h, group 10)
 *    and (time on site + drive time + breaks) ÷ working day, rounded up. Nights = days − 1, unless specified.
 * c. Automatic (default): return every day if the job fits in one day. Otherwise the way with the lowest cost price;
 *    overnight if returning every day is impossible.
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Full comparison between return-daily vs overnight and the chosen strategy
 */
function calculateDurationAndDays(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate duration and days.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }
  job = normalizeJobPayload(job);

  const resNee = calcCore(S, job, 1, 'nee');
  const resJa = calcCore(S, job, 1, 'ja');

  const chosenModus = kiesModus(S, job);
  const activeCore = chosenModus === 'ja' ? resJa : resNee;

  return {
    timeOnSiteHours: Math.round(activeCore.werkU * 1000) / 1000,
    maxWorkingDayHours: activeCore.maxDag,
    chosenMode: chosenModus,
    isOvernight: chosenModus === 'ja',
    days: activeCore.dagen,
    nights: activeCore.nachten,
    elapsedHours: Math.round(activeCore.doorloop * 1000) / 1000,
    totalDriveKm: activeCore.km,
    breakHours: Math.round(activeCore.pauzeU * 1000) / 1000,
    hotelRate: num(S.reis.hotel),
    dailyAllowanceRate: num(S.reis.dagvergoeding),
    accommodationCost: activeCore.verblijf,
    singleDayReturn: {
      days: resNee.dagen,
      feasible: !resNee.lokaalOnhaalbaar,
      elapsedHours: Math.round(resNee.doorloop * 1000) / 1000,
      costPrice: Math.round(resNee.kost * 100) / 100,
      totalKm: resNee.km,
    },
    overnightStay: {
      days: resJa.dagen,
      nights: resJa.nachten,
      elapsedHours: Math.round(resJa.doorloop * 1000) / 1000,
      costPrice: Math.round(resJa.kost * 100) / 100,
      totalKm: resJa.km,
      accommodationCost: resJa.verblijf,
    },
  };
}

/**
 * Step 8: Time Windows Feasibility & Crew Recommendation
 * Formula per PDF (Page 7):
 * Time at main loading address = (loading volume × address factor ÷ 2 ÷ productivity + disassembly + packing + half of special items) ÷ crew.
 * Time at main unloading address = (unloading volume × address factor ÷ 2 ÷ productivity + assembly + unpacking + half of special items + services) ÷ crew.
 * If time > window: warns and gives minimum crew = ceil(man-hours ÷ window).
 *
 * @param {Object} job Job payload with venster, laad, los, meubels, inpak, uitpak, specials, diensten
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Feasibility breakdown per window and minimum crew recommendation
 */
function calculateTimeWindows(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate time windows.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }
  job = normalizeJobPayload(job);

  const volInfo = calculateVolume(job, S);
  const m3 = volInfo.volume;
  const P = Math.max(num(S.prod.m3_per_manuur), 0.01);
  const ploeg = Math.max(1, Math.round(num(job.ploeg || 2)));
  const fA = adresFactor(job.laad, S), fB = adresFactor(job.los, S);

  let stopLaadM3 = 0, stopLosM3 = 0;
  for (const s of (job.stops || []).filter(Boolean)) {
    if (s.soort === 'los') stopLosM3 += Math.max(0, num(s.m3));
    else stopLaadM3 += Math.max(0, num(s.m3));
  }
  const hoofdLaad = Math.max(0, m3 - stopLaadM3), hoofdLos = Math.max(0, m3 - stopLosM3);

  const extraInfo = calculateExtraHours(job, S);
  const specialsInfo = calculateSpecialItemsAndServices(job, S);

  const demMin = extraInfo.disassemblyMinutes;
  const monMin = extraInfo.assemblyMinutes;
  const inpakMin = extraInfo.packingMinutes;
  const uitpakMin = extraInfo.unpackingMinutes;
  const spU = specialsInfo.totalSpecialHours;
  const dnU = specialsInfo.totalServiceHours;

  const laadManU = hoofdLaad * fA / 2 / P + demMin / 60 + inpakMin / 60 + spU / 2;
  const losManU = hoofdLos * fB / 2 / P + monMin / 60 + uitpakMin / 60 + spU / 2 + dnU;

  const V = job.venster || {};
  const windows = [];

  for (const [key, manU] of [['laden', laadManU], ['lossen', losManU]]) {
    const win = V[key];
    const h = vensterU(win);
    if (h === null) continue;
    const nodig = manU / ploeg;
    const ok = nodig <= h + 1e-9;
    const ploegNodig = Math.max(1, Math.ceil(manU / h - 1e-9));
    windows.push({
      key,
      label: key === 'laden' ? 'Loading' : 'Unloading',
      from: win ? win.van : '',
      to: win ? win.tot : '',
      windowHours: Math.round(h * 1000) / 1000,
      manHoursNeeded: Math.round(manU * 1000) / 1000,
      crewElapsedHours: Math.round(nodig * 1000) / 1000,
      feasible: ok,
      minimumCrewRecommended: ploegNodig,
      shortfallHours: ok ? 0 : Math.round((nodig - h) * 1000) / 1000,
    });
  }

  const hDag = vensterU(V.dag);
  if (hDag !== null) {
    windows.push({
      key: 'dag',
      label: 'Working Day Window',
      from: V.dag ? V.dag.van : '',
      to: V.dag ? V.dag.tot : '',
      windowHours: Math.round(hDag * 1000) / 1000,
      feasible: true,
      minimumCrewRecommended: ploeg,
    });
  }

  const allFeasible = windows.every(w => w.feasible);

  return {
    windows,
    allFeasible,
    crew: ploeg,
    loadingManHours: Math.round(laadManU * 1000) / 1000,
    unloadingManHours: Math.round(losManU * 1000) / 1000,
  };
}

/**
 * Step 9: Travel Hours and Mileage
 * Formula per PDF (Page 8):
 * Drive time (× days when returning every day), times the crew if that setting is on (group 9).
 * Breaks count as man-hours only if pay breaks is on (group 10).
 * Total distance = route km + detour km (× days when returning every day).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Travel hours and mileage breakdown
 */
function calculateTravelHoursAndMileage(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate travel hours and mileage.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const travelStops = calculateTravelWaitingAndStops(job, S);
  const durDays = calculateDurationAndDays(job, S);
  const ploeg = Math.max(1, Math.round(num(job.ploeg || 2)));
  const days = durDays.days;
  const isOvernight = durDays.isOvernight;

  const oneWayDriveHours = travelStops.effectiveDrivingHours;
  const oneWayDistanceKm = travelStops.totalRouteKm;

  const totalTravelHoursVehicle = isOvernight ? oneWayDriveHours : oneWayDriveHours * days;
  const totalDistanceKm = isOvernight ? oneWayDistanceKm : oneWayDistanceKm * days;

  const perMan = !!(S.reis && S.reis.per_man);
  const paidTravelManHours = totalTravelHoursVehicle * (perMan ? ploeg : 1);

  const pauzeInfo = calculateDriverBreaks(travelStops.effectiveDrivingMinutes, days, S);
  const paidBreakManHours = pauzeInfo.isPaid ? pauzeInfo.totalBreakHours * ploeg : 0;

  return {
    days,
    isOvernight,
    crew: ploeg,
    oneWayDriveHours: Math.round(oneWayDriveHours * 1000) / 1000,
    oneWayDistanceKm: Math.round(oneWayDistanceKm * 100) / 100,
    totalDistanceKm: Math.round(totalDistanceKm * 100) / 100,
    totalTravelHoursVehicle: Math.round(totalTravelHoursVehicle * 1000) / 1000,
    perManSetting: perMan,
    paidTravelManHours: Math.round(paidTravelManHours * 1000) / 1000,
    totalBreakHours: pauzeInfo.totalBreakHours,
    isPaidBreaks: pauzeInfo.isPaid,
    paidBreakManHours: Math.round(paidBreakManHours * 1000) / 1000,
    totalPaidTravelAndBreaks: Math.round((paidTravelManHours + paidBreakManHours) * 1000) / 1000,
  };
}

/**
 * Step 10: Overtime and Wage Surcharges
 * Formula per PDF (Page 8):
 * Overtime = per person per day the paid hours above normal working day (8 h), × crew × days.
 * Cost = overtime × hourly wage × (1 + employer costs) × 30% (group 1).
 * Timing wage surcharge = all man-hours × hourly wage × (1 + employer costs) × timing surcharge % (group 1).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Overtime and timing wage surcharges breakdown
 */
function calculateOvertimeAndWageSurcharges(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate overtime and surcharges.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const loon = num(S.arbeid.loon);
  const wgl = num(S.arbeid.wgl) / 100;
  const loonkost = loon * (1 + wgl);
  const dagNorm = Math.max(1, num(S.arbeid.dag_norm || 8));
  const overwerkPct = num(S.arbeid.overwerk_pct || 30) / 100;

  const modus = kiesModus(S, job);
  const core = calcCore(S, job, 1, modus);
  const overU = core.overU;
  const kOverwerk = overU * loonkost * overwerkPct;

  const tKost = num((S.arbeid.kost_toeslag || {})[job.tijdstip || 'doordeweeks']) / 100;
  const kTijdToeslag = core.man * loonkost * tKost;

  return {
    grossHourlyWage: loon,
    employerCostsPercent: wgl * 100,
    hourlyWageInclEmployerCosts: Math.round(loonkost * 100) / 100,
    normalWorkingDayHours: dagNorm,
    overtimeSurchargePercent: overwerkPct * 100,
    days: core.dagen,
    crew: core.ploeg,
    totalManHours: Math.round(core.man * 1000) / 1000,
    overtimeHours: Math.round(overU * 1000) / 1000,
    overtimeWageCost: Math.round(kOverwerk * 100) / 100,
    timingType: job.tijdstip || 'doordeweeks',
    timingWageSurchargePercent: tKost * 100,
    timingWageCost: Math.round(kTijdToeslag * 100) / 100,
    totalSurchargesCost: Math.round((kOverwerk + kTijdToeslag) * 100) / 100,
  };
}

/**
 * Step 11: Truck Calculations (3 Modes)
 * Formula per PDF (Page 8-9):
 * Vehicles in settings: Bus 12 m³, Box 22 m³, Box 40 m³, Truck 60 m³.
 * Cost = count × (cost_day × days + cost_hour × hours + cost_km × driven_km).
 * 3 Selling modes:
 * 1. Derived ('afgeleid'): cost ÷ (1 - margin).
 * 2. Per hour/km ('uur_km'): count × (price_hour × hours + price_km × (km - free_km)).
 * 3. Fixed deployment ('per_inzet'): count × (fixed_rate × days + max(0, km - included_km) × price_km).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete truck pricing and deployment breakdown
 */
function calculateTruckPricing(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate truck pricing.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const m = margeVan(S, job.profiel || 'particulier');
  const w = S.wagens.find(x => x.id === job.wagen) || S.wagens[0];
  const nW = Math.max(1, Math.round(num(job.wagens || 1)));

  let wagUren = 0;
  let dagen = 1;
  if (job.doorloop !== undefined && job.doorloop !== null) {
    wagUren = num(job.doorloop);
    dagen = Math.max(1, Math.round(num(job.dagen || 1)));
  } else {
    const dur = calculateDurationAndDays(job, S);
    wagUren = num(dur.elapsedHours || dur.durationHours || 0);
    dagen = dur.days || 1;
  }

  const wagUrenB = Math.max(wagUren, num(S.comm.min_uren));

  let km = 0;
  if (job.km !== undefined && job.km !== null) {
    km = num(job.km);
  } else {
    const travel = calculateTravelHoursAndMileage(job, S);
    km = travel.totalDistanceKm;
  }

  const gratisKm = num(S.reis.gratis_km);
  const kmVerkoop = Math.max(0, km - gratisKm);

  const wg = wagenPrijs(w, nW, wagUren, wagUrenB, km, kmVerkoop, dagen, m);
  const totalCap = nW * num(w.m3);
  const isOverloaded = num(job.m3) > totalCap;

  return {
    truckId: w.id,
    truckName: w.naam,
    capacityM3: num(w.m3),
    trucksCount: nW,
    totalCapacityM3: totalCap,
    isOverloaded,
    mode: wg.modus,
    costPerDay: num(w.kost_dag),
    costPerHour: num(w.kost_uur),
    costPerKm: num(w.kost_km),
    sellingPerHour: num(w.verkoop_uur),
    sellingPerKm: num(w.verkoop_km),
    sellingPerDeployment: num(w.verkoop_inzet),
    includedKmPerDeployment: num(w.km_incl),
    durationHours: Math.round(wagUren * 1000) / 1000,
    minCommercialHours: num(S.comm.min_uren),
    billableCommercialHours: Math.round(wagUrenB * 1000) / 1000,
    totalKm: km,
    freeKm: gratisKm,
    billableKm: kmVerkoop,
    days: dagen,
    cost: Math.round(wg.kost * 100) / 100,
    fixedSellingPrice: Math.round(wg.verkoopVast * 100) / 100,
    hourlySellingPrice: Math.round(wg.verkoopUur * 100) / 100,
  };
}

/**
 * Step 12: External Furniture Lift, Materials & Box Trips
 * Formula per PDF (Page 9):
 * Furniture lift: first hour + per started half hour beyond 1st hour, or cost ÷ (1 - margin).
 * Moving materials: item count × unit price.
 * Box delivery/pickup: delivery + collection trips × fixed rate per trip (or cost ÷ (1 - margin)).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} External lift, materials and box delivery/collection breakdown
 */
function calculateLiftMaterialsAndBoxTrips(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate lift and materials.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const m = margeVan(S, job.profiel || 'particulier');
  const kM = kostManuur(S).waarde;

  // 1. Furniture Lift
  const liftU = job.lift_inzet ? num(job.lift_uren) : 0;
  const liftKost = liftU * num(S.lift.kost_uur);
  const halfHours = Math.ceil(Math.max(0, liftU - 1) * 2 - 1e-9);
  const liftVerkoop = !job.lift_inzet
    ? 0
    : S.lift.verkoop_modus === 'vast'
    ? num(S.lift.eerste_uur) + halfHours * num(S.lift.per_halfuur)
    : liftKost / (1 - m);

  // 2. Materials
  let matKost = 0, matVerkoop = 0;
  const items = [];
  for (const x of (job.materiaal || [])) {
    const it = S.materiaal.find(y => y.id === x.id);
    if (!it) continue;
    const n = num(x.n);
    const c = n * num(it.kost);
    const p = n * (it.verkoop_modus === 'vast' ? num(it.verkoop) : num(it.kost) / (1 - m));
    matKost += c;
    matVerkoop += p;
    items.push({
      id: it.id,
      name: it.naam,
      count: n,
      unitCost: num(it.kost),
      unitSelling: num(it.verkoop),
      mode: it.verkoop_modus,
      totalCost: Math.round(c * 100) / 100,
      totalSelling: Math.round(p * 100) / 100,
    });
  }

  // 3. Box Delivery & Collection
  const ritten = (job.dozen_leveren ? 1 : 0) + (job.dozen_ophalen ? 1 : 0);
  const dz = S.dozen || {};
  const bus = S.wagens.find(x => x.id === dz.wagen) || S.wagens.find(x => x.id === job.wagen) || S.wagens[0];
  const dozenKost = ritten * (
    num(dz.mannen) * num(dz.rit_min) / 60 * kM +
    num(bus.kost_uur) * num(dz.rit_min) / 60 +
    num(bus.kost_km) * num(dz.rit_km)
  );
  const dozenVerkoop = dz.verkoop_modus === 'vast'
    ? ritten * num(dz.vast_rit)
    : dozenKost / (1 - m);

  return {
    lift: {
      used: !!job.lift_inzet,
      hours: liftU,
      costPerHour: num(S.lift.kost_uur),
      firstHourPrice: num(S.lift.eerste_uur),
      extraHalfHourPrice: num(S.lift.per_halfuur),
      mode: S.lift.verkoop_modus,
      cost: Math.round(liftKost * 100) / 100,
      sellingPrice: Math.round(liftVerkoop * 100) / 100,
    },
    materials: {
      items,
      totalCost: Math.round(matKost * 100) / 100,
      totalSellingPrice: Math.round(matVerkoop * 100) / 100,
    },
    boxTrips: {
      tripsCount: ritten,
      deliver: !!job.dozen_leveren,
      collect: !!job.dozen_ophalen,
      vanId: dz.wagen,
      fixedPricePerTrip: num(dz.vast_rit),
      mode: dz.verkoop_modus,
      cost: Math.round(dozenKost * 100) / 100,
      sellingPrice: Math.round(dozenVerkoop * 100) / 100,
    },
    totalComponentsCost: Math.round((liftKost + matKost + dozenKost) * 100) / 100,
    totalComponentsSellingPrice: Math.round((liftVerkoop + matVerkoop + dozenVerkoop) * 100) / 100,
  };
}

/**
 * Step 13: Pass-Through Costs & Insurance
 * Formula per PDF (Page 10):
 * Pass-through = third parties + stop costs + tolls/ferries + accommodation + insurance premium.
 * Selling price = pass-through (no markup by default, group 5: marge_op_doorbelast toggleable).
 * Insurance certificate = fixed fee (group 10).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Pass-through costs, accommodation and insurance breakdown
 */
function calculatePassThroughCostsAndInsurance(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate pass-through costs.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }
  job = normalizeJobStops(job);

  const m = margeVan(S, job.profiel || 'particulier');
  const ploeg = Math.max(1, Math.round(num(job.ploeg || 2)));

  // Extra stops costs
  let stopKosten = 0;
  for (const s of (job.stops || [])) {
    stopKosten += num(s.kosten);
  }

  // Accommodation
  let nachten = 0;
  if (job.nachten !== undefined && num(job.nachten) > 0) {
    nachten = num(job.nachten);
  } else {
    const dur = calculateDurationAndDays(job, S);
    if (dur.isOvernight) {
      nachten = Math.max(0, dur.days - 1);
    }
  }

  const hotelRate = num(S.reis.hotel);
  const allowanceRate = num(S.reis.dagvergoeding);
  const hotelCost = nachten * ploeg * hotelRate;
  const allowanceCost = nachten > 0 ? (nachten + 1) * ploeg * allowanceRate : 0;
  const verblijf = hotelCost + allowanceCost;

  // Insurance
  const verzWaarde = num(job.verz_waarde);
  const premiePct = num(S.verzekering.premie_pct);
  const premie = verzWaarde * premiePct / 100;
  const certificaat = job.certificaat ? num(S.verzekering.certificaat_prijs) : 0;

  // Pass-through costs
  const derden = num(job.derden);
  const tol = num(job.tol);
  const doorbelast = derden + stopKosten + tol + verblijf + premie;
  const doorbelastVerkoop = S.reis.marge_op_doorbelast ? doorbelast / (1 - m) : doorbelast;

  return {
    thirdPartyCost: derden,
    tollAndFerryCost: tol,
    stopCosts: stopKosten,
    accommodation: {
      nights: nachten,
      crew: ploeg,
      hotelRatePerPersonNight: hotelRate,
      dailyAllowancePerPersonDay: allowanceRate,
      hotelCost: Math.round(hotelCost * 100) / 100,
      dailyAllowanceCost: Math.round(allowanceCost * 100) / 100,
      totalAccommodationCost: Math.round(verblijf * 100) / 100,
    },
    insurance: {
      goodsValue: verzWaarde,
      premiumPercent: premiePct,
      premiumCost: Math.round(premie * 100) / 100,
      certificatePrice: certificaat,
    },
    markupOnPassThroughEnabled: !!S.reis.marge_op_doorbelast,
    totalPassThroughCost: Math.round(doorbelast * 100) / 100,
    totalPassThroughSelling: Math.round(doorbelastVerkoop * 100) / 100,
    totalWithCertificateSelling: Math.round((doorbelastVerkoop + certificaat) * 100) / 100,
  };
}

/**
 * Step 14: Survey Costs Calculation
 * Formula per PDF (Page 10):
 * Survey costs amortized per won job = (survey minutes / 60 × labour rate + car mileage) ÷ conversion rate (50%).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Survey acquisition cost breakdown
 */
function calculateSurveyCosts(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate survey costs.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const tx = S.taxatie || {};
  const kM = kostManuur(S).waarde;
  const taxatieType = job.taxatie || 'geen';
  const txMin = num(tx['min_' + taxatieType]);
  const txLaborCost = (txMin / 60) * kM;
  const txMileageKm = taxatieType === 'fysiek' ? num(tx.km_fysiek) : 0;
  const txMileageCost = taxatieType === 'fysiek' ? txMileageKm * num(tx.km_kost) : 0;
  const conversionRate = Math.max(0.05, num(tx.conversie_pct) / 100);
  const isIncluded = !!tx.meerekenen;
  const txKost = isIncluded ? (txLaborCost + txMileageCost) / conversionRate : 0;

  return {
    surveyType: taxatieType,
    isIncluded,
    surveyMinutes: txMin,
    laborCostPerSurvey: Math.round(txLaborCost * 100) / 100,
    mileageKm: txMileageKm,
    mileageCostPerSurvey: Math.round(txMileageCost * 100) / 100,
    conversionRatePercent: num(tx.conversie_pct),
    surveyCostPerWonJob: Math.round(txKost * 100) / 100,
  };
}

/**
 * Step 15: Total Cost Price & 1% Damage Reserve
 * Formula per PDF (Page 10):
 * Cost price = sum of all direct cost components + 1% damage reserve (group 10).
 * Risk buffer = percentage on uncertain working hours (labour + truck on site).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete direct cost sheet and damage reserve breakdown
 */
function calculateTotalCostPrice(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate total cost price.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const modus = kiesModus(S, job);
  const core = calcCore(S, job, 1, modus);
  const kostZonderReserve = core.kost - core.reserve;
  const reservePct = num(S.verzekering.reserve_pct);

  return {
    directCosts: {
      baseLabour: Math.round(core.kArbeid * 100) / 100,
      overtimeLabour: Math.round(core.kOverwerk * 100) / 100,
      timingWageSurcharges: Math.round(core.kTijdToeslag * 100) / 100,
      autoHelpers: Math.round(core.hulpKost * 100) / 100,
      trucks: Math.round(core.wg.kost * 100) / 100,
      furnitureLift: Math.round(core.liftKost * 100) / 100,
      materials: Math.round(core.matKost * 100) / 100,
      boxTrips: Math.round(core.dozenKost * 100) / 100,
      specialItems: Math.round(core.spKost * 100) / 100,
      handymanServices: Math.round(core.dnKost * 100) / 100,
      customs: Math.round(core.douaneKost * 100) / 100,
      passThroughAndAccommodation: Math.round(core.doorbelast * 100) / 100,
      surveyAmortization: Math.round(core.txKost * 100) / 100,
    },
    subtotalCostBeforeReserve: Math.round(kostZonderReserve * 100) / 100,
    damageReservePercent: reservePct,
    damageReserveAmount: Math.round(core.reserve * 100) / 100,
    totalCostPrice: Math.round(core.kost * 100) / 100,
    workRiskBufferPercent: core.bufPct,
    workRiskBufferAmount: Math.round(core.buffer * 100) / 100,
  };
}

/**
 * Step 16: Timing Surcharges (Selling Markup)
 * Formula per PDF (Page 11):
 * Surcharge % = timing surcharge % (group 6: Saturday +25%, Sunday +75%, evening +25%) + rush % (if rush, group 6).
 * Timing selling surcharge = surcharge % × base labour cost ÷ (1 - margin).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Timing surcharges selling breakdown
 */
function calculateTimingSellingSurcharges(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate timing surcharges.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const m = margeVan(S, job.profiel || 'particulier');
  const tijdstip = job.tijdstip || 'doordeweeks';
  const toeslagPct = num((S.toeslag || {})[tijdstip]);
  const spoedPct = job.spoed ? num((S.toeslag || {}).spoed) : 0;
  const totalTimingPct = toeslagPct + spoedPct;
  const t = totalTimingPct / 100;

  const modus = kiesModus(S, job);
  const core = calcCore(S, job, 1, modus);
  const kArbeid = core.kArbeid;
  const toeslagVast = t * kArbeid / (1 - m);

  return {
    timingType: tijdstip,
    timingSurchargePercent: toeslagPct,
    isRush: !!job.spoed,
    rushSurchargePercent: spoedPct,
    totalTimingPercent: totalTimingPct,
    baseLabourCost: Math.round(kArbeid * 100) / 100,
    commercialMarginPercent: Math.round(m * 1000) / 10,
    timingSellingSurcharge: Math.round(toeslagVast * 100) / 100,
  };
}

/**
 * Step 17: VAT Regimes (Dutch, OSS, Reverse Charge, 0%)
 * Formula per PDF (Page 11-12):
 * 1. Dutch domestic: 21% standard VAT.
 * 2. Non-EU export/import: 0% VAT.
 * 3. EU B2C moving (OSS): VAT rate of departure country (e.g. 21% NL, 19% DE, 20% FR).
 * 4. EU B2B reverse charge: 0% VAT ("btw verlegd").
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} VAT regime breakdown and invoice requirements
 */
function calculateVatRegime(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate VAT regime.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const prof = S.profielen.find(p => p.id === (job.profiel || 'particulier')) || S.profielen[0];
  const regime = btwRegime(job, prof);
  const vatRate = regime === 'nl' ? num(S.comm.btw) : regime === 'buitenland' ? num(job.btw_buitenland) : 0;

  let vatDescription = '';
  let invoiceNotice = '';
  if (regime === 'nl') {
    vatDescription = `Standard Dutch VAT (${vatRate}%)`;
    invoiceNotice = `Standard 21% VAT applied for domestic relocation within the Netherlands.`;
  } else if (regime === 'nul') {
    vatDescription = '0% VAT (Non-EU Transport)';
    invoiceNotice = 'VAT 0%: transport from or to a country outside the EU. Keep export/import customs proof.';
  } else if (regime === 'buitenland') {
    vatDescription = `OSS VAT (${vatRate}% Departure Country)`;
    invoiceNotice = `VAT of the country of departure (${vatRate}%), declared through OSS (One-Stop Shop).`;
  } else if (regime === 'verlegd') {
    vatDescription = 'VAT Reverse Charge (0%)';
    invoiceNotice = 'VAT reverse charge: business customer in another EU country. Quote customer VAT ID on invoice.';
  }

  return {
    regime,
    vatRatePercent: vatRate,
    isConsumerInclusive: !!prof.incl,
    isReverseCharge: regime === 'verlegd',
    isOss: regime === 'buitenland',
    isNonEuZeroRate: regime === 'nul',
    isDomesticDutch: regime === 'nl',
    vatDescription,
    invoiceNotice,
  };
}

/**
 * Step 18: Fixed Price Comprehensive Formula
 * Formula per PDF (Page 11):
 * Labour with buffer & margin: (labour cost + overtime + timing wage cost + buffer) ÷ (1 - margin).
 * Timing selling surcharge: timing % × labour cost ÷ (1 - margin).
 * Survey & damage reserve: (survey cost + damage reserve) ÷ (1 - margin).
 * Components: trucks + lift + materials + boxes + specials + services + customs + pass-through + cert + call-out.
 * Minimum price floor + commercial upward rounding (e.g. €5).
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Complete fixed price calculation breakdown
 */
function calculateFixedPrice(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate fixed price.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const modus = kiesModus(S, job);
  const core = calcCore(S, job, 1, modus);
  const r = afronden(S, core);

  const totalVat = Math.round((r.vastEx * core.btw) * 100) / 100;
  const vastInc = Math.round((r.vastEx + totalVat) * 100) / 100;
  const marginAchieved = r.vastEx > 0 ? (r.vastEx - core.kost) / r.vastEx : 0;

  return {
    rawFixedPriceExVat: Math.round(core.vastExRaw * 100) / 100,
    roundingStep: num(S.comm.afronding),
    minimumPriceFloor: num(S.comm.min_prijs),
    minPriceApplied: r.minToegepast,
    fixedPriceExVat: Math.round(r.vastEx * 100) / 100,
    vatRatePercent: Math.round(core.btw * 1000) / 10,
    vatAmount: totalVat,
    fixedPriceInclVat: vastInc,
    customerDisplayPrice: r.vastShow,
    isCustomerDisplayInclusive: core.incl,
    totalCostPrice: Math.round(core.kost * 100) / 100,
    grossProfit: Math.round((r.vastEx - core.kost) * 100) / 100,
    marginAchievedPercent: Math.round(marginAchieved * 1000) / 10,
    breakdown: {
      labourWithBuffer: Math.round(core.arbeidVast * 100) / 100,
      timingSurcharge: Math.round(core.toeslagVast * 100) / 100,
      surveyAndReserve: Math.round(core.overigVast * 100) / 100,
      components: Math.round(core.onderdelen * 100) / 100,
    },
  };
}

/**
 * Step 19: Hourly Rate Indication Formula
 * Formula per PDF (Page 11-12):
 * Minimum hours floor (3 hours, group 21: comm.min_uren).
 * Mover hourly rate (group 22).
 * Hourly estimate = hours × crew × rate + timing surcharge + overtime + trucks + components.
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Hourly estimate calculation breakdown
 */
function calculateHourlyPrice(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate hourly price.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const modus = kiesModus(S, job);
  const core = calcCore(S, job, 1, modus);
  const r = afronden(S, core);

  const uurEx = Math.round(core.uurEx * 100) / 100;
  const vatAmount = Math.round((uurEx * core.btw) * 100) / 100;
  const uurInc = Math.round((uurEx + vatAmount) * 100) / 100;
  const customerDisplayHourly = r.show(core.uurEx);

  return {
    moverHourlyRate: Math.round(core.tm * 100) / 100,
    minHoursFloor: num(S.comm.min_uren),
    billableLabourManHours: Math.round(core.manB * 100) / 100,
    labourSellingHourly: Math.round(core.uurArbeid * 100) / 100,
    truckSellingHourly: Math.round(core.wg.verkoopUur * 100) / 100,
    hourlyPriceExVat: uurEx,
    vatRatePercent: Math.round(core.btw * 1000) / 10,
    vatAmount,
    hourlyPriceInclVat: uurInc,
    customerDisplayHourly: Math.round(customerDisplayHourly * 100) / 100,
    isCustomerDisplayInclusive: core.incl,
    formattedIndication: `EUR ${Math.round(customerDisplayHourly)} (min. ${num(S.comm.min_uren)}h)`,
  };
}

/**
 * Step 20: Checks, Warnings & Multi-Truck/Crew Advice Engine
 * Formula per PDF (Page 12-14):
 * Evaluates full simulation grid of trucks × crew sizes (min to max).
 * Filters feasible combinations first, then fewest days, then lowest fixed price.
 * Gathers complete business, legal, and operational warnings.
 *
 * @param {Object} job Job payload
 * @param {Object} [settings] Configurable pricing settings
 * @returns {Object} Comprehensive advice recommendation and warnings
 */
function calculateEngineAdviceAndWarnings(job, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  if (!job || typeof job !== 'object') {
    throw new PricingValidationError('Job input object is required to calculate advice and warnings.', {
      code: 'INVALID_JOB_PAYLOAD',
      field: 'job',
    });
  }

  const calculationResult = calc(S, job);
  const adviceResult = advies(S, job);

  return {
    warnings: calculationResult.warnings,
    warningsCount: calculationResult.warnings.length,
    advice: {
      isFeasible: adviceResult ? adviceResult.ok : true,
      shortfallHours: adviceResult ? adviceResult.tekort : 0,
      advisedCrew: adviceResult ? adviceResult.ploeg : calculationResult.ploeg,
      advisedTruckId: adviceResult ? adviceResult.wagen : calculationResult.w.id,
      advisedTruckName: adviceResult ? adviceResult.naam : calculationResult.w.naam,
      advisedTruckCount: adviceResult ? adviceResult.n : calculationResult.nW,
      advisedDays: adviceResult ? adviceResult.dagen : calculationResult.dagen,
      advisedFixedPrice: adviceResult ? adviceResult.prijs : calculationResult.vastShow,
    },
    jobFeasibleWithCurrentCrew: calculationResult.vensters.every(v => v.ok) && calculationResult.tekort === 0,
    currentCrew: calculationResult.ploeg,
    currentTruckId: calculationResult.w.id,
    currentDays: calculationResult.dagen,
  };
}

// overnachten 'auto': return every day if the job fits in one day or that is cheaper, otherwise drive through with overnight stays
function kiesModus(S, K) {
  if (K.overnachten === 'ja' || K.overnachten === 'nee') return K.overnachten;
  const a = calcCore(S, K, 1, 'nee');
  if (a.dagen === 1 && !a.lokaalOnhaalbaar) return 'nee';
  const b = calcCore(S, K, 1, 'ja');
  if (a.lokaalOnhaalbaar) return 'ja';
  return b.kost < a.kost - 0.005 ? 'ja' : 'nee';
}

function afronden(S, b) {
  const afr = Math.max(num(S.comm.afronding), 0.01);
  const show = ex => b.incl ? ex * (1 + b.btw) : ex;
  let vastShow = Math.ceil(show(b.vastExRaw) / afr - 1e-9) * afr;
  const minShow = show(num(S.comm.min_prijs)); let minToegepast = false;
  if (vastShow < minShow) { vastShow = Math.ceil(minShow / afr - 1e-9) * afr; minToegepast = true; }
  const vastEx = b.incl ? vastShow / (1 + b.btw) : vastShow;
  return { vastShow, vastEx, minToegepast, show };
}

function advies(S, K) {
  // best combination of truck(s) and crew: feasible first (time windows, minimum crew), then fewest days, then lowest fixed price
  K = normalizeJobPayload(K);
  validateJobInput(K, S, { skipTruckAndCrew: true });
  K = Object.assign(clone(KLUS_EXTRA), K);
  const strikt = S.ploeg.special_tekort === 'waarschuw';
  const minSp = minPloegSpecials(S, K);
  const lo = Math.max(1, Math.round(num(S.ploeg.min))), hi = Math.max(lo, Math.round(num(S.ploeg.max)));
  let best = null;
  for (const w of S.wagens) {
    const cap = num(w.m3); if (cap <= 0) continue;
    const n = Math.max(1, Math.ceil(num(K.m3) / cap - 1e-9));
    for (let p = lo; p <= hi; p++) {
      const KK = Object.assign({}, K, { wagen: w.id, wagens: n, ploeg: p });
      const modus = kiesModus(S, KK);
      const b = calcCore(S, KK, 1, modus); const r = afronden(S, b);
      // shortfall: hours by which the time windows are exceeded, plus a penalty for a crew that is too small or an impossible day trip
      const tekort = b.vensters.reduce((s, v) => s + Math.max(0, v.nodig - v.h), 0) + (strikt && p < minSp.n ? (minSp.n - p) * 10 : 0) + (modus === 'nee' && b.lokaalOnhaalbaar ? 100 : 0);
      const c = { wagen: w.id, naam: w.naam, n, ploeg: p, prijs: r.vastShow, uren: b.doorloop, dagen: b.dagen, overnacht: b.overnacht, ok: tekort < 1e-9, tekort };
      const beter = !best || (c.ok && !best.ok) || (!c.ok && !best.ok && c.tekort < best.tekort - 1e-9) ||
        ((c.ok === best.ok && (c.ok || Math.abs(c.tekort - best.tekort) < 1e-9)) && (c.dagen < best.dagen || (c.dagen === best.dagen && c.prijs < best.prijs)));
      if (beter) best = c;
    }
  }
  return best;
}

function attachSettingsVersion(obj, version) {
  if (obj && typeof obj === 'object') {
    Object.defineProperty(obj, '_version', {
      value: Number(version) || 3,
      enumerable: false,
      writable: true,
      configurable: true,
    });
  }
  return obj;
}

function buildAmountSources(S, K, b, r, version) {
  const v = Number(version) || 3;
  const verLabel = `v${v}`;
  const round2 = (x) => Math.round(Number(x || 0) * 100) / 100;
  const truckId = b.w && b.w.id ? b.w.id : (K.wagen || 'bak');
  const labourCostKey = S.arbeid && S.arbeid.kost_modus === 'vast'
    ? 'arbeid.kost_vast'
    : 'arbeid.loon, arbeid.wgl';
  const timingKey = `toeslag.${K.tijdstip || 'doordeweeks'}${K.spoed ? ', toeslag.spoed' : ''}`;
  const bufferKey = `comm.buffer_${K.taxatie || 'video'}`;
  const vatKey = b.regime === 'nl'
    ? 'comm.btw'
    : b.regime === 'buitenland'
      ? 'internationaal.btw_buitenland'
      : 'internationaal.btw_regime';

  const items = [
    {
      id: 'kArbeid',
      label: 'Base Labour Cost',
      category: 'cost',
      amount: round2(b.kArbeid),
      sellingAmount: round2(b.arbeidVast),
      sourceKey: labourCostKey,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'kOverwerk',
      label: 'Overtime Wage Cost',
      category: 'cost',
      amount: round2(b.kOverwerk),
      sellingAmount: round2(b.kOverwerk / (1 - b.m)),
      sourceKey: 'arbeid.dag_norm, arbeid.overwerk_pct',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'kTijdToeslag',
      label: 'Timing Wage Cost',
      category: 'cost',
      amount: round2(b.kTijdToeslag),
      sellingAmount: round2(b.kTijdToeslag / (1 - b.m)),
      sourceKey: `arbeid.kost_toeslag.${K.tijdstip || 'doordeweeks'}`,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'buffer',
      label: 'Work Risk Buffer',
      category: 'risk',
      amount: round2(b.buffer),
      sellingAmount: round2(b.buffer / (1 - b.m)),
      sourceKey: bufferKey,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'toeslagVast',
      label: 'Timing & Rush Selling Surcharge',
      category: 'selling',
      amount: round2(b.toeslagVast),
      sellingAmount: round2(b.toeslagVast),
      sourceKey: `${timingKey}, comm.marge`,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'hulpKost',
      label: 'Auto-Helpers (Special Item Crew Shortfall)',
      category: 'cost',
      amount: round2(b.hulpKost),
      sellingAmount: round2(b.hulpVerkoop),
      sourceKey: 'ploeg.special_tekort, ploeg.hulp_uren, ploeg.hulp_verkoop_modus',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'truckCost',
      label: `Truck Fleet (${b.nW}× ${truckId})`,
      category: 'cost',
      amount: round2(b.wg && b.wg.kost),
      sellingAmount: round2(b.wg && b.wg.verkoopVast),
      sourceKey: `wagens.${truckId}`,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'liftKost',
      label: 'External Furniture Lift',
      category: 'cost',
      amount: round2(b.liftKost),
      sellingAmount: round2(b.liftVerkoop),
      sourceKey: S.lift && S.lift.verkoop_modus === 'vast'
        ? 'lift.kost_uur, lift.eerste_uur, lift.per_halfuur'
        : 'lift.kost_uur',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'matKost',
      label: 'Moving Materials',
      category: 'cost',
      amount: round2(b.matKost),
      sellingAmount: round2(b.matVerkoop),
      sourceKey: 'materiaal',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'dozenKost',
      label: 'Box Delivery & Collection Trips',
      category: 'cost',
      amount: round2(b.dozenKost),
      sellingAmount: round2(b.dozenVerkoop),
      sourceKey: 'dozen.rit_min, dozen.rit_km, dozen.verkoop_modus',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'spKost',
      label: 'Special Items',
      category: 'cost',
      amount: round2(b.spKost),
      sellingAmount: round2(b.spVerkoop),
      sourceKey: 'specials',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'dnKost',
      label: 'Handyman & Disposal Services',
      category: 'cost',
      amount: round2(b.dnKost),
      sellingAmount: round2(b.dnVerkoop),
      sourceKey: 'diensten',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'douaneKost',
      label: 'Customs & Border Clearance',
      category: 'cost',
      amount: round2(b.douaneKost),
      sellingAmount: round2(b.douaneVerkoop),
      sourceKey: 'internationaal.douane_kost, internationaal.douane_vast',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'doorbelast',
      label: 'Pass-Through (Stop Costs, Accommodation, Insurance, Tolls)',
      category: 'passthrough',
      amount: round2(b.doorbelast),
      sellingAmount: round2(b.doorbelastVerkoop),
      sourceKey: 'reis.hotel, reis.dagvergoeding, reis.marge_op_doorbelast, verzekering.premie_pct',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'certificaat',
      label: 'Insurance Certificate',
      category: 'selling',
      amount: round2(b.certificaat),
      sellingAmount: round2(b.certificaat),
      sourceKey: 'verzekering.certificaat_prijs',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'voorrij',
      label: 'Fixed Call-Out Fee',
      category: 'selling',
      amount: round2(b.voorrij),
      sellingAmount: round2(b.voorrij),
      sourceKey: 'reis.voorrij',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'txKost',
      label: 'Survey Acquisition Cost',
      category: 'cost',
      amount: round2(b.txKost),
      sellingAmount: round2(b.txKost / (1 - b.m)),
      sourceKey: `taxatie.min_${K.taxatie || 'video'}, taxatie.conversie_pct`,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'reserve',
      label: 'Damage Reserve',
      category: 'risk',
      amount: round2(b.reserve),
      sellingAmount: round2(b.reserve / (1 - b.m)),
      sourceKey: 'verzekering.reserve_pct',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'kost',
      label: 'Total Cost Price (Excl. VAT)',
      category: 'summary',
      amount: round2(b.kost),
      sellingAmount: round2(b.kost),
      sourceKey: `${labourCostKey}, wagens.${truckId}, verzekering.reserve_pct`,
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'vastEx',
      label: 'Fixed Price (Excl. VAT)',
      category: 'summary',
      amount: round2(r.vastEx),
      sellingAmount: round2(r.vastEx),
      sourceKey: 'comm.marge, comm.min_prijs, comm.afronding',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'vastShow',
      label: 'Fixed Price (Customer Display)',
      category: 'summary',
      amount: round2(r.vastShow),
      sellingAmount: round2(r.vastShow),
      sourceKey: b.incl ? `comm.marge, ${vatKey}, comm.afronding` : 'comm.marge, comm.afronding',
      version: v,
      versionLabel: verLabel,
    },
    {
      id: 'uurShow',
      label: 'Hourly Indication (Customer Display)',
      category: 'summary',
      amount: round2(r.show(b.uurEx)),
      sellingAmount: round2(r.show(b.uurEx)),
      sourceKey: `tarief.verhuizer_modus, comm.min_uren, ${vatKey}`,
      version: v,
      versionLabel: verLabel,
    },
  ];

  const sourceMap = {};
  for (const it of items) {
    sourceMap[it.id] = {
      label: it.label,
      amount: it.amount,
      sellingAmount: it.sellingAmount,
      sourceKey: it.sourceKey,
      version: it.version,
      versionLabel: it.versionLabel,
    };
  }
  return { items, sourceMap };
}

function calc(S, K) {
  K = normalizeJobPayload(K);
  validateJobInput(K, S);
  K = Object.assign(clone(KLUS_EXTRA), K);
  const settingsVersion = Number(S._version || S.version || 3);
  const modus = kiesModus(S, K);
  const b = calcCore(S, K, 1, modus), up = calcCore(S, K, 1.2, modus), dn = calcCore(S, K, 0.8, modus);
  const r = afronden(S, b);
  const { items: internalBreakdown, sourceMap: amountSources } = buildAmountSources(S, K, b, r, settingsVersion);
  const mV = x => r.vastEx > 0 ? (r.vastEx - x.kost) / r.vastEx : 0;
  const mU = x => x.uurEx > 0 ? (x.uurEx - x.kost) / x.uurEx : 0;
  const extraM3 = S.meerwerk.extra_m3_modus === 'vast' ? num(S.meerwerk.extra_m3_vast) : b.tm / b.P;
  const wachtKw = S.meerwerk.wacht_modus === 'vast' ? num(S.meerwerk.wacht_vast) : b.tm / 4;
  const opslagMnd = num(K.opslag_m3) * num(S.opslag.per_m3_maand);
  const opslagMaanden = num(K.opslag_m3) > 0 ? Math.max(num(K.opslag_maanden), num(S.opslag.min_maanden)) : 0;
  const opslagHandling = num(K.opslag_m3) * num(S.opslag.handling_m3) * 2;
  const warnings = [];
  if (mV(b) < num(S.comm.marge_drempel) / 100) warnings.push(MSG.marge(fmt1(mV(b) * 100), num(S.comm.marge_drempel)));
  if (b.tm < b.kM) warnings.push(MSG.tarief);
  if (b.wg.modus !== 'afgeleid' && b.wg.verkoopVast < b.wg.kost) warnings.push(MSG.wagen);
  if (r.minToegepast) warnings.push(MSG.min);
  if (num(b.w.m3) > 0 && num(K.m3) > num(b.w.m3) * b.nW) warnings.push(MSG.past(num(K.m3), b.nW, b.w.naam, num(b.w.m3) * b.nW));
  if (b.stopLaadM3 > num(K.m3) + 1e-9) warnings.push(MSG.stopsM3(b.stopLaadM3, num(K.m3), 'laad'));
  if (b.stopLosM3 > num(K.m3) + 1e-9) warnings.push(MSG.stopsM3(b.stopLosM3, num(K.m3), 'los'));
  if (b.tekort > 0) warnings.push(MSG.special(b.minSp.naam, b.minSp.n, b.ploeg, b.hulpU > 0, fmt1(num(S.ploeg.hulp_uren))));
  for (const v of b.vensters) if (!v.ok) warnings.push(MSG.venster(FASE[v.key], v.van, v.tot, fmt1(v.nodig), fmt1(v.h), v.ploegNodig, Math.round(num(S.ploeg.max))));
  if (b.overnacht && b.dagen > 1) warnings.push(MSG.lang(b.dagen, b.nachten, fmt1(b.rijU)));
  else if (b.dagen > 1) warnings.push(MSG.dag(fmt1(b.doorloop), fmt1(b.maxDag), b.dagen));
  if (!b.overnacht && b.lokaalOnhaalbaar) warnings.push(b.rijMin > num(S.reis.max_rijtijd_min) ? MSG.rij(Math.round(b.rijMin), num(S.reis.max_rijtijd_min)) : MSG.lokaal);
  if (b.overU > 0.05) warnings.push(MSG.overwerk(fmt1(b.overU)));
  const douaneOntbreekt = (S.internationaal || {}).douane_verkoop_modus === 'vast'
    ? (!num((S.internationaal || {}).douane_vast) || !num((S.internationaal || {}).douane_kost))
    : !num((S.internationaal || {}).douane_kost);
  if (b.douaneN > 0 && douaneOntbreekt) warnings.push(MSG.douane0);
  if (K.land_van !== 'nl' || K.land_naar !== 'nl') warnings.push(MSG.tacho);
  if (b.regime === 'nul') warnings.push(MSG.btw.nul);
  if (b.regime === 'verlegd') warnings.push(MSG.btw.verlegd);
  if (b.regime === 'buitenland') warnings.push(MSG.btw.buitenland(fmt1(num(K.btw_buitenland))));
  return Object.assign({}, b, {
    base: b, up, dn, vastShow: r.vastShow, vastEx: r.vastEx, minToegepast: r.minToegepast, show: r.show,
    margeVast: mV(b), margeVastUp: mV(up), margeVastDn: mV(dn), margeUur: mU(b),
    uurShow: r.show(b.uurEx), uurShowUp: r.show(up.uurEx), uurShowDn: r.show(dn.uurEx),
    kostShow: b.kost, extraM3, wachtKw, opslagMnd, opslagMaanden, opslagHandling, warnings, marge: b.m,
    modusAuto: !(K.overnachten === 'ja' || K.overnachten === 'nee'),
    settingsVersion,
    internalBreakdown,
    amountSources,
  });
}
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

let cachedDefaultSettings = null;

function getDefaultSettings() {
  if (!cachedDefaultSettings) {
    try {
      const settingsPath = path.join(__dirname, '../data/settings-v3.json');
      if (fs.existsSync(settingsPath)) {
        cachedDefaultSettings = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
      } else {
        cachedDefaultSettings = clone(DEFAULTS);
      }
    } catch (e) {
      cachedDefaultSettings = clone(DEFAULTS);
    }
  }
  return attachSettingsVersion(clone(cachedDefaultSettings), 3);
}

async function getActiveSettingsAsync() {
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    try {
      const PricingSettings = mongoose.model('PricingSettings');
      const activeDoc = await PricingSettings.findOne({ isActive: true }).sort({ version: -1 }).lean();
      if (activeDoc && activeDoc.settings) {
        return attachSettingsVersion(clone(activeDoc.settings), activeDoc.version || 3);
      }
    } catch (e) {
      // Fall through to file fallback
    }
  }
  return getDefaultSettings();
}

async function seedDefaultSettingsIfEmpty() {
  if (mongoose.connection && mongoose.connection.readyState === 1) {
    try {
      const PricingSettings = mongoose.model('PricingSettings');
      const count = await PricingSettings.countDocuments();
      if (count === 0) {
        const fileSettings = getDefaultSettings();
        await PricingSettings.create({
          version: 3,
          name: 'Official Pricing Engine v3 (Universal Movers)',
          description: 'Initial seeding of version 3 configurable settings',
          startDate: new Date('2026-01-01'),
          isActive: true,
          settings: fileSettings,
          auditLog: [
            {
              field: 'version.seeded',
              oldValue: null,
              newValue: 'v3 (Official Pricing Engine v3)',
              changedByName: 'System Seed',
              changedAt: new Date(),
            },
          ],
        });
        console.log('[PricingEngineV3] Seeded default version 3 settings into MongoDB.');
      }
    } catch (e) {
      console.warn('[PricingEngineV3 Seed Warning]:', e.message);
    }
  }
}

function resolveSettings(overrides = null) {
  const base = getDefaultSettings();
  if (!overrides || typeof overrides !== 'object') return base;
  const merged = deepMerge(base, overrides);
  for (const k of Object.keys(overrides)) {
    if (typeof overrides[k] === 'object' && overrides[k] !== null && !Array.isArray(overrides[k])) {
      merged[k] = Object.assign({}, base[k], overrides[k]);
    } else {
      merged[k] = overrides[k];
    }
  }
  return attachSettingsVersion(merged, overrides._version || base._version || 3);
}

async function resolveSettingsAsync(overrides = null) {
  const base = await getActiveSettingsAsync();
  if (!overrides || typeof overrides !== 'object') return base;
  const merged = deepMerge(base, overrides);
  for (const k of Object.keys(overrides)) {
    if (typeof overrides[k] === 'object' && overrides[k] !== null && !Array.isArray(overrides[k])) {
      merged[k] = Object.assign({}, base[k], overrides[k]);
    } else {
      merged[k] = overrides[k];
    }
  }
  return attachSettingsVersion(merged, overrides._version || base._version || 3);
}

function calculatePrice(job, settingsOverrides = null) {
  const S = resolveSettings(settingsOverrides);
  return calc(S, job);
}

function calculateAdvice(job, settingsOverrides = null) {
  const S = resolveSettings(settingsOverrides);
  return advies(S, job);
}

/**
 * Returns structured metadata, labels, units, and min/max bounds for all 22 setting groups.
 */
function getSettingsDefinitions() {
  return [
    { key: 'arbeid', group: 1, label: 'Labour & Overtime', description: 'Base wage, employer costs, normal workday, overtime & timing wage surcharges', fields: [
      { key: 'loon', label: 'Gross Hourly Wage', type: 'number', unit: 'EUR/h', min: 10, max: 100 },
      { key: 'wgl', label: 'Employer Costs', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'dag_norm', label: 'Normal Working Day', type: 'number', unit: 'h', min: 4, max: 14 },
      { key: 'overwerk_pct', label: 'Overtime Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
      { key: 'kost_modus', label: 'Hourly Cost Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'kost_vast', label: 'Fixed Cost Rate', type: 'number', unit: 'EUR/h', min: 10, max: 150 },
      { key: 'overwerk_doorberekenen', label: 'Charge Overtime in Hourly Estimate', type: 'boolean' },
    ]},
    { key: 'ploeg', group: 2, label: 'Crew & Auto-Helpers', description: 'Crew size bounds and special item crew shortfall handling', fields: [
      { key: 'min', label: 'Minimum Crew Size', type: 'number', unit: 'persons', min: 1, max: 10 },
      { key: 'max', label: 'Maximum Crew Size', type: 'number', unit: 'persons', min: 1, max: 20 },
      { key: 'special_tekort', label: 'Special Item Crew Shortfall Mode', type: 'select', options: ['hulp', 'waarschuw'] },
      { key: 'hulp_uren', label: 'Auto-Helper Hours per Job', type: 'number', unit: 'h', min: 0.5, max: 16 },
      { key: 'hulp_verkoop_modus', label: 'Helper Selling Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'hulp_vast', label: 'Helper Fixed Selling Rate', type: 'number', unit: 'EUR/h', min: 10, max: 150 },
    ]},
    { key: 'tarief', group: 3, label: 'Mover Hourly Rate', description: 'Hourly selling rate mode for hourly estimates', fields: [
      { key: 'verhuizer_modus', label: 'Mover Rate Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'verhuizer_vast', label: 'Fixed Mover Rate', type: 'number', unit: 'EUR/h', min: 15, max: 200 },
    ]},
    { key: 'prod', group: 4, label: 'Productivity', description: 'Volume moved per man-hour baseline', fields: [
      { key: 'm3_per_manuur', label: 'Productivity Rate', type: 'number', unit: 'm³/man-h', min: 0.2, max: 10 },
    ]},
    { key: 'adres', group: 5, label: 'Address Factors', description: 'Difficulty multipliers for stairs, lifts, walking distance and parking', fields: [
      { key: 'trap_pct', label: 'Stairs per Floor', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'lift_pct', label: 'Indoor Lift', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'verhuislift_pct', label: 'External Furniture Lift', type: 'number', unit: '%', min: -50, max: 100 },
      { key: 'loop_drempel', label: 'Free Walking Distance Threshold', type: 'number', unit: 'm', min: 0, max: 200 },
      { key: 'loop_pct', label: 'Long Walking Distance Surcharge', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'parkeer_pct', label: 'Difficult Parking Surcharge', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'smal_pct', label: 'Narrow Stairs/Hallway Surcharge', type: 'number', unit: '%', min: 0, max: 100 },
    ]},
    { key: 'extra', group: 6, label: 'Packing & Boxes', description: 'Box volume and packing/unpacking minutes per box', fields: [
      { key: 'doos_m3', label: 'Standard Box Volume', type: 'number', unit: 'm³', min: 0.01, max: 1 },
      { key: 'inpak_min', label: 'Packing Time per Box', type: 'number', unit: 'min', min: 0, max: 60 },
      { key: 'uitpak_min', label: 'Unpacking Time per Box', type: 'number', unit: 'min', min: 0, max: 60 },
    ]},
    { key: 'meubels', group: 7, label: 'Furniture Assembly Catalog', description: 'Disassembly & assembly durations per furniture type', isArray: true },
    { key: 'reis', group: 8, label: 'Travel, Breaks & Overnight', description: 'Driving rules, EU 561/2006 breaks, hotel, daily allowance, rush hour & pass-through markup', fields: [
      { key: 'per_man', label: 'Pay Travel Time per Crew Member', type: 'boolean' },
      { key: 'gratis_km', label: 'Free Kilometers per Job', type: 'number', unit: 'km', min: 0, max: 500 },
      { key: 'voorrij', label: 'Fixed Call-Out Fee', type: 'number', unit: 'EUR', min: 0, max: 500 },
      { key: 'hotel', label: 'Hotel per Person per Night', type: 'number', unit: 'EUR', min: 0, max: 500 },
      { key: 'dagvergoeding', label: 'Daily Allowance per Person per Day', type: 'number', unit: 'EUR', min: 0, max: 200 },
      { key: 'spits_factor', label: 'Rush Hour Multiplier', type: 'number', unit: 'x', min: 1, max: 3 },
      { key: 'stop_min', label: 'Fixed Minutes per Extra Stop', type: 'number', unit: 'min', min: 0, max: 180 },
      { key: 'max_rijtijd_min', label: 'Max One-Way Drive Time (Day Trip)', type: 'number', unit: 'min', min: 30, max: 600 },
      { key: 'pauze_blok_u', label: 'EU Drive Block Before Break', type: 'number', unit: 'h', min: 1, max: 9 },
      { key: 'pauze_min', label: 'Mandatory Break Duration', type: 'number', unit: 'min', min: 0, max: 120 },
      { key: 'max_rij_dag_u', label: 'Max Driving Time per Day', type: 'number', unit: 'h', min: 1, max: 15 },
      { key: 'pauze_betaald', label: 'Breaks Paid Time', type: 'boolean' },
      { key: 'marge_op_doorbelast', label: 'Apply Margin on Pass-Through Costs', type: 'boolean' },
    ]},
    { key: 'internationaal', group: 9, label: 'International & Customs', description: 'Non-EU border waiting and customs clearance fees', fields: [
      { key: 'grens_wacht_min', label: 'Border Waiting Time', type: 'number', unit: 'min', min: 0, max: 480 },
      { key: 'douane_kost', label: 'Customs Agent Fee (Cost)', type: 'number', unit: 'EUR', min: 0, max: 2000 },
      { key: 'douane_verkoop_modus', label: 'Customs Selling Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'douane_vast', label: 'Customs Fixed Selling Price', type: 'number', unit: 'EUR', min: 0, max: 2000 },
    ]},
    { key: 'wagens', group: 10, label: 'Trucks & Fleet', description: 'Vehicle capacities, costs, and selling modes (Derived, Hourly/KM, Fixed Deployment)', isArray: true },
    { key: 'lift', group: 11, label: 'External Furniture Lift', description: 'Cost per hour and fixed 1st hour / extra half-hour pricing', fields: [
      { key: 'kost_uur', label: 'Lift Cost per Hour', type: 'number', unit: 'EUR/h', min: 0, max: 300 },
      { key: 'verkoop_modus', label: 'Lift Selling Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'eerste_uur', label: 'First Hour Fixed Price', type: 'number', unit: 'EUR', min: 0, max: 500 },
      { key: 'per_halfuur', label: 'Extra Half-Hour Price', type: 'number', unit: 'EUR', min: 0, max: 300 },
    ]},
    { key: 'materiaal', group: 12, label: 'Moving Materials Catalog', description: 'Boxes and packing supplies catalog', isArray: true },
    { key: 'dozen', group: 13, label: 'Box Delivery & Collection Trips', description: 'Delivery/pickup trip costs and fixed trip pricing', fields: [
      { key: 'rit_min', label: 'Trip Duration', type: 'number', unit: 'min', min: 0, max: 300 },
      { key: 'rit_km', label: 'Trip Distance', type: 'number', unit: 'km', min: 0, max: 300 },
      { key: 'mannen', label: 'Crew per Trip', type: 'number', unit: 'persons', min: 1, max: 4 },
      { key: 'wagen', label: 'Vehicle ID', type: 'string' },
      { key: 'verkoop_modus', label: 'Selling Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'vast_rit', label: 'Fixed Price per Trip', type: 'number', unit: 'EUR', min: 0, max: 300 },
    ]},
    { key: 'specials', group: 14, label: 'Special Items Catalog', description: 'Heavy or delicate items (pianos, safes, etc.) with minimum crew requirements', isArray: true },
    { key: 'diensten', group: 15, label: 'Handyman Services Catalog', description: 'Additional services (furniture assembly, disconnect appliances, waste disposal)', isArray: true },
    { key: 'verzekering', group: 16, label: 'Insurance & Damage Reserve', description: 'Damage reserve %, goods in transit insurance premium %, certificate fee', fields: [
      { key: 'reserve_pct', label: 'Damage Reserve', type: 'number', unit: '%', min: 0, max: 15 },
      { key: 'premie_pct', label: 'Insurance Premium', type: 'number', unit: '%', min: 0, max: 10 },
      { key: 'certificaat_prijs', label: 'Certificate Fee', type: 'number', unit: 'EUR', min: 0, max: 200 },
    ]},
    { key: 'taxatie', group: 17, label: 'Survey & Acquisition Costs', description: 'Survey duration, car mileage and conversion win-rate amortization', fields: [
      { key: 'meerekenen', label: 'Include Survey Costs in Quotes', type: 'boolean' },
      { key: 'min_fysiek', label: 'Physical Survey Duration', type: 'number', unit: 'min', min: 0, max: 240 },
      { key: 'min_video', label: 'Video Survey Duration', type: 'number', unit: 'min', min: 0, max: 120 },
      { key: 'min_foto', label: 'Photo/Self Survey Duration', type: 'number', unit: 'min', min: 0, max: 120 },
      { key: 'km_fysiek', label: 'Physical Survey Round-Trip KM', type: 'number', unit: 'km', min: 0, max: 200 },
      { key: 'km_kost', label: 'Car Mileage Cost Rate', type: 'number', unit: 'EUR/km', min: 0, max: 2 },
      { key: 'conversie_pct', label: 'Quote Win Rate (Conversion)', type: 'number', unit: '%', min: 5, max: 100 },
    ]},
    { key: 'toeslag', group: 18, label: 'Timing & Rush Surcharges', description: 'Selling price markup percentages for weekends, evenings, holidays, and rush', fields: [
      { key: 'doordeweeks', label: 'Weekday Surcharge', type: 'number', unit: '%', min: 0, max: 100 },
      { key: 'zaterdag', label: 'Saturday Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
      { key: 'zondag', label: 'Sunday Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
      { key: 'feestdag', label: 'Public Holiday Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
      { key: 'avond', label: 'Evening Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
      { key: 'spoed', label: 'Rush / Urgent Surcharge', type: 'number', unit: '%', min: 0, max: 200 },
    ]},
    { key: 'opslag', group: 19, label: 'Storage Rates', description: 'Monthly storage rates per m³ and handling fees', fields: [
      { key: 'per_m3_maand', label: 'Monthly Rate per m³', type: 'number', unit: 'EUR/m³', min: 0, max: 100 },
      { key: 'min_maanden', label: 'Minimum Storage Months', type: 'number', unit: 'months', min: 1, max: 24 },
      { key: 'handling_m3', label: 'Handling Fee per m³ (In/Out)', type: 'number', unit: 'EUR/m³', min: 0, max: 100 },
    ]},
    { key: 'comm', group: 20, label: 'Commercial, VAT & Rounding', description: 'Target margin, low margin threshold, VAT %, rounding step, risk buffers & price floors', fields: [
      { key: 'marge', label: 'Default Target Margin', type: 'number', unit: '%', min: 0, max: 80 },
      { key: 'marge_drempel', label: 'Low Margin Warning Threshold', type: 'number', unit: '%', min: 0, max: 50 },
      { key: 'btw', label: 'Dutch Standard VAT', type: 'number', unit: '%', min: 0, max: 30 },
      { key: 'afronding', label: 'Upward Rounding Step', type: 'number', unit: 'EUR', min: 1, max: 100 },
      { key: 'min_uren', label: 'Minimum Billable Hours', type: 'number', unit: 'h', min: 1, max: 12 },
      { key: 'min_prijs', label: 'Minimum Fixed Price Floor', type: 'number', unit: 'EUR', min: 0, max: 2000 },
      { key: 'buffer_fysiek', label: 'Work Risk Buffer (Physical)', type: 'number', unit: '%', min: 0, max: 50 },
      { key: 'buffer_video', label: 'Work Risk Buffer (Video)', type: 'number', unit: '%', min: 0, max: 50 },
      { key: 'buffer_foto', label: 'Work Risk Buffer (Self/Photo)', type: 'number', unit: '%', min: 0, max: 50 },
      { key: 'buffer_geen', label: 'Work Risk Buffer (No Survey)', type: 'number', unit: '%', min: 0, max: 50 },
    ]},
    { key: 'profielen', group: 21, label: 'Customer Profiles', description: 'Private vs Business VAT display and profile-specific margins', isArray: true },
    { key: 'meerwerk', group: 22, label: 'Extra Work & Waiting Rates', description: 'Rates for extra m³ and 15-min waiting blocks', fields: [
      { key: 'extra_m3_modus', label: 'Extra m³ Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'extra_m3_vast', label: 'Extra m³ Fixed Rate', type: 'number', unit: 'EUR/m³', min: 0, max: 200 },
      { key: 'wacht_modus', label: 'Waiting Time Mode', type: 'select', options: ['afgeleid', 'vast'] },
      { key: 'wacht_vast', label: 'Waiting Rate per 15 min', type: 'number', unit: 'EUR/15m', min: 0, max: 200 },
    ]},
  ];
}

/**
 * Computes a flat list of key-level differences between two settings objects.
 */
function validateSettings(settings) {
  if (!settings || typeof settings !== 'object') {
    throw new PricingValidationError('Settings object is required.', {
      code: 'INVALID_SETTINGS',
    });
  }
  const defs = getSettingsDefinitions();
  const errors = [];

  for (const def of defs) {
    const groupVal = settings[def.key];
    if (groupVal === undefined || groupVal === null) continue;
    if (def.isArray || !Array.isArray(def.fields)) continue;

    for (const field of def.fields) {
      const rawVal = groupVal[field.key];
      if (rawVal === undefined) continue;

      if (field.type === 'number') {
        if (rawVal === '' || rawVal === null || typeof rawVal === 'boolean' || isNaN(Number(rawVal)) || !Number.isFinite(Number(rawVal))) {
          errors.push({
            path: `${def.key}.${field.key}`,
            label: `${def.label} — ${field.label}`,
            value: rawVal,
            min: field.min,
            max: field.max,
            message: `${def.label} → ${field.label} (${def.key}.${field.key}) must be a valid number${field.min !== undefined && field.max !== undefined ? ` between ${field.min} and ${field.max}` : ''}.`,
          });
          continue;
        }
        const n = Number(rawVal);
        if ((field.min !== undefined && n < field.min) || (field.max !== undefined && n > field.max)) {
          errors.push({
            path: `${def.key}.${field.key}`,
            label: `${def.label} — ${field.label}`,
            value: n,
            min: field.min,
            max: field.max,
            message: `${def.label} → ${field.label} (${def.key}.${field.key}) value ${n}${field.unit ? ' ' + field.unit : ''} is outside the allowed range [${field.min}, ${field.max}].`,
          });
        }
      } else if (field.type === 'select' && Array.isArray(field.options) && rawVal !== '') {
        if (!field.options.includes(rawVal)) {
          errors.push({
            path: `${def.key}.${field.key}`,
            label: `${def.label} — ${field.label}`,
            value: rawVal,
            message: `${def.label} → ${field.label} (${def.key}.${field.key}) value "${rawVal}" is invalid. Allowed values: ${field.options.join(', ')}.`,
          });
        }
      }
    }
  }

  if (settings.ploeg && settings.ploeg.min !== undefined && settings.ploeg.max !== undefined) {
    const minCrew = Number(settings.ploeg.min);
    const maxCrew = Number(settings.ploeg.max);
    if (Number.isFinite(minCrew) && Number.isFinite(maxCrew) && minCrew > maxCrew) {
      errors.push({
        path: 'ploeg.min',
        label: 'Crew & Auto-Helpers — Minimum Crew Size',
        value: minCrew,
        message: `Crew & Auto-Helpers → Minimum Crew Size (${minCrew}) cannot exceed Maximum Crew Size (${maxCrew}).`,
      });
    }
  }

  if (errors.length > 0) {
    const err = new PricingValidationError(errors[0].message, {
      code: 'SETTINGS_OUT_OF_RANGE',
      field: errors[0].path,
    });
    err.errors = errors;
    throw err;
  }

  return { valid: true, errors: [] };
}

function diffSettings(settingsA, settingsB) {
  const diffs = [];
  function walk(a, b, prefix) {
    if (a === b) return;
    if (a === null || b === null || typeof a !== 'object' || typeof b !== 'object') {
      if (a !== b) {
        diffs.push({ path: prefix, oldValue: a, newValue: b });
      }
      return;
    }
    if (Array.isArray(a) && Array.isArray(b)) {
      if (JSON.stringify(a) !== JSON.stringify(b)) {
        diffs.push({ path: prefix, oldValue: a, newValue: b });
      }
      return;
    }
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const k of keys) {
      walk(a[k], b[k], prefix ? `${prefix}.${k}` : k);
    }
  }
  walk(settingsA || {}, settingsB || {}, '');
  return diffs;
}

/**
 * Task 24: Evaluates authoritative calculationBasis snapshot and margin approval requirement.
 * Triggers marginApproval.required = true if salesman override brings margin below marge_drempel (10%).
 */
function evaluateQuoteBasisAndMargin(job, overrideExVatPrice, settings = DEFAULTS) {
  const S = resolveSettings(settings);
  const res = calc(S, job);
  const threshold = num(S.comm && S.comm.marge_drempel !== undefined ? S.comm.marge_drempel : 10);

  const effectiveExVat = overrideExVatPrice !== undefined && overrideExVatPrice !== null && !isNaN(Number(overrideExVatPrice))
    ? Number(overrideExVatPrice)
    : res.vastEx;

  const achievedMargin = effectiveExVat > 0 ? ((effectiveExVat - res.kost) / effectiveExVat) * 100 : 0;
  const requiresApproval = achievedMargin < threshold;

  return {
    calculationBasis: {
      engineVersion: 3,
      settingsVersion: res.settingsVersion || 3,
      calculatedAt: new Date(),
      job,
      costPriceExclVat: Math.round(res.kost * 100) / 100,
      fixedPriceExclVat: Math.round(res.vastEx * 100) / 100,
      fixedPriceShown: Math.round(res.vastShow * 100) / 100,
      hourlyIndicationShown: Math.round(res.uurShow * 100) / 100,
      vatTreatment: res.regime,
      vatRate: res.btw,
      days: res.dagen,
      nights: res.nachten,
      overnight: res.overnacht,
      crew: res.ploeg,
      truck: res.w ? res.w.id : null,
      trucks: res.nW,
      warnings: res.warnings,
      internalBreakdown: res.internalBreakdown,
      amountSources: res.amountSources,
    },
    marginApproval: {
      required: requiresApproval,
      status: requiresApproval ? 'PENDING' : 'NOT_REQUIRED',
      achievedMarginPercent: Math.round(achievedMargin * 100) / 100,
      thresholdPercent: threshold,
      requestedAt: requiresApproval ? new Date() : undefined,
    },
  };
}

if (typeof module !== 'undefined') {
  module.exports = {
    DEFAULTS,
    PRESETS,
    KLUS_EXTRA,
    LEEG_ADRES,
    calc,
    calcCore,
    advies,
    kiesModus,
    kostManuur,
    deepMerge,
    clone,
    tariefVerhuizer,
    vensterU,
    getDefaultSettings,
    getActiveSettingsAsync,
    seedDefaultSettingsIfEmpty,
    resolveSettings,
    resolveSettingsAsync,
    calculatePrice,
    calculateAdvice,
    validateJobInput,
    PricingValidationError,
    isValidClockTime,
    calculateVolume,
    adresFactor,
    calculateLoadingUnloadingHours,
    calculateExtraHours,
    calculateSpecialItemsAndServices,
    minPloegSpecials,
    calculateTravelWaitingAndStops,
    calculateDriverBreaks,
    calculateDurationAndDays,
    calculateTimeWindows,
    calculateTravelHoursAndMileage,
    calculateOvertimeAndWageSurcharges,
    calculateTruckPricing,
    calculateLiftMaterialsAndBoxTrips,
    calculatePassThroughCostsAndInsurance,
    calculateSurveyCosts,
    calculateTotalCostPrice,
    calculateTimingSellingSurcharges,
    calculateVatRegime,
    calculateFixedPrice,
    calculateHourlyPrice,
    calculateEngineAdviceAndWarnings,
    getSettingsDefinitions,
    validateSettings,
    diffSettings,
    evaluateQuoteBasisAndMargin,
  };
}
