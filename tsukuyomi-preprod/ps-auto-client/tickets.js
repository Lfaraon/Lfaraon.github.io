import { confirmedOutcome, formatChf, isCanonicalTicket, netAmount, outcomeLabel, personalNetAmount, selectionOutcome, ticketDate, ticketStake } from "./ledgerAccounting.js?rev=personal-stakes";
import { recalculatedSelectionProbability, recalculatedTicketProbability, selectionProbability, ticketProbability } from "./ticketForecasts.js?rev=canonical-ticket";
import { isFollowableTicketId, parsePersonalStake } from "./following.js?rev=personal-stakes";
import { createDisplayDateFormatter, formatPreferredOdds } from "./ticketDisplayPreferences.js?rev=member-display";

const kinds = { simple: "Simple", combine: "Combiné", triple: "Triplé" };
const hiddenPlayedTicketId = "LORO-2026-11-12-T002";
const playedTicketSwap = ["PSF-2026-11-12-T002", "LORO-2026-11-12-T001"];
const resultDisplayGroups = [
  new Set([
    "TSU-TK-20261124-C4B3-T1",
    "TSU-TK-20261124-FD4F-LORO-T1",
  ]),
  new Set([
    "TSU-TK-20261125-7C74-LORO-D1",
    "TSU-TK-20261125-7C74-LORO-D2",
    "TSU-TK-20261125-7C74-LORO-T2",
  ]),
];
const december9PlayedIds = new Set([
  "TSU-TK-20261209-366C-LORO-D1",
  "TSU-TK-20261209-366C-LORO-D2",
  "TSU-TK-20261209-366C-LORO-D3",
  "TSU-TK-20261209-366C-LORO-T3-GRENADE",
]);
const selectionOutcomes = { won: "Gagnée", lost: "Perdue", void: "Remboursée" };
const decimal = new Intl.NumberFormat("fr-FR", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});
const percentage = new Intl.NumberFormat("fr-CH", { maximumFractionDigits: 1 });
const publicationDate = new Intl.DateTimeFormat("fr-CH", {
  day: "numeric",
  month: "short",
  year: "numeric",
  timeZone: "Europe/Zurich",
});
const shortDate = new Intl.DateTimeFormat("fr-CH", {
  day: "numeric",
  month: "short",
  timeZone: "Europe/Zurich",
});
const kickoffDate = new Intl.DateTimeFormat("fr-CH", {
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Zurich",
});
const legacyDisplay = {
  publication: (timestamp) => shortDate.format(timestamp),
  publicationTitle: (timestamp) => publicationDate.format(timestamp),
  kickoff: (timestamp) => kickoffDate.format(timestamp),
};

function ticketDisplay(preferences) {
  if (!preferences) return legacyDisplay;
  const { oddsFormat, dateFormat, timeZone } = preferences;
  if (!dateFormat && !timeZone) return { ...legacyDisplay, oddsFormat };
  const format = createDisplayDateFormatter(preferences);
  const fullTime = (timestamp) => format(timestamp, { time: true, year: true, zone: true });
  return {
    oddsFormat,
    publication: format,
    publicationTitle: fullTime,
    kickoff: (timestamp) => format(timestamp, { time: true }),
    kickoffTitle: fullTime,
  };
}

export function formatExactDecimal(value) {
  return String(value).replace(".", ",");
}

export function formatTicketProbability(value) {
  return Number.isFinite(value) ? percentage.format(value) + "\u00a0%" : "";
}

export function formatExactProbability(value) {
  return Number.isFinite(value) ? formatExactDecimal(value) + "\u00a0%" : undefined;
}

function element(doc, tag, className, text) {
  const node = doc.createElement(tag);
  node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function time(doc, value, formatter, titleFormatter) {
  const timestamp = Date.parse(value);
  if (!Number.isFinite(timestamp)) return null;
  const node = element(doc, "time", "", formatter(timestamp));
  node.dateTime = value;
  if (titleFormatter) node.title = titleFormatter(timestamp);
  return node;
}

function oddsDisplay(value, oddsFormat, showExact) {
  if (!Number.isFinite(value)) return { text: "—" };
  const alternative = formatPreferredOdds(value, oddsFormat);
  if (alternative) {
    const exact = "Cote décimale exacte : " + formatExactDecimal(value);
    return { text: alternative, title: exact, ariaLabel: alternative + " · " + exact };
  }
  return { text: decimal.format(value), title: showExact ? formatExactDecimal(value) : undefined };
}

function numberNotation(number, { title, ariaLabel = title }) {
  if (title && title !== number.textContent) {
    number.title = title;
    number.setAttribute("aria-label", ariaLabel);
  }
}

function decimalComma(text) {
  return text.replace(/(\d)\.(?=\d)/g, "$1,");
}

function fixtureKey(text) {
  return String(text ?? "").normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, "").toLowerCase();
}

