const hints = {
  fixture_not_found: "match introuvable dans PS-AUTO. Vérifie les noms et l’heure du match",
  ambiguous_fixture: "plusieurs matchs correspondent. Vérifie les équipes et l’heure du match",
  unsupported_market: "règle non reconnue. Vérifie le marché, le choix et la limite",
  unsupported_ticket: "format de ticket incompatible avec le règlement automatique",
  feed_unavailable: "calendrier PS-AUTO indisponible. Réessaie dans quelques minutes",
  unavailable: "contrôle indisponible. Réessaie dans quelques minutes",
  changed: "le ticket a changé. Actualise la liste avant de réessayer",
  unauthorized: "session expirée. Reconnecte-toi",
  forbidden: "accès administrateur requis",
};
export async function requireCalendarValidation(client, ticketId, operation, content) {
  let result;
  try {
    result = await client.functions.invoke("validate-publication-calendar", {
      body: { ticketId, operation, ...(operation === "edit" && { content: { kind: content.kind, legs: content.legs } }) },
    });
  } catch { /* Never fall back to an unchecked publication. */ }
  let report = result?.data;
  if (!report && typeof result?.error?.context?.json === "function") {
    try { report = await result.error.context.json(); } catch {}
  }
  if (!result?.error && report?.ready === true) return;
  const notes = Array.isArray(report?.legs) ? report.legs.filter((leg) => hints[leg.reason]).map((leg) =>
    (leg.event || "Sélection " + (leg.index + 1)) + " : " + hints[leg.reason]) : [];
  const label = operation === "edit" ? "Modification non enregistrée" : "Publication bloquée, ticket conservé en brouillon";
  throw new Error(label + ". " + (notes.length ? notes.join(" ; ") : hints[report?.reason] ?? hints.unavailable) + ".");
}
