import { buildLedgerSeries } from "./ledgerSeries.js?rev=personal-stakes";
import { summarize, summarizeFunds, ticketDate } from "./ledgerAccounting.js?rev=personal-stakes";

const periodPreferences = { global: new WeakMap(), personal: new WeakMap() };
const swissMonthFormatter = new Intl.DateTimeFormat("fr-CH", {
  year: "numeric", month: "2-digit", timeZone: "Europe/Zurich",
});
const validMonth = /^\d{4}-(0[1-9]|1[0-2])$/;
const validDate = /^\d{4}-\d{2}-\d{2}$/;
function swissMonth(timestamp) {
  const parts = Object.fromEntries(swissMonthFormatter.formatToParts(timestamp).map(({ type, value }) => [type, value]));
  return parts.year + "-" + parts.month;
}
function monthOrdinal(month) {
  const [year, number] = month.split("-").map(Number);
  return year * 12 + number - 1;
}
function monthKey(ordinal) {
  return String(Math.floor(ordinal / 12)).padStart(4, "0") + "-" + String(ordinal % 12 + 1).padStart(2, "0");
}
function ticketMonth(ticket) {
  const timestamp = Date.parse(ticketDate(ticket));
  if (!Number.isFinite(timestamp)) return null;
  const override = ticket.statistics_date;
  const month = typeof override === "string" && validDate.test(override)
    ? override.slice(0, 7) : swissMonth(timestamp);
  return validMonth.test(month) ? month : null;
}

function summarizeFollowedPeriod(tickets) {
  const funds = summarizeFunds(tickets, { personal: true });
  const { won, lost, void: refunded, pending } = summarize(tickets, funds);
  return { count: tickets.length, won, lost, refunded, pending, hasNet: funds.hasNet };
}

// Detailed periods use the same accounting as the full ledger.
// The global view retains the final actual cumulative snapshot for each month.
function buildLedgerPeriods(tickets, model, { personal, now = Date.now() }) {
  const current = swissMonth(now);
  const ticketsByMonth = new Map();
  for (const ticket of tickets) {
    const month = ticketMonth(ticket);
    if (!month || month > current) continue;
    if (!ticketsByMonth.has(month)) ticketsByMonth.set(month, []);
    ticketsByMonth.get(month).push(ticket);
  }
  const daysByMonth = new Map();
  for (const point of model.timeline) {
    const month = point.day.slice(0, 7);
    if (!validMonth.test(month) || month > current) continue;
    if (!daysByMonth.has(month)) daysByMonth.set(month, []);
    daysByMonth.get(month).push(point);
  }
  const first = [...(personal ? ticketsByMonth : daysByMonth).keys()].sort()[0] ?? current;
  const months = [];
  for (let ordinal = monthOrdinal(first); ordinal <= monthOrdinal(current); ordinal++) {
    months.push(monthKey(ordinal));
  }
  const monthly = Object.create(null);
  const global = [];
  const activity = personal ? {
    monthly: Object.create(null),
    global: summarizeFollowedPeriod([...ticketsByMonth.values()].flat()),
  } : undefined;
  for (const month of months) {
    const monthTickets = ticketsByMonth.get(month) ?? [];
    monthly[month] = buildLedgerSeries(monthTickets, { includeBrier: false, personal }).timeline;
    if (activity) activity.monthly[month] = summarizeFollowedPeriod(monthTickets);
    const days = daysByMonth.get(month) ?? [];
    if (days.length) {
      const last = days[days.length - 1];
      global.push({
        ...last, day: month + "-01",
        dayWon: days.reduce((sum, day) => sum + day.dayWon, 0),
        dayLost: days.reduce((sum, day) => sum + day.dayLost, 0),
        dayVoid: days.reduce((sum, day) => sum + day.dayVoid, 0),
      });
    } else if (global.length && month !== current) {
      // Completed months without settled tickets have zero activity and unchanged cumulative results.
      global.push({ ...global[global.length - 1], day: month + "-01", dayWon: 0, dayLost: 0, dayVoid: 0 });
    }
  }
  return { current, history: months.reverse(), monthly, global, activity };
}


const views = new WeakMap();
let moduleRequest;
let loadAttempts = 0;

function loadNativeCharts() {
  if (!moduleRequest) {
    const url = new URL("./nativeChartsRuntime.js?rev=current-statistics-month", import.meta.url);
    if (loadAttempts) url.searchParams.set("retry", String(loadAttempts));
    moduleRequest = import(url.href).catch((error) => {
      moduleRequest = undefined;
      loadAttempts += 1;
      throw error;
    });
  }
  return moduleRequest;
}

export function clearLedgerCharts(section) {
  const view = views.get(section);
  views.delete(section);
  view?.dispose?.();
}

export function renderLedgerCharts(section, tickets, totals, { personal = false } = {}) {
  const doc = section.ownerDocument;
  const host = doc.createElement("div");
  host.dataset.tsukuyomiNativeCharts = "";
  const view = {};
  const model = buildLedgerSeries(tickets, { includeBrier: false, personal });
  const preferences = personal ? periodPreferences.personal : periodPreferences.global;
  model.periods = {
    ...buildLedgerPeriods(tickets, model, { personal }),
    selection: preferences.get(section) ?? { mode: "current", month: null },
    onSelectionChange: selection => preferences.set(section, selection),
  };
  views.set(section, view);
  section.append(host);

  async function mount() {
    const notice = doc.createElement("p");
    notice.className = "tsukuyomi-ticket-notice";
    notice.setAttribute("role", "status");
    notice.textContent = "Chargement des graphiques…";
    host.replaceChildren(notice);
    try {
      const { mountNativeCharts } = await loadNativeCharts();
      if (views.get(section) !== view) return;
      host.replaceChildren();
      view.dispose = mountNativeCharts(host, model, totals, { personal });
    } catch {
      if (views.get(section) !== view) return;
      notice.textContent = "Les graphiques sont momentanément indisponibles.";
      const retry = doc.createElement("button");
      retry.type = "button";
      retry.className = "tsukuyomi-tickets-button tsukuyomi-tickets-retry";
      retry.textContent = "Réessayer";
      retry.addEventListener("click", mount);
      host.append(retry);
    }
  }

  mount();
}