function selectionParts(leg, sport) {
  const pick = typeof leg.selection === "string" ? leg.selection.trim() : "";
  const total = /^(.*?)\s*(under|over|moins\s+de|plus\s+de)\s*(\d+(?:[.,]\d+)?)\s*(buts?|goals?)?\s*(?:\((match|équipe)\)|(équipe))?$/i.exec(pick);
  if (total && !/\s(?:ou|et)\s/i.test(total[1]) && (total[4] || /football/i.test(leg.sport || sport))) {
    const target = total[1].replace(/[\s:–-]+$/, "");
    const scope = (total[5] || total[6])?.toLowerCase();
    const teamTotal = scope === "équipe" || (!scope && target && fixtureKey(target) !== fixtureKey(leg.event));
    const market = teamTotal && target ? "Buts de " + target : teamTotal ? "Total de buts · équipe" : "Total de buts · match";
    const direction = /^(?:under|moins)/i.test(total[2]) ? "Moins" : "Plus";
    const line = decimalComma(total[3]);
    return [market, `${direction} de ${line} ${Number(line.replace(",", ".")) <= 1 ? "but" : "buts"}`];
  }

  const refund = /^(.+?)\s*\((?:remboursé si nul|DNB|draw no bet)\)$/i.exec(pick);
  if (refund) return ["Match nul remboursé", refund[1]];
  const doubleChance = /^(.+?)\s*\(double chance\)$/i.exec(pick);
  if (doubleChance) return ["Double chance", doubleChance[1]];
  const winner = /^(.+?)\s+vainqueur(?:e)?$/i.exec(pick);
  if (winner) return ["Vainqueur du match", winner[1]];
  const scorer = /^(.+?)\s+buteur$/i.exec(pick);
  if (scorer) return ["Buteur", scorer[1]];

  const handicap = /^(.+?)\s+([+-])\s*(\d+(?:[.,]\d+)?)(.*)$/i.exec(pick);
  if (handicap) {
    const [, target, sign, line, suffix] = handicap;
    const choice = `${target} ${sign}${decimalComma(line)}`;
    const format = suffix.trim().replace(/^\((.*)\)$/, "$1");
    if (/^sets?$|^handicap sets?$/i.test(format)) return ["Handicap en sets", choice];
    if (/^(?:asian|handicap asiatique)$/i.test(format)) return ["Handicap asiatique", choice];
    const european = /^handicap 1X2(?: européen)?(?:, issue (.+))?$/i.exec(format);
    if (european) {
      const issue = european[1];
      return ["Handicap 1X2", issue && fixtureKey(issue) !== fixtureKey(target) ? `${choice} (issue ${issue})` : choice];
    }
    if (/^handicap buts$/i.test(format)) return ["Handicap en buts", choice];
    if (/^(?:handicap)?$/i.test(format)) return ["Handicap", choice];
  }
  return ["", decimalComma(pick) || "Sélection non renseignée"];
}

function sentenceCase(text) {
  const value = text.trim();
  return value === value.toLocaleUpperCase("fr") ? value.toLocaleLowerCase("fr") : value;
}

function canonicalParticipantLabel(name, sport) {
  if (!/^tennis$/i.test(sport)) return name;
  return name.split(/\s*\/\s*/).map((player) => {
    const parts = /^([^,]+),\s*([^,]+)$/.exec(player);
    return parts ? `${parts[2].trim()} ${parts[1].trim()}` : player;
  }).join(" / ");
}

export function canonicalEventLabel(leg) {
  if (!/^tennis$/i.test(leg.sport) || !Array.isArray(leg.participants)) return leg.event;
  return leg.participants.reduce((event, name) => (
    event.replace(name, canonicalParticipantLabel(name, leg.sport))
  ), leg.event);
}

function lineKey(value) {
  return decimalComma(value).replace(/^\+/, "").replace(/^−/, "-");
}

function canonicalTotalPick(pick, participant, line, unit) {
  const total = /^(?:(.+?)\s+)?(under|over|moins\s+de|plus\s+de)(?:\s*(\d+(?:[.,]\d+)?))?(?:\s*(?:buts?|goals?|jeux|games?))?$/i.exec(pick);
  if (!total || (total[1] && fixtureKey(total[1]) !== fixtureKey(participant))) return "";
  if (total[3] && line && Number(total[3].replace(",", ".")) !== Number(line.replace(",", "."))) return "";
  const threshold = total[3] ? decimalComma(total[3]) : line;
  if (!/^\d+(,\d+)?$/.test(threshold)) return "";
  const direction = /^(?:under|moins)/i.test(total[2]) ? "Moins" : "Plus";
  const quantity = unit === "buts" && Number(threshold.replace(",", ".")) <= 1 ? "but" : unit;
  return `${direction} de ${threshold} ${quantity}`;
}

function clubComplement(team) {
  return /^[aeiouy]/i.test(team.normalize("NFD")) ? `d’${team}` : `de ${team}`;
}

function historicalFootballChoice(leg, market, pick) {
  if (!/^football$/i.test(leg.sport)) return null;
  const teams = Array.isArray(leg.participants) && leg.participants.length === 2 ? leg.participants : [];
  const sideOf = (name) => name ? teams.findIndex((team) => fixtureKey(team) === fixtureKey(name)) : -1;
  const selected = sideOf(pick);
  const cleanSheet = /^(.+?)\s+clean sheet$/i.exec(market);
  const nativeHandicap = /^1x2 handicap\s+([+−-]\d+(?:[.,]0+)?)$/i.exec(market);
  if (cleanSheet && /^(?:oui|non)$/i.test(pick)) {
    const side = sideOf(cleanSheet[1]);
    if (side < 0) return null;
    const team = teams[side];
    const choice = /^oui$/i.test(pick) ? `${team} n’encaisse pas de but` : `${teams[1 - side]} marque`;
    return { market: `Cage inviolée ${clubComplement(team)}`, choice };
  }
  if (nativeHandicap && selected >= 0) {
    // The native 1X2 line is signed for the home side, even for an away pick.
    const homeLine = Number(nativeHandicap[1].replace(",", ".").replace("−", "-"));
    const selectedLine = selected === 0 ? homeLine : -homeLine;
    const declared = leg.line == null ? selectedLine : Number(String(leg.line).replace(",", ".").replace("−", "-"));
    if (!Number.isSafeInteger(homeLine) || homeLine === 0 || ![homeLine, selectedLine].includes(declared)
      || (leg.participant && sideOf(leg.participant) !== selected)) return null;
    const sign = selectedLine > 0 ? "+" : "−";
    const unit = Math.abs(selectedLine) === 1 ? "but" : "buts";
    return { market: "Handicap 1X2", choice: `${teams[selected]} ${sign}${Math.abs(selectedLine)} ${unit}`, line: "" };
  }
  if (/^(?:1x2|vainqueur du match)$/i.test(market)) {
    const side = /^[12]$/.test(pick) ? Number(pick) - 1 : selected;
    if (/^(?:x|nul|match nul)$/i.test(pick)) return { market: "Vainqueur du match", choice: "Match nul" };
    if (teams[side]) return { market: "Vainqueur du match", choice: `${teams[side]} gagne` };
  }
  if (/^double chance$/i.test(market)) {
    const wording = pick.replace(/\s*\((?:1x|x2)\)$/i, "");
    const teamOrDraw = /^(.+?)\s+ou\s+(?:x|(?:match )?nul)$/i.exec(wording);
    const drawOrTeam = /^(?:x|(?:match )?nul)\s+ou\s+(.+?)$/i.exec(wording);
    const team = teamOrDraw?.[1] ?? drawOrTeam?.[1];
    if (sideOf(team) >= 0) return { market: "Double chance", choice: `${team} ou nul` };
  }
  if (/^les (?:deux|2) équipes (?:marquent|marqueront-elles\s*\?)$/i.test(market) && /^(?:oui|non)$/i.test(pick)) {
    const choice = /^oui$/i.test(pick) ? "Les deux équipes marquent" : "Au moins une équipe ne marque pas";
    return { market: "Buts de chaque équipe", choice };
  }
  return null;
}

export function canonicalSelectionParts(leg) {
  const sourceMarket = leg.market?.trim() ?? "";
  const sourcePick = leg.selection?.trim() || "Sélection non renseignée";
  const nativeGoals = /^\s*(?:(.+?)\s+)?plus\s*\/\s*moins\s*\(buts\)\s+(\d+(?:[.,]\d+)?)$/i.exec(sourceMarket);
  const canonicalTeamGoals = /^total de buts (?:par équipe|de l[’']équipe (?:à domicile|à l[’']extérieur))$/i.test(sourceMarket);
  const namedTeamGoals = canonicalTeamGoals ? null : /^total de buts (?:de |d[’'])(.+?)(?:\s+·\s+temps réglementaire)?$/i.exec(sourceMarket);
  const target = leg.participant || nativeGoals?.[1] || namedTeamGoals?.[1] || "";
  const participant = target ? canonicalParticipantLabel(target, leg.sport) : "";
  let line = decimalComma(String(leg.line ?? nativeGoals?.[2] ?? ""));
  let market = sentenceCase(sourceMarket);
  let choice = decimalComma(sourcePick);
  const teamGoals = canonicalTeamGoals || Boolean(nativeGoals?.[1] || namedTeamGoals);
  const matchGoals = /^total de buts(?: du match)?$/i.test(sourceMarket) || Boolean(nativeGoals && !nativeGoals[1]);
  const matchGames = /^total de jeux(?: du match)?$/i.test(sourceMarket);
  const setHandicap = /^handicap (?:de|en) sets?$/i.test(sourceMarket);
  const period = sentenceCase(leg.period ?? "");
  const perMatch = /^(?:match|temps réglementaire)$/i.test(period);

  const sourceLine = nativeGoals?.[2];
  const conflictingLine = sourceLine && Number(sourceLine.replace(",", ".")) !== Number(line.replace(",", "."));
  const conflictingTarget = nativeGoals && leg.participant && fixtureKey(nativeGoals[1]) !== fixtureKey(leg.participant);
  const historical = historicalFootballChoice(leg, sourceMarket, sourcePick);
  if (historical) {
    ({ market, choice } = historical);
    line = historical.line ?? line;
  } else if ((teamGoals || matchGoals || matchGames) && !conflictingLine && !conflictingTarget) {
    if (teamGoals && participant) market = "Buts " + clubComplement(participant);
    if (matchGoals) market = "Total de buts";
    if (matchGames) market = "Total de jeux";
    if ((matchGoals || matchGames) && (!period || perMatch)) market += " · match";
    const totalPick = sourcePick.replace(/\s*[·–]\s*(?=(?:under|over|moins\s+de|plus\s+de)\b)/i, " ");
    choice = canonicalTotalPick(totalPick, target, line, matchGames ? "jeux" : "buts") || choice;
  } else if (setHandicap) {
    market = "Handicap en sets";
    const handicap = /^(.+?)\s+([+−-])\s*(\d+(?:[.,]\d+)?)\s*(?:sets?)?$/i.exec(sourcePick);
    if (handicap) choice = `${canonicalParticipantLabel(handicap[1], leg.sport)} ${handicap[2]}${decimalComma(handicap[3])}`;
  }
  if (participant && target && participant !== target) choice = choice.replace(target, participant);

  const details = [market];
  const labels = [market, choice].join(" ").toLocaleLowerCase("fr");
  if (participant && !labels.includes(participant.toLocaleLowerCase("fr"))) details.push(participant);
  const choiceNumbers = choice.match(/[+−-]?\d+(?:,\d+)?/g) ?? [];
  if (line && !choiceNumbers.some((shown) => lineKey(shown) === lineKey(line))) details.push(`Ligne ${line}`);
  if (period && !(perMatch && (teamGoals || matchGoals || matchGames || setHandicap))
      && !labels.includes(period.toLocaleLowerCase("fr"))) details.push(period);
  return [details.filter(Boolean).join(" · "), choice];
}

function statusChip(doc, className, label, outcome) {
  const badge = element(doc, "span", className, label);
  if (outcome) badge.dataset.outcome = outcome;
  return badge;
}

function renderLeg(doc, leg, index, ticket, played, settled, display) {
  const canonical = isCanonicalTicket(ticket);
  const item = element(doc, "li", "tsukuyomi-ticket-leg");
  const content = element(doc, "div", "tsukuyomi-ticket-leg-content");
  const number = element(doc, "span", "tsukuyomi-ticket-leg-number", index + 1);
  number.setAttribute("aria-hidden", "true");
  item.append(number, content);
  const fixture = element(doc, "div", "tsukuyomi-ticket-fixture");
  fixture.append(element(doc, "span", "tsukuyomi-ticket-event", canonical ? canonicalEventLabel(leg) : leg.event));
  const kickoff = time(doc, leg.starts_at, display.kickoff, display.kickoffTitle);
  if (kickoff) fixture.append(" ", kickoff);
  if (canonical && ticket.sport === "MULTISPORT" && leg.sport) {
    const sport = sentenceCase(leg.sport);
    if (sport) fixture.append(" ", element(doc, "span", "tsukuyomi-ticket-market", sport[0].toLocaleUpperCase("fr") + sport.slice(1)));
  }
  content.append(fixture);

  const [market, choice] = canonical ? canonicalSelectionParts(leg) : selectionParts(leg, ticket.sport);
  const selection = element(doc, "p", "tsukuyomi-ticket-selection");
  selection.append(element(doc, "span", "tsukuyomi-ticket-choice", choice));
  if (market) selection.append(" ", element(doc, "span", "tsukuyomi-ticket-market", market));
  content.append(selection);

  const facts = element(doc, "div", "tsukuyomi-ticket-leg-facts");
  const measurements = [];
  if (Number.isFinite(leg.odds)) measurements.push({ label: "Cote", ...oddsDisplay(leg.odds, display.oddsFormat, canonical) });
  const estimate = selectionProbability(ticket, leg) ?? recalculatedSelectionProbability(ticket, leg);
  if (!canonical || estimate !== null) {
    measurements.push({
      label: "Prob. estimée",
      text: formatTicketProbability(estimate) || "—",
      title: canonical ? formatExactProbability(estimate) : null,
    });
  }
  const metrics = element(doc, "p", "tsukuyomi-ticket-measurement");
  for (const { label, text, title, ariaLabel } of measurements) {
    const pair = element(doc, "span", "", label + " ");
    const number = element(doc, "strong", "", text);
    numberNotation(number, { title, ariaLabel });
    pair.append(number);
    metrics.append(pair, " ");
  }
  facts.append(metrics);
  const outcome = Object.hasOwn(selectionOutcomes, leg.outcome) ? leg.outcome : null;
  const score = typeof leg.score === "string" && leg.score.trim();
  const showPlaceholder = !canonical && (played || settled);
  if (outcome || score || showPlaceholder) {
    if (outcome) item.dataset.outcome = outcome;
    const result = element(doc, "p", "tsukuyomi-ticket-leg-result");
    if (outcome || showPlaceholder) {
      const label = outcome ? selectionOutcomes[outcome] : settled ? "Non vérifiée" : "En attente";
      result.append(statusChip(doc, "tsukuyomi-ticket-leg-status", label, outcome));
    }
    if (score) result.append(element(doc, "span", "tsukuyomi-ticket-score", score));
    facts.append(" ", result);
  }
  content.append(facts);
  return item;
}

function metric(doc, label, value, outcome, notation = {}) {
  const item = element(doc, "div", "tsukuyomi-ticket-metric");
  if (outcome) item.dataset.outcome = outcome;
  const number = element(doc, "dd", "", value);
  numberNotation(number, notation);
  item.append(element(doc, "dt", "", label), number);
  return item;
}

function createPersonalStakeEditor(doc, ticket, following, draft) {
  const saved = ticket.personalStakeCents ?? null;
  const pending = following.pending.has(ticket.id);
  const editor = element(doc, "div", "tsukuyomi-ticket-stake");
  const label = element(doc, "label", "tsukuyomi-ticket-stake-label");
  const input = element(doc, "input", "tsukuyomi-ticket-stake-input");
  input.dataset.ticketId = ticket.id;
  input.type = "text";
  input.inputMode = "decimal";
  input.autocomplete = "off";
  input.placeholder = "Ex. 25,00";
  input.readOnly = pending;
  input.defaultValue = saved === null ? "" : (saved / 100).toFixed(2).replace(".", ",");
  if (draft !== undefined && parsePersonalStake(draft) !== saved) input.value = draft;

  const save = element(doc, "button", "tsukuyomi-tickets-button tsukuyomi-ticket-stake-save");
  save.type = "button";
  save.dataset.ticketId = ticket.id;
  function syncSave() {
    const unchanged = parsePersonalStake(input.value) === saved;
    save.setAttribute("aria-disabled", String(pending || unchanged));
    save.textContent = pending ? "En cours…" : unchanged && saved !== null ? "Enregistré" : "Enregistrer";
  }
  input.addEventListener("input", () => {
    input.setCustomValidity("");
    syncSave();
  });
  function saveStake() {
    if (save.getAttribute("aria-disabled") === "true") return;
    const cents = parsePersonalStake(input.value);
    if (cents === undefined) {
      input.setCustomValidity("Saisis un montant positif en CHF avec deux décimales au maximum.");
      input.reportValidity();
      return;
    }
    save.setAttribute("aria-disabled", "true");
    following.onSetStake(ticket.id, cents);
  }
  // The subscriber dashboard runs in a sandbox that disables native form submission.
  save.addEventListener("click", saveStake);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) {
      event.preventDefault();
      saveStake();
    }
  });
  syncSave();
  label.append(element(doc, "span", "", "Mise personnelle"), input);
  editor.append(label, save);
  return editor;
}

function createTicketCard(doc, ticket, played, open, {
  now = Date.now(), showImportedStake = false, showReasoning = false, reasoningOpen = false,
  following, personal = false, stakeDraft, display = legacyDisplay,
} = {}) {
  const canonical = isCanonicalTicket(ticket);
  const collapsible = played || (canonical && isPublished(ticket));
  const card = element(doc, "article", "tsukuyomi-ticket");
  const reasoningText = showReasoning && typeof ticket.reasoning === "string" ? ticket.reasoning.trim() : "";
  const reasoning = reasoningText ? element(doc, "details", "tsukuyomi-ticket-reasoning") : null;
  const canFollow = following && isFollowableTicketId(ticket.id);
  const stakeEditor = personal && canFollow && following.onSetStake
    ? createPersonalStakeEditor(doc, ticket, following, stakeDraft) : null;
  const actions = reasoning && canFollow ? element(doc, "div", "tsukuyomi-ticket-actions") : card;
  const header = element(doc, collapsible ? "summary" : "header", "tsukuyomi-ticket-header");
  const heading = element(doc, collapsible ? "span" : "div", "tsukuyomi-ticket-heading");
  const sports = typeof ticket.sport === "string" ? ticket.sport.trim() : "";
  const sport = sports ? sports[0].toLocaleUpperCase("fr") + (canonical ? sports.slice(1).toLocaleLowerCase("fr") : sports.slice(1)) : "";
  const title = [kinds[ticket.kind] || "Ticket", sport].filter(Boolean).join(" · ");
  const legs = Array.isArray(ticket.legs) ? ticket.legs.filter(Boolean) : [];
  const outcome = confirmedOutcome(ticket);
  const metadata = element(doc, collapsible ? "span" : "p", "tsukuyomi-ticket-meta");
  const published = time(doc, ticketDate(ticket), display.publication, display.publicationTitle);
  const selections = legs.length === 1 ? "1 sélection" : legs.length + " sélections";

  if (published) {
    metadata.append(published, " · ");
  }
  metadata.append(selections);
  if (collapsible && legs.length) {
    const outcomes = legs.map((leg) => selectionOutcome(ticket, leg));
    if (!outcome || outcomes.some((selection) => Object.hasOwn(selectionOutcomes, selection))) {
      const wins = outcomes.filter((selection) => selection === "won").length;
      const summary = wins + "/" + legs.length + (wins === 1 ? " gagnée" : " gagnées");
      const progress = element(doc, "span", "tsukuyomi-ticket-leg-wins", summary);
      progress.toggleAttribute("data-wins", wins > 0);
      metadata.append(" ", progress);
    }
  }
  heading.append(element(doc, collapsible ? "span" : "h3", "tsukuyomi-ticket-title", title), metadata);
  const settled = Boolean(outcome);
  const waiting = played || isAwaitingResult(ticket, now);
  const unpublished = ticket.duplicate_of ? "Écarté" : ticket.withdrawn_at ? "Retiré" : "Brouillon";
  const label = settled ? outcomeLabel[outcome]
    : canonical && !isPublished(ticket) ? unpublished : waiting ? "En attente" : "Publié";
  const badge = statusChip(doc, "tsukuyomi-ticket-status", label, settled ? outcome : null);
  header.append(heading);
  let content = card;
  if (collapsible) {
    const details = element(doc, "details", "tsukuyomi-ticket-disclosure");
    if (ticket.id) details.dataset.ticketId = ticket.id;
    details.open = open;
    const controls = element(doc, "span", "tsukuyomi-ticket-summary-end");
    const chevron = element(doc, "span", "tsukuyomi-ticket-chevron");
    chevron.setAttribute("aria-hidden", "true");
    controls.append(badge, chevron);
    header.append(controls);
    card.classList.add("tsukuyomi-ticket--played");
    card.append(details);
    content = details;
    card.addEventListener("click", ({ target }) => {
      // Both native disclosures handle their own clicks and keyboard events.
      if (details.contains(target) || reasoning?.contains(target) || stakeEditor?.contains(target)
          || (actions !== card && actions.contains(target))) return;
      const selection = doc.getSelection();
      if (selection?.toString() && card.contains(selection.anchorNode)) return;
      details.open = !details.open;
    });
  } else {
    header.append(badge);
  }

  const legList = element(doc, "ol", "tsukuyomi-ticket-legs");
  legList.setAttribute("role", "list");
  legs.forEach((leg, index) => legList.append(renderLeg(doc, leg, index, ticket, played, settled, display)));
  if (!legs.length) legList.append(element(doc, "li", "tsukuyomi-ticket-meta", "Sélections non renseignées"));

  const estimate = ticketProbability(ticket) ?? recalculatedTicketProbability(ticket);
  content.append(header, legList);
  if (!canonical || estimate !== null) {
    const probability = element(doc, "p", "tsukuyomi-ticket-probability", "Probabilité du ticket · ");
    const amount = element(doc, "strong", "", formatTicketProbability(estimate) || "—");
    const exact = canonical && formatExactProbability(estimate);
    if (exact && exact !== amount.textContent) {
      amount.title = exact;
      amount.setAttribute("aria-label", exact);
    }
    probability.append(amount);
    content.append(probability);
  }

  const metrics = element(doc, "dl", "tsukuyomi-ticket-odds");
  const odds = oddsDisplay(ticket.odds, display.oddsFormat, canonical);
  metrics.append(metric(doc, "Cote totale", odds.text, null, odds));
  const payoutOdds = ticket.settlement?.payout_odds;
  if (outcome === "won" && Number.isFinite(payoutOdds) && payoutOdds >= 1) {
    const decimalOdds = Number.isFinite(ticket.odds) ? decimal.format(ticket.odds) : "—";
    if (decimal.format(payoutOdds) !== decimalOdds) {
      const payout = oddsDisplay(payoutOdds, display.oddsFormat, false);
      metrics.append(metric(doc, "Cote réglée", payout.text, null, payout));
    }
  }
  const stake = ticketStake(ticket);
  if (!stakeEditor) metrics.append(metric(doc, "Mise de référence", formatChf(stake)));
  if (showImportedStake && canonical && !isPublished(ticket) && !ticket.withdrawn_at && !settled
      && Number.isFinite(ticket.stake_chf) && ticket.stake_chf > 0 && ticket.stake_chf !== stake) {
    metrics.append(metric(doc, "Mise transmise", formatChf(ticket.stake_chf)));
  }
  const net = stakeEditor ? personalNetAmount(ticket) : netAmount(ticket);
  if (Number.isFinite(net)) metrics.append(metric(doc, net < 0 ? "Perte nette" : "Gain net", formatChf(net, true), outcome));
  card.append(metrics);
  if (stakeEditor) card.append(stakeEditor);
  if (reasoning) {
    if (ticket.id) reasoning.dataset.ticketId = ticket.id;
    reasoning.open = reasoningOpen;
    reasoning.append(element(doc, "summary", "tsukuyomi-ticket-reasoning-toggle", "Raisonnement"),
      element(doc, "p", "tsukuyomi-ticket-reasoning-text", reasoningText));
    actions.append(reasoning);
  }
  if (canFollow) {
    const isFollowing = following.ids.has(ticket.id);
    const label = isFollowing ? "Ne plus suivre" : "Suivre";
    const button = element(doc, "button", "tsukuyomi-tickets-button tsukuyomi-ticket-follow", label);
    button.type = "button";
    button.dataset.ticketId = ticket.id;
    if (legs[0]?.event) button.setAttribute("aria-label", label + " le pronostic · " + legs[0].event);
    button.toggleAttribute("data-following", isFollowing);
    if (following.pending.has(ticket.id)) button.setAttribute("aria-disabled", "true");
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (button.getAttribute("aria-disabled") === "true") return;
      button.setAttribute("aria-disabled", "true");
      following.onSet(ticket.id, !isFollowing);
    });
    actions.append(button);
  }
  if (actions !== card) card.append(actions);
  return card;
}

function isPublished(ticket) {
  return typeof ticket?.published_at === "string" && Number.isFinite(Date.parse(ticket.published_at));
}

function isAwaitingResult(ticket, now) {
  if (!isPublished(ticket) || confirmedOutcome(ticket) || !Array.isArray(ticket.legs)) return false;
  if (ticket.legs.some((leg) => Object.hasOwn(selectionOutcomes, leg?.outcome))) return true;
  return isCanonicalTicket(ticket) && ticket.legs.some((leg) => Date.parse(leg?.starts_at) <= now);
}

export function upcomingTicketKickoff(ticket, now = Date.now()) {
  if (!Array.isArray(ticket.legs) || !ticket.legs.length) return Infinity;
  let firstKickoff = Infinity;
  for (const leg of ticket.legs) {
    const kickoff = Date.parse(leg?.starts_at);
    if (!Number.isFinite(kickoff) || kickoff <= now) return Infinity;
    firstKickoff = Math.min(firstKickoff, kickoff);
  }
  return firstKickoff;
}

export function nextTicketKickoff(tickets, now = Date.now()) {
  let next = Infinity;
  for (const ticket of tickets) {
    if (isPublished(ticket)) next = Math.min(next, upcomingTicketKickoff(ticket, now));
  }
  return next;
}

export function ticketsForView(tickets, { view = "upcoming", now = Date.now(), includePending = false } = {}) {
  if (view === "following") {
    const played = ticketsForView(tickets, { view: "played", now, includePending: true });
    const published = ticketsForView(tickets, { view: "latest", now });
    const byId = new Map([...played, ...published].map((ticket) => [ticket.id, ticket]));
    return [...byId.values()].sort((a, b) => Date.parse(ticketDate(b)) - Date.parse(ticketDate(a)));
  }
  const played = view === "played";
  const ordered = tickets.filter((ticket) => {
    if (isCanonicalTicket(ticket)) {
      if (played) {
        return (Boolean(confirmedOutcome(ticket)) && (Boolean(ticket.placed_at) || isPublished(ticket)))
          || (includePending && isAwaitingResult(ticket, now));
      }
      if (!isPublished(ticket)) return false;
      return view === "latest" || (!confirmedOutcome(ticket) && Number.isFinite(upcomingTicketKickoff(ticket, now)));
    }
    if (played && ticket.placed_at) return ticket.id !== hiddenPlayedTicketId;
    if (!isPublished(ticket)) return false;
    if (view === "latest") return true;
    const upcoming = !ticket.settlement && Number.isFinite(upcomingTicketKickoff(ticket, now));
    return played ? !upcoming : upcoming;
  }).sort((a, b) => Date.parse(ticketDate(b)) - Date.parse(ticketDate(a)));
  if (played) {
    const [first, second] = playedTicketSwap.map((id) => ordered.findIndex((ticket) => ticket.id === id));
    if (first !== -1 && second !== -1) [ordered[first], ordered[second]] = [ordered[second], ordered[first]];
  }
  return ordered;
}

export function recentPlayedTicketIds(tickets, options) {
  return new Set(ticketsForView(tickets, { ...options, view: "played" }).slice(0, 2).map((ticket) => ticket.id));
}

function orderResultCards(rows, ticketIds) {
  const positions = [];
  const winners = [];
  const losers = [];
  for (const [index, ticket] of rows.entries()) {
    if (!ticketIds.has(ticket.id)) continue;
    const outcome = confirmedOutcome(ticket);
    if (outcome !== "won" && outcome !== "lost") continue;
    positions.push(index);
    (outcome === "won" ? winners : losers).push(ticket);
  }
  const ordered = [...winners, ...losers];
  positions.forEach((position, index) => { rows[position] = ordered[index]; });
}

function renderFeed(mount, {
  tickets = [], status, onRetry, filtered, now = Date.now(), includePending = false, showReasoning = false,
  following, followingError, focusFallback, displayPreferences,
}, { view, onViewAll }) {
  const doc = mount.ownerDocument;
  const feed = element(doc, "div", onViewAll ? "tsukuyomi-tickets-latest" : "tsukuyomi-tickets-page");
  const played = view === "played";
  const followed = view === "following";
  feed.dataset.ticketView = view;
  const sameView = mount.firstElementChild?.dataset.ticketView === view;
  const disclosureStates = (className) => new Map(sameView ? Array.from(
    mount.querySelectorAll(`.${className}[data-ticket-id]`),
    (details) => [details.dataset.ticketId, details.open],
  ) : []);
  const openTickets = disclosureStates("tsukuyomi-ticket-disclosure");
  const openReasoning = disclosureStates("tsukuyomi-ticket-reasoning");
  const stakeDrafts = new Map();
  if (sameView && followed) {
    for (const input of mount.querySelectorAll(".tsukuyomi-ticket-stake-input")) {
      if (input.value !== input.defaultValue) stakeDrafts.set(input.dataset.ticketId, input.value);
    }
  }
  const active = doc.activeElement;
  const focusSelector = [
    ".tsukuyomi-ticket-follow", ".tsukuyomi-ticket-reasoning-toggle", ".tsukuyomi-ticket-disclosure > summary",
    ".tsukuyomi-ticket-stake-input", ".tsukuyomi-ticket-stake-save",
  ].find((selector) => active?.matches(selector));
  const focusedTicket = sameView && focusSelector && mount.contains(active)
    ? active.dataset.ticketId || active.parentElement.dataset.ticketId
    : null;
  let nextFocus;
  const rows = status === "ready" ? ticketsForView(tickets, { view, now, includePending }) : [];
  if (played || view === "latest") {
    for (const ticketIds of resultDisplayGroups) orderResultCards(rows, ticketIds);
  }
  if (played) orderResultCards(rows, december9PlayedIds);
  if (followingError) {
    const notice = element(doc, "p", "tsukuyomi-ticket-follow-error", followingError);
    notice.setAttribute("role", "status");
    feed.append(notice);
  }
  if (!rows.length) {
    let message = view === "upcoming" ? "Aucun ticket à jouer pour le moment." : "Aucun ticket dans cet historique.";
    if (filtered) message = "Aucun ticket ne correspond à ces filtres.";
    if (view === "latest") message = "Aucun pronostic publié pour le moment.";
    if (status === "loading") message = played ? "Chargement de l’historique…" : "Chargement des pronostics…";
    if (status === "error") message = played ? "L’historique est momentanément indisponible." : "Les pronostics sont momentanément indisponibles.";
    if (followed) {
      message = status === "loading" ? "Chargement de ton suivi…"
        : status === "error" ? "Ton suivi est momentanément indisponible."
          : "Aucun pronostic suivi. Utilise « Suivre » sur les tickets que tu souhaites retrouver ici.";
    }
    const notice = element(doc, "p", "tsukuyomi-ticket-notice", message);
    notice.setAttribute("role", "status");
    feed.append(notice);
    if (status === "error" && onRetry) {
      const retry = element(doc, "button", "tsukuyomi-tickets-button tsukuyomi-tickets-retry", "Réessayer");
      retry.type = "button";
      retry.addEventListener("click", onRetry);
      feed.append(retry);
    }
  } else {
    const display = ticketDisplay(displayPreferences);
    if (!onViewAll) {
      const count = rows.length === 1 ? "1 pronostic" + (followed ? " suivi" : "")
        : rows.length + " pronostics" + (followed ? " suivis" : "");
      feed.append(element(doc, "p", "tsukuyomi-ticket-count", count));
    }
    const shown = onViewAll ? rows.slice(0, 4) : rows;
    const pending = played && includePending ? shown.filter((ticket) => isAwaitingResult(ticket, now)) : [];
    const groups = pending.length ? [
      ["En attente de résultat", pending],
      ["Historique", shown.filter((ticket) => !isAwaitingResult(ticket, now))],
    ] : [[null, shown]];
    for (const [title, group] of groups) {
      if (!group.length) continue;
      if (title) feed.append(element(doc, "h3", "tsukuyomi-tickets-group-title", title));
      const list = element(doc, "ul", "tsukuyomi-ticket-list");
      for (const ticket of group) {
        const item = element(doc, "li", "tsukuyomi-ticket-item");
        const playedCard = played || (followed && (Boolean(ticket.placed_at || confirmedOutcome(ticket)) || isAwaitingResult(ticket, now)));
        item.append(createTicketCard(doc, ticket, playedCard, openTickets.get(ticket.id) ?? !playedCard, {
          now,
          showReasoning: typeof showReasoning === "function" ? showReasoning(ticket) : showReasoning,
          reasoningOpen: openReasoning.get(ticket.id),
          following,
          personal: followed,
          stakeDraft: stakeDrafts.get(ticket.id),
          display,
        }));
        if (focusedTicket && focusedTicket === ticket.id) nextFocus = item.querySelector(focusSelector);
        list.append(item);
      }
      feed.append(list);
    }
  }
  if (onViewAll) {
    const button = element(doc, "button", "tsukuyomi-tickets-button tsukuyomi-tickets-view-all", "Voir tous les pronostics");
    button.type = "button";
    button.addEventListener("click", onViewAll);
    feed.append(button);
  }
  mount.replaceChildren(feed);
  (nextFocus || (focusedTicket && focusFallback))?.focus?.({ preventScroll: true });
  if (focusSelector === ".tsukuyomi-ticket-stake-input" && nextFocus?.value === active.value) {
    nextFocus.setSelectionRange(active.selectionStart, active.selectionEnd);
  }
}

export function renderTickets(mount, data) {
  renderFeed(mount, data, { view: "upcoming" });
}

export function renderPlayedTickets(mount, data) {
  renderFeed(mount, data, { view: "played" });
}

export function renderFollowedTickets(mount, data) {
  renderFeed(mount, data, { view: "following" });
}

export function renderFeaturedTicket(mount, ticket) {
  mount.replaceChildren(createTicketCard(mount.ownerDocument, ticket, true, true));
}

export function renderPublicationTicket(mount, ticket, { showReasoning = false } = {}) {
  mount.replaceChildren(createTicketCard(mount.ownerDocument, ticket, false, true, { showImportedStake: true, showReasoning }));
}

export function renderLatestTickets(mount, { onViewAll, ...data }) {
  renderFeed(mount, data, { view: "latest", onViewAll });
}
