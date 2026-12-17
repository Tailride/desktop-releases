(() => {
  // src/shared/suppliers/autoScan.ts
  var DAY_MS = 24 * 60 * 60 * 1e3;

  // src/shared/suppliers/portalBlueprints.ts
  var STRIPE_INVOICE_LINK = 'a[href*="invoice.stripe.com"]';
  var STRIPE_VIEW_MORE_LABELS = [
    "view more",
    "ver m\xE1s",
    "ver mais",
    "voir plus",
    "mehr anzeigen",
    "visualizza altro",
    "mostra altro",
    "meer weergeven",
    "poka\u017C wi\u0119cej",
    "zobrazit v\xEDce",
    "\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u044C",
    "\u043F\u043E\u043A\u0430\u0437\u0430\u0442\u0438 \u0431\u0456\u043B\u044C\u0448\u0435",
    "daha fazla",
    "vis mere",
    "visa mer",
    "n\xE4yt\xE4 lis\xE4\xE4",
    "\u3055\u3089\u306B\u8868\u793A",
    "\uB354 \uBCF4\uAE30"
  ].join("|");
  var STRIPE_CURRENCY = "(?:[\u20AC\xA3$\xA5\u20BA\u20B4\u20B9\u20BD\u20A9\u0E3F]|z\u0142|K\u010D|kr|[A-Z]{3})";
  var STRIPE_AMOUNT = "\\d+(?:[.,\\s\\u00A0]\\d{3})*(?:[.,]\\d{1,2})?";
  var STRIPE_PRICE_REGEX = `${STRIPE_CURRENCY}\\s*${STRIPE_AMOUNT}|${STRIPE_AMOUNT}\\s+${STRIPE_CURRENCY}`;
  var STRIPE_PORTAL_BLUEPRINT = {
    id: "stripe-portal",
    label: "Stripe billing portal",
    note: "This is a Stripe billing portal. Tailride already knows how to read these \u2014 no recording needed.",
    // Stripe portal links are per-product, not per-visit, so the page's own
    // address is the right entry point. The field stays editable because a
    // vendor CAN hand out a per-session link, in which case the durable entry
    // point is their own "Manage billing" page.
    editableEntryUrl: true,
    entryUrlHint: 'Tailride opens this address on every run. If your vendor gives out a one-time link, use their "Manage billing" page instead.',
    extraMatches: ["https://billing.stripe.com/*", "https://*.stripe.com/*"],
    // The older portal shows invoice links on its first page; the current one
    // (December 2026) shows none there, but every portal page is served with
    // its session data in #preloaded_json, which the engine reads its invoice
    // list with (stripePortalApi.js).
    domProbe: `${STRIPE_INVOICE_LINK}, script#preloaded_json`,
    recipe: {
      rowSelector: STRIPE_INVOICE_LINK,
      downloadMode: "href",
      // Stripe's portal commits this control through the button's native
      // activation behavior; a hand-built pointer event sequence only
      // preloads anchors without updating the visible history.
      clickMode: "native",
      steps: [
        // The session page renders its history after an XHR, so the rows
        // are not in the document when the engine first looks.
        { action: "waitFor", selector: STRIPE_INVOICE_LINK, timeoutMs: 2e4 },
        // Only the most recent invoices are shown up front. The control has
        // no stable attribute, so it is matched by its label.
        {
          action: "clickWhileExists",
          selector: '[data-testid="view-more-button"]',
          text: STRIPE_VIEW_MORE_LABELS,
          maxClicks: 20,
          waitMs: 1500
        }
      ],
      fields: {
        // Each row IS the anchor: the date is its first span, and the
        // amount is picked out of the row text by currency.
        date: { selector: "span" },
        price: { regex: STRIPE_PRICE_REGEX },
        // The row itself is the anchor; without an explicit attr read the
        // generic engine only searches for a nested link and drops the row.
        link: { attr: "href" }
      }
    }
  };

  // src/shared/suppliers/elevenlabsRecipe.ts
  var ELEVENLABS_RECIPE = {
    ...STRIPE_PORTAL_BLUEPRINT.recipe,
    slug: "elevenlabs",
    label: "ElevenLabs",
    invoices: "https://elevenlabs.io/app/subscription/invoices",
    matches: ["https://elevenlabs.io/*", "https://billing.stripe.com/*", "https://invoice.stripe.com/*"],
    faviconUrl: "https://www.google.com/s2/favicons?domain=elevenlabs.io&sz=64",
    steps: [
      { action: "openStripePortal", selector: 'button, a[role="button"]', text: "Stripe", timeoutMs: 3e4 },
      ...STRIPE_PORTAL_BLUEPRINT.recipe.steps || []
    ]
  };

  // src/shared/suppliers/importedWorkflow.ts
  var LINEAR_LIST_SCRIPTS = [`(() => {
  const section = document.querySelector('#recent-invoices')
  const receipts = Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]') || []).map((a) => ({ url: a.href }))
  if (receipts.length === 0) throw new Error('No invoices found')
  return receipts
})()`, `(() => {
const section=document.querySelector("#recent-invoices");const receipts=Array.from(section?.querySelectorAll('a[href*="invoice.stripe.com"]')||[]).map(a=>({url:a.href}));if(receipts.length===0)throw new Error("No invoices found");return receipts
})()`].map((script) => script.replace(/\s+/g, " "));

  // src/shared/suppliers/scanCursor.ts
  var DAY_MS2 = 24 * 60 * 60 * 1e3;

  // src/shared/suppliers/customRecipes.ts
  var API_LIMITS = {
    maxUrlLength: 1e3,
    maxPathLength: 200,
    maxPathDepth: 12,
    maxRewriteLength: 300,
    maxItems: 500,
    maxPages: 20,
    maxPaginatedItems: 5e3,
    maxPageBytes: 2 * 1024 * 1024
  };

  // src/shared/utils_auth.ts
  var SESSION_MAX_AGE_MS = 30 * 60 * 1e3;

  // src/shared/suppliers/remoteRecipes.ts
  var REMOTE_RECIPES_MAX_AGE_MS = 12 * 60 * 60 * 1e3;

  // src/shared/utils_commons.ts
  var SCAN_START_DATE_ACTION = "getScanStartDate";
  var SCAN_START_DATE_REPLY_MS = 3e3;
  function isPortalPageContext() {
    if (typeof document === "undefined" || typeof location === "undefined") return false;
    return location.protocol === "http:" || location.protocol === "https:";
  }
  async function askRunnerForStartDate() {
    if (!isPortalPageContext()) return null;
    const sendMessage = globalThis.chrome?.runtime?.sendMessage;
    if (typeof sendMessage !== "function") return null;
    try {
      const reply = await Promise.race([
        Promise.resolve(chrome.runtime.sendMessage({ action: SCAN_START_DATE_ACTION })),
        new Promise((resolve) => setTimeout(() => resolve(void 0), SCAN_START_DATE_REPLY_MS))
      ]);
      const startDate = reply?.startDate;
      return typeof startDate === "string" ? startDate : null;
    } catch {
      return null;
    }
  }
  async function getStartDate() {
    const { startDate } = await chrome.storage.sync.get({ startDate: "" });
    const scoped = await askRunnerForStartDate();
    return scoped !== null ? scoped : startDate;
  }
  var sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  var CacheInvoice = class {
    static async get() {
      return (await chrome.storage.local.get({ downloadedInvoices: [] })).downloadedInvoices;
    }
    static async add(keys) {
      let invoices = await this.get();
      invoices.push(...keys);
      await chrome.storage.local.set({ downloadedInvoices: invoices });
    }
    static async clear() {
      await chrome.storage.local.remove("downloadedInvoices");
    }
    static async has(key) {
      const invoices = await this.get();
      return invoices.includes(key);
    }
    /** True when any of `keys` is cached: one document a parser may name more than one way. */
    static async hasAny(keys) {
      const invoices = await this.get();
      return keys.some((key) => typeof key === "string" && invoices.includes(key));
    }
    static async remove(key) {
      const invoices = await this.get();
      const invoicesFiltered = invoices.filter((v) => v !== key);
      await chrome.storage.local.set({ downloadedInvoices: invoicesFiltered });
    }
  };

  // src/shared/i18n/messages/runtime/de.json
  var de_default = {
    "banner.scanning": "\u{1F504} Tailride: {portal} wird durchsucht\u2026",
    "banner.preparing": "\u{1F504} Tailride: {portal} wird vorbereitet\u2026",
    "banner.fetching": "\u{1F504} Tailride: {portal}-Rechnungen werden abgerufen\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: Rechnungsliste von {portal} wird abgerufen\u2026",
    "banner.processing": "\u{1F504} Tailride verarbeitet Ihre {portal}-Rechnungen\u2026 Bitte schlie\xDFen Sie dieses Fenster nicht",
    "banner.processingInvoices": "Rechnungen werden verarbeitet\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: Seite {page} wird durchsucht\u2026 ({count} Rechnung gefunden)",
    "banner.scanningPage_other": "\u{1F504} Tailride: Seite {page} wird durchsucht\u2026 ({count} Rechnungen gefunden)",
    "banner.readingPage": "\u{1F504} Tailride: {portal}-Seite {page}/{total} wird gelesen\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} {portal}-Eintrag gefunden. Wird verarbeitet\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} {portal}-Eintr\xE4ge gefunden. Werden verarbeitet\u2026",
    "banner.processingItem": "\u{1F504} Tailride: {current}/{total} wird verarbeitet\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: Rechnung {current}/{total} wird heruntergeladen\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: Beleg {current}/{total} wird heruntergeladen\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} {portal}-Rechnungen heruntergeladen\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: {count} {portal}-Rechnung wird heruntergeladen\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: {count} {portal}-Rechnungen werden heruntergeladen\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: Rechnung {current}/{total} wird ge\xF6ffnet\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal}-Rechnung {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: {count} {portal}-Rechnungsseite wird ge\xF6ffnet\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: {count} {portal}-Rechnungsseiten werden ge\xF6ffnet\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: {portal}-Rechnung {current}/{total} wird abgerufen\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: Rechnungs-PDF {count} erfasst\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: {count} {portal}-Rechnungsseite wird erfasst\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: {count} {portal}-Rechnungsseiten werden erfasst\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird auf der Seite erfasst\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden auf der Seite erfasst\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: {portal}-Rechnungen werden erfasst (bis zu {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} Rechnung erfasst\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} Rechnungen erfasst\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird hochgeladen\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden hochgeladen\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnung wird zum Upload gesendet\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: {count} {portal}-Rechnungen werden zum Upload gesendet\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: Warten auf die Daten des erzeugten PDFs\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: Browser-Downloads werden f\xFCr den Upload beobachtet\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} {portal}-Rechnung gefunden. Wird zum Download gesendet.",
    "banner.foundSending_other": "\u2705 Tailride: {count} {portal}-Rechnungen gefunden. Werden zum Download gesendet.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} {portal}-Rechnung zum Download gesendet.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} {portal}-Rechnungen zum Download gesendet.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} Download einer {portal}-Rechnung gestartet.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} Downloads von {portal}-Rechnungen gestartet.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} Downloads von {portal}-Rechnungen gestartet.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} neue {portal}-Rechnung heruntergeladen.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} neue {portal}-Rechnungen heruntergeladen.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} {portal}-Rechnung verarbeitet.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} {portal}-Rechnungen verarbeitet.",
    "banner.processedItems_one": "\u2705 Tailride: {count} {portal}-Eintrag verarbeitet. Rechnungen zum Download gesendet.",
    "banner.processedItems_other": "\u2705 Tailride: {count} {portal}-Eintr\xE4ge verarbeitet. Rechnungen zum Download gesendet.",
    "banner.allProcessed": "\u2705 Tailride: Alle Rechnungen wurden erfolgreich verarbeitet!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 letzte Seite erreicht.",
    "banner.none": "\u2705 Tailride: Keine neuen {portal}-Rechnungen gefunden.",
    "banner.noneFound": "\u2705 Tailride: Keine Rechnungen auf {portal} gefunden.",
    "banner.nonePeriod": "\u2705 Tailride: Keine neuen Rechnungen im gew\xE4hlten Zeitraum.",
    "banner.noneStartDate": "\u2705 Tailride: Keine Rechnung entspricht Ihrem Startdatum.",
    "banner.noPeriods": "\u274C Tailride: Auf dieser Seite wurden keine Abrechnungszeitr\xE4ume gefunden.",
    "banner.tableNotFound": "\u274C Tailride: Die {portal}-Transaktionstabelle wurde nicht gefunden.",
    "banner.loginRequired": "\u{1F510} Tailride: Bitte melden Sie sich bei {portal} an und starten Sie erneut.",
    "banner.couldNotFetch": "\u274C Tailride: {portal}-Rechnungen konnten nicht abgerufen werden.",
    "banner.error": "\u274C Tailride: Fehler beim Verarbeiten der {portal}-Rechnungen.",
    "banner.errorPortal": "\u274C Tailride: Fehler beim Verarbeiten dieses Portals.",
    "banner.captureFailed": "\u274C {portal}: Tailride konnte die heruntergeladenen PDFs nicht f\xFCr den Upload erfassen. Der Tab bleibt zur Fehlersuche ge\xF6ffnet.",
    "banner.captureEmpty": "\u274C {portal}: Tailride hat keine PDF-Daten zum Hochladen erfasst. Der Tab bleibt zur Fehlersuche ge\xF6ffnet.",
    "banner.errorConsole": "\u274C Tailride: {portal}-Rechnungen konnten nicht verarbeitet werden (siehe Konsole).",
    "banner.failedRetry": "\u274C Tailride: Verarbeitung der {portal}-Rechnungen fehlgeschlagen. Bitte erneut versuchen.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnung konnte in Safari nicht erfasst werden.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnungen konnten in Safari nicht erfasst werden.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnung konnte nicht heruntergeladen werden.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal}-Rechnungen konnten nicht heruntergeladen werden.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: Die {portal}-Zeilen enthalten keinen Detaillink zum \xD6ffnen.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} {portal}-Rechnung auf Seite {page} gefunden.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} {portal}-Rechnungen auf Seite {page} gefunden.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 Startdatum erreicht.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} antwortet nicht mehr. Der Rest wird beim n\xE4chsten Durchsuchen abgerufen.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 Suche nach weiteren Rechnungen\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 Seite {page} wird geladen\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: {portal}-Transaktionsverlauf wird geladen\u2026",
    "banner.processingShort": "\u{1F504} Tailride: {portal}-Rechnungen werden verarbeitet\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: Zeitraum {current}/{total} wird verarbeitet\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnung wird zum Upload gesendet\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnungen werden zum Upload gesendet\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnung wird auf der Seite erfasst\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: {count} verkn\xFCpfte {portal}-Rechnungen werden auf der Seite erfasst\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F {count} Rechnung wird hochgeladen\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F {count} Rechnungen werden hochgeladen\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F {current}/{total} werden hochgeladen\u2026",
    "banner.rateLimited": "\u23F3 Ratenbegrenzung, 60 s Wartezeit\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} hochgeladen",
    "banner.uploadFailedFor": "\u274C Upload von {key} fehlgeschlagen",
    "banner.failedFor": "\u274C Fehlgeschlagen f\xFCr {key}",
    "banner.finishedUploading": "\u2705 Upload abgeschlossen: {current}/{total}",
    "progress.label.processedOnPage": "Auf der Seite verarbeitet",
    "progress.label.remaining": "Verbleibend",
    "progress.stage.processingPage": "Seite wird verarbeitet",
    "progress.stage.preparingPage": "Rechnungen der Seite werden vorbereitet",
    "progress.stage.checkingInvoice": "Rechnung wird gepr\xFCft",
    "progress.stage.skippedMissingUrl": "\xDCbersprungen (URL fehlt)",
    "progress.stage.skippedBeforeStartDate": "\xDCbersprungen (vor dem Startdatum)",
    "progress.stage.alreadyProcessed": "Bereits verarbeitet (im Cache)",
    "progress.stage.downloadingDocument": "Dokument wird heruntergeladen",
    "progress.stage.rateLimited": "Ratenbegrenzung, 60 s Wartezeit",
    "progress.stage.uploading": "Upload zu Tailride",
    "progress.stage.uploaded": "Hochgeladen",
    "progress.stage.uploadFailed": "Upload fehlgeschlagen ({key})",
    "progress.stage.failed": "Fehlgeschlagen ({key})",
    "progress.stage.pageDone": "Seite fertig ({recent}/{eligible} hochgeladen)",
    "progress.stage.loadingNextPage": "N\xE4chste Seite wird geladen",
    "progress.stage.switchingYear_one": "Wechsel zu Jahr {year} (noch {count} Jahr)",
    "progress.stage.switchingYear_other": "Wechsel zu Jahr {year} (noch {count} Jahre)",
    "notify.autoScan.title": "Tailride-Autosuche",
    "notify.autoScan.fetched_one": "{count} neue Rechnung abgerufen.",
    "notify.autoScan.fetched_other": "{count} neue Rechnungen abgerufen.",
    "notify.autoScan.none": "Keine neuen Rechnungen gefunden.",
    "notify.autoScan.attention": "Erfordert Aufmerksamkeit: {portals}.",
    "notify.meta.configMissing": "Bitte hinterlegen Sie Meta-Business-ID und Werbekonto-ID oder f\xFCgen Sie Konten in den Einstellungen hinzu.",
    "teach.title": "Tailride \xB7 Portal beibringen",
    "teach.cancel": "Abbrechen",
    "teach.drag": "Zum Verschieben ziehen",
    "teach.intro": "Klicken Sie auf eine Schaltfl\xE4che und danach auf das passende Element auf der Seite.",
    "teach.defaultName": "Eigenes Portal",
    "teach.namePrompt": "Portalname",
    "teach.namePlaceholder": "Portalname (z. B. Mein Versorger)",
    "teach.foreground": "Ben\xF6tigt einen sichtbaren Tab (geplante Suchen bringen ihn in den Vordergrund)",
    "teach.foregroundTitle": "Der Browser rendert unsichtbare Tabs nicht. Ein Portal, das seine Rechnungsliste nur auf dem Bildschirm aufbaut, liefert bei einer Suche im Hintergrund daher nichts.",
    "teach.repairTitle": "Tailride \xB7 Rezept reparieren",
    "teach.repairIntro": "Pr\xFCfen Sie die Rechnungszeilen, das Datum und den Downloadlink vor dem Speichern.",
    "teach.findWithAi": "\u2728 Mit KI finden",
    "teach.save": "Speichern",
    "teach.saveAndRun": "Speichern und ausf\xFChren",
    "teach.clear": "L\xF6schen",
    "teach.clearStep": "{step} l\xF6schen",
    "teach.matched_one": "{count} Zeile gefunden",
    "teach.matched_other": "{count} Zeilen gefunden",
    "teach.step.row": "1. Rechnungszeilen",
    "teach.step.date": "2. Datum (in einer Zeile)",
    "teach.step.price": "3. Betrag (optional)",
    "teach.step.link": "4. Download-Link",
    "teach.step.id": "Rechnungs- / Bestellnummer",
    "teach.step.idHint": "W\xE4hlen Sie die Rechnungs- oder Bestellnummer, damit sp\xE4tere L\xE4ufe bereits heruntergeladene Rechnungen wiedererkennen.",
    "teach.step.filter": "Zu pr\xFCfende Statuszelle",
    "teach.step.skipPlaceholder": "Zeilen \xFCberspringen, die \u2026 enthalten (z. B. uneinbringlich, storniert)",
    "teach.step.skipHint": "W\xF6rter durch Komma getrennt. Lassen Sie die Zelle leer, um die ganze Zeile zu durchsuchen.",
    "teach.step.skipZero": "Zeilen mit Betrag null \xFCberspringen",
    "teach.step.pointerClicks": "Diese Website ignoriert normale Klicks",
    "teach.step.pointerClicksTitle": "Manche Websites (React-/Radix-Men\xFCs) ignorieren gew\xF6hnliche Klicks und reagieren nur auf eine vollst\xE4ndige Maustastenfolge.",
    "teach.step.more": "Weitere Optionen",
    "teach.pagination.title": "5. Seitennavigation",
    "teach.pagination.type.next": "Weiter-Schaltfl\xE4che",
    "teach.pagination.type.select": "Monats-Dropdown",
    "teach.pagination.type.items": "Monatsliste (Links)",
    "teach.pagination.type.menu": "Monats-Pop-up-Men\xFC",
    "teach.pagination.pick.next": "5. N\xE4chste Seite (optional)",
    "teach.pagination.pick.select": "5. Dropdown ausw\xE4hlen",
    "teach.pagination.pick.items": "5. Monatslink ausw\xE4hlen",
    "teach.pagination.pick.menu": "5b. Monat im Men\xFC ausw\xE4hlen",
    "teach.pagination.pick.menuOpen": "5a. Men\xFCschaltfl\xE4che ausw\xE4hlen",
    "teach.pagination.hint.next": "Klicken Sie auf die Schaltfl\xE4che \u201EWeiter\u201C / \u201EMehr laden\u201C (optional).",
    "teach.pagination.hint.select": "Klicken Sie auf das Monats-/Zeitraum-Dropdown \u2014 Tailride geht jede Option durch.",
    "teach.pagination.hint.items": "Klicken Sie auf einen Monats-/Zeitraumlink \u2014 Tailride klickt sie alle durch.",
    "teach.pagination.hint.menu": "W\xE4hlen Sie die Men\xFCschaltfl\xE4che, dr\xFCcken Sie dann 5b, \xF6ffnen Sie das Men\xFC auf der Seite \u2014 Klicks darauf funktionieren weiterhin \u2014 und klicken Sie auf einen Monat darin.",
    "teach.sequence.title": "Download in mehreren Schritten",
    "teach.sequence.record": "\u25CF Aufzeichnen",
    "teach.sequence.reRecord": "Neu aufzeichnen",
    "teach.sequence.stop": "\u25A0 Stopp",
    "teach.sequence.removeStep": "Diesen Schritt entfernen",
    "teach.sequence.recordingHint": "Laden Sie EINE Rechnung so herunter, wie Sie es sonst tun \u2014 Men\xFC \xF6ffnen, auf Herunterladen klicken. Jeder Klick wird mitgeschrieben. Dr\xFCcken Sie Stopp, sobald die Datei da ist.",
    "teach.sequence.hint": "Nur n\xF6tig, wenn eine Rechnung mehrere Klicks braucht (ein Men\xFC oder eine Detailseite). Andernfalls k\xF6nnen Sie das hier \xFCberspringen.",
    "teach.sequence.detailTab": "Diese Rechnung \xF6ffnet eine eigene Seite. Tailride \xF6ffnet jede Rechnung in einem Hintergrund-Tab, sodass Ihre Liste nie verlassen wird.",
    "teach.sequence.sameRowWarning": "\u26A0 Kein Schritt findet innerhalb einer Rechnungszeile statt, also w\xFCrde jede Zeile dieselbe Rechnung herunterladen. Zeichnen Sie erneut auf und beginnen Sie mit einem Klick innerhalb einer der Zeilen.",
    "teach.action.click": "Klick ({where}) {what}",
    "teach.action.waitFor": "Warten auf ({where}) {what}",
    "teach.action.sleep": "{ms} ms warten",
    "teach.action.back": "Zur\xFCck zur Liste",
    "teach.scope.page": "Seite",
    "teach.scope.row": "Zeile",
    "teach.blueprint.detected": "\u2728 {portal} erkannt",
    "teach.blueprint.apply": "Integrierte Einrichtung verwenden",
    "teach.blueprint.applied": "\u2705 Integrierte {portal}-Einrichtung wird verwendet",
    "teach.blueprint.entryUrlLabel": "Portaladresse, die bei jedem Lauf ge\xF6ffnet wird",
    "teach.blueprint.entryUrlPlaceholder": "https://anbieter.beispiel/abrechnung",
    "teach.blueprint.manual": "Stattdessen manuell einrichten",
    "teach.blueprint.note.stripe": "Dies ist ein Stripe-Abrechnungsportal. Tailride kann diese bereits auslesen \u2014 eine Aufzeichnung ist nicht n\xF6tig.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride \xF6ffnet diese Adresse bei jedem Lauf. Falls Ihr Anbieter einen Einmal-Link ausgibt, verwenden Sie stattdessen dessen Seite \u201EAbrechnung verwalten\u201C.",
    "teach.blueprint.label.stripe": "Stripe-Abrechnungsportal",
    "teach.status.blueprintApplied": "Integrierte {portal}-Einrichtung wird verwendet. Vergeben Sie einen Namen und speichern Sie.",
    "teach.status.pickRowsFirst": "W\xE4hlen Sie zuerst die Rechnungszeilen aus.",
    "teach.status.pickInsideRow": "Das liegt au\xDFerhalb der Rechnungszeilen. Klicken Sie in eine der markierten Zeilen.",
    "teach.status.clickElement": "Klicken Sie nun auf das Element auf der Seite\u2026",
    "teach.status.openMenu": "\xD6ffnen Sie nun das Men\xFC auf der Seite (dieser Klick funktioniert weiterhin) und klicken Sie darin auf einen Monat\u2026",
    "teach.status.selectionCleared": "Auswahl gel\xF6scht.",
    "teach.status.paginationChanged": "Art der Seitennavigation ge\xE4ndert.",
    "teach.status.manualSetup": "Richten Sie dieses Portal von Hand ein.",
    "teach.status.matchedControls_one": "{count} Monats-/Zeitraumelement gefunden.",
    "teach.status.matchedControls_other": "{count} Monats-/Zeitraumelemente gefunden.",
    "teach.status.recording": "Aufzeichnung l\xE4uft \u2014 laden Sie jetzt EINE Rechnung so herunter, wie Sie es sonst tun.",
    "teach.status.recorded_one": "{count} Schritt aufgezeichnet{anchor}. Klicken Sie auf Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.recorded_other": "{count} Schritte aufgezeichnet{anchor}. Klicken Sie auf Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.recordedAnchor": " (Zeile {row})",
    "teach.status.recordedStopped_one": "{count} Schritt aufgezeichnet.",
    "teach.status.recordedStopped_other": "{count} Schritte aufgezeichnet.",
    "teach.status.stepLimit": "Schrittgrenze erreicht ({limit}). Aufzeichnung gestoppt.",
    "teach.status.backOnList": "Zur\xFCck auf der Rechnungsliste \u2014 dr\xFCcken Sie Stopp, um die Aufzeichnung zu beenden.",
    "teach.status.stillOnInvoicePage": "Aufzeichnung l\xE4uft weiter auf der Rechnungsseite \u2014 laden Sie die Rechnung herunter und gehen Sie dann zur\xFCck.",
    "teach.status.stillRecordingHistory": "Verlaufsnavigation erkannt \u2014 die Aufzeichnung l\xE4uft weiter.",
    "teach.status.stillOnInvoicePageResume": "Aufzeichnung l\xE4uft weiter auf der Rechnungsseite \u2014 klicken Sie auf Herunterladen und dann auf Stopp.",
    "teach.status.stillRecordingResume": "Aufzeichnung l\xE4uft weiter \u2014 dr\xFCcken Sie Stopp, sobald die Rechnung heruntergeladen ist.",
    "teach.status.aiAsking": "\u2728 Die KI sucht nach Rechnungen\u2026",
    "teach.status.aiAskingRaw": "\u2728 KI-Anfrage mit dem unbearbeiteten Seiten-HTML\u2026",
    "teach.status.aiError": "KI-Fehler: {error}",
    "teach.status.aiNoResponse": "keine Antwort",
    "teach.status.aiProposed_one": "Die KI hat Selektoren vorgeschlagen. {count} Zeile gefunden \u2014 bitte pr\xFCfen.{filterNote}",
    "teach.status.aiProposed_other": "Die KI hat Selektoren vorgeschlagen. {count} Zeilen gefunden \u2014 bitte pr\xFCfen.{filterNote}",
    "teach.status.aiFilterNote": " Die KI hat au\xDFerdem eine Ausschlussregel vorgeschlagen \u2014 pr\xFCfen Sie \u201EWeitere Optionen\u201C.",
    "teach.status.aiNothing": "Die KI konnte auf dieser Seite keine Rechnungen erkennen.",
    "teach.status.nameRequired": "Bitte geben Sie einen Namen f\xFCr dieses Portal ein.",
    "teach.status.rowsRequired": "Bitte w\xE4hlen Sie zuerst die Rechnungszeilen aus.",
    "teach.status.saved": "\u2705 Gespeichert!",
    "teach.status.saveFailed": "Speichern fehlgeschlagen: {error}",
    "teach.validate.stopRecording": "Beenden Sie zuerst die Aufzeichnung der Download-Schritte.",
    "teach.validate.entryUrl": "Geben Sie die Webadresse ein, die Tailride \xF6ffnen soll, um Ihre Rechnungen zu erreichen.",
    "teach.validate.detailLink": "W\xE4hlen Sie vor dem Speichern den Link aus, der die Rechnungsseite \xF6ffnet (Schritt 4).",
    "teach.validate.sameRow": "Keiner der aufgezeichneten Schritte findet innerhalb einer Rechnungszeile statt, also w\xFCrde jede Zeile dieselbe Rechnung herunterladen. Zeichnen Sie erneut auf und beginnen Sie mit einem Klick innerhalb einer der Zeilen.",
    "teach.validate.rowSelectorInvalid": "Der Selektor f\xFCr Rechnungszeilen ist ung\xFCltig.",
    "teach.validate.rowSelectorNoMatch": "Der Selektor f\xFCr Rechnungszeilen trifft auf dieser Seite auf nichts zu.",
    "teach.validate.selectorNoMatch": "Der Selektor \u201E{field}\u201C trifft in keiner Rechnungszeile zu.",
    "teach.validate.selectorInvalid": "Der Selektor \u201E{field}\u201C ist ung\xFCltig.",
    "teach.field.date": "Datum",
    "teach.field.amount": "Betrag",
    "teach.field.link": "Download-Link",
    "progress.stage.federatedBlocked": "Google meldet sich in Apps nicht an \u2013 nutzen Sie stattdessen die Anmeldung per E-Mail oder Passwort."
  };

  // src/shared/i18n/messages/runtime/en.json
  var en_default = {
    "banner.scanning": "\u{1F504} Tailride: Scanning {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: Preparing {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: Fetching {portal} invoices\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: Fetching the invoice list from {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride is processing your {portal} invoices\u2026 Please do not close this window",
    "banner.processingInvoices": "Processing invoices\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: Scanning page {page}\u2026 ({count} invoice found)",
    "banner.scanningPage_other": "\u{1F504} Tailride: Scanning page {page}\u2026 ({count} invoices found)",
    "banner.readingPage": "\u{1F504} Tailride: Reading {portal} page {page}/{total}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: Found {count} {portal} entry. Processing\u2026",
    "banner.entries_other": "\u{1F504} Tailride: Found {count} {portal} entries. Processing\u2026",
    "banner.processingItem": "\u{1F504} Tailride: Processing {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: Downloading invoice {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: Downloading receipt {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: Downloaded {current}/{total} {portal} invoices\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: Downloading {count} {portal} invoice\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: Downloading {count} {portal} invoices\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: Opening invoice {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal} invoice {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: Opening {count} {portal} invoice page\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: Opening {count} {portal} invoice pages\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: Fetching {portal} invoice {current}/{total}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: Captured invoice PDF {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: Capturing {count} {portal} invoice page\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: Capturing {count} {portal} invoice pages\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: Capturing {count} {portal} invoice in the page\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: Capturing {count} {portal} invoices in the page\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: Capturing {portal} invoices (up to {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: Captured {count} invoice\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: Captured {count} invoices\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: Uploading {count} {portal} invoice\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: Uploading {count} {portal} invoices\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: Sending {count} {portal} invoice for upload\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: Sending {count} {portal} invoices for upload\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: Waiting for the generated PDF data\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: Watching browser downloads for upload\u2026",
    "banner.foundSending_one": "\u2705 Tailride: Found {count} {portal} invoice. Sending for download.",
    "banner.foundSending_other": "\u2705 Tailride: Found {count} {portal} invoices. Sending for download.",
    "banner.sendingForDownload_one": "\u2705 Tailride: Sending {count} {portal} invoice for download.",
    "banner.sendingForDownload_other": "\u2705 Tailride: Sending {count} {portal} invoices for download.",
    "banner.startedDownloads_one": "\u2705 Tailride: Started {count} {portal} invoice download.",
    "banner.startedDownloads_other": "\u2705 Tailride: Started {count} {portal} invoice downloads.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: Started {current}/{total} {portal} invoice downloads.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: Downloaded {count} new {portal} invoice.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: Downloaded {count} new {portal} invoices.",
    "banner.processedInvoices_one": "\u2705 Tailride: Processed {count} {portal} invoice.",
    "banner.processedInvoices_other": "\u2705 Tailride: Processed {count} {portal} invoices.",
    "banner.processedItems_one": "\u2705 Tailride: Processed {count} {portal} item. Invoices sent for download.",
    "banner.processedItems_other": "\u2705 Tailride: Processed {count} {portal} items. Invoices sent for download.",
    "banner.allProcessed": "\u2705 Tailride: All invoices processed successfully!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 reached the last page.",
    "banner.none": "\u2705 Tailride: No new {portal} invoices found.",
    "banner.noneFound": "\u2705 Tailride: No invoices found on {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: No new invoices found for the selected period.",
    "banner.noneStartDate": "\u2705 Tailride: No invoices matched your start date.",
    "banner.noPeriods": "\u274C Tailride: No billing periods found on this page.",
    "banner.tableNotFound": "\u274C Tailride: The {portal} transactions table was not found.",
    "banner.loginRequired": "\u{1F510} Tailride: Please log in to {portal}, then run again.",
    "banner.couldNotFetch": "\u274C Tailride: Could not fetch {portal} invoices.",
    "banner.error": "\u274C Tailride: Error processing {portal} invoices.",
    "banner.errorPortal": "\u274C Tailride: Error processing this portal.",
    "banner.captureFailed": "\u274C {portal}: Tailride could not capture the downloaded PDFs for upload. The tab is left open for debugging.",
    "banner.captureEmpty": "\u274C {portal}: Tailride captured no PDF data to upload. The tab is left open for debugging.",
    "banner.errorConsole": "\u274C Tailride: Failed to process {portal} invoices (see console).",
    "banner.failedRetry": "\u274C Tailride: Failed to process {portal} invoices. Please retry.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal} invoice could not be captured in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal} invoices could not be captured in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal} invoice could not be downloaded.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal} invoices could not be downloaded.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: {portal} rows have no detail link to open.",
    "banner.foundOnPage_one": "\u2705 Tailride: Found {count} {portal} invoice on page {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: Found {count} {portal} invoices on page {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 reached the start date.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} stopped responding. The rest will be collected on the next scan.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 checking for more invoices\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 loading page {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: Loading the {portal} transaction history\u2026",
    "banner.processingShort": "\u{1F504} Tailride: Processing {portal} invoices\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: Processing period {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: Sending {count} linked {portal} invoice for upload\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: Sending {count} linked {portal} invoices for upload\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: Capturing {count} linked {portal} invoice in the page\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: Capturing {count} linked {portal} invoices in the page\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Uploading {count} invoice\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Uploading {count} invoices\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Uploading {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Rate limited, waiting 60 s\u2026",
    "banner.uploadedCount": "\u2705 Uploaded {current}/{total}",
    "banner.uploadFailedFor": "\u274C Upload failed for {key}",
    "banner.failedFor": "\u274C Failed for {key}",
    "banner.finishedUploading": "\u2705 Finished uploading {current}/{total}",
    "progress.label.processedOnPage": "Processed on page",
    "progress.label.remaining": "Remaining",
    "progress.stage.processingPage": "Processing page",
    "progress.stage.preparingPage": "Preparing page invoices",
    "progress.stage.checkingInvoice": "Checking invoice",
    "progress.stage.skippedMissingUrl": "Skipped (missing URL)",
    "progress.stage.skippedBeforeStartDate": "Skipped (before start date)",
    "progress.stage.alreadyProcessed": "Already processed (cached)",
    "progress.stage.downloadingDocument": "Downloading document",
    "progress.stage.rateLimited": "Rate limited, waiting 60s",
    "progress.stage.uploading": "Uploading to Tailride",
    "progress.stage.uploaded": "Uploaded",
    "progress.stage.uploadFailed": "Upload failed ({key})",
    "progress.stage.failed": "Failed ({key})",
    "progress.stage.pageDone": "Page done (uploaded {recent}/{eligible})",
    "progress.stage.loadingNextPage": "Loading next page",
    "progress.stage.switchingYear_one": "Switching to year {year} ({count} year remaining)",
    "progress.stage.switchingYear_other": "Switching to year {year} ({count} years remaining)",
    "notify.autoScan.title": "Tailride auto-scan",
    "notify.autoScan.fetched_one": "Fetched {count} new invoice.",
    "notify.autoScan.fetched_other": "Fetched {count} new invoices.",
    "notify.autoScan.none": "No new invoices found.",
    "notify.autoScan.attention": "Needs attention: {portals}.",
    "notify.meta.configMissing": "Please configure Meta Business ID and Ad Account ID, or add accounts in Settings.",
    "teach.title": "Tailride \xB7 Teach a portal",
    "teach.cancel": "Cancel",
    "teach.drag": "Drag to move",
    "teach.intro": "Click each button, then click the matching element on the page.",
    "teach.defaultName": "Custom portal",
    "teach.namePrompt": "Portal name",
    "teach.namePlaceholder": "Portal name (e.g. My Utility)",
    "teach.foreground": "Needs a visible tab (scheduled scans will focus it)",
    "teach.foregroundTitle": "The browser does not render tabs that are not visible, so a portal that only builds its invoice list on screen finds nothing when scanned in the background.",
    "teach.repairTitle": "Tailride \xB7 Repair a recipe",
    "teach.repairIntro": "Review the invoice rows, date and download link before saving the repair.",
    "teach.findWithAi": "\u2728 Find with AI",
    "teach.save": "Save",
    "teach.saveAndRun": "Save & Run",
    "teach.clear": "Clear",
    "teach.clearStep": "Clear {step}",
    "teach.matched_one": "Matched {count} row",
    "teach.matched_other": "Matched {count} rows",
    "teach.step.row": "1. Invoice rows",
    "teach.step.date": "2. Date (in a row)",
    "teach.step.price": "3. Amount (optional)",
    "teach.step.link": "4. Download link",
    "teach.step.id": "Invoice / order number",
    "teach.step.idHint": "Pick the invoice or order number so re-runs recognise invoices they already downloaded.",
    "teach.step.filter": "Status cell to check",
    "teach.step.skipPlaceholder": "Skip rows containing\u2026 (e.g. uncollectible, void)",
    "teach.step.skipHint": "Comma-separated words. Leave the cell unset to search the whole row.",
    "teach.step.skipZero": "Skip rows with a zero amount",
    "teach.step.pointerClicks": "This site ignores normal clicks",
    "teach.step.pointerClicksTitle": "Some sites (React/Radix menus) ignore ordinary clicks and only respond to a full mouse-press sequence.",
    "teach.step.more": "More options",
    "teach.pagination.title": "5. Pagination",
    "teach.pagination.type.next": "Next button",
    "teach.pagination.type.select": "Month dropdown",
    "teach.pagination.type.items": "Month list (links)",
    "teach.pagination.type.menu": "Month pop-up menu",
    "teach.pagination.pick.next": "5. Next page (optional)",
    "teach.pagination.pick.select": "5. Pick the dropdown",
    "teach.pagination.pick.items": "5. Pick a month link",
    "teach.pagination.pick.menu": "5b. Pick a month in the menu",
    "teach.pagination.pick.menuOpen": "5a. Pick the menu button",
    "teach.pagination.hint.next": "Click the Next / Load more button (optional).",
    "teach.pagination.hint.select": "Click the month/period dropdown \u2014 Tailride steps through every option.",
    "teach.pagination.hint.items": "Click one month/period link \u2014 Tailride clicks through them all.",
    "teach.pagination.hint.menu": "Pick the menu button, then press 5b and open the menu on the page \u2014 clicks on it still work \u2014 and click one month inside it.",
    "teach.sequence.title": "Multi-step download",
    "teach.sequence.record": "\u25CF Record",
    "teach.sequence.reRecord": "Re-record",
    "teach.sequence.stop": "\u25A0 Stop",
    "teach.sequence.removeStep": "Remove this step",
    "teach.sequence.recordingHint": "Download ONE invoice the way you normally would \u2014 open the menu, click Download. Every click is being written down. Press Stop when the file arrives.",
    "teach.sequence.hint": "Only needed when the invoice takes several clicks (a menu, or a detail page). Otherwise leave this alone.",
    "teach.sequence.detailTab": "This invoice opens its own page. Tailride will open each invoice in a background tab, so your list never navigates away.",
    "teach.sequence.sameRowWarning": "\u26A0 No step happens inside an invoice row, so every row would download the same invoice. Re-record, starting with a click inside one of the rows.",
    "teach.action.click": "Click ({where}) {what}",
    "teach.action.waitFor": "Wait for ({where}) {what}",
    "teach.action.sleep": "Wait {ms}ms",
    "teach.action.back": "Go back to the list",
    "teach.scope.page": "page",
    "teach.scope.row": "row",
    "teach.blueprint.detected": "\u2728 {portal} detected",
    "teach.blueprint.apply": "Use built-in setup",
    "teach.blueprint.applied": "\u2705 Using the built-in {portal} setup",
    "teach.blueprint.entryUrlLabel": "Portal address to open on each run",
    "teach.blueprint.entryUrlPlaceholder": "https://vendor.example/billing",
    "teach.blueprint.manual": "Set up manually instead",
    "teach.blueprint.note.stripe": "This is a Stripe billing portal. Tailride already knows how to read these \u2014 no recording needed.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride opens this address on every run. If your vendor gives out a one-time link, use their "Manage billing" page instead.',
    "teach.blueprint.label.stripe": "Stripe billing portal",
    "teach.status.blueprintApplied": "Using the built-in {portal} setup. Name it and save.",
    "teach.status.pickRowsFirst": "Pick the invoice rows first.",
    "teach.status.pickInsideRow": "That is outside the invoice rows. Click inside one of the highlighted rows.",
    "teach.status.clickElement": "Now click the element on the page\u2026",
    "teach.status.openMenu": "Now open the menu on the page (that click still works), then click one month inside it\u2026",
    "teach.status.selectionCleared": "Selection cleared.",
    "teach.status.paginationChanged": "Pagination type changed.",
    "teach.status.manualSetup": "Set up this portal by hand.",
    "teach.status.matchedControls_one": "Matched {count} month/period control.",
    "teach.status.matchedControls_other": "Matched {count} month/period controls.",
    "teach.status.recording": "Recording \u2014 now download ONE invoice on the page as you normally would.",
    "teach.status.recorded_one": "Recorded {count} step{anchor}. Click Stop when the invoice downloads.",
    "teach.status.recorded_other": "Recorded {count} steps{anchor}. Click Stop when the invoice downloads.",
    "teach.status.recordedAnchor": " (row {row})",
    "teach.status.recordedStopped_one": "Recorded {count} step.",
    "teach.status.recordedStopped_other": "Recorded {count} steps.",
    "teach.status.stepLimit": "Step limit reached ({limit}). Recording stopped.",
    "teach.status.backOnList": "Back on the invoice list \u2014 press Stop to finish recording.",
    "teach.status.stillOnInvoicePage": "Still recording on the invoice page \u2014 download the invoice, then go Back.",
    "teach.status.stillRecordingHistory": "History navigation detected \u2014 recording is still active.",
    "teach.status.stillOnInvoicePageResume": "Still recording on the invoice page \u2014 click Download, then press Stop.",
    "teach.status.stillRecordingResume": "Still recording \u2014 press Stop when the invoice downloads.",
    "teach.status.aiAsking": "\u2728 Asking AI to find invoices\u2026",
    "teach.status.aiAskingRaw": "\u2728 Asking AI with raw page HTML\u2026",
    "teach.status.aiError": "AI error: {error}",
    "teach.status.aiNoResponse": "no response",
    "teach.status.aiProposed_one": "AI proposed selectors. Matched {count} row \u2014 please verify.{filterNote}",
    "teach.status.aiProposed_other": "AI proposed selectors. Matched {count} rows \u2014 please verify.{filterNote}",
    "teach.status.aiFilterNote": ' AI also proposed a skip rule \u2014 check "More options".',
    "teach.status.aiNothing": "AI could not detect invoices on this page.",
    "teach.status.nameRequired": "Please enter a name for this portal.",
    "teach.status.rowsRequired": "Please pick the invoice rows first.",
    "teach.status.saved": "\u2705 Saved!",
    "teach.status.saveFailed": "Save failed: {error}",
    "teach.validate.stopRecording": "Stop recording the download steps first.",
    "teach.validate.entryUrl": "Enter the web address Tailride should open to reach your invoices.",
    "teach.validate.detailLink": "Pick the link that opens the invoice page (step 4) before saving.",
    "teach.validate.sameRow": "None of the recorded steps happen inside an invoice row, so every row would download the same invoice. Re-record, starting with a click inside one of the rows.",
    "teach.validate.rowSelectorInvalid": "Invoice row selector is invalid.",
    "teach.validate.rowSelectorNoMatch": "Invoice row selector does not match anything on this page.",
    "teach.validate.selectorNoMatch": "The {field} selector does not match inside any invoice row.",
    "teach.validate.selectorInvalid": "The {field} selector is invalid.",
    "teach.field.date": "date",
    "teach.field.amount": "amount",
    "teach.field.link": "download link",
    "progress.stage.federatedBlocked": "Google won't sign in inside apps \u2014 use email or password sign-in instead."
  };

  // src/shared/i18n/messages/runtime/es.json
  var es_default = {
    "banner.scanning": "\u{1F504} Tailride: analizando {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: preparando {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: obteniendo las facturas de {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: obteniendo la lista de facturas de {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride est\xE1 procesando tus facturas de {portal}\u2026 No cierres esta ventana",
    "banner.processingInvoices": "Procesando las facturas\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: analizando la p\xE1gina {page}\u2026 ({count} factura encontrada)",
    "banner.scanningPage_other": "\u{1F504} Tailride: analizando la p\xE1gina {page}\u2026 ({count} facturas encontradas)",
    "banner.readingPage": "\u{1F504} Tailride: leyendo la p\xE1gina {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} entrada de {portal} encontrada. Procesando\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} entradas de {portal} encontradas. Procesando\u2026",
    "banner.processingItem": "\u{1F504} Tailride: procesando {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: descargando la factura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: descargando el recibo {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} facturas de {portal} descargadas\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: descargando {count} factura de {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: descargando {count} facturas de {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: abriendo la factura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: factura de {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: abriendo {count} p\xE1gina de factura de {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: abriendo {count} p\xE1ginas de facturas de {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: obteniendo la factura {current}/{total} de {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: PDF de factura capturado {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: capturando {count} p\xE1gina de factura de {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: capturando {count} p\xE1ginas de facturas de {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: capturando {count} factura de {portal} en la p\xE1gina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: capturando {count} facturas de {portal} en la p\xE1gina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: capturando facturas de {portal} (hasta {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} factura capturada\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} facturas capturadas\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: subiendo {count} factura de {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: subiendo {count} facturas de {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: enviando {count} factura de {portal} para su subida\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: enviando {count} facturas de {portal} para su subida\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: esperando los datos del PDF generado\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: vigilando las descargas del navegador para subirlas\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} factura de {portal} encontrada. Enviando a descarga.",
    "banner.foundSending_other": "\u2705 Tailride: {count} facturas de {portal} encontradas. Enviando a descarga.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} factura de {portal} enviada a descarga.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} facturas de {portal} enviadas a descarga.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} descarga de factura de {portal} iniciada.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} descargas de facturas de {portal} iniciadas.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} descargas de facturas de {portal} iniciadas.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} factura nueva de {portal} descargada.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} facturas nuevas de {portal} descargadas.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} factura de {portal} procesada.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} facturas de {portal} procesadas.",
    "banner.processedItems_one": "\u2705 Tailride: {count} elemento de {portal} procesado. Facturas enviadas a descarga.",
    "banner.processedItems_other": "\u2705 Tailride: {count} elementos de {portal} procesados. Facturas enviadas a descarga.",
    "banner.allProcessed": "\u2705 Tailride: \xA1todas las facturas se han procesado correctamente!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 se ha llegado a la \xFAltima p\xE1gina.",
    "banner.none": "\u2705 Tailride: no hay facturas nuevas de {portal}.",
    "banner.noneFound": "\u2705 Tailride: no se han encontrado facturas en {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: no hay facturas nuevas en el periodo seleccionado.",
    "banner.noneStartDate": "\u2705 Tailride: ninguna factura coincide con tu fecha de inicio.",
    "banner.noPeriods": "\u274C Tailride: no se han encontrado periodos de facturaci\xF3n en esta p\xE1gina.",
    "banner.tableNotFound": "\u274C Tailride: no se ha encontrado la tabla de transacciones de {portal}.",
    "banner.loginRequired": "\u{1F510} Tailride: inicia sesi\xF3n en {portal} y vuelve a ejecutarlo.",
    "banner.couldNotFetch": "\u274C Tailride: no se han podido obtener las facturas de {portal}.",
    "banner.error": "\u274C Tailride: error al procesar las facturas de {portal}.",
    "banner.errorPortal": "\u274C Tailride: error al procesar este portal.",
    "banner.captureFailed": "\u274C {portal}: Tailride no ha podido capturar los PDF descargados para subirlos. La pesta\xF1a se deja abierta para diagn\xF3stico.",
    "banner.captureEmpty": "\u274C {portal}: Tailride no ha capturado ning\xFAn dato PDF que subir. La pesta\xF1a se deja abierta para diagn\xF3stico.",
    "banner.errorConsole": "\u274C Tailride: no se han podido procesar las facturas de {portal} (consulta la consola).",
    "banner.failedRetry": "\u274C Tailride: no se han podido procesar las facturas de {portal}. Int\xE9ntalo de nuevo.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: no se ha podido capturar {count} factura de {portal} en Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: no se han podido capturar {count} facturas de {portal} en Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: no se ha podido descargar {count} factura de {portal}.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: no se han podido descargar {count} facturas de {portal}.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: las filas de {portal} no tienen ning\xFAn enlace de detalle que abrir.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} factura de {portal} encontrada en la p\xE1gina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} facturas de {portal} encontradas en la p\xE1gina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 se ha llegado a la fecha de inicio.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} ha dejado de responder. El resto se recopilar\xE1 en el pr\xF3ximo an\xE1lisis.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 buscando m\xE1s facturas\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 cargando la p\xE1gina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: cargando el historial de transacciones de {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: procesando las facturas de {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: procesando el periodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: enviando {count} factura enlazada de {portal} para su subida\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: enviando {count} facturas enlazadas de {portal} para su subida\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: capturando {count} factura enlazada de {portal} en la p\xE1gina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: capturando {count} facturas enlazadas de {portal} en la p\xE1gina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Subiendo {count} factura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Subiendo {count} facturas\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Subiendo {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 L\xEDmite alcanzado, esperando 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} subidas",
    "banner.uploadFailedFor": "\u274C Error al subir {key}",
    "banner.failedFor": "\u274C Error con {key}",
    "banner.finishedUploading": "\u2705 Subida completada: {current}/{total}",
    "progress.label.processedOnPage": "Procesadas en la p\xE1gina",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "Procesando la p\xE1gina",
    "progress.stage.preparingPage": "Preparando las facturas de la p\xE1gina",
    "progress.stage.checkingInvoice": "Comprobando la factura",
    "progress.stage.skippedMissingUrl": "Omitida (falta la URL)",
    "progress.stage.skippedBeforeStartDate": "Omitida (anterior a la fecha de inicio)",
    "progress.stage.alreadyProcessed": "Ya procesada (en cach\xE9)",
    "progress.stage.downloadingDocument": "Descargando el documento",
    "progress.stage.rateLimited": "L\xEDmite alcanzado, esperando 60 s",
    "progress.stage.uploading": "Subiendo a Tailride",
    "progress.stage.uploaded": "Subida",
    "progress.stage.uploadFailed": "Error al subir ({key})",
    "progress.stage.failed": "Error ({key})",
    "progress.stage.pageDone": "P\xE1gina completada ({recent}/{eligible} subidas)",
    "progress.stage.loadingNextPage": "Cargando la p\xE1gina siguiente",
    "progress.stage.switchingYear_one": "Cambiando al a\xF1o {year} (queda {count} a\xF1o)",
    "progress.stage.switchingYear_other": "Cambiando al a\xF1o {year} (quedan {count} a\xF1os)",
    "notify.autoScan.title": "An\xE1lisis autom\xE1tico de Tailride",
    "notify.autoScan.fetched_one": "Se ha obtenido {count} factura nueva.",
    "notify.autoScan.fetched_other": "Se han obtenido {count} facturas nuevas.",
    "notify.autoScan.none": "No se han encontrado facturas nuevas.",
    "notify.autoScan.attention": "Requiere atenci\xF3n: {portals}.",
    "notify.meta.configMissing": "Configura el ID de negocio y el ID de cuenta publicitaria de Meta, o a\xF1ade cuentas en los ajustes.",
    "teach.title": "Tailride \xB7 Ense\xF1ar un portal",
    "teach.cancel": "Cancelar",
    "teach.drag": "Arrastra para mover",
    "teach.intro": "Haz clic en cada bot\xF3n y despu\xE9s en el elemento correspondiente de la p\xE1gina.",
    "teach.defaultName": "Portal personalizado",
    "teach.namePrompt": "Nombre del portal",
    "teach.namePlaceholder": "Nombre del portal (p. ej.: Mi proveedor)",
    "teach.foreground": "Necesita una pesta\xF1a visible (los an\xE1lisis planificados la mostrar\xE1n)",
    "teach.foregroundTitle": "El navegador no dibuja las pesta\xF1as que no est\xE1n visibles, as\xED que un portal que solo construye su lista de facturas en pantalla no encuentra nada al analizarse en segundo plano.",
    "teach.repairTitle": "Tailride \xB7 Reparar una receta",
    "teach.repairIntro": "Revisa las filas de facturas, la fecha y el enlace de descarga antes de guardar.",
    "teach.findWithAi": "\u2728 Buscar con IA",
    "teach.save": "Guardar",
    "teach.saveAndRun": "Guardar y ejecutar",
    "teach.clear": "Borrar",
    "teach.clearStep": "Borrar {step}",
    "teach.matched_one": "{count} fila coincidente",
    "teach.matched_other": "{count} filas coincidentes",
    "teach.step.row": "1. Filas de facturas",
    "teach.step.date": "2. Fecha (en una fila)",
    "teach.step.price": "3. Importe (opcional)",
    "teach.step.link": "4. Enlace de descarga",
    "teach.step.id": "N\xFAmero de factura / de pedido",
    "teach.step.idHint": "Selecciona el n\xFAmero de factura o de pedido para que las siguientes ejecuciones reconozcan las facturas ya descargadas.",
    "teach.step.filter": "Celda de estado que comprobar",
    "teach.step.skipPlaceholder": "Omitir filas que contengan\u2026 (p. ej.: incobrable, anulada)",
    "teach.step.skipHint": "Palabras separadas por comas. Deja la celda sin definir para buscar en toda la fila.",
    "teach.step.skipZero": "Omitir las filas con importe cero",
    "teach.step.pointerClicks": "Este sitio ignora los clics normales",
    "teach.step.pointerClicksTitle": "Algunos sitios (men\xFAs de React/Radix) ignoran los clics normales y solo responden a una secuencia completa de pulsaci\xF3n del rat\xF3n.",
    "teach.step.more": "M\xE1s opciones",
    "teach.pagination.title": "5. Paginaci\xF3n",
    "teach.pagination.type.next": "Bot\xF3n Siguiente",
    "teach.pagination.type.select": "Desplegable de meses",
    "teach.pagination.type.items": "Lista de meses (enlaces)",
    "teach.pagination.type.menu": "Men\xFA emergente de meses",
    "teach.pagination.pick.next": "5. P\xE1gina siguiente (opcional)",
    "teach.pagination.pick.select": "5. Seleccionar el desplegable",
    "teach.pagination.pick.items": "5. Seleccionar un enlace de mes",
    "teach.pagination.pick.menu": "5b. Seleccionar un mes en el men\xFA",
    "teach.pagination.pick.menuOpen": "5a. Seleccionar el bot\xF3n del men\xFA",
    "teach.pagination.hint.next": "Haz clic en el bot\xF3n Siguiente / Cargar m\xE1s (opcional).",
    "teach.pagination.hint.select": "Haz clic en el desplegable de meses o periodos: Tailride recorre todas las opciones.",
    "teach.pagination.hint.items": "Haz clic en un enlace de mes o periodo: Tailride los recorre todos.",
    "teach.pagination.hint.menu": "Selecciona el bot\xF3n del men\xFA, pulsa 5b, abre el men\xFA en la p\xE1gina (los clics siguen funcionando) y haz clic en un mes dentro de \xE9l.",
    "teach.sequence.title": "Descarga en varios pasos",
    "teach.sequence.record": "\u25CF Grabar",
    "teach.sequence.reRecord": "Volver a grabar",
    "teach.sequence.stop": "\u25A0 Detener",
    "teach.sequence.removeStep": "Eliminar este paso",
    "teach.sequence.recordingHint": "Descarga UNA factura como lo har\xEDas normalmente: abre el men\xFA y haz clic en Descargar. Cada clic queda anotado. Pulsa Detener cuando llegue el archivo.",
    "teach.sequence.hint": "Solo hace falta cuando la factura requiere varios clics (un men\xFA o una p\xE1gina de detalle). Si no, deja esta secci\xF3n como est\xE1.",
    "teach.sequence.detailTab": "Esta factura abre su propia p\xE1gina. Tailride abrir\xE1 cada factura en una pesta\xF1a en segundo plano, as\xED tu lista nunca se mover\xE1.",
    "teach.sequence.sameRowWarning": "\u26A0 Ning\xFAn paso ocurre dentro de una fila de factura, as\xED que todas las filas descargar\xEDan la misma factura. Vuelve a grabar empezando con un clic dentro de una de las filas.",
    "teach.action.click": "Clic ({where}) {what}",
    "teach.action.waitFor": "Esperar a ({where}) {what}",
    "teach.action.sleep": "Esperar {ms} ms",
    "teach.action.back": "Volver a la lista",
    "teach.scope.page": "p\xE1gina",
    "teach.scope.row": "fila",
    "teach.blueprint.detected": "\u2728 {portal} detectado",
    "teach.blueprint.apply": "Usar la configuraci\xF3n integrada",
    "teach.blueprint.applied": "\u2705 Usando la configuraci\xF3n integrada de {portal}",
    "teach.blueprint.entryUrlLabel": "Direcci\xF3n del portal que se abrir\xE1 en cada ejecuci\xF3n",
    "teach.blueprint.entryUrlPlaceholder": "https://proveedor.ejemplo/facturacion",
    "teach.blueprint.manual": "Configurar manualmente",
    "teach.blueprint.note.stripe": "Es un portal de facturaci\xF3n de Stripe. Tailride ya sabe leerlos: no hace falta grabar nada.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride abre esta direcci\xF3n en cada ejecuci\xF3n. Si tu proveedor emite un enlace de un solo uso, indica mejor su p\xE1gina \xABGestionar facturaci\xF3n\xBB.",
    "teach.blueprint.label.stripe": "Portal de facturaci\xF3n de Stripe",
    "teach.status.blueprintApplied": "Usando la configuraci\xF3n integrada de {portal}. Ponle un nombre y gu\xE1rdalo.",
    "teach.status.pickRowsFirst": "Selecciona primero las filas de facturas.",
    "teach.status.pickInsideRow": "Eso est\xE1 fuera de las filas de facturas. Haz clic dentro de una de las filas resaltadas.",
    "teach.status.clickElement": "Ahora haz clic en el elemento de la p\xE1gina\u2026",
    "teach.status.openMenu": "Ahora abre el men\xFA en la p\xE1gina (ese clic sigue funcionando) y haz clic en un mes dentro de \xE9l\u2026",
    "teach.status.selectionCleared": "Selecci\xF3n borrada.",
    "teach.status.paginationChanged": "Tipo de paginaci\xF3n cambiado.",
    "teach.status.manualSetup": "Configura este portal a mano.",
    "teach.status.matchedControls_one": "{count} control de mes o periodo coincidente.",
    "teach.status.matchedControls_other": "{count} controles de mes o periodo coincidentes.",
    "teach.status.recording": "Grabando: descarga ahora UNA factura como lo har\xEDas normalmente.",
    "teach.status.recorded_one": "{count} paso grabado{anchor}. Haz clic en Detener cuando se descargue la factura.",
    "teach.status.recorded_other": "{count} pasos grabados{anchor}. Haz clic en Detener cuando se descargue la factura.",
    "teach.status.recordedAnchor": " (fila {row})",
    "teach.status.recordedStopped_one": "{count} paso grabado.",
    "teach.status.recordedStopped_other": "{count} pasos grabados.",
    "teach.status.stepLimit": "Se ha alcanzado el l\xEDmite de pasos ({limit}). Grabaci\xF3n detenida.",
    "teach.status.backOnList": "De vuelta en la lista de facturas: pulsa Detener para terminar la grabaci\xF3n.",
    "teach.status.stillOnInvoicePage": "Se sigue grabando en la p\xE1gina de la factura: descarga la factura y luego vuelve atr\xE1s.",
    "teach.status.stillRecordingHistory": "Se ha detectado navegaci\xF3n por el historial: la grabaci\xF3n sigue activa.",
    "teach.status.stillOnInvoicePageResume": "Se sigue grabando en la p\xE1gina de la factura: haz clic en Descargar y luego en Detener.",
    "teach.status.stillRecordingResume": "Se sigue grabando: pulsa Detener cuando se descargue la factura.",
    "teach.status.aiAsking": "\u2728 La IA est\xE1 buscando facturas\u2026",
    "teach.status.aiAskingRaw": "\u2728 Consultando a la IA con el HTML sin depurar de la p\xE1gina\u2026",
    "teach.status.aiError": "Error de la IA: {error}",
    "teach.status.aiNoResponse": "sin respuesta",
    "teach.status.aiProposed_one": "La IA ha propuesto selectores. {count} fila coincidente; compru\xE9balo.{filterNote}",
    "teach.status.aiProposed_other": "La IA ha propuesto selectores. {count} filas coincidentes; compru\xE9balo.{filterNote}",
    "teach.status.aiFilterNote": " La IA tambi\xE9n ha propuesto una regla de exclusi\xF3n: revisa \xABM\xE1s opciones\xBB.",
    "teach.status.aiNothing": "La IA no ha detectado facturas en esta p\xE1gina.",
    "teach.status.nameRequired": "Introduce un nombre para este portal.",
    "teach.status.rowsRequired": "Selecciona primero las filas de facturas.",
    "teach.status.saved": "\u2705 \xA1Guardado!",
    "teach.status.saveFailed": "Error al guardar: {error}",
    "teach.validate.stopRecording": "Det\xE9n primero la grabaci\xF3n de los pasos de descarga.",
    "teach.validate.entryUrl": "Introduce la direcci\xF3n web que Tailride debe abrir para llegar a tus facturas.",
    "teach.validate.detailLink": "Selecciona el enlace que abre la p\xE1gina de la factura (paso 4) antes de guardar.",
    "teach.validate.sameRow": "Ninguno de los pasos grabados ocurre dentro de una fila de factura, as\xED que todas las filas descargar\xEDan la misma factura. Vuelve a grabar empezando con un clic dentro de una de las filas.",
    "teach.validate.rowSelectorInvalid": "El selector de filas de facturas no es v\xE1lido.",
    "teach.validate.rowSelectorNoMatch": "El selector de filas de facturas no coincide con nada en esta p\xE1gina.",
    "teach.validate.selectorNoMatch": "El selector \xAB{field}\xBB no coincide con nada dentro de las filas de facturas.",
    "teach.validate.selectorInvalid": "El selector \xAB{field}\xBB no es v\xE1lido.",
    "teach.field.date": "fecha",
    "teach.field.amount": "importe",
    "teach.field.link": "enlace de descarga",
    "progress.stage.federatedBlocked": "Google no inicia sesi\xF3n dentro de apps: usa el inicio de sesi\xF3n con correo o contrase\xF1a."
  };

  // src/shared/i18n/messages/runtime/fr.json
  var fr_default = {
    "banner.scanning": "\u{1F504} Tailride : analyse de {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride : pr\xE9paration de {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride : r\xE9cup\xE9ration des factures {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride : r\xE9cup\xE9ration de la liste des factures depuis {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride traite vos factures {portal}\u2026 Ne fermez pas cette fen\xEAtre",
    "banner.processingInvoices": "Traitement des factures\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride : analyse de la page {page}\u2026 ({count} facture trouv\xE9e)",
    "banner.scanningPage_other": "\u{1F504} Tailride : analyse de la page {page}\u2026 ({count} factures trouv\xE9es)",
    "banner.readingPage": "\u{1F504} Tailride : lecture de la page {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride : {count} entr\xE9e {portal} trouv\xE9e. Traitement\u2026",
    "banner.entries_other": "\u{1F504} Tailride : {count} entr\xE9es {portal} trouv\xE9es. Traitement\u2026",
    "banner.processingItem": "\u{1F504} Tailride : traitement de {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride : t\xE9l\xE9chargement de la facture {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride : t\xE9l\xE9chargement du re\xE7u {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride : {current}/{total} factures {portal} t\xE9l\xE9charg\xE9es\u2026",
    "banner.downloading_one": "\u{1F504} Tailride : t\xE9l\xE9chargement de {count} facture {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride : t\xE9l\xE9chargement de {count} factures {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride : ouverture de la facture {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride : facture {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride : ouverture de {count} page de facture {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride : ouverture de {count} pages de factures {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride : r\xE9cup\xE9ration de la facture {portal} {current}/{total}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride : PDF de facture captur\xE9 {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride : capture de {count} page de facture {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride : capture de {count} pages de factures {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride : capture de {count} facture {portal} dans la page\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride : capture de {count} factures {portal} dans la page\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride : capture des factures {portal} (jusqu'\xE0 {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride : {count} facture captur\xE9e\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride : {count} factures captur\xE9es\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride : envoi de {count} facture {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride : envoi de {count} factures {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride : transmission de {count} facture {portal}\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride : transmission de {count} factures {portal}\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride : en attente des donn\xE9es du PDF g\xE9n\xE9r\xE9\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride : surveillance des t\xE9l\xE9chargements du navigateur\u2026",
    "banner.foundSending_one": "\u2705 Tailride : {count} facture {portal} trouv\xE9e. Envoi au t\xE9l\xE9chargement.",
    "banner.foundSending_other": "\u2705 Tailride : {count} factures {portal} trouv\xE9es. Envoi au t\xE9l\xE9chargement.",
    "banner.sendingForDownload_one": "\u2705 Tailride : {count} facture {portal} envoy\xE9e au t\xE9l\xE9chargement.",
    "banner.sendingForDownload_other": "\u2705 Tailride : {count} factures {portal} envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.startedDownloads_one": "\u2705 Tailride : {count} t\xE9l\xE9chargement de facture {portal} lanc\xE9.",
    "banner.startedDownloads_other": "\u2705 Tailride : {count} t\xE9l\xE9chargements de factures {portal} lanc\xE9s.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride : {current}/{total} t\xE9l\xE9chargements de factures {portal} lanc\xE9s.",
    "banner.downloadedInvoices_one": "\u2705 Tailride : {count} nouvelle facture {portal} t\xE9l\xE9charg\xE9e.",
    "banner.downloadedInvoices_other": "\u2705 Tailride : {count} nouvelles factures {portal} t\xE9l\xE9charg\xE9es.",
    "banner.processedInvoices_one": "\u2705 Tailride : {count} facture {portal} trait\xE9e.",
    "banner.processedInvoices_other": "\u2705 Tailride : {count} factures {portal} trait\xE9es.",
    "banner.processedItems_one": "\u2705 Tailride : {count} \xE9l\xE9ment {portal} trait\xE9. Factures envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.processedItems_other": "\u2705 Tailride : {count} \xE9l\xE9ments {portal} trait\xE9s. Factures envoy\xE9es au t\xE9l\xE9chargement.",
    "banner.allProcessed": "\u2705 Tailride : toutes les factures ont \xE9t\xE9 trait\xE9es !",
    "banner.lastPage": "\u2705 Tailride : {portal} \u2014 derni\xE8re page atteinte.",
    "banner.none": "\u2705 Tailride : aucune nouvelle facture {portal}.",
    "banner.noneFound": "\u2705 Tailride : aucune facture trouv\xE9e sur {portal}.",
    "banner.nonePeriod": "\u2705 Tailride : aucune nouvelle facture pour la p\xE9riode s\xE9lectionn\xE9e.",
    "banner.noneStartDate": "\u2705 Tailride : aucune facture ne correspond \xE0 votre date de d\xE9but.",
    "banner.noPeriods": "\u274C Tailride : aucune p\xE9riode de facturation trouv\xE9e sur cette page.",
    "banner.tableNotFound": "\u274C Tailride : tableau des transactions {portal} introuvable.",
    "banner.loginRequired": "\u{1F510} Tailride : connectez-vous \xE0 {portal}, puis relancez.",
    "banner.couldNotFetch": "\u274C Tailride : impossible de r\xE9cup\xE9rer les factures {portal}.",
    "banner.error": "\u274C Tailride : erreur lors du traitement des factures {portal}.",
    "banner.errorPortal": "\u274C Tailride : erreur lors du traitement de ce portail.",
    "banner.captureFailed": "\u274C {portal} : Tailride n'a pas pu r\xE9cup\xE9rer les PDF t\xE9l\xE9charg\xE9s pour l'envoi. L'onglet reste ouvert pour le diagnostic.",
    "banner.captureEmpty": "\u274C {portal} : Tailride n'a r\xE9cup\xE9r\xE9 aucune donn\xE9e PDF \xE0 envoyer. L'onglet reste ouvert pour le diagnostic.",
    "banner.errorConsole": "\u274C Tailride : \xE9chec du traitement des factures {portal} (voir la console).",
    "banner.failedRetry": "\u274C Tailride : \xE9chec du traitement des factures {portal}. Veuillez r\xE9essayer.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride : {count} facture {portal} n'a pas pu \xEAtre captur\xE9e dans Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride : {count} factures {portal} n'ont pas pu \xEAtre captur\xE9es dans Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride : {count} facture {portal} n'a pas pu \xEAtre t\xE9l\xE9charg\xE9e.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride : {count} factures {portal} n'ont pas pu \xEAtre t\xE9l\xE9charg\xE9es.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride : les lignes {portal} n'ont aucun lien de d\xE9tail \xE0 ouvrir.",
    "banner.foundOnPage_one": "\u2705 Tailride : {count} facture {portal} trouv\xE9e sur la page {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride : {count} factures {portal} trouv\xE9es sur la page {page}.",
    "banner.reachedStartDate": "\u2705 Tailride : {portal} \u2014 date de d\xE9but atteinte.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride : {portal} ne r\xE9pond plus. Le reste sera r\xE9cup\xE9r\xE9 lors de la prochaine analyse.",
    "banner.checkingMore": "\u{1F504} Tailride : {portal} \u2014 recherche d'autres factures\u2026",
    "banner.loadingPage": "\u{1F504} Tailride : {portal} \u2014 chargement de la page {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride : chargement de l'historique des transactions {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride : traitement des factures {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride : traitement de la p\xE9riode {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride : transmission de {count} facture li\xE9e {portal}\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride : transmission de {count} factures li\xE9es {portal}\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride : capture de {count} facture li\xE9e {portal} dans la page\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride : capture de {count} factures li\xE9es {portal} dans la page\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Envoi de {count} facture\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Envoi de {count} factures\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Envoi de {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite atteinte, attente de 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} envoy\xE9es",
    "banner.uploadFailedFor": "\u274C \xC9chec de l'envoi de {key}",
    "banner.failedFor": "\u274C \xC9chec pour {key}",
    "banner.finishedUploading": "\u2705 Envoi termin\xE9 : {current}/{total}",
    "progress.label.processedOnPage": "Trait\xE9es sur la page",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "Traitement de la page",
    "progress.stage.preparingPage": "Pr\xE9paration des factures de la page",
    "progress.stage.checkingInvoice": "V\xE9rification de la facture",
    "progress.stage.skippedMissingUrl": "Ignor\xE9e (URL manquante)",
    "progress.stage.skippedBeforeStartDate": "Ignor\xE9e (ant\xE9rieure \xE0 la date de d\xE9but)",
    "progress.stage.alreadyProcessed": "D\xE9j\xE0 trait\xE9e (en cache)",
    "progress.stage.downloadingDocument": "T\xE9l\xE9chargement du document",
    "progress.stage.rateLimited": "Limite atteinte, attente de 60 s",
    "progress.stage.uploading": "Envoi vers Tailride",
    "progress.stage.uploaded": "Envoy\xE9e",
    "progress.stage.uploadFailed": "\xC9chec de l'envoi ({key})",
    "progress.stage.failed": "\xC9chec ({key})",
    "progress.stage.pageDone": "Page termin\xE9e ({recent}/{eligible} envoy\xE9es)",
    "progress.stage.loadingNextPage": "Chargement de la page suivante",
    "progress.stage.switchingYear_one": "Passage \xE0 l'ann\xE9e {year} ({count} ann\xE9e restante)",
    "progress.stage.switchingYear_other": "Passage \xE0 l'ann\xE9e {year} ({count} ann\xE9es restantes)",
    "notify.autoScan.title": "Analyse automatique Tailride",
    "notify.autoScan.fetched_one": "{count} nouvelle facture r\xE9cup\xE9r\xE9e.",
    "notify.autoScan.fetched_other": "{count} nouvelles factures r\xE9cup\xE9r\xE9es.",
    "notify.autoScan.none": "Aucune nouvelle facture trouv\xE9e.",
    "notify.autoScan.attention": "N\xE9cessite votre attention : {portals}.",
    "notify.meta.configMissing": "Configurez l'ID Meta Business et l'ID de compte publicitaire, ou ajoutez des comptes dans les param\xE8tres.",
    "teach.title": "Tailride \xB7 Apprendre un portail",
    "teach.cancel": "Annuler",
    "teach.drag": "Faire glisser pour d\xE9placer",
    "teach.intro": "Cliquez sur chaque bouton, puis sur l'\xE9l\xE9ment correspondant dans la page.",
    "teach.defaultName": "Portail personnalis\xE9",
    "teach.namePrompt": "Nom du portail",
    "teach.namePlaceholder": "Nom du portail (ex. : Mon fournisseur)",
    "teach.foreground": "N\xE9cessite un onglet visible (les analyses planifi\xE9es l'afficheront)",
    "teach.foregroundTitle": "Le navigateur n'affiche pas les onglets invisibles : un portail qui ne construit sa liste de factures qu'\xE0 l'\xE9cran ne renvoie rien lors d'une analyse en arri\xE8re-plan.",
    "teach.repairTitle": "Tailride \xB7 R\xE9parer une recette",
    "teach.repairIntro": "V\xE9rifiez les lignes de facture, la date et le lien de t\xE9l\xE9chargement avant d\u2019enregistrer.",
    "teach.findWithAi": "\u2728 Trouver avec l'IA",
    "teach.save": "Enregistrer",
    "teach.saveAndRun": "Enregistrer et lancer",
    "teach.clear": "Effacer",
    "teach.clearStep": "Effacer {step}",
    "teach.matched_one": "{count} ligne correspondante",
    "teach.matched_other": "{count} lignes correspondantes",
    "teach.step.row": "1. Lignes de factures",
    "teach.step.date": "2. Date (dans une ligne)",
    "teach.step.price": "3. Montant (facultatif)",
    "teach.step.link": "4. Lien de t\xE9l\xE9chargement",
    "teach.step.id": "Num\xE9ro de facture / de commande",
    "teach.step.idHint": "S\xE9lectionnez le num\xE9ro de facture ou de commande pour que les ex\xE9cutions suivantes reconnaissent les factures d\xE9j\xE0 t\xE9l\xE9charg\xE9es.",
    "teach.step.filter": "Cellule de statut \xE0 v\xE9rifier",
    "teach.step.skipPlaceholder": "Ignorer les lignes contenant\u2026 (ex. : irr\xE9couvrable, annul\xE9e)",
    "teach.step.skipHint": "Mots s\xE9par\xE9s par des virgules. Laissez la cellule vide pour chercher dans toute la ligne.",
    "teach.step.skipZero": "Ignorer les lignes dont le montant est nul",
    "teach.step.pointerClicks": "Ce site ignore les clics normaux",
    "teach.step.pointerClicksTitle": "Certains sites (menus React/Radix) ignorent les clics ordinaires et ne r\xE9agissent qu'\xE0 une s\xE9quence compl\xE8te d'appui de souris.",
    "teach.step.more": "Plus d'options",
    "teach.pagination.title": "5. Pagination",
    "teach.pagination.type.next": "Bouton Suivant",
    "teach.pagination.type.select": "Liste d\xE9roulante des mois",
    "teach.pagination.type.items": "Liste de mois (liens)",
    "teach.pagination.type.menu": "Menu contextuel des mois",
    "teach.pagination.pick.next": "5. Page suivante (facultatif)",
    "teach.pagination.pick.select": "5. S\xE9lectionner la liste d\xE9roulante",
    "teach.pagination.pick.items": "5. S\xE9lectionner un lien de mois",
    "teach.pagination.pick.menu": "5b. S\xE9lectionner un mois dans le menu",
    "teach.pagination.pick.menuOpen": "5a. S\xE9lectionner le bouton du menu",
    "teach.pagination.hint.next": "Cliquez sur le bouton Suivant / Charger plus (facultatif).",
    "teach.pagination.hint.select": "Cliquez sur la liste d\xE9roulante des mois/p\xE9riodes \u2014 Tailride parcourt toutes les options.",
    "teach.pagination.hint.items": "Cliquez sur un lien de mois/p\xE9riode \u2014 Tailride les parcourt tous.",
    "teach.pagination.hint.menu": "S\xE9lectionnez le bouton du menu, puis appuyez sur 5b, ouvrez le menu dans la page \u2014 les clics fonctionnent toujours \u2014 et cliquez sur un mois \xE0 l'int\xE9rieur.",
    "teach.sequence.title": "T\xE9l\xE9chargement en plusieurs \xE9tapes",
    "teach.sequence.record": "\u25CF Enregistrer",
    "teach.sequence.reRecord": "R\xE9enregistrer",
    "teach.sequence.stop": "\u25A0 Arr\xEAter",
    "teach.sequence.removeStep": "Supprimer cette \xE9tape",
    "teach.sequence.recordingHint": "T\xE9l\xE9chargez UNE facture comme vous le feriez normalement : ouvrez le menu, cliquez sur T\xE9l\xE9charger. Chaque clic est enregistr\xE9. Appuyez sur Arr\xEAter d\xE8s que le fichier arrive.",
    "teach.sequence.hint": "Utile uniquement lorsque la facture demande plusieurs clics (un menu, ou une page de d\xE9tail). Sinon, laissez cette section de c\xF4t\xE9.",
    "teach.sequence.detailTab": "Cette facture s'ouvre sur sa propre page. Tailride ouvrira chaque facture dans un onglet en arri\xE8re-plan : votre liste ne quittera jamais l'\xE9cran.",
    "teach.sequence.sameRowWarning": "\u26A0 Aucune \xE9tape ne se d\xE9roule \xE0 l'int\xE9rieur d'une ligne de facture : toutes les lignes t\xE9l\xE9chargeraient la m\xEAme facture. R\xE9enregistrez en commen\xE7ant par un clic dans l'une des lignes.",
    "teach.action.click": "Clic ({where}) {what}",
    "teach.action.waitFor": "Attendre ({where}) {what}",
    "teach.action.sleep": "Attendre {ms} ms",
    "teach.action.back": "Revenir \xE0 la liste",
    "teach.scope.page": "page",
    "teach.scope.row": "ligne",
    "teach.blueprint.detected": "\u2728 {portal} d\xE9tect\xE9",
    "teach.blueprint.apply": "Utiliser la configuration int\xE9gr\xE9e",
    "teach.blueprint.applied": "\u2705 Configuration int\xE9gr\xE9e {portal} utilis\xE9e",
    "teach.blueprint.entryUrlLabel": "Adresse du portail \xE0 ouvrir \xE0 chaque ex\xE9cution",
    "teach.blueprint.entryUrlPlaceholder": "https://fournisseur.exemple/facturation",
    "teach.blueprint.manual": "Configurer manuellement",
    "teach.blueprint.note.stripe": "Il s'agit d'un portail de facturation Stripe. Tailride sait d\xE9j\xE0 les lire \u2014 aucun enregistrement n'est n\xE9cessaire.",
    "teach.blueprint.entryUrlHint.stripe": "Tailride ouvre cette adresse \xE0 chaque ex\xE9cution. Si votre fournisseur d\xE9livre un lien \xE0 usage unique, indiquez plut\xF4t sa page \xAB G\xE9rer la facturation \xBB.",
    "teach.blueprint.label.stripe": "Portail de facturation Stripe",
    "teach.status.blueprintApplied": "Configuration int\xE9gr\xE9e {portal} utilis\xE9e. Donnez-lui un nom et enregistrez.",
    "teach.status.pickRowsFirst": "S\xE9lectionnez d'abord les lignes de factures.",
    "teach.status.pickInsideRow": "C\u2019est en dehors des lignes de factures. Cliquez dans l\u2019une des lignes surlign\xE9es.",
    "teach.status.clickElement": "Cliquez maintenant sur l'\xE9l\xE9ment dans la page\u2026",
    "teach.status.openMenu": "Ouvrez maintenant le menu dans la page (ce clic fonctionne toujours), puis cliquez sur un mois \xE0 l'int\xE9rieur\u2026",
    "teach.status.selectionCleared": "S\xE9lection effac\xE9e.",
    "teach.status.paginationChanged": "Type de pagination modifi\xE9.",
    "teach.status.manualSetup": "Configurez ce portail manuellement.",
    "teach.status.matchedControls_one": "{count} contr\xF4le de mois/p\xE9riode correspondant.",
    "teach.status.matchedControls_other": "{count} contr\xF4les de mois/p\xE9riode correspondants.",
    "teach.status.recording": "Enregistrement \u2014 t\xE9l\xE9chargez maintenant UNE facture comme vous le feriez normalement.",
    "teach.status.recorded_one": "{count} \xE9tape enregistr\xE9e{anchor}. Cliquez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.recorded_other": "{count} \xE9tapes enregistr\xE9es{anchor}. Cliquez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.recordedAnchor": " (ligne {row})",
    "teach.status.recordedStopped_one": "{count} \xE9tape enregistr\xE9e.",
    "teach.status.recordedStopped_other": "{count} \xE9tapes enregistr\xE9es.",
    "teach.status.stepLimit": "Limite d'\xE9tapes atteinte ({limit}). Enregistrement arr\xEAt\xE9.",
    "teach.status.backOnList": "De retour sur la liste des factures \u2014 appuyez sur Arr\xEAter pour terminer l'enregistrement.",
    "teach.status.stillOnInvoicePage": "Enregistrement toujours actif sur la page de la facture \u2014 t\xE9l\xE9chargez la facture, puis revenez en arri\xE8re.",
    "teach.status.stillRecordingHistory": "Navigation dans l'historique d\xE9tect\xE9e \u2014 l'enregistrement est toujours actif.",
    "teach.status.stillOnInvoicePageResume": "Enregistrement toujours actif sur la page de la facture \u2014 cliquez sur T\xE9l\xE9charger, puis sur Arr\xEAter.",
    "teach.status.stillRecordingResume": "Enregistrement toujours actif \u2014 appuyez sur Arr\xEAter d\xE8s que la facture est t\xE9l\xE9charg\xE9e.",
    "teach.status.aiAsking": "\u2728 L'IA recherche les factures\u2026",
    "teach.status.aiAskingRaw": "\u2728 Requ\xEAte \xE0 l'IA avec le HTML brut de la page\u2026",
    "teach.status.aiError": "Erreur IA : {error}",
    "teach.status.aiNoResponse": "aucune r\xE9ponse",
    "teach.status.aiProposed_one": "S\xE9lecteurs propos\xE9s par l'IA. {count} ligne correspondante \u2014 veuillez v\xE9rifier.{filterNote}",
    "teach.status.aiProposed_other": "S\xE9lecteurs propos\xE9s par l'IA. {count} lignes correspondantes \u2014 veuillez v\xE9rifier.{filterNote}",
    "teach.status.aiFilterNote": " L'IA a \xE9galement propos\xE9 une r\xE8gle d'exclusion \u2014 v\xE9rifiez \xAB Plus d'options \xBB.",
    "teach.status.aiNothing": "L'IA n'a d\xE9tect\xE9 aucune facture sur cette page.",
    "teach.status.nameRequired": "Saisissez un nom pour ce portail.",
    "teach.status.rowsRequired": "S\xE9lectionnez d'abord les lignes de factures.",
    "teach.status.saved": "\u2705 Enregistr\xE9 !",
    "teach.status.saveFailed": "\xC9chec de l'enregistrement : {error}",
    "teach.validate.stopRecording": "Arr\xEAtez d'abord l'enregistrement des \xE9tapes de t\xE9l\xE9chargement.",
    "teach.validate.entryUrl": "Saisissez l'adresse web que Tailride doit ouvrir pour acc\xE9der \xE0 vos factures.",
    "teach.validate.detailLink": "S\xE9lectionnez le lien qui ouvre la page de la facture (\xE9tape 4) avant d'enregistrer.",
    "teach.validate.sameRow": "Aucune des \xE9tapes enregistr\xE9es ne se d\xE9roule dans une ligne de facture : toutes les lignes t\xE9l\xE9chargeraient la m\xEAme facture. R\xE9enregistrez en commen\xE7ant par un clic dans l'une des lignes.",
    "teach.validate.rowSelectorInvalid": "Le s\xE9lecteur des lignes de factures est invalide.",
    "teach.validate.rowSelectorNoMatch": "Le s\xE9lecteur des lignes de factures ne correspond \xE0 rien sur cette page.",
    "teach.validate.selectorNoMatch": "Le s\xE9lecteur \xAB {field} \xBB ne correspond \xE0 rien dans les lignes de factures.",
    "teach.validate.selectorInvalid": "Le s\xE9lecteur \xAB {field} \xBB est invalide.",
    "teach.field.date": "date",
    "teach.field.amount": "montant",
    "teach.field.link": "lien de t\xE9l\xE9chargement",
    "progress.stage.federatedBlocked": "Google refuse la connexion dans les applications : utilisez plut\xF4t l'e-mail ou le mot de passe."
  };

  // src/shared/i18n/messages/runtime/it.json
  var it_default = {
    "banner.scanning": "\u{1F504} Tailride: scansione di {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: preparazione di {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: recupero delle fatture di {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: recupero dell'elenco fatture da {portal}\u2026",
    "banner.processing": "\u{1F504} Tailride sta elaborando le tue fatture di {portal}\u2026 Non chiudere questa finestra",
    "banner.processingInvoices": "Elaborazione delle fatture\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: scansione della pagina {page}\u2026 ({count} fattura trovata)",
    "banner.scanningPage_other": "\u{1F504} Tailride: scansione della pagina {page}\u2026 ({count} fatture trovate)",
    "banner.readingPage": "\u{1F504} Tailride: lettura della pagina {page}/{total} di {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: trovata {count} voce su {portal}. Elaborazione\u2026",
    "banner.entries_other": "\u{1F504} Tailride: trovate {count} voci su {portal}. Elaborazione\u2026",
    "banner.processingItem": "\u{1F504} Tailride: elaborazione di {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: download della fattura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: download della ricevuta {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: scaricate {current}/{total} fatture di {portal}\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: download di {count} fattura di {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: download di {count} fatture di {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: apertura della fattura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: fattura {current}/{total} di {portal}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: apertura di {count} pagina di fattura di {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: apertura di {count} pagine di fatture di {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: recupero della fattura {current}/{total} di {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: acquisito il PDF della fattura {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: acquisizione di {count} pagina di fattura di {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: acquisizione di {count} pagine di fatture di {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: acquisizione di {count} fattura di {portal} nella pagina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: acquisizione di {count} fatture di {portal} nella pagina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: acquisizione delle fatture di {portal} (fino a {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: acquisita {count} fattura\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: acquisite {count} fatture\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: caricamento di {count} fattura di {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: caricamento di {count} fatture di {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: invio di {count} fattura di {portal} per il caricamento\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: invio di {count} fatture di {portal} per il caricamento\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: in attesa dei dati del PDF generato\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: monitoraggio dei download del browser per il caricamento\u2026",
    "banner.foundSending_one": "\u2705 Tailride: trovata {count} fattura di {portal}. Invio per il download.",
    "banner.foundSending_other": "\u2705 Tailride: trovate {count} fatture di {portal}. Invio per il download.",
    "banner.sendingForDownload_one": "\u2705 Tailride: invio di {count} fattura di {portal} per il download.",
    "banner.sendingForDownload_other": "\u2705 Tailride: invio di {count} fatture di {portal} per il download.",
    "banner.startedDownloads_one": "\u2705 Tailride: avviato il download di {count} fattura di {portal}.",
    "banner.startedDownloads_other": "\u2705 Tailride: avviati i download di {count} fatture di {portal}.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: avviati {current}/{total} download di fatture di {portal}.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: scaricata {count} nuova fattura di {portal}.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: scaricate {count} nuove fatture di {portal}.",
    "banner.processedInvoices_one": "\u2705 Tailride: elaborata {count} fattura di {portal}.",
    "banner.processedInvoices_other": "\u2705 Tailride: elaborate {count} fatture di {portal}.",
    "banner.processedItems_one": "\u2705 Tailride: elaborata {count} voce di {portal}. Fatture inviate per il download.",
    "banner.processedItems_other": "\u2705 Tailride: elaborate {count} voci di {portal}. Fatture inviate per il download.",
    "banner.allProcessed": "\u2705 Tailride: tutte le fatture sono state elaborate!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 raggiunta l'ultima pagina.",
    "banner.none": "\u2705 Tailride: nessuna nuova fattura di {portal} trovata.",
    "banner.noneFound": "\u2705 Tailride: nessuna fattura trovata su {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: nessuna nuova fattura trovata per il periodo selezionato.",
    "banner.noneStartDate": "\u2705 Tailride: nessuna fattura corrisponde alla tua data di inizio.",
    "banner.noPeriods": "\u274C Tailride: nessun periodo di fatturazione trovato in questa pagina.",
    "banner.tableNotFound": "\u274C Tailride: la tabella delle transazioni di {portal} non \xE8 stata trovata.",
    "banner.loginRequired": "\u{1F510} Tailride: accedi a {portal}, poi esegui di nuovo.",
    "banner.couldNotFetch": "\u274C Tailride: impossibile recuperare le fatture di {portal}.",
    "banner.error": "\u274C Tailride: errore durante l'elaborazione delle fatture di {portal}.",
    "banner.errorPortal": "\u274C Tailride: errore durante l'elaborazione di questo portale.",
    "banner.captureFailed": "\u274C {portal}: Tailride non \xE8 riuscito ad acquisire i PDF scaricati per il caricamento. La scheda resta aperta per il debug.",
    "banner.captureEmpty": "\u274C {portal}: Tailride non ha acquisito alcun dato PDF da caricare. La scheda resta aperta per il debug.",
    "banner.errorConsole": "\u274C Tailride: elaborazione delle fatture di {portal} non riuscita (vedi la console).",
    "banner.failedRetry": "\u274C Tailride: elaborazione delle fatture di {portal} non riuscita. Riprova.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} fattura di {portal} non \xE8 stata acquisita in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} fatture di {portal} non sono state acquisite in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} fattura di {portal} non \xE8 stata scaricata.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} fatture di {portal} non sono state scaricate.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: le righe di {portal} non hanno un link di dettaglio da aprire.",
    "banner.foundOnPage_one": "\u2705 Tailride: trovata {count} fattura di {portal} a pagina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: trovate {count} fatture di {portal} a pagina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 raggiunta la data di inizio.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} non risponde pi\xF9. Il resto verr\xE0 raccolto alla prossima scansione.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 verifica della presenza di altre fatture\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 caricamento della pagina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: caricamento dello storico delle transazioni di {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: elaborazione delle fatture di {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: elaborazione del periodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: invio di {count} fattura collegata di {portal} per il caricamento\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: invio di {count} fatture collegate di {portal} per il caricamento\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: acquisizione di {count} fattura collegata di {portal} nella pagina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: acquisizione di {count} fatture collegate di {portal} nella pagina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F Caricamento di {count} fattura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F Caricamento di {count} fatture\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F Caricamento di {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite di richieste raggiunto, attesa di 60 s\u2026",
    "banner.uploadedCount": "\u2705 Caricate {current}/{total}",
    "banner.uploadFailedFor": "\u274C Caricamento non riuscito per {key}",
    "banner.failedFor": "\u274C Non riuscito per {key}",
    "banner.finishedUploading": "\u2705 Caricamento completato: {current}/{total}",
    "progress.label.processedOnPage": "Elaborate nella pagina",
    "progress.label.remaining": "Rimanenti",
    "progress.stage.processingPage": "Elaborazione della pagina",
    "progress.stage.preparingPage": "Preparazione delle fatture della pagina",
    "progress.stage.checkingInvoice": "Verifica della fattura",
    "progress.stage.skippedMissingUrl": "Saltata (URL mancante)",
    "progress.stage.skippedBeforeStartDate": "Saltata (precedente alla data di inizio)",
    "progress.stage.alreadyProcessed": "Gi\xE0 elaborata (in cache)",
    "progress.stage.downloadingDocument": "Download del documento",
    "progress.stage.rateLimited": "Limite di richieste raggiunto, attesa di 60 s",
    "progress.stage.uploading": "Caricamento su Tailride",
    "progress.stage.uploaded": "Caricata",
    "progress.stage.uploadFailed": "Caricamento non riuscito ({key})",
    "progress.stage.failed": "Non riuscita ({key})",
    "progress.stage.pageDone": "Pagina completata (caricate {recent}/{eligible})",
    "progress.stage.loadingNextPage": "Caricamento della pagina successiva",
    "progress.stage.switchingYear_one": "Passaggio all'anno {year} ({count} anno rimanente)",
    "progress.stage.switchingYear_other": "Passaggio all'anno {year} ({count} anni rimanenti)",
    "notify.autoScan.title": "Scansione automatica di Tailride",
    "notify.autoScan.fetched_one": "Recuperata {count} nuova fattura.",
    "notify.autoScan.fetched_other": "Recuperate {count} nuove fatture.",
    "notify.autoScan.none": "Nessuna nuova fattura trovata.",
    "notify.autoScan.attention": "Richiedono attenzione: {portals}.",
    "notify.meta.configMissing": "Configura il Business ID e l'ID account pubblicitario di Meta, oppure aggiungi account nelle Impostazioni.",
    "teach.title": "Tailride \xB7 Insegna un portale",
    "teach.cancel": "Annulla",
    "teach.drag": "Trascina per spostare",
    "teach.intro": "Fai clic su ciascun pulsante, poi sull'elemento corrispondente nella pagina.",
    "teach.defaultName": "Portale personalizzato",
    "teach.namePrompt": "Nome del portale",
    "teach.namePlaceholder": "Nome del portale (es. La mia utenza)",
    "teach.foreground": "Richiede una scheda visibile (le scansioni pianificate la porteranno in primo piano)",
    "teach.foregroundTitle": "Il browser non renderizza le schede non visibili, quindi un portale che costruisce l'elenco delle fatture solo a schermo non trova nulla se scansionato in background.",
    "teach.repairTitle": "Tailride \xB7 Ripara una ricetta",
    "teach.repairIntro": "Verifica le righe delle fatture, la data e il link per il download prima di salvare.",
    "teach.findWithAi": "\u2728 Trova con l'AI",
    "teach.save": "Salva",
    "teach.saveAndRun": "Salva ed esegui",
    "teach.clear": "Cancella",
    "teach.clearStep": "Cancella {step}",
    "teach.matched_one": "{count} riga corrispondente",
    "teach.matched_other": "{count} righe corrispondenti",
    "teach.step.row": "1. Righe delle fatture",
    "teach.step.date": "2. Data (in una riga)",
    "teach.step.price": "3. Importo (facoltativo)",
    "teach.step.link": "4. Link di download",
    "teach.step.id": "Numero di fattura / ordine",
    "teach.step.idHint": "Scegli il numero di fattura o di ordine, cos\xEC le esecuzioni successive riconoscono le fatture gi\xE0 scaricate.",
    "teach.step.filter": "Cella di stato da controllare",
    "teach.step.skipPlaceholder": "Salta le righe che contengono\u2026 (es. inesigibile, annullata)",
    "teach.step.skipHint": "Parole separate da virgole. Lascia la cella vuota per cercare nell'intera riga.",
    "teach.step.skipZero": "Salta le righe con importo pari a zero",
    "teach.step.pointerClicks": "Questo sito ignora i clic normali",
    "teach.step.pointerClicksTitle": "Alcuni siti (menu React/Radix) ignorano i clic ordinari e rispondono solo a una sequenza completa di pressione del mouse.",
    "teach.step.more": "Altre opzioni",
    "teach.pagination.title": "5. Impaginazione",
    "teach.pagination.type.next": "Pulsante Avanti",
    "teach.pagination.type.select": "Menu a discesa dei mesi",
    "teach.pagination.type.items": "Elenco dei mesi (link)",
    "teach.pagination.type.menu": "Menu a comparsa dei mesi",
    "teach.pagination.pick.next": "5. Pagina successiva (facoltativo)",
    "teach.pagination.pick.select": "5. Scegli il menu a discesa",
    "teach.pagination.pick.items": "5. Scegli un link di un mese",
    "teach.pagination.pick.menu": "5b. Scegli un mese nel menu",
    "teach.pagination.pick.menuOpen": "5a. Scegli il pulsante del menu",
    "teach.pagination.hint.next": "Fai clic sul pulsante Avanti / Carica altro (facoltativo).",
    "teach.pagination.hint.select": "Fai clic sul menu a discesa dei mesi/periodi \u2014 Tailride percorre tutte le opzioni.",
    "teach.pagination.hint.items": "Fai clic su un link di mese/periodo \u2014 Tailride li apre tutti.",
    "teach.pagination.hint.menu": "Scegli il pulsante del menu, poi premi 5b e apri il menu nella pagina \u2014 i clic su di esso continuano a funzionare \u2014 e fai clic su un mese al suo interno.",
    "teach.sequence.title": "Download in pi\xF9 passaggi",
    "teach.sequence.record": "\u25CF Registra",
    "teach.sequence.reRecord": "Registra di nuovo",
    "teach.sequence.stop": "\u25A0 Interrompi",
    "teach.sequence.removeStep": "Rimuovi questo passaggio",
    "teach.sequence.recordingHint": "Scarica UNA fattura come faresti normalmente \u2014 apri il menu, fai clic su Scarica. Ogni clic viene registrato. Premi Interrompi quando il file arriva.",
    "teach.sequence.hint": "Serve solo quando la fattura richiede pi\xF9 clic (un menu o una pagina di dettaglio). Altrimenti lascia stare.",
    "teach.sequence.detailTab": "Questa fattura apre una pagina propria. Tailride aprir\xE0 ogni fattura in una scheda in background, cos\xEC il tuo elenco non cambia mai pagina.",
    "teach.sequence.sameRowWarning": "\u26A0 Nessun passaggio avviene all'interno di una riga di fattura, quindi ogni riga scaricherebbe la stessa fattura. Registra di nuovo, iniziando con un clic dentro una delle righe.",
    "teach.action.click": "Fai clic ({where}) {what}",
    "teach.action.waitFor": "Attendi ({where}) {what}",
    "teach.action.sleep": "Attendi {ms} ms",
    "teach.action.back": "Torna all'elenco",
    "teach.scope.page": "pagina",
    "teach.scope.row": "riga",
    "teach.blueprint.detected": "\u2728 Rilevato {portal}",
    "teach.blueprint.apply": "Usa la configurazione integrata",
    "teach.blueprint.applied": "\u2705 Configurazione integrata di {portal} in uso",
    "teach.blueprint.entryUrlLabel": "Indirizzo del portale da aprire a ogni esecuzione",
    "teach.blueprint.entryUrlPlaceholder": "https://fornitore.esempio/fatturazione",
    "teach.blueprint.manual": "Configura manualmente",
    "teach.blueprint.note.stripe": "Questo \xE8 un portale di fatturazione Stripe. Tailride sa gi\xE0 come leggerli \u2014 non serve alcuna registrazione.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride apre questo indirizzo a ogni esecuzione. Se il tuo fornitore rilascia un link monouso, usa invece la sua pagina "Gestisci la fatturazione".',
    "teach.blueprint.label.stripe": "Portale di fatturazione Stripe",
    "teach.status.blueprintApplied": "Configurazione integrata di {portal} in uso. Assegna un nome e salva.",
    "teach.status.pickRowsFirst": "Scegli prima le righe delle fatture.",
    "teach.status.pickInsideRow": "\xC8 fuori dalle righe delle fatture. Fai clic all\u2019interno di una delle righe evidenziate.",
    "teach.status.clickElement": "Ora fai clic sull'elemento nella pagina\u2026",
    "teach.status.openMenu": "Ora apri il menu nella pagina (quel clic funziona ancora), poi fai clic su un mese al suo interno\u2026",
    "teach.status.selectionCleared": "Selezione cancellata.",
    "teach.status.paginationChanged": "Tipo di impaginazione modificato.",
    "teach.status.manualSetup": "Configura questo portale manualmente.",
    "teach.status.matchedControls_one": "{count} controllo di mese/periodo corrispondente.",
    "teach.status.matchedControls_other": "{count} controlli di mese/periodo corrispondenti.",
    "teach.status.recording": "Registrazione in corso \u2014 ora scarica UNA fattura dalla pagina come faresti normalmente.",
    "teach.status.recorded_one": "Registrato {count} passaggio{anchor}. Fai clic su Interrompi quando la fattura viene scaricata.",
    "teach.status.recorded_other": "Registrati {count} passaggi{anchor}. Fai clic su Interrompi quando la fattura viene scaricata.",
    "teach.status.recordedAnchor": " (riga {row})",
    "teach.status.recordedStopped_one": "Registrato {count} passaggio.",
    "teach.status.recordedStopped_other": "Registrati {count} passaggi.",
    "teach.status.stepLimit": "Limite di passaggi raggiunto ({limit}). Registrazione interrotta.",
    "teach.status.backOnList": "Di nuovo sull'elenco delle fatture \u2014 premi Interrompi per concludere la registrazione.",
    "teach.status.stillOnInvoicePage": "Registrazione ancora in corso sulla pagina della fattura \u2014 scarica la fattura, poi torna indietro.",
    "teach.status.stillRecordingHistory": "Rilevata navigazione nella cronologia \u2014 la registrazione \xE8 ancora attiva.",
    "teach.status.stillOnInvoicePageResume": "Registrazione ancora in corso sulla pagina della fattura \u2014 fai clic su Scarica, poi premi Interrompi.",
    "teach.status.stillRecordingResume": "Registrazione ancora in corso \u2014 premi Interrompi quando la fattura viene scaricata.",
    "teach.status.aiAsking": "\u2728 Sto chiedendo all'AI di trovare le fatture\u2026",
    "teach.status.aiAskingRaw": "\u2728 Sto interrogando l'AI con l'HTML grezzo della pagina\u2026",
    "teach.status.aiError": "Errore dell'AI: {error}",
    "teach.status.aiNoResponse": "nessuna risposta",
    "teach.status.aiProposed_one": "L'AI ha proposto dei selettori. {count} riga corrispondente \u2014 verifica.{filterNote}",
    "teach.status.aiProposed_other": "L'AI ha proposto dei selettori. {count} righe corrispondenti \u2014 verifica.{filterNote}",
    "teach.status.aiFilterNote": ` L'AI ha proposto anche una regola di esclusione \u2014 controlla "Altre opzioni".`,
    "teach.status.aiNothing": "L'AI non \xE8 riuscita a rilevare fatture in questa pagina.",
    "teach.status.nameRequired": "Inserisci un nome per questo portale.",
    "teach.status.rowsRequired": "Scegli prima le righe delle fatture.",
    "teach.status.saved": "\u2705 Salvato!",
    "teach.status.saveFailed": "Salvataggio non riuscito: {error}",
    "teach.validate.stopRecording": "Interrompi prima la registrazione dei passaggi di download.",
    "teach.validate.entryUrl": "Inserisci l'indirizzo web che Tailride deve aprire per raggiungere le tue fatture.",
    "teach.validate.detailLink": "Scegli il link che apre la pagina della fattura (passaggio 4) prima di salvare.",
    "teach.validate.sameRow": "Nessuno dei passaggi registrati avviene all'interno di una riga di fattura, quindi ogni riga scaricherebbe la stessa fattura. Registra di nuovo, iniziando con un clic dentro una delle righe.",
    "teach.validate.rowSelectorInvalid": "Il selettore delle righe delle fatture non \xE8 valido.",
    "teach.validate.rowSelectorNoMatch": "Il selettore delle righe delle fatture non corrisponde a nulla in questa pagina.",
    "teach.validate.selectorNoMatch": "Il selettore di {field} non corrisponde a nulla all'interno delle righe delle fatture.",
    "teach.validate.selectorInvalid": "Il selettore di {field} non \xE8 valido.",
    "teach.field.date": "data",
    "teach.field.amount": "importo",
    "teach.field.link": "link di download",
    "progress.stage.federatedBlocked": "Google non consente l'accesso nelle app: usa invece l'accesso con e-mail o password."
  };

  // src/shared/i18n/messages/runtime/nl.json
  var nl_default = {
    "banner.scanning": "\u{1F504} Tailride: {portal} wordt gescand\u2026",
    "banner.preparing": "\u{1F504} Tailride: {portal} wordt voorbereid\u2026",
    "banner.fetching": "\u{1F504} Tailride: {portal}-facturen worden opgehaald\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: de facturenlijst van {portal} wordt opgehaald\u2026",
    "banner.processing": "\u{1F504} Tailride verwerkt je {portal}-facturen\u2026 Sluit dit venster niet",
    "banner.processingInvoices": "Facturen verwerken\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: pagina {page} wordt gescand\u2026 ({count} factuur gevonden)",
    "banner.scanningPage_other": "\u{1F504} Tailride: pagina {page} wordt gescand\u2026 ({count} facturen gevonden)",
    "banner.readingPage": "\u{1F504} Tailride: {portal}-pagina {page}/{total} wordt gelezen\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} {portal}-item gevonden. Bezig met verwerken\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} {portal}-items gevonden. Bezig met verwerken\u2026",
    "banner.processingItem": "\u{1F504} Tailride: {current}/{total} wordt verwerkt\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: factuur {current}/{total} wordt gedownload\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: bon {current}/{total} wordt gedownload\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} {portal}-facturen gedownload\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: {count} {portal}-factuur wordt gedownload\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: {count} {portal}-facturen worden gedownload\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: factuur {current}/{total} wordt geopend\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: {portal}-factuur {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: {count} {portal}-factuurpagina wordt geopend\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: {count} {portal}-factuurpagina's worden geopend\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: {portal}-factuur {current}/{total} wordt opgehaald\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: factuur-pdf {count} vastgelegd\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: {count} {portal}-factuurpagina wordt vastgelegd\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: {count} {portal}-factuurpagina's worden vastgelegd\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt in de pagina vastgelegd\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden in de pagina vastgelegd\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: {portal}-facturen worden vastgelegd (maximaal {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} factuur vastgelegd\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} facturen vastgelegd\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt ge\xFCpload\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden ge\xFCpload\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: {count} {portal}-factuur wordt verstuurd om te uploaden\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: {count} {portal}-facturen worden verstuurd om te uploaden\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: wachten op de gegenereerde pdf-gegevens\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: browserdownloads worden in de gaten gehouden om te uploaden\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} {portal}-factuur gevonden. Wordt verstuurd om te downloaden.",
    "banner.foundSending_other": "\u2705 Tailride: {count} {portal}-facturen gevonden. Worden verstuurd om te downloaden.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} {portal}-factuur wordt verstuurd om te downloaden.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} {portal}-facturen worden verstuurd om te downloaden.",
    "banner.startedDownloads_one": "\u2705 Tailride: download van {count} {portal}-factuur gestart.",
    "banner.startedDownloads_other": "\u2705 Tailride: downloads van {count} {portal}-facturen gestart.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} downloads van {portal}-facturen gestart.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} nieuwe {portal}-factuur gedownload.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} nieuwe {portal}-facturen gedownload.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} {portal}-factuur verwerkt.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} {portal}-facturen verwerkt.",
    "banner.processedItems_one": "\u2705 Tailride: {count} {portal}-item verwerkt. Facturen verstuurd om te downloaden.",
    "banner.processedItems_other": "\u2705 Tailride: {count} {portal}-items verwerkt. Facturen verstuurd om te downloaden.",
    "banner.allProcessed": "\u2705 Tailride: alle facturen zijn verwerkt!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 de laatste pagina is bereikt.",
    "banner.none": "\u2705 Tailride: geen nieuwe {portal}-facturen gevonden.",
    "banner.noneFound": "\u2705 Tailride: geen facturen gevonden op {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: geen nieuwe facturen gevonden voor de gekozen periode.",
    "banner.noneStartDate": "\u2705 Tailride: geen facturen die aan je startdatum voldoen.",
    "banner.noPeriods": "\u274C Tailride: geen factureringsperiodes gevonden op deze pagina.",
    "banner.tableNotFound": "\u274C Tailride: de transactietabel van {portal} is niet gevonden.",
    "banner.loginRequired": "\u{1F510} Tailride: log in op {portal} en voer daarna opnieuw uit.",
    "banner.couldNotFetch": "\u274C Tailride: kon de {portal}-facturen niet ophalen.",
    "banner.error": "\u274C Tailride: fout bij het verwerken van de {portal}-facturen.",
    "banner.errorPortal": "\u274C Tailride: fout bij het verwerken van dit portaal.",
    "banner.captureFailed": "\u274C {portal}: Tailride kon de gedownloade pdf's niet vastleggen om te uploaden. Het tabblad blijft open om fouten op te sporen.",
    "banner.captureEmpty": "\u274C {portal}: Tailride heeft geen pdf-gegevens vastgelegd om te uploaden. Het tabblad blijft open om fouten op te sporen.",
    "banner.errorConsole": "\u274C Tailride: verwerken van de {portal}-facturen mislukt (zie console).",
    "banner.failedRetry": "\u274C Tailride: verwerken van de {portal}-facturen mislukt. Probeer het opnieuw.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: {count} {portal}-factuur kon niet worden vastgelegd in Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: {count} {portal}-facturen konden niet worden vastgelegd in Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: {count} {portal}-factuur kon niet worden gedownload.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: {count} {portal}-facturen konden niet worden gedownload.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: {portal}-rijen hebben geen detaillink om te openen.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} {portal}-factuur gevonden op pagina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} {portal}-facturen gevonden op pagina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 de startdatum is bereikt.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} reageert niet meer. De rest wordt bij de volgende scan opgehaald.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 er wordt gekeken of er meer facturen zijn\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 pagina {page} wordt geladen\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: de transactiegeschiedenis van {portal} wordt geladen\u2026",
    "banner.processingShort": "\u{1F504} Tailride: {portal}-facturen worden verwerkt\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: periode {current}/{total} wordt verwerkt\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-factuur wordt verstuurd om te uploaden\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-facturen worden verstuurd om te uploaden\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-factuur wordt in de pagina vastgelegd\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: {count} gekoppelde {portal}-facturen worden in de pagina vastgelegd\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F {count} factuur wordt ge\xFCpload\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F {count} facturen worden ge\xFCpload\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F {current}/{total} wordt ge\xFCpload\u2026",
    "banner.rateLimited": "\u23F3 Verzoeklimiet bereikt, 60 s wachten\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} ge\xFCpload",
    "banner.uploadFailedFor": "\u274C Uploaden mislukt voor {key}",
    "banner.failedFor": "\u274C Mislukt voor {key}",
    "banner.finishedUploading": "\u2705 Uploaden voltooid: {current}/{total}",
    "progress.label.processedOnPage": "Verwerkt op pagina",
    "progress.label.remaining": "Resterend",
    "progress.stage.processingPage": "Pagina verwerken",
    "progress.stage.preparingPage": "Facturen op de pagina voorbereiden",
    "progress.stage.checkingInvoice": "Factuur controleren",
    "progress.stage.skippedMissingUrl": "Overgeslagen (URL ontbreekt)",
    "progress.stage.skippedBeforeStartDate": "Overgeslagen (v\xF3\xF3r de startdatum)",
    "progress.stage.alreadyProcessed": "Al verwerkt (uit cache)",
    "progress.stage.downloadingDocument": "Document downloaden",
    "progress.stage.rateLimited": "Verzoeklimiet bereikt, 60 s wachten",
    "progress.stage.uploading": "Uploaden naar Tailride",
    "progress.stage.uploaded": "Ge\xFCpload",
    "progress.stage.uploadFailed": "Uploaden mislukt ({key})",
    "progress.stage.failed": "Mislukt ({key})",
    "progress.stage.pageDone": "Pagina klaar ({recent}/{eligible} ge\xFCpload)",
    "progress.stage.loadingNextPage": "Volgende pagina laden",
    "progress.stage.switchingYear_one": "Overschakelen naar {year} (nog {count} jaar te gaan)",
    "progress.stage.switchingYear_other": "Overschakelen naar {year} (nog {count} jaren te gaan)",
    "notify.autoScan.title": "Automatische Tailride-scan",
    "notify.autoScan.fetched_one": "{count} nieuwe factuur opgehaald.",
    "notify.autoScan.fetched_other": "{count} nieuwe facturen opgehaald.",
    "notify.autoScan.none": "Geen nieuwe facturen gevonden.",
    "notify.autoScan.attention": "Vraagt om aandacht: {portals}.",
    "notify.meta.configMissing": "Stel het Meta Business ID en advertentieaccount-ID in, of voeg accounts toe bij Instellingen.",
    "teach.title": "Tailride \xB7 Een portaal aanleren",
    "teach.cancel": "Annuleren",
    "teach.drag": "Sleep om te verplaatsen",
    "teach.intro": "Klik op elke knop en klik daarna op het bijbehorende element op de pagina.",
    "teach.defaultName": "Eigen portaal",
    "teach.namePrompt": "Naam van het portaal",
    "teach.namePlaceholder": "Naam van het portaal (bijv. Mijn energieleverancier)",
    "teach.foreground": "Heeft een zichtbaar tabblad nodig (geplande scans zetten het op de voorgrond)",
    "teach.foregroundTitle": "De browser rendert tabbladen die niet zichtbaar zijn niet, dus een portaal dat zijn facturenlijst alleen op het scherm opbouwt, vindt niets bij een scan op de achtergrond.",
    "teach.repairTitle": "Tailride \xB7 Een recept herstellen",
    "teach.repairIntro": "Controleer de factuurregels, de datum en de downloadlink voordat je opslaat.",
    "teach.findWithAi": "\u2728 Zoeken met AI",
    "teach.save": "Opslaan",
    "teach.saveAndRun": "Opslaan en uitvoeren",
    "teach.clear": "Wissen",
    "teach.clearStep": "{step} wissen",
    "teach.matched_one": "{count} rij gevonden",
    "teach.matched_other": "{count} rijen gevonden",
    "teach.step.row": "1. Factuurrijen",
    "teach.step.date": "2. Datum (in een rij)",
    "teach.step.price": "3. Bedrag (optioneel)",
    "teach.step.link": "4. Downloadlink",
    "teach.step.id": "Factuur- / ordernummer",
    "teach.step.idHint": "Kies het factuur- of ordernummer, zodat volgende runs facturen herkennen die al zijn gedownload.",
    "teach.step.filter": "Statuscel om te controleren",
    "teach.step.skipPlaceholder": "Rijen overslaan met\u2026 (bijv. oninbaar, vervallen)",
    "teach.step.skipHint": "Woorden gescheiden door komma's. Laat de cel leeg om de hele rij te doorzoeken.",
    "teach.step.skipZero": "Rijen met bedrag nul overslaan",
    "teach.step.pointerClicks": "Deze site negeert gewone klikken",
    "teach.step.pointerClicksTitle": "Sommige sites (React-/Radix-menu's) negeren gewone klikken en reageren alleen op een volledige muisklikreeks.",
    "teach.step.more": "Meer opties",
    "teach.pagination.title": "5. Paginering",
    "teach.pagination.type.next": "Volgende-knop",
    "teach.pagination.type.select": "Maandkeuzelijst",
    "teach.pagination.type.items": "Maandlijst (links)",
    "teach.pagination.type.menu": "Maandpop-upmenu",
    "teach.pagination.pick.next": "5. Volgende pagina (optioneel)",
    "teach.pagination.pick.select": "5. Kies de keuzelijst",
    "teach.pagination.pick.items": "5. Kies een maandlink",
    "teach.pagination.pick.menu": "5b. Kies een maand in het menu",
    "teach.pagination.pick.menuOpen": "5a. Kies de menuknop",
    "teach.pagination.hint.next": "Klik op de knop Volgende / Meer laden (optioneel).",
    "teach.pagination.hint.select": "Klik op de maand-/periodekeuzelijst \u2014 Tailride loopt elke optie langs.",
    "teach.pagination.hint.items": "Klik op \xE9\xE9n maand-/periodelink \u2014 Tailride klikt ze allemaal aan.",
    "teach.pagination.hint.menu": "Kies de menuknop, druk daarna op 5b en open het menu op de pagina \u2014 klikken erop werkt gewoon \u2014 en klik op \xE9\xE9n maand erin.",
    "teach.sequence.title": "Download in meerdere stappen",
    "teach.sequence.record": "\u25CF Opnemen",
    "teach.sequence.reRecord": "Opnieuw opnemen",
    "teach.sequence.stop": "\u25A0 Stoppen",
    "teach.sequence.removeStep": "Deze stap verwijderen",
    "teach.sequence.recordingHint": "Download \xC9\xC9N factuur zoals je dat normaal zou doen \u2014 open het menu, klik op Downloaden. Elke klik wordt vastgelegd. Druk op Stoppen zodra het bestand binnen is.",
    "teach.sequence.hint": "Alleen nodig als een factuur meerdere klikken kost (een menu of een detailpagina). Laat dit anders met rust.",
    "teach.sequence.detailTab": "Deze factuur opent een eigen pagina. Tailride opent elke factuur in een achtergrondtabblad, zodat je lijst nooit wegnavigeert.",
    "teach.sequence.sameRowWarning": "\u26A0 Geen enkele stap vindt plaats binnen een factuurrij, dus elke rij zou dezelfde factuur downloaden. Neem opnieuw op en begin met een klik binnen een van de rijen.",
    "teach.action.click": "Klikken ({where}) {what}",
    "teach.action.waitFor": "Wachten op ({where}) {what}",
    "teach.action.sleep": "{ms} ms wachten",
    "teach.action.back": "Terug naar de lijst",
    "teach.scope.page": "pagina",
    "teach.scope.row": "rij",
    "teach.blueprint.detected": "\u2728 {portal} herkend",
    "teach.blueprint.apply": "Ingebouwde configuratie gebruiken",
    "teach.blueprint.applied": "\u2705 De ingebouwde configuratie voor {portal} wordt gebruikt",
    "teach.blueprint.entryUrlLabel": "Portaaladres dat bij elke run wordt geopend",
    "teach.blueprint.entryUrlPlaceholder": "https://leverancier.voorbeeld/facturen",
    "teach.blueprint.manual": "Toch handmatig instellen",
    "teach.blueprint.note.stripe": "Dit is een Stripe-factureringsportaal. Tailride kan deze al lezen \u2014 opnemen is niet nodig.",
    "teach.blueprint.entryUrlHint.stripe": 'Tailride opent dit adres bij elke run. Geeft je leverancier een eenmalige link, gebruik dan hun pagina "Facturering beheren".',
    "teach.blueprint.label.stripe": "Stripe-factureringsportaal",
    "teach.status.blueprintApplied": "De ingebouwde configuratie voor {portal} wordt gebruikt. Geef het een naam en sla het op.",
    "teach.status.pickRowsFirst": "Kies eerst de factuurrijen.",
    "teach.status.pickInsideRow": "Dat valt buiten de factuurregels. Klik in een van de gemarkeerde regels.",
    "teach.status.clickElement": "Klik nu op het element op de pagina\u2026",
    "teach.status.openMenu": "Open nu het menu op de pagina (die klik werkt gewoon) en klik daarna op \xE9\xE9n maand erin\u2026",
    "teach.status.selectionCleared": "Selectie gewist.",
    "teach.status.paginationChanged": "Type paginering gewijzigd.",
    "teach.status.manualSetup": "Stel dit portaal handmatig in.",
    "teach.status.matchedControls_one": "{count} maand-/periodeknop gevonden.",
    "teach.status.matchedControls_other": "{count} maand-/periodeknoppen gevonden.",
    "teach.status.recording": "Opnemen \u2014 download nu \xC9\xC9N factuur op de pagina zoals je dat normaal zou doen.",
    "teach.status.recorded_one": "{count} stap opgenomen{anchor}. Klik op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.recorded_other": "{count} stappen opgenomen{anchor}. Klik op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.recordedAnchor": " (rij {row})",
    "teach.status.recordedStopped_one": "{count} stap opgenomen.",
    "teach.status.recordedStopped_other": "{count} stappen opgenomen.",
    "teach.status.stepLimit": "Stappenlimiet bereikt ({limit}). Opname gestopt.",
    "teach.status.backOnList": "Terug op de facturenlijst \u2014 druk op Stoppen om de opname af te ronden.",
    "teach.status.stillOnInvoicePage": "Nog aan het opnemen op de factuurpagina \u2014 download de factuur en ga daarna terug.",
    "teach.status.stillRecordingHistory": "Navigatie in de geschiedenis gedetecteerd \u2014 de opname loopt nog.",
    "teach.status.stillOnInvoicePageResume": "Nog aan het opnemen op de factuurpagina \u2014 klik op Downloaden en druk daarna op Stoppen.",
    "teach.status.stillRecordingResume": "Nog aan het opnemen \u2014 druk op Stoppen zodra de factuur wordt gedownload.",
    "teach.status.aiAsking": "\u2728 AI wordt gevraagd facturen te vinden\u2026",
    "teach.status.aiAskingRaw": "\u2728 AI wordt gevraagd met de ruwe pagina-HTML\u2026",
    "teach.status.aiError": "AI-fout: {error}",
    "teach.status.aiNoResponse": "geen antwoord",
    "teach.status.aiProposed_one": "AI heeft selectors voorgesteld. {count} rij gevonden \u2014 controleer dit even.{filterNote}",
    "teach.status.aiProposed_other": "AI heeft selectors voorgesteld. {count} rijen gevonden \u2014 controleer dit even.{filterNote}",
    "teach.status.aiFilterNote": ' AI stelde ook een overslaanregel voor \u2014 bekijk "Meer opties".',
    "teach.status.aiNothing": "AI kon op deze pagina geen facturen herkennen.",
    "teach.status.nameRequired": "Voer een naam in voor dit portaal.",
    "teach.status.rowsRequired": "Kies eerst de factuurrijen.",
    "teach.status.saved": "\u2705 Opgeslagen!",
    "teach.status.saveFailed": "Opslaan mislukt: {error}",
    "teach.validate.stopRecording": "Stop eerst met het opnemen van de downloadstappen.",
    "teach.validate.entryUrl": "Voer het webadres in dat Tailride moet openen om bij je facturen te komen.",
    "teach.validate.detailLink": "Kies v\xF3\xF3r het opslaan de link die de factuurpagina opent (stap 4).",
    "teach.validate.sameRow": "Geen van de opgenomen stappen vindt plaats binnen een factuurrij, dus elke rij zou dezelfde factuur downloaden. Neem opnieuw op en begin met een klik binnen een van de rijen.",
    "teach.validate.rowSelectorInvalid": "De selector voor factuurrijen is ongeldig.",
    "teach.validate.rowSelectorNoMatch": "De selector voor factuurrijen komt met niets op deze pagina overeen.",
    "teach.validate.selectorNoMatch": "De selector voor {field} komt binnen geen enkele factuurrij overeen.",
    "teach.validate.selectorInvalid": "De selector voor {field} is ongeldig.",
    "teach.field.date": "datum",
    "teach.field.amount": "bedrag",
    "teach.field.link": "downloadlink",
    "progress.stage.federatedBlocked": "Google logt niet in binnen apps \u2013 gebruik in plaats daarvan e-mail of wachtwoord."
  };

  // src/shared/i18n/messages/runtime/pt_PT.json
  var pt_PT_default = {
    "banner.scanning": "\u{1F504} Tailride: a analisar {portal}\u2026",
    "banner.preparing": "\u{1F504} Tailride: a preparar {portal}\u2026",
    "banner.fetching": "\u{1F504} Tailride: a obter as faturas de {portal}\u2026",
    "banner.fetchingList": "\u{1F504} Tailride: a obter a lista de faturas de {portal}\u2026",
    "banner.processing": "\u{1F504} O Tailride est\xE1 a processar as suas faturas de {portal}\u2026 N\xE3o feche esta janela",
    "banner.processingInvoices": "A processar as faturas\u2026",
    "banner.scanningPage_one": "\u{1F504} Tailride: a analisar a p\xE1gina {page}\u2026 ({count} fatura encontrada)",
    "banner.scanningPage_other": "\u{1F504} Tailride: a analisar a p\xE1gina {page}\u2026 ({count} faturas encontradas)",
    "banner.readingPage": "\u{1F504} Tailride: a ler a p\xE1gina {page}/{total} de {portal}\u2026",
    "banner.entries_one": "\u{1F504} Tailride: {count} entrada de {portal} encontrada. A processar\u2026",
    "banner.entries_other": "\u{1F504} Tailride: {count} entradas de {portal} encontradas. A processar\u2026",
    "banner.processingItem": "\u{1F504} Tailride: a processar {current}/{total}\u2026",
    "banner.downloadingItem": "\u{1F504} Tailride: a transferir a fatura {current}/{total}\u2026",
    "banner.downloadingReceipt": "\u{1F504} Tailride: a transferir o recibo {current}/{total}\u2026",
    "banner.downloadedCount": "\u{1F504} Tailride: {current}/{total} faturas de {portal} transferidas\u2026",
    "banner.downloading_one": "\u{1F504} Tailride: a transferir {count} fatura de {portal}\u2026",
    "banner.downloading_other": "\u{1F504} Tailride: a transferir {count} faturas de {portal}\u2026",
    "banner.openingInvoice": "\u2B07\uFE0F Tailride: a abrir a fatura {current}/{total}\u2026",
    "banner.openingPortalInvoice": "\u2B07\uFE0F Tailride: fatura de {portal} {current}/{total}\u2026",
    "banner.openingPages_one": "\u2B07\uFE0F Tailride: a abrir {count} p\xE1gina de fatura de {portal}\u2026",
    "banner.openingPages_other": "\u2B07\uFE0F Tailride: a abrir {count} p\xE1ginas de faturas de {portal}\u2026",
    "banner.fetchingInvoice": "\u2B06\uFE0F Tailride: a obter a fatura {current}/{total} de {portal}\u2026",
    "banner.capturedPdf": "\u2B06\uFE0F Tailride: PDF de fatura capturado {count}\u2026",
    "banner.capturingPages_one": "\u{1F4C4} Tailride: a capturar {count} p\xE1gina de fatura de {portal}\u2026",
    "banner.capturingPages_other": "\u{1F4C4} Tailride: a capturar {count} p\xE1ginas de faturas de {portal}\u2026",
    "banner.capturingInPage_one": "\u2B06\uFE0F Tailride: a capturar {count} fatura de {portal} na p\xE1gina\u2026",
    "banner.capturingInPage_other": "\u2B06\uFE0F Tailride: a capturar {count} faturas de {portal} na p\xE1gina\u2026",
    "banner.capturingUpTo": "\u{1F4C4} Tailride: a capturar faturas de {portal} (at\xE9 {count})\u2026",
    "banner.captured_one": "\u{1F4C4} Tailride: {count} fatura capturada\u2026",
    "banner.captured_other": "\u{1F4C4} Tailride: {count} faturas capturadas\u2026",
    "banner.uploading_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura de {portal}\u2026",
    "banner.uploading_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas de {portal}\u2026",
    "banner.sending_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura de {portal} para carregamento\u2026",
    "banner.sending_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas de {portal} para carregamento\u2026",
    "banner.waitingPdf": "\u2B06\uFE0F Tailride: a aguardar os dados do PDF gerado\u2026",
    "banner.watchingDownloads": "\u2B06\uFE0F Tailride: a vigiar as transfer\xEAncias do navegador para carregamento\u2026",
    "banner.foundSending_one": "\u2705 Tailride: {count} fatura de {portal} encontrada. A enviar para transfer\xEAncia.",
    "banner.foundSending_other": "\u2705 Tailride: {count} faturas de {portal} encontradas. A enviar para transfer\xEAncia.",
    "banner.sendingForDownload_one": "\u2705 Tailride: {count} fatura de {portal} enviada para transfer\xEAncia.",
    "banner.sendingForDownload_other": "\u2705 Tailride: {count} faturas de {portal} enviadas para transfer\xEAncia.",
    "banner.startedDownloads_one": "\u2705 Tailride: {count} transfer\xEAncia de fatura de {portal} iniciada.",
    "banner.startedDownloads_other": "\u2705 Tailride: {count} transfer\xEAncias de faturas de {portal} iniciadas.",
    "banner.startedDownloadsPartial": "\u26A0\uFE0F Tailride: {current}/{total} transfer\xEAncias de faturas de {portal} iniciadas.",
    "banner.downloadedInvoices_one": "\u2705 Tailride: {count} nova fatura de {portal} transferida.",
    "banner.downloadedInvoices_other": "\u2705 Tailride: {count} novas faturas de {portal} transferidas.",
    "banner.processedInvoices_one": "\u2705 Tailride: {count} fatura de {portal} processada.",
    "banner.processedInvoices_other": "\u2705 Tailride: {count} faturas de {portal} processadas.",
    "banner.processedItems_one": "\u2705 Tailride: {count} registo de {portal} processado. Faturas enviadas para transfer\xEAncia.",
    "banner.processedItems_other": "\u2705 Tailride: {count} registos de {portal} processados. Faturas enviadas para transfer\xEAncia.",
    "banner.allProcessed": "\u2705 Tailride: todas as faturas foram processadas com sucesso!",
    "banner.lastPage": "\u2705 Tailride: {portal} \u2014 \xFAltima p\xE1gina alcan\xE7ada.",
    "banner.none": "\u2705 Tailride: n\xE3o h\xE1 novas faturas de {portal}.",
    "banner.noneFound": "\u2705 Tailride: n\xE3o foram encontradas faturas em {portal}.",
    "banner.nonePeriod": "\u2705 Tailride: n\xE3o h\xE1 novas faturas no per\xEDodo selecionado.",
    "banner.noneStartDate": "\u2705 Tailride: nenhuma fatura corresponde \xE0 sua data de in\xEDcio.",
    "banner.noPeriods": "\u274C Tailride: n\xE3o foram encontrados per\xEDodos de fatura\xE7\xE3o nesta p\xE1gina.",
    "banner.tableNotFound": "\u274C Tailride: a tabela de transa\xE7\xF5es de {portal} n\xE3o foi encontrada.",
    "banner.loginRequired": "\u{1F510} Tailride: inicie sess\xE3o em {portal} e execute novamente.",
    "banner.couldNotFetch": "\u274C Tailride: n\xE3o foi poss\xEDvel obter as faturas de {portal}.",
    "banner.error": "\u274C Tailride: erro ao processar as faturas de {portal}.",
    "banner.errorPortal": "\u274C Tailride: erro ao processar este portal.",
    "banner.captureFailed": "\u274C {portal}: o Tailride n\xE3o conseguiu capturar os PDF transferidos para envio. O separador fica aberto para diagn\xF3stico.",
    "banner.captureEmpty": "\u274C {portal}: o Tailride n\xE3o capturou dados PDF para enviar. O separador fica aberto para diagn\xF3stico.",
    "banner.errorConsole": "\u274C Tailride: falha ao processar as faturas de {portal} (ver consola).",
    "banner.failedRetry": "\u274C Tailride: falha ao processar as faturas de {portal}. Tente novamente.",
    "banner.captureFailedSafari_one": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel capturar {count} fatura de {portal} no Safari.",
    "banner.captureFailedSafari_other": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel capturar {count} faturas de {portal} no Safari.",
    "banner.downloadFailed_one": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel transferir {count} fatura de {portal}.",
    "banner.downloadFailed_other": "\u26A0\uFE0F Tailride: n\xE3o foi poss\xEDvel transferir {count} faturas de {portal}.",
    "banner.noDetailLink": "\u26A0\uFE0F Tailride: as linhas de {portal} n\xE3o t\xEAm liga\xE7\xE3o de detalhe para abrir.",
    "banner.foundOnPage_one": "\u2705 Tailride: {count} fatura de {portal} encontrada na p\xE1gina {page}.",
    "banner.foundOnPage_other": "\u2705 Tailride: {count} faturas de {portal} encontradas na p\xE1gina {page}.",
    "banner.reachedStartDate": "\u2705 Tailride: {portal} \u2014 data de in\xEDcio alcan\xE7ada.",
    "banner.portalStoppedResponding": "\u26A0\uFE0F Tailride: {portal} deixou de responder. O resto ser\xE1 recolhido na pr\xF3xima an\xE1lise.",
    "banner.checkingMore": "\u{1F504} Tailride: {portal} \u2014 a procurar mais faturas\u2026",
    "banner.loadingPage": "\u{1F504} Tailride: {portal} \u2014 a carregar a p\xE1gina {page}\u2026",
    "banner.loadingHistory": "\u{1F504} Tailride: a carregar o hist\xF3rico de transa\xE7\xF5es de {portal}\u2026",
    "banner.processingShort": "\u{1F504} Tailride: a processar as faturas de {portal}\u2026",
    "banner.processingPeriod": "\u{1F504} Tailride: a processar o per\xEDodo {current}/{total}\u2026",
    "banner.sendingLinked_one": "\u2B06\uFE0F Tailride: a enviar {count} fatura ligada de {portal} para carregamento\u2026",
    "banner.sendingLinked_other": "\u2B06\uFE0F Tailride: a enviar {count} faturas ligadas de {portal} para carregamento\u2026",
    "banner.capturingLinked_one": "\u2B06\uFE0F Tailride: a capturar {count} fatura ligada de {portal} na p\xE1gina\u2026",
    "banner.capturingLinked_other": "\u2B06\uFE0F Tailride: a capturar {count} faturas ligadas de {portal} na p\xE1gina\u2026",
    "banner.uploadingInvoices_one": "\u2B06\uFE0F A enviar {count} fatura\u2026",
    "banner.uploadingInvoices_other": "\u2B06\uFE0F A enviar {count} faturas\u2026",
    "banner.uploadingItem": "\u2B06\uFE0F A enviar {current}/{total}\u2026",
    "banner.rateLimited": "\u23F3 Limite atingido, a aguardar 60 s\u2026",
    "banner.uploadedCount": "\u2705 {current}/{total} enviadas",
    "banner.uploadFailedFor": "\u274C Falha no envio de {key}",
    "banner.failedFor": "\u274C Falhou para {key}",
    "banner.finishedUploading": "\u2705 Envio conclu\xEDdo: {current}/{total}",
    "progress.label.processedOnPage": "Processadas na p\xE1gina",
    "progress.label.remaining": "Restantes",
    "progress.stage.processingPage": "A processar a p\xE1gina",
    "progress.stage.preparingPage": "A preparar as faturas da p\xE1gina",
    "progress.stage.checkingInvoice": "A verificar a fatura",
    "progress.stage.skippedMissingUrl": "Ignorada (URL em falta)",
    "progress.stage.skippedBeforeStartDate": "Ignorada (anterior \xE0 data de in\xEDcio)",
    "progress.stage.alreadyProcessed": "J\xE1 processada (em cache)",
    "progress.stage.downloadingDocument": "A transferir o documento",
    "progress.stage.rateLimited": "Limite atingido, a aguardar 60 s",
    "progress.stage.uploading": "A enviar para o Tailride",
    "progress.stage.uploaded": "Enviada",
    "progress.stage.uploadFailed": "Falha no envio ({key})",
    "progress.stage.failed": "Falhou ({key})",
    "progress.stage.pageDone": "P\xE1gina conclu\xEDda ({recent}/{eligible} enviadas)",
    "progress.stage.loadingNextPage": "A carregar a p\xE1gina seguinte",
    "progress.stage.switchingYear_one": "A mudar para o ano {year} (falta {count} ano)",
    "progress.stage.switchingYear_other": "A mudar para o ano {year} (faltam {count} anos)",
    "notify.autoScan.title": "An\xE1lise autom\xE1tica do Tailride",
    "notify.autoScan.fetched_one": "{count} nova fatura obtida.",
    "notify.autoScan.fetched_other": "{count} novas faturas obtidas.",
    "notify.autoScan.none": "N\xE3o foram encontradas novas faturas.",
    "notify.autoScan.attention": "Requer aten\xE7\xE3o: {portals}.",
    "notify.meta.configMissing": "Configure o ID de neg\xF3cio e o ID da conta publicit\xE1ria da Meta, ou adicione contas nas defini\xE7\xF5es.",
    "teach.title": "Tailride \xB7 Ensinar um portal",
    "teach.cancel": "Cancelar",
    "teach.drag": "Arraste para mover",
    "teach.intro": "Clique em cada bot\xE3o e depois no elemento correspondente na p\xE1gina.",
    "teach.defaultName": "Portal personalizado",
    "teach.namePrompt": "Nome do portal",
    "teach.namePlaceholder": "Nome do portal (ex.: O meu fornecedor)",
    "teach.foreground": "Precisa de um separador vis\xEDvel (as an\xE1lises agendadas colocam-no em primeiro plano)",
    "teach.foregroundTitle": "O navegador n\xE3o desenha separadores que n\xE3o est\xE3o vis\xEDveis, por isso um portal que s\xF3 constr\xF3i a lista de faturas no ecr\xE3 n\xE3o encontra nada quando \xE9 analisado em segundo plano.",
    "teach.repairTitle": "Tailride \xB7 Corrigir uma receita",
    "teach.repairIntro": "Reveja as linhas das faturas, a data e a liga\xE7\xE3o de transfer\xEAncia antes de guardar.",
    "teach.findWithAi": "\u2728 Encontrar com IA",
    "teach.save": "Guardar",
    "teach.saveAndRun": "Guardar e executar",
    "teach.clear": "Limpar",
    "teach.clearStep": "Limpar {step}",
    "teach.matched_one": "{count} linha correspondente",
    "teach.matched_other": "{count} linhas correspondentes",
    "teach.step.row": "1. Linhas de faturas",
    "teach.step.date": "2. Data (numa linha)",
    "teach.step.price": "3. Montante (opcional)",
    "teach.step.link": "4. Liga\xE7\xE3o de transfer\xEAncia",
    "teach.step.id": "N\xFAmero da fatura / da encomenda",
    "teach.step.idHint": "Selecione o n\xFAmero da fatura ou da encomenda para que as execu\xE7\xF5es seguintes reconhe\xE7am as faturas j\xE1 transferidas.",
    "teach.step.filter": "C\xE9lula de estado a verificar",
    "teach.step.skipPlaceholder": "Ignorar linhas que contenham\u2026 (ex.: incobr\xE1vel, anulada)",
    "teach.step.skipHint": "Palavras separadas por v\xEDrgulas. Deixe a c\xE9lula por definir para procurar em toda a linha.",
    "teach.step.skipZero": "Ignorar linhas com montante zero",
    "teach.step.pointerClicks": "Este site ignora cliques normais",
    "teach.step.pointerClicksTitle": "Alguns sites (menus React/Radix) ignoram cliques comuns e s\xF3 respondem a uma sequ\xEAncia completa de press\xE3o do rato.",
    "teach.step.more": "Mais op\xE7\xF5es",
    "teach.pagination.title": "5. Pagina\xE7\xE3o",
    "teach.pagination.type.next": "Bot\xE3o Seguinte",
    "teach.pagination.type.select": "Lista pendente de meses",
    "teach.pagination.type.items": "Lista de meses (liga\xE7\xF5es)",
    "teach.pagination.type.menu": "Menu suspenso de meses",
    "teach.pagination.pick.next": "5. P\xE1gina seguinte (opcional)",
    "teach.pagination.pick.select": "5. Selecionar a lista pendente",
    "teach.pagination.pick.items": "5. Selecionar uma liga\xE7\xE3o de m\xEAs",
    "teach.pagination.pick.menu": "5b. Selecionar um m\xEAs no menu",
    "teach.pagination.pick.menuOpen": "5a. Selecionar o bot\xE3o do menu",
    "teach.pagination.hint.next": "Clique no bot\xE3o Seguinte / Carregar mais (opcional).",
    "teach.pagination.hint.select": "Clique na lista pendente de meses/per\xEDodos \u2014 o Tailride percorre todas as op\xE7\xF5es.",
    "teach.pagination.hint.items": "Clique numa liga\xE7\xE3o de m\xEAs/per\xEDodo \u2014 o Tailride percorre-as todas.",
    "teach.pagination.hint.menu": "Selecione o bot\xE3o do menu, prima 5b, abra o menu na p\xE1gina \u2014 os cliques continuam a funcionar \u2014 e clique num m\xEAs l\xE1 dentro.",
    "teach.sequence.title": "Transfer\xEAncia em v\xE1rios passos",
    "teach.sequence.record": "\u25CF Gravar",
    "teach.sequence.reRecord": "Gravar de novo",
    "teach.sequence.stop": "\u25A0 Parar",
    "teach.sequence.removeStep": "Remover este passo",
    "teach.sequence.recordingHint": "Transfira UMA fatura como faria normalmente \u2014 abra o menu, clique em Transferir. Cada clique est\xE1 a ser registado. Prima Parar quando o ficheiro chegar.",
    "teach.sequence.hint": "S\xF3 \xE9 necess\xE1rio quando a fatura exige v\xE1rios cliques (um menu ou uma p\xE1gina de detalhe). Caso contr\xE1rio, deixe esta sec\xE7\xE3o como est\xE1.",
    "teach.sequence.detailTab": "Esta fatura abre a sua pr\xF3pria p\xE1gina. O Tailride abrir\xE1 cada fatura num separador em segundo plano, para que a sua lista nunca saia do ecr\xE3.",
    "teach.sequence.sameRowWarning": "\u26A0 Nenhum passo acontece dentro de uma linha de fatura, por isso todas as linhas transfeririam a mesma fatura. Grave de novo, come\xE7ando por um clique dentro de uma das linhas.",
    "teach.action.click": "Clique ({where}) {what}",
    "teach.action.waitFor": "Aguardar por ({where}) {what}",
    "teach.action.sleep": "Aguardar {ms} ms",
    "teach.action.back": "Voltar \xE0 lista",
    "teach.scope.page": "p\xE1gina",
    "teach.scope.row": "linha",
    "teach.blueprint.detected": "\u2728 {portal} detetado",
    "teach.blueprint.apply": "Usar a configura\xE7\xE3o integrada",
    "teach.blueprint.applied": "\u2705 A usar a configura\xE7\xE3o integrada de {portal}",
    "teach.blueprint.entryUrlLabel": "Endere\xE7o do portal a abrir em cada execu\xE7\xE3o",
    "teach.blueprint.entryUrlPlaceholder": "https://fornecedor.exemplo/faturacao",
    "teach.blueprint.manual": "Configurar manualmente",
    "teach.blueprint.note.stripe": "Este \xE9 um portal de fatura\xE7\xE3o Stripe. O Tailride j\xE1 sabe l\xEA-los \u2014 n\xE3o \xE9 preciso gravar.",
    "teach.blueprint.entryUrlHint.stripe": "O Tailride abre este endere\xE7o em cada execu\xE7\xE3o. Se o seu fornecedor emitir uma liga\xE7\xE3o de utiliza\xE7\xE3o \xFAnica, indique antes a p\xE1gina \xABGerir fatura\xE7\xE3o\xBB.",
    "teach.blueprint.label.stripe": "Portal de fatura\xE7\xE3o Stripe",
    "teach.status.blueprintApplied": "A usar a configura\xE7\xE3o integrada de {portal}. D\xEA-lhe um nome e guarde.",
    "teach.status.pickRowsFirst": "Selecione primeiro as linhas de faturas.",
    "teach.status.pickInsideRow": "Isso est\xE1 fora das linhas de faturas. Clique dentro de uma das linhas destacadas.",
    "teach.status.clickElement": "Clique agora no elemento na p\xE1gina\u2026",
    "teach.status.openMenu": "Abra agora o menu na p\xE1gina (esse clique continua a funcionar) e clique num m\xEAs l\xE1 dentro\u2026",
    "teach.status.selectionCleared": "Sele\xE7\xE3o limpa.",
    "teach.status.paginationChanged": "Tipo de pagina\xE7\xE3o alterado.",
    "teach.status.manualSetup": "Configure este portal manualmente.",
    "teach.status.matchedControls_one": "{count} controlo de m\xEAs/per\xEDodo correspondente.",
    "teach.status.matchedControls_other": "{count} controlos de m\xEAs/per\xEDodo correspondentes.",
    "teach.status.recording": "A gravar \u2014 transfira agora UMA fatura como faria normalmente.",
    "teach.status.recorded_one": "{count} passo gravado{anchor}. Clique em Parar quando a fatura for transferida.",
    "teach.status.recorded_other": "{count} passos gravados{anchor}. Clique em Parar quando a fatura for transferida.",
    "teach.status.recordedAnchor": " (linha {row})",
    "teach.status.recordedStopped_one": "{count} passo gravado.",
    "teach.status.recordedStopped_other": "{count} passos gravados.",
    "teach.status.stepLimit": "Limite de passos atingido ({limit}). Grava\xE7\xE3o parada.",
    "teach.status.backOnList": "De volta \xE0 lista de faturas \u2014 prima Parar para terminar a grava\xE7\xE3o.",
    "teach.status.stillOnInvoicePage": "Ainda a gravar na p\xE1gina da fatura \u2014 transfira a fatura e depois volte atr\xE1s.",
    "teach.status.stillRecordingHistory": "Navega\xE7\xE3o no hist\xF3rico detetada \u2014 a grava\xE7\xE3o continua ativa.",
    "teach.status.stillOnInvoicePageResume": "Ainda a gravar na p\xE1gina da fatura \u2014 clique em Transferir e depois em Parar.",
    "teach.status.stillRecordingResume": "Ainda a gravar \u2014 prima Parar quando a fatura for transferida.",
    "teach.status.aiAsking": "\u2728 A IA est\xE1 a procurar faturas\u2026",
    "teach.status.aiAskingRaw": "\u2728 A consultar a IA com o HTML bruto da p\xE1gina\u2026",
    "teach.status.aiError": "Erro da IA: {error}",
    "teach.status.aiNoResponse": "sem resposta",
    "teach.status.aiProposed_one": "A IA prop\xF4s seletores. {count} linha correspondente \u2014 verifique, por favor.{filterNote}",
    "teach.status.aiProposed_other": "A IA prop\xF4s seletores. {count} linhas correspondentes \u2014 verifique, por favor.{filterNote}",
    "teach.status.aiFilterNote": " A IA tamb\xE9m prop\xF4s uma regra de exclus\xE3o \u2014 consulte \xABMais op\xE7\xF5es\xBB.",
    "teach.status.aiNothing": "A IA n\xE3o conseguiu detetar faturas nesta p\xE1gina.",
    "teach.status.nameRequired": "Introduza um nome para este portal.",
    "teach.status.rowsRequired": "Selecione primeiro as linhas de faturas.",
    "teach.status.saved": "\u2705 Guardado!",
    "teach.status.saveFailed": "Falha ao guardar: {error}",
    "teach.validate.stopRecording": "Pare primeiro a grava\xE7\xE3o dos passos de transfer\xEAncia.",
    "teach.validate.entryUrl": "Introduza o endere\xE7o web que o Tailride deve abrir para chegar \xE0s suas faturas.",
    "teach.validate.detailLink": "Selecione a liga\xE7\xE3o que abre a p\xE1gina da fatura (passo 4) antes de guardar.",
    "teach.validate.sameRow": "Nenhum dos passos gravados acontece dentro de uma linha de fatura, por isso todas as linhas transfeririam a mesma fatura. Grave de novo, come\xE7ando por um clique dentro de uma das linhas.",
    "teach.validate.rowSelectorInvalid": "O seletor das linhas de faturas \xE9 inv\xE1lido.",
    "teach.validate.rowSelectorNoMatch": "O seletor das linhas de faturas n\xE3o corresponde a nada nesta p\xE1gina.",
    "teach.validate.selectorNoMatch": "O seletor \xAB{field}\xBB n\xE3o corresponde a nada dentro das linhas de faturas.",
    "teach.validate.selectorInvalid": "O seletor \xAB{field}\xBB \xE9 inv\xE1lido.",
    "teach.field.date": "data",
    "teach.field.amount": "montante",
    "teach.field.link": "liga\xE7\xE3o de transfer\xEAncia",
    "progress.stage.federatedBlocked": "O Google n\xE3o inicia sess\xE3o dentro de apps \u2014 use o in\xEDcio de sess\xE3o por e-mail ou palavra-passe."
  };

  // src/shared/i18n/locales.ts
  var SUPPORTED_LOCALES = ["en", "fr", "de", "pt_PT", "es", "nl", "it"];
  var DEFAULT_LOCALE = "en";
  var LANGUAGE_STORAGE_KEY = "uiLanguage";
  function isLocale(value) {
    return typeof value === "string" && SUPPORTED_LOCALES.includes(value);
  }
  function isLanguagePreference(value) {
    return value === "auto" || isLocale(value);
  }
  function normalizeLanguageTag(tag) {
    const primary = String(tag || "").toLowerCase().replace(/_/g, "-").split("-")[0];
    switch (primary) {
      case "en":
        return "en";
      case "fr":
        return "fr";
      case "de":
        return "de";
      case "pt":
        return "pt_PT";
      case "es":
        return "es";
      case "nl":
        return "nl";
      case "it":
        return "it";
      default:
        return null;
    }
  }
  function resolveLocale(preference, browserLanguage2) {
    if (isLocale(preference)) return preference;
    return normalizeLanguageTag(browserLanguage2) || DEFAULT_LOCALE;
  }

  // src/shared/i18n/translator.ts
  function browserLanguage() {
    try {
      if (typeof chrome !== "undefined" && chrome.i18n?.getUILanguage) {
        return chrome.i18n.getUILanguage();
      }
    } catch {
    }
    return typeof navigator !== "undefined" ? navigator.language : "";
  }
  async function readPreference() {
    try {
      const stored = await chrome.storage.sync.get({ [LANGUAGE_STORAGE_KEY]: "auto" });
      const preference = stored[LANGUAGE_STORAGE_KEY];
      return isLanguagePreference(preference) ? preference : "auto";
    } catch {
      return "auto";
    }
  }
  function interpolate(template, subs) {
    if (!subs) return template;
    return template.replace(/\{(\w+)\}/g, (match, name) => name in subs ? String(subs[name]) : match);
  }
  function createI18n(catalogs) {
    let locale = DEFAULT_LOCALE;
    let preference = "auto";
    let ready = null;
    const listeners = /* @__PURE__ */ new Set();
    function lookup(key) {
      return catalogs[locale]?.[key] ?? catalogs[DEFAULT_LOCALE][key] ?? key;
    }
    function t2(key, subs) {
      return interpolate(lookup(key), subs);
    }
    function tn2(key, count, subs) {
      const form = count === 1 ? `${key}_one` : `${key}_other`;
      return interpolate(lookup(form), { count, ...subs });
    }
    function tParts(key, values) {
      const parts = [];
      const template = lookup(key);
      let index = 0;
      for (const match of template.matchAll(/\{(\w+)\}/g)) {
        const name = match[1];
        const start = match.index ?? 0;
        if (!(name in values)) continue;
        if (start > index) parts.push(template.slice(index, start));
        parts.push(values[name]);
        index = start + match[0].length;
      }
      if (index < template.length) parts.push(template.slice(index));
      return parts;
    }
    function init() {
      if (!ready) {
        ready = readPreference().then((stored) => {
          preference = stored;
          locale = resolveLocale(stored, browserLanguage());
          return locale;
        });
      }
      return ready;
    }
    function getLocale2() {
      return locale;
    }
    function getPreference() {
      return preference;
    }
    async function setPreference(next) {
      preference = next;
      locale = resolveLocale(next, browserLanguage());
      ready = Promise.resolve(locale);
      await chrome.storage.sync.set({ [LANGUAGE_STORAGE_KEY]: next });
      return locale;
    }
    function onLocaleChanged(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    }
    try {
      chrome.storage?.onChanged?.addListener((changes, area) => {
        if (area !== "sync" || !changes[LANGUAGE_STORAGE_KEY]) return;
        const next = changes[LANGUAGE_STORAGE_KEY].newValue;
        preference = isLanguagePreference(next) ? next : "auto";
        const resolved = resolveLocale(preference, browserLanguage());
        if (resolved === locale) return;
        locale = resolved;
        ready = Promise.resolve(locale);
        listeners.forEach((listener) => listener());
      });
    } catch {
    }
    return { t: t2, tn: tn2, tParts, init, getLocale: getLocale2, getPreference, setPreference, onLocaleChanged };
  }

  // src/shared/i18n/runtime.ts
  var i18n = createI18n({ en: en_default, fr: fr_default, de: de_default, pt_PT: pt_PT_default, es: es_default, nl: nl_default, it: it_default });
  var t = i18n.t;
  var tn = i18n.tn;
  var initI18n = i18n.init;
  var getLocale = i18n.getLocale;

  // src/shared/suppliers/utils_content.js
  void initI18n();
  var msg_downloadInvoices = function(invoices, supplier, headers = [], options = {}) {
    chrome.runtime.sendMessage({
      action: 0 /* downloadInvoices */,
      invoices,
      supplier,
      headers,
      // Mid-run page flush: more pages follow in this tab, the background
      // must not close it after the batch.
      keepTabOpen: options.keepTabOpen === true,
      // When the content script already fetched all invoices via an API
      // (e.g. ABA), the background should skip page/year pagination.
      skipPagination: options.skipPagination === true,
      // A parser handing its run over in several lists tells where this one
      // sits in the whole run — { done, total } — so the progress shown is
      // the run's, not the list's.
      ...options.progress && typeof options.progress === "object" ? { progress: options.progress } : {},
      // How the parser walked the page, for the run report (the desktop
      // runner's noteScanReport keeps only the fields it knows).
      ...options.scan && typeof options.scan === "object" ? { scan: options.scan } : {}
    });
  };
  function parseDateI18n(dateStr) {
    const months_i18n = {
      // Supports Google Ads locales: en, es, pt, it, fr, de, nl, sv, da, no, fi, pl, cs, sk, hu, ro, tr, ru, uk, bg, id, vi, jp
      "Jan": ["de enero de", "januari", "janeiro", "janvier", "januar", "j\xE4nner", "januar", "janar", "stycznia", "ledna", "janu\xE1ra", "janu\xE1r", "ianuarie", "ocak", "\u044F\u043D\u0432\u0430\u0440\u044F", "\u0441\u0456\u0447\u043D\u044F", "\u044F\u043D\u0443\u0430\u0440\u0438", "januari", "th\xE1ng 1", "jan", "ene", "gen", "1\u6708"],
      "Feb": ["de febrero de", "februari", "fevereiro", "f\xE9vrier", "februar", "februar", "februar", "februara", "lutego", "\xFAnora", "febru\xE1ra", "febru\xE1r", "februarie", "\u015Fubat", "\u0444\u0435\u0432\u0440\u0430\u043B\u044F", "\u043B\u044E\u0442\u043E\u0433\u043E", "\u0444\u0435\u0432\u0440\u0443\u0430\u0440\u0438", "februari", "th\xE1ng 2", "f\xE9vr.", "fev", "feb", "2\u6708"],
      "Mar": ["de marzo de", "marzo", "mars", "m\xE4rz", "maart", "marca", "b\u0159ezna", "marca", "m\xE1rcius", "martie", "mart", "\u043C\u0430\u0440\u0442\u0430", "\u0431\u0435\u0440\u0435\u0437\u043D\u044F", "\u043C\u0430\u0440\u0442", "maret", "th\xE1ng 3", "mar", "3\u6708"],
      "Apr": ["de abril de", "abril", "avril", "april", "kwietnia", "dubna", "apr\xEDla", "\xE1prilis", "aprilie", "nisan", "\u0430\u043F\u0440\u0435\u043B\u044F", "\u043A\u0432\u0456\u0442\u043D\u044F", "\u0430\u043F\u0440\u0438\u043B", "april", "th\xE1ng 4", "avr.", "abr", "apr", "4\u6708"],
      "May": ["de mayo de", "mayo", "maio", "mai", "maggio", "maj", "mei", "maja", "kv\u011Btna", "m\xE1ja", "m\xE1jus", "mai", "may\u0131s", "\u043C\u0430\u044F", "\u0442\u0440\u0430\u0432\u043D\u044F", "\u043C\u0430\u0439", "mei", "th\xE1ng 5", "may", "mag", "5\u6708"],
      "Jun": ["de junio de", "junio", "junho", "juin", "juni", "giugno", "czerwca", "\u010Dervna", "j\xFAna", "j\xFAnius", "iunie", "haziran", "\u0438\u044E\u043D\u044F", "\u0447\u0435\u0440\u0432\u043D\u044F", "\u044E\u043D\u0438", "juni", "th\xE1ng 6", "giu", "jun", "6\u6708"],
      "Jul": ["de julio de", "julio", "julho", "juillet", "juli", "luglio", "lipca", "\u010Dervence", "j\xFAla", "j\xFAlius", "iulie", "temmuz", "\u0438\u044E\u043B\u044F", "\u043B\u0438\u043F\u043D\u044F", "\u044E\u043B\u0438", "juli", "th\xE1ng 7", "juil.", "lug", "jul", "7\u6708"],
      "Aug": ["de agosto de", "agosto", "ao\xFBt", "august", "augustus", "augusti", "sierpnia", "srpna", "augusta", "augusztus", "august", "a\u011Fustos", "\u0430\u0432\u0433\u0443\u0441\u0442\u0430", "\u0441\u0435\u0440\u043F\u043D\u044F", "\u0430\u0432\u0433\u0443\u0441\u0442", "agustus", "th\xE1ng 8", "ago", "aug", "8\u6708"],
      "Sep": ["de septiembre de", "septiembre", "setembro", "septembre", "september", "settembre", "wrze\u015Bnia", "z\xE1\u0159\xED", "septembra", "szeptember", "septembrie", "eyl\xFCl", "\u0441\u0435\u043D\u0442\u044F\u0431\u0440\u044F", "\u0432\u0435\u0440\u0435\u0441\u043D\u044F", "\u0441\u0435\u043F\u0442\u0435\u043C\u0432\u0440\u0438", "september", "th\xE1ng 9", "sept.", "sept", "sep", "set", "9\u6708"],
      "Oct": ["de octubre de", "outubro", "octobre", "oktober", "ottobre", "pa\u017Adziernika", "\u0159\xEDjna", "okt\xF3bra", "okt\xF3ber", "octombrie", "ekim", "\u043E\u043A\u0442\u044F\u0431\u0440\u044F", "\u0436\u043E\u0432\u0442\u043D\u044F", "\u043E\u043A\u0442\u043E\u043C\u0432\u0440\u0438", "oktober", "th\xE1ng 10", "okt", "oct.", "oct", "ott", "out", "10\u6708"],
      "Nov": ["de noviembre de", "noviembre", "novembro", "novembre", "november", "listopada", "listopadu", "novembra", "november", "noiembrie", "kas\u0131m", "\u043D\u043E\u044F\u0431\u0440\u044F", "\u043B\u0438\u0441\u0442\u043E\u043F\u0430\u0434\u0430", "\u043D\u043E\u0435\u043C\u0432\u0440\u0438", "november", "th\xE1ng 11", "nov.", "nov", "11\u6708"],
      "Dec": ["de diciembre de", "diciembre", "dezembro", "d\xE9cembre", "dezember", "december", "dicembre", "grudnia", "prosince", "decembra", "december", "decembrie", "aral\u0131k", "\u0434\u0435\u043A\u0430\u0431\u0440\u044F", "\u0433\u0440\u0443\u0434\u043D\u044F", "\u0434\u0435\u043A\u0435\u043C\u0432\u0440\u0438", "desember", "th\xE1ng 12", "d\xE9c.", "dec", "dez", "dic", "12\u6708"]
    };
    replaceLoop: for (const [engMonth, i18nMonths] of Object.entries(months_i18n)) {
      for (const i18nMonth of i18nMonths.sort((a, b) => b.length - a.length)) {
        const lowerDate = dateStr.toLowerCase();
        const lowerMonth = i18nMonth.toLowerCase();
        if (lowerDate.includes(lowerMonth)) {
          const startIdx = lowerDate.indexOf(lowerMonth);
          dateStr = `${dateStr.slice(0, startIdx)}${engMonth}${dateStr.slice(startIdx + i18nMonth.length)}`;
          break replaceLoop;
        }
      }
    }
    const date = new Date(dateStr);
    const formattedYear = date.getFullYear();
    const formattedMonth = String(date.getMonth() + 1).padStart(2, "0");
    const formattedDay = String(date.getDate()).padStart(2, "0");
    return `${formattedYear}-${formattedMonth}-${formattedDay}`;
  }
  function parsePrice(priceText) {
    const match = String(priceText ?? "").match(/\d+(?:[\s .,'’]\d{3})*(?:[.,]\d{1,2})?/);
    if (!match) return NaN;
    const s = match[0].replace(/[\s '’]/g, "");
    const sep = Math.max(s.lastIndexOf(","), s.lastIndexOf("."));
    if (sep === -1) return parseFloat(s);
    const intPart = s.slice(0, sep).replace(/[.,]/g, "");
    const decPart = s.slice(sep + 1);
    if (decPart.length === 3 && !(s.includes(",") && s.includes("."))) {
      return parseFloat(intPart + decPart);
    }
    return parseFloat(`${intPart}.${decPart}`);
  }
  var _progressBannerHost = null;
  var _progressBannerContent = null;
  function showProgressBanner(message, isComplete = false) {
    if (!_progressBannerHost) {
      _progressBannerHost = document.createElement("div");
      _progressBannerHost.id = "tailride-progress-banner-host";
      _progressBannerHost.setAttribute("style", "all: initial; position: fixed !important; top: 0 !important; left: 0 !important; right: 0 !important; z-index: 2147483647 !important; pointer-events: none !important;");
      const shadowRoot = _progressBannerHost.attachShadow({ mode: "closed" });
      _progressBannerContent = document.createElement("div");
      _progressBannerContent.style.cssText = `
            all: initial;
            display: block;
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            background: linear-gradient(135deg, #667eea 0%, #764ba2 100%);
            color: white;
            padding: 16px 24px;
            text-align: center;
            font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif;
            font-size: 14px;
            font-weight: 500;
            box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
            transition: all 0.3s ease;
            pointer-events: auto;
        `;
      shadowRoot.appendChild(_progressBannerContent);
      try {
        document.body.appendChild(_progressBannerHost);
      } catch (error) {
        console.warn("Failed to append progress banner:", error);
        return;
      }
    }
    if (!_progressBannerContent) return;
    if (isComplete) {
      _progressBannerContent.style.background = "linear-gradient(135deg, #11998e 0%, #38ef7d 100%)";
      renderBannerBody(_progressBannerContent, message, true);
      setTimeout(() => {
        if (_progressBannerContent) {
          _progressBannerContent.style.opacity = "0";
          setTimeout(() => {
            if (_progressBannerHost && _progressBannerHost.parentNode) {
              _progressBannerHost.parentNode.removeChild(_progressBannerHost);
              _progressBannerHost = null;
              _progressBannerContent = null;
            }
          }, 300);
        }
      }, 3e3);
    } else {
      _progressBannerContent.style.background = "linear-gradient(135deg, #667eea 0%, #764ba2 100%)";
      renderBannerBody(_progressBannerContent, message, false);
    }
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message) => {
      if (message?.action !== "updateProgress" || message.generic !== true) return false;
      if (typeof message.text === "string" && message.text) showProgressBanner(message.text, message.done === true);
      return false;
    });
  }
  var BANNER_STYLE = `
    @keyframes spin { to { transform: rotate(360deg); } }
    .banner-content { display: flex; align-items: center; justify-content: center; gap: 12px; }
    .spinner { width: 20px; height: 20px; border: 3px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 50%; animation: spin 1s linear infinite; }
    .banner-text { font-size: 15px; font-weight: 600; color: white; }
`;
  function renderBannerBody(container, message, isComplete) {
    const SVG_NS = "http://www.w3.org/2000/svg";
    const style = document.createElement("style");
    style.textContent = BANNER_STYLE;
    const body = document.createElement("div");
    body.className = "banner-content";
    if (isComplete) {
      const svg = document.createElementNS(SVG_NS, "svg");
      svg.setAttribute("width", "20");
      svg.setAttribute("height", "20");
      svg.setAttribute("viewBox", "0 0 20 20");
      svg.setAttribute("fill", "none");
      const circle = document.createElementNS(SVG_NS, "circle");
      circle.setAttribute("cx", "10");
      circle.setAttribute("cy", "10");
      circle.setAttribute("r", "10");
      circle.setAttribute("fill", "white");
      const check = document.createElementNS(SVG_NS, "path");
      check.setAttribute("d", "M6 10L9 13L14 7");
      check.setAttribute("stroke", "#38ef7d");
      check.setAttribute("stroke-width", "2");
      check.setAttribute("stroke-linecap", "round");
      check.setAttribute("stroke-linejoin", "round");
      svg.append(circle, check);
      body.appendChild(svg);
    } else {
      const spinner = document.createElement("div");
      spinner.className = "spinner";
      body.appendChild(spinner);
    }
    const text = document.createElement("span");
    text.className = "banner-text";
    text.textContent = message;
    body.appendChild(text);
    container.replaceChildren(style, body);
  }

  // src/shared/suppliers/portalLanguage.ts
  var PAGE_LANGUAGE = {
    metaadscom: { host: "business.facebook.com", param: "locale", value: "en_US" },
    googleadscom: { host: "payments.google.com", param: "hl", value: "en" },
    paymentsgooglecom: { host: "payments.google.com", param: "hl", value: "en" },
    googleworkspace: { host: "payments.google.com", param: "hl", value: "en" },
    googlecloudcom: { host: "payments.google.com", param: "hl", value: "en" }
  };
  function withPortalLanguage(supplierKey, url) {
    const rule = PAGE_LANGUAGE[supplierKey];
    if (!rule || !url) return url;
    try {
      const parsed = new URL(url);
      if (parsed.hostname !== rule.host) return url;
      if (parsed.searchParams.get(rule.param) === rule.value) return url;
      parsed.searchParams.set(rule.param, rule.value);
      return parsed.toString();
    } catch {
      return url;
    }
  }

  // src/shared/suppliers/metaadscom_dates.js
  var OLDER_ROWS_BEFORE_STOP = 2;
  function isMonthFirstLanguage(lang) {
    const l = String(lang || "").trim().replace(/_/g, "-").toLowerCase();
    return l === "en" || l === "en-us" || l.startsWith("en-us-");
  }
  function isoDate(year, month, day) {
    if (!(year >= 1900 && year <= 2999 && month >= 1 && month <= 12 && day >= 1 && day <= 31)) return "";
    const check = new Date(year, month - 1, day);
    if (check.getFullYear() !== year || check.getMonth() !== month - 1 || check.getDate() !== day) return "";
    return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  }
  function parseNumericMetaDate(text, lang) {
    const s = String(text || "");
    let m = /(?<!\d)(\d{4})\s*[-./]\s*(\d{1,2})\s*[-./]\s*(\d{1,2})(?!\d)/.exec(s);
    if (m) return isoDate(Number(m[1]), Number(m[2]), Number(m[3]));
    m = /(?<!\d)(\d{1,2})\s*([-./])\s*(\d{1,2})\s*\2\s*(\d{4})(?!\d)/.exec(s);
    if (!m) return "";
    const a = Number(m[1]);
    const b = Number(m[3]);
    const year = Number(m[4]);
    let monthFirst;
    if (a > 12) monthFirst = false;
    else if (b > 12) monthFirst = true;
    else monthFirst = m[2] === "/" && isMonthFirstLanguage(lang);
    return monthFirst ? isoDate(year, a, b) : isoDate(year, b, a);
  }
  function parseMetaDate(text, lang, parseText) {
    const numeric = parseNumericMetaDate(text, lang);
    if (numeric) return numeric;
    if (!text || typeof parseText !== "function") return "";
    let parsed = "";
    try {
      parsed = String(parseText(text) || "");
    } catch {
      return "";
    }
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(parsed);
    return m ? isoDate(Number(m[1]), Number(m[2]), Number(m[3])) : "";
  }
  function createStartDateStop(startDate, olderRowsBeforeStop = OLDER_ROWS_BEFORE_STOP) {
    let olderInARow = 0;
    return {
      check(date) {
        if (!startDate || !date) return "keep";
        if (date >= startDate) {
          olderInARow = 0;
          return "keep";
        }
        olderInARow++;
        return olderInARow >= olderRowsBeforeStop ? "stop" : "older";
      }
    };
  }
  var DAY_MS3 = 24 * 60 * 60 * 1e3;
  function metaUrlDateRange(url) {
    let value;
    try {
      value = new URL(url).searchParams.get("date") || "";
    } catch {
      return null;
    }
    const m = /^(\d{9,11})_(\d{9,11})$/.exec(value);
    if (!m) return null;
    const from = Number(m[1]);
    const to = Number(m[2]);
    return from < to ? { from, to } : null;
  }
  function urlDateRangeCovers(url, startDate, now = Date.now()) {
    if (!startDate) return false;
    const range = metaUrlDateRange(url);
    if (!range) return false;
    const [y, m, d] = String(startDate).split("-").map(Number);
    const start = new Date(y, m - 1, d).getTime();
    if (!Number.isFinite(start)) return false;
    return range.from * 1e3 <= start + DAY_MS3 && range.to * 1e3 >= now - DAY_MS3;
  }
  function localNoonSeconds(year, monthIndex, day) {
    return Math.floor(new Date(year, monthIndex, day, 12).getTime() / 1e3);
  }
  function metaDateParam(startDate, now = /* @__PURE__ */ new Date()) {
    const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(startDate || "");
    if (!match) return "";
    const from = localNoonSeconds(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
    const to = localNoonSeconds(now.getFullYear(), now.getMonth(), now.getDate() + 1);
    if (!Number.isFinite(from) || !Number.isFinite(to) || from >= to) return "";
    return `${from}_${to}`;
  }
  var STANDALONE_YEAR = /(?<!\d)(?:19|20)\d{2}(?!\d)/g;
  function dateRangeControlScore(text) {
    const s = String(text || "").replace(/\s+/g, " ").trim();
    if (!s || s.length > 80) return 0;
    const years = s.match(STANDALONE_YEAR) || [];
    return Math.min(years.length, 2);
  }
  function reportDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? String(value) : "";
  }
  var LOAD_MORE_QUIET_MS = 5e3;
  var LOAD_MORE_MAX_WAIT_MS = 9e4;
  var LOAD_MORE_RETRIES = 2;
  function loadMoreStep({ rowsBefore, rows, loading, button, otherControl = false, waitedMs, quietMs, retries = 0 }) {
    if (rows > rowsBefore) return "loaded";
    if (loading) return waitedMs >= LOAD_MORE_MAX_WAIT_MS ? "stalled" : "wait";
    if (quietMs < LOAD_MORE_QUIET_MS) return "wait";
    if (!button && otherControl) return waitedMs >= LOAD_MORE_MAX_WAIT_MS ? "stalled" : "wait";
    if (!button) return "ended";
    return retries < LOAD_MORE_RETRIES ? "retry" : "stalled";
  }
  var FIRST_ROWS_MAX_WAIT_MS = 4e4;
  var EMPTY_STATE_QUIET_MS = 5e3;
  function firstRowsStep({ rows, waitedMs, emptyMs }) {
    if (rows > 0) return "rows";
    if (emptyMs >= EMPTY_STATE_QUIET_MS) return "empty";
    return waitedMs >= FIRST_ROWS_MAX_WAIT_MS ? "timeout" : "wait";
  }
  function noRowsStop(firstRows) {
    return firstRows === "empty" ? "no_rows" : "page_timeout";
  }

  // src/shared/suppliers/metaadscom_content.js
  console.log("metaadscom - Script started");
  function isMetaBillingPage(url = window.location.href) {
    return url.includes("/billing_hub/payment_activity");
  }
  function pageLanguage() {
    try {
      const locale = new URL(window.location.href).searchParams.get("locale");
      if (locale) return locale;
    } catch {
    }
    return document.documentElement?.lang || navigator.language || "";
  }
  function cleanString(str) {
    return str.replace(/[\n\r]+/g, "").trim();
  }
  function findDateRangeControl() {
    let best = null;
    let bestScore = 0;
    for (const el of document.querySelectorAll('[role="button"], button')) {
      if (el.closest('table, [role="grid"], [role="radiogroup"], [role="combobox"]')) continue;
      const score = dateRangeControlScore(el.innerText || el.textContent || "");
      if (score > bestScore) {
        best = el;
        bestScore = score;
        if (score === 2) break;
      }
    }
    return best;
  }
  function shownRangeText() {
    const text = (findDateRangeControl()?.innerText || "").replace(/\s+/g, " ").trim();
    return text.length <= 80 ? text : "";
  }
  function findPickerApplyButton(radiogroup) {
    let container = radiogroup;
    for (let i = 0; i < 15 && container; i++) {
      container = container.parentElement;
      if (!container || container.contains(findDateRangeControl())) return null;
      const grids = container.querySelectorAll('[role="grid"]');
      if (!grids.length) continue;
      const lastGrid = grids[grids.length - 1];
      const after = [...container.querySelectorAll('[role="button"], button')].filter((btn) => !btn.closest('[role="grid"]') && !radiogroup.contains(btn) && lastGrid.compareDocumentPosition(btn) & Node.DOCUMENT_POSITION_FOLLOWING);
      if (after.length >= 2) return after[after.length - 1];
    }
    return null;
  }
  function closePicker() {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  async function applyLifetimeRange() {
    const control = findDateRangeControl();
    if (!control) return "no_control";
    const before = metaUrlDateRange(window.location.href);
    control.click();
    let radio = null;
    for (let i = 0; i < 15 && !radio; i++) {
      await sleep(300);
      radio = document.querySelector('input[type="radio"][value="lifetime"]');
    }
    if (!radio) {
      closePicker();
      return "no_preset";
    }
    radio.click();
    await sleep(500);
    const radiogroup = radio.closest('[role="radiogroup"]') || radio.parentElement;
    const apply = findPickerApplyButton(radiogroup);
    if (!apply) {
      closePicker();
      return "no_apply";
    }
    console.log("[metaadscom] Applying the lifetime range");
    apply.click();
    for (let i = 0; i < 20; i++) {
      await sleep(500);
      const after = metaUrlDateRange(window.location.href);
      if (after && (!before || after.from !== before.from || after.to !== before.to)) return "lifetime";
    }
    closePicker();
    return "unconfirmed";
  }
  async function ensureScanRange(startDate) {
    let range = null;
    for (let i = 0; i < 20 && !(range = metaUrlDateRange(window.location.href)); i++) await sleep(500);
    const report = { addressDate: Boolean(range), covers: urlDateRangeCovers(window.location.href, startDate) };
    if (report.covers) {
      console.log("[metaadscom] The page shows the scan window (from the address)");
      return { ...report, method: "address" };
    }
    console.log("[metaadscom] The page does not show the scan window; date", range, "start", startDate);
    let outcome = "no_control";
    for (let i = 0; i < 10 && outcome === "no_control"; i++) {
      outcome = await applyLifetimeRange();
      if (outcome === "no_control") await sleep(1e3);
    }
    if (outcome === "lifetime") return { ...report, method: "lifetime" };
    console.warn("[metaadscom] Could not set the date range:", outcome);
    return { ...report, method: "not_set", why: outcome };
  }
  function findLoadMoreButton({ quiet = false } = {}) {
    const grid = document.querySelector('[role="grid"]');
    if (!grid) {
      if (!quiet) console.log("findLoadMoreButton: no grid found");
      return null;
    }
    let container = grid;
    for (let i = 0; i < 5 && container; i++) {
      container = container.parentElement;
      if (!container) break;
      const children = [...container.children];
      const gridIdx = children.findIndex((el) => el.contains(grid));
      for (let j = gridIdx + 1; j < children.length; j++) {
        const child = children[j];
        if (child.getAttribute("role") === "separator") continue;
        const btn = child.matches('[role="button"]') ? child : child.querySelector('[role="button"]');
        if (btn) {
          if (!quiet) console.log("findLoadMoreButton: found button after grid:", btn.textContent?.substring(0, 30));
          return btn;
        }
      }
    }
    if (!quiet) console.log("findLoadMoreButton: no load more button found");
    return null;
  }
  var LOADER_SELECTOR = '[aria-busy="true"],[data-visualcompletion="loading-state"]';
  function elementsAfterGrid(maxLevel = 4) {
    const grid = document.querySelector('[role="grid"]');
    const after = [];
    let container = grid;
    for (let i = 0; i <= maxLevel && container?.parentElement; i++) {
      container = container.parentElement;
      const children = [...container.children];
      const gridIdx = children.findIndex((el) => el.contains(grid));
      after.push(...children.slice(gridIdx + 1));
    }
    return after;
  }
  function levelAfterGrid(element) {
    for (let level = 0; level < 5; level++) {
      if (elementsAfterGrid(level).some((el) => el === element || el.contains(element))) return level;
    }
    return 0;
  }
  function loadMoreLoading(level) {
    return elementsAfterGrid(level).some((el) => el.matches(LOADER_SELECTOR) || !!el.querySelector(LOADER_SELECTOR));
  }
  function controlLabelsAfterGrid(level) {
    const labels = [];
    for (const el of elementsAfterGrid(level)) {
      const controls = el.matches('[role="button"]') ? [el] : [...el.querySelectorAll('[role="button"]')];
      for (const control of controls) labels.push((control.textContent || "").trim());
    }
    return labels;
  }
  function reportScanProgress(text) {
    try {
      Promise.resolve(chrome.runtime.sendMessage({ action: "scanProgress", text })).catch(() => {
      });
    } catch {
    }
  }
  var HEARTBEAT_MS = 1e4;
  async function loadNextBatch(button, rowsBefore, progressText) {
    const label = (button.textContent || "").trim();
    const level = levelAfterGrid(button);
    const before = new Set(controlLabelsAfterGrid(level));
    const click = (btn) => {
      btn.scrollIntoView({ behavior: "smooth", block: "center" });
      btn.click();
      return Date.now();
    };
    await sleep(300);
    let clickedAt = click(button);
    let lastLoaderAt = 0;
    let lastBeatAt = Date.now();
    let retries = 0;
    let sawLoader = false;
    for (; ; ) {
      await sleep(500);
      const now = Date.now();
      const loading = loadMoreLoading(level);
      if (loading) {
        lastLoaderAt = now;
        sawLoader = true;
      }
      const rows = document.querySelectorAll("table tbody tr").length;
      const again = findLoadMoreButton({ quiet: true });
      const sameButton = again && (again.textContent || "").trim() === label ? again : null;
      const step = loadMoreStep({
        rowsBefore,
        rows,
        loading,
        button: !!sameButton,
        otherControl: !sameButton && controlLabelsAfterGrid(level).some((text) => text !== label && !before.has(text)),
        waitedMs: now - clickedAt,
        quietMs: now - Math.max(clickedAt, lastLoaderAt),
        retries
      });
      if (step === "loaded") {
        console.log(`Loaded ${rows - rowsBefore} new rows after ${Math.round((now - clickedAt) / 100) / 10}s${sawLoader ? " (loader seen)" : ""}${retries ? `, ${retries} extra click(s)` : ""}`);
        return "loaded";
      }
      if (step === "ended") {
        console.log('No new rows and no "See more" any more: the list is complete');
        return "ended";
      }
      if (step === "stalled") {
        console.warn(`"See more" brought no rows (${loading ? "still loading" : "button back"} after ${Math.round((now - clickedAt) / 1e3)}s, ${retries} extra click(s))`);
        return "stalled";
      }
      if (step === "retry") {
        retries++;
        console.log(`"See more" is back without new rows; clicking again (${retries})`);
        clickedAt = click(sameButton);
        lastLoaderAt = 0;
      }
      if (now - lastBeatAt >= HEARTBEAT_MS) {
        lastBeatAt = now;
        reportScanProgress(progressText);
      }
    }
  }
  function parseCssColor(value) {
    const m = /^rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)(?:[,\s/]+([\d.]+%?))?\s*\)$/.exec(String(value || "").trim());
    if (!m) return null;
    if (m[4] !== void 0 && parseFloat(m[4]) === 0) return null;
    return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]) };
  }
  function paymentStatusFromColors(colors) {
    let best = null;
    for (const value of colors || []) {
      const c = parseCssColor(value);
      if (!c) continue;
      const max2 = Math.max(c.r, c.g, c.b);
      const chroma2 = max2 - Math.min(c.r, c.g, c.b);
      if (!best || chroma2 > best.chroma) best = { ...c, max: max2, chroma: chroma2 };
    }
    if (!best || best.chroma < 60) return "unknown";
    const { r, g, b, max, chroma } = best;
    let hue;
    if (max === r) hue = (g - b) / chroma % 6;
    else if (max === g) hue = (b - r) / chroma + 2;
    else hue = (r - g) / chroma + 4;
    hue = (hue * 60 + 360) % 360;
    if (hue >= 75 && hue <= 185) return "paid";
    if (hue <= 20 || hue >= 330) return "failed";
    return "other";
  }
  function readPaymentStatus(tr) {
    const cell = tr.querySelector('[data-surface*="payment_status_cell"]') || tr.querySelector('td[aria-colindex="5"]') || tr.querySelector("td:nth-child(5)");
    if (!cell) return "unknown";
    const colors = [];
    for (const el of [cell, ...cell.querySelectorAll("*")].slice(0, 40)) {
      const style = getComputedStyle(el);
      colors.push(style.backgroundColor, style.color);
    }
    return paymentStatusFromColors(colors);
  }
  var warnedUnknownStatus = false;
  function parseInvoiceRow(tr) {
    const cells = tr.querySelectorAll("td");
    const transactionId = cleanString(tr.querySelector("td:nth-child(1) a")?.innerText || "");
    const status = readPaymentStatus(tr);
    if (status === "unknown") {
      if (!warnedUnknownStatus) console.warn("[metaadscom_content.js] Payment status not recognised; keeping rows as before");
      warnedUnknownStatus = true;
    } else if (status !== "paid") {
      console.log(`Skipping ${status} payment ${transactionId}`);
      return null;
    }
    const dateText = cleanString(tr.querySelector("td:nth-child(2)")?.innerText || "");
    const date = parseMetaDate(dateText, pageLanguage(), parseDateI18n);
    if (!date) console.warn(`[metaadscom_content.js] Could not read the date "${dateText}" of payment ${transactionId}`);
    const priceText = tr.querySelector("td:nth-child(3)")?.innerText;
    const price = parsePrice(priceText);
    const downloadBtn = cells.length === 6 ? tr.querySelector("td:nth-child(6) a") : tr.querySelector("td:nth-child(7) a");
    if (!downloadBtn) {
      console.log("No download button found for row");
      return null;
    }
    const url = downloadBtn.href;
    if (!url) {
      console.log("No URL found in download button");
      return null;
    }
    let id = "";
    if (cells.length > 6) {
      id = cleanString(tr.querySelector("td:nth-child(6) span")?.innerText || "");
    }
    if (!id) {
      id = transactionId || "unknown";
    }
    const safeDate = date;
    const safePrice = price && !isNaN(price) ? price : "";
    let fn;
    if (safeDate && safePrice) {
      fn = `${safeDate}_metaads_${safePrice}_${id}.pdf`;
    } else if (safeDate) {
      fn = `${safeDate}_metaads_${id}.pdf`;
    } else {
      fn = `metaads_${id}.pdf`;
    }
    return {
      // Upload needs a date; an unreadable one falls back to today, as
      // before. `dated` keeps that fallback out of the start-date stop.
      date: safeDate || (/* @__PURE__ */ new Date()).toISOString().split("T")[0],
      dated: Boolean(safeDate),
      price: safePrice || 0,
      url,
      fn,
      id,
      transactionId,
      metadata: {}
    };
  }
  async function collectInvoicesWithPagination(startDate, cachedInvoices, metadata) {
    const invoices = [];
    const processedIds = /* @__PURE__ */ new Set();
    const startDateStop = createStartDateStop(startDate);
    let reachedStartDate = false;
    let pageNum = 1;
    let seeMoreLabel = null;
    let stop = "last_page";
    let newest = "";
    let oldest = "";
    const maxPages = 100;
    console.log(`Starting pagination. Target startDate: ${startDate}, cached invoices: ${cachedInvoices.length}`);
    while (!reachedStartDate && pageNum <= maxPages) {
      const pageText = tn("banner.scanningPage", invoices.length, { page: pageNum });
      showProgressBanner(pageText);
      reportScanProgress(pageText);
      console.log(`Processing page ${pageNum}...`);
      const rows = document.querySelectorAll("table tbody tr");
      console.log(`Found ${rows.length} rows on page ${pageNum}`);
      if (rows.length === 0) {
        console.log("The rows are gone, stopping pagination");
        stop = "page_timeout";
        break;
      }
      let newInvoicesOnPage = 0;
      let oldestDateOnPage = null;
      for (const row of rows) {
        try {
          const invoice = parseInvoiceRow(row);
          if (!invoice) continue;
          const invoiceKey = invoice.fn;
          if (processedIds.has(invoiceKey)) continue;
          processedIds.add(invoiceKey);
          if (invoice.dated && (!oldestDateOnPage || invoice.date < oldestDateOnPage)) {
            oldestDateOnPage = invoice.date;
          }
          if (invoice.dated && (!newest || invoice.date > newest)) newest = invoice.date;
          if (invoice.dated && (!oldest || invoice.date < oldest)) oldest = invoice.date;
          const decision = startDateStop.check(invoice.dated ? invoice.date : "");
          if (decision === "stop") {
            console.log(`Reached invoice with date ${invoice.date} < startDate ${startDate}, stopping`);
            reachedStartDate = true;
            break;
          }
          if (decision === "older") {
            console.log(`Skipping invoice ${invoice.fn}: ${invoice.date} is before startDate ${startDate}`);
            continue;
          }
          delete invoice.dated;
          invoice.metadata = metadata;
          if (cachedInvoices.includes(invoice.fn)) {
            console.log(`Invoice ${invoice.fn} already cached, skipping`);
            continue;
          }
          invoices.push(invoice);
          newInvoicesOnPage++;
          console.log(`Added invoice: ${invoice.fn} (date: ${invoice.date})`);
        } catch (err) {
          console.warn("Error processing invoice row:", err);
          continue;
        }
      }
      console.log(`Page ${pageNum}: found ${newInvoicesOnPage} new invoices, oldest date: ${oldestDateOnPage}`);
      if (reachedStartDate) {
        console.log("Reached startDate, stopping pagination");
        stop = "start_date";
        break;
      }
      const loadMoreBtn = findLoadMoreButton();
      if (!loadMoreBtn) {
        console.log('No "Load more" button found, pagination complete');
        break;
      }
      const loadMoreLabel = (loadMoreBtn.textContent || "").trim();
      if (seeMoreLabel !== null && loadMoreLabel !== seeMoreLabel) {
        console.log(`The control below the table is "${loadMoreLabel.slice(0, 30)}", not "See more": pagination complete`);
        break;
      }
      seeMoreLabel = loadMoreLabel;
      console.log('Clicking "Load more" button...');
      const batch = await loadNextBatch(loadMoreBtn, rows.length, tn("banner.scanningPage", invoices.length, { page: pageNum + 1 }));
      if (batch === "ended") break;
      if (batch === "stalled") {
        stop = "page_timeout";
        break;
      }
      pageNum++;
    }
    if (pageNum > maxPages) {
      console.warn(`Reached max pages limit (${maxPages})`);
      stop = "page_cap";
    }
    console.log(`Pagination complete. Total invoices collected: ${invoices.length}`);
    return {
      invoices,
      pages: Math.min(pageNum, maxPages),
      stop,
      rows: document.querySelectorAll("table tbody tr").length,
      newest: reportDate(newest),
      oldest: reportDate(oldest)
    };
  }
  var EMPTY_STATE_SELECTOR = '[data-surface$="lib:billing_hub_empty_state"]';
  async function waitForFirstRows() {
    const startedAt = Date.now();
    let emptySince = null;
    for (; ; ) {
      const now = Date.now();
      const empty = document.querySelector(EMPTY_STATE_SELECTOR) && !document.querySelector(LOADER_SELECTOR);
      if (!empty) emptySince = null;
      else if (emptySince === null) emptySince = now;
      const step = firstRowsStep({
        rows: document.querySelectorAll("table tbody tr").length,
        waitedMs: now - startedAt,
        emptyMs: emptySince === null ? 0 : now - emptySince
      });
      if (step !== "wait") {
        console.log(`[metaadscom] First rows: ${step} after ${Math.round((now - startedAt) / 100) / 10}s`);
        return step;
      }
      await sleep(500);
    }
  }
  function detectNoTransactions() {
    const grid = document.querySelector('[role="grid"]');
    const table = document.querySelector("table");
    if (grid && grid.querySelectorAll('[role="row"]').length > 1) return false;
    if (table && table.querySelectorAll("tbody tr").length > 0) return false;
    if (document.querySelector(EMPTY_STATE_SELECTOR)) return true;
    const emptyStateIndicators = [
      // Empty state illustration container (Meta uses specific class patterns)
      '[data-visualcompletion="illustration"]',
      'svg[role="img"]',
      'img[src*="empty"], img[src*="no_results"], img[src*="no-results"]'
    ];
    for (const selector of emptyStateIndicators) {
      const el = document.querySelector(selector);
      if (el) {
        const rect = el.getBoundingClientRect();
        if (rect.width > 50 && rect.height > 50) {
          console.log("[metaadscom] Empty state illustration found:", selector);
          return true;
        }
      }
    }
    const mainContent = document.querySelector('[role="main"]') || document.body;
    const textBlocks = mainContent.querySelectorAll("span, p, div");
    const noDataPatterns = [
      /no\s+(payment|transaction|billing)/i,
      /no\s+results/i,
      /nothing\s+to\s+show/i,
      /нет\s+(транзакций|платежей|данных)/i,
      /keine\s+(transaktionen|zahlungen)/i,
      /aucune\s+(transaction|activité)/i,
      /no\s+hay\s+(transacciones|pagos)/i,
      /nessuna\s+transazione/i,
      /geen\s+transacties/i
    ];
    for (const block of textBlocks) {
      const text = (block.textContent || "").trim();
      if (text.length > 5 && text.length < 100) {
        for (const pattern of noDataPatterns) {
          if (pattern.test(text)) {
            console.log("[metaadscom] No-transactions text detected:", text);
            return true;
          }
        }
      }
    }
    if (table && table.querySelector("thead") && !table.querySelector("tbody tr")) {
      console.log("[metaadscom] Table exists with header but no body rows");
      return true;
    }
    return false;
  }
  function scanReport(walk, page) {
    return {
      pages: walk.pages,
      stop: walk.stop,
      meta: {
        rangeMethod: page.method,
        rangeWhy: page.why || void 0,
        addressDate: page.addressDate,
        rangeCovers: page.covers,
        shownRange: page.shown || void 0,
        locale: page.locale || void 0,
        emptyState: page.emptyState,
        rows: walk.rows,
        newest: walk.newest || void 0,
        oldest: walk.oldest || void 0
      }
    };
  }
  async function main() {
    try {
      console.log("Main function started");
      const { metaBusinessId, metaAssetId } = await chrome.storage.sync.get({
        metaBusinessId: "",
        metaAssetId: ""
      });
      console.log("Retrieved from storage:", { metaBusinessId, metaAssetId });
      const baseUrl = "https://business.facebook.com/latest/billing_hub/payment_activity";
      console.log("Current URL:", window.location.href);
      const startDate = await getStartDate();
      console.log("Start date:", startDate);
      if (isMetaBillingPage()) {
        showProgressBanner(t("banner.scanning", { portal: "Meta Ads" }));
        const currentParams = new URL(window.location.href).searchParams;
        const currentBusinessId = currentParams.get("business_id") || currentParams.get("global_scope_id");
        const toTime = Math.floor((/* @__PURE__ */ new Date()).getTime() / 1e3);
        let fromTime;
        if (startDate) {
          fromTime = Math.floor(new Date(startDate).getTime() / 1e3);
        } else {
          const oneYearAgo = /* @__PURE__ */ new Date();
          oneYearAgo.setFullYear(oneYearAgo.getFullYear() - 1);
          fromTime = Math.floor(oneYearAgo.getTime() / 1e3);
        }
        console.log("Date range:", new Date(fromTime * 1e3).toISOString(), "to", new Date(toTime * 1e3).toISOString());
        const currentAssetId = currentParams.get("asset_id") || currentParams.get("payment_account_id");
        console.log("Current asset_id in URL:", currentAssetId);
        console.log("Stored IDs:", { metaBusinessId, metaAssetId });
        const redirectKey = `metaadscom_redirected:${metaAssetId}`;
        const alreadyRedirected = sessionStorage.getItem(redirectKey);
        if (metaAssetId && currentAssetId !== metaAssetId && !alreadyRedirected) {
          sessionStorage.setItem(redirectKey, "1");
          const globalScopeId = metaBusinessId || metaAssetId;
          const date = metaDateParam(startDate);
          const targetUrl = withPortalLanguage("metaadscom", `${baseUrl}/?global_scope_id=${globalScopeId}&business_id=${globalScopeId}&asset_id=${metaAssetId}&payment_account_id=${metaAssetId}${date ? `&date=${date}` : ""}`);
          console.log("Redirecting to correct account:", targetUrl);
          window.location.href = targetUrl;
          return;
        }
        const effectiveAssetId = currentAssetId || metaAssetId;
        console.log("Effective asset_id for processing:", effectiveAssetId);
        console.log("Waiting for page elements to load...");
        await sleep(3e3);
        const range = await ensureScanRange(startDate);
        if (range.method === "lifetime") {
          console.log("Date range applied, waiting for table to update...");
          await sleep(3e3);
        }
        const pageInfo = {
          ...range,
          locale: new URL(window.location.href).searchParams.get("locale") || "",
          shown: shownRangeText()
        };
        showProgressBanner(t("banner.loadingHistory", { portal: "Meta Ads" }));
        console.log("Waiting for table to load...");
        const firstRows = await waitForFirstRows();
        if (firstRows !== "rows" || document.querySelectorAll("table tbody tr").length === 0) {
          const noTransactions = detectNoTransactions();
          const stop = noRowsStop(firstRows);
          console.log("[metaadscom_content.js] No rows;", noTransactions ? "the page shows its empty state" : "and no empty state");
          if (noTransactions) showProgressBanner(t("banner.noneFound", { portal: "Meta Ads" }), true);
          else showProgressBanner(t("banner.none", { portal: "Meta Ads" }), true);
          msg_downloadInvoices([], "metaadscom", [], {
            scan: scanReport({ pages: 0, stop, rows: 0 }, { ...pageInfo, emptyState: noTransactions })
          });
          return;
        }
        await sleep(2e3);
        const cachedInvoices = await CacheInvoice.get();
        console.log(`Retrieved ${cachedInvoices.length} cached invoices`);
        const metadata = {
          adAccount: effectiveAssetId,
          businessId: currentBusinessId || metaBusinessId || effectiveAssetId
        };
        const walk = await collectInvoicesWithPagination(startDate, cachedInvoices, metadata);
        const invoices = walk.invoices;
        console.log(`Found ${invoices.length} new invoices to process`);
        if (invoices.length > 0) {
          showProgressBanner(tn("banner.foundSending", invoices.length, { portal: "Meta Ads" }), true);
        } else {
          const noTransactions = detectNoTransactions();
          if (noTransactions) {
            console.log("[metaadscom_content.js] No transactions after collection attempt");
          }
          showProgressBanner(t("banner.none", { portal: "Meta Ads" }), true);
        }
        console.log("Sending invoices for download (can be empty)");
        msg_downloadInvoices(invoices, "metaadscom", [], { scan: scanReport(walk, pageInfo) });
      } else {
        console.log("Not on billing hub page, extension will not redirect");
      }
    } catch (err) {
      console.error("Error in main:", err);
      showProgressBanner(t("banner.error", { portal: "Meta Ads" }), true);
    }
  }
  console.log("Initiating main function");
  var mainRunning = false;
  var processingRequested = false;
  function runMainOnce() {
    if (mainRunning) {
      console.log("[metaadscom_content.js] main() already running, skipping");
      return Promise.resolve();
    }
    mainRunning = true;
    return main().finally(() => {
      mainRunning = false;
    });
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
      if (message.action === "updateProgress") {
        if (processingRequested && isMetaBillingPage()) {
          showProgressBanner(message.text || t("banner.processingShort", { portal: "Meta Ads" }), false);
        } else {
          console.log("[metaadscom_content.js] Ignoring updateProgress without active processing request");
        }
        sendResponse?.({ success: true });
        return true;
      }
      if (message.action === "startProcessing") {
        if (!isMetaBillingPage()) {
          console.log("[metaadscom_content.js] Wrong URL for processing. URL:", window.location.href);
          sendResponse({ started: false, reason: "wrong_url" });
          return true;
        }
        processingRequested = true;
        console.log("[metaadscom_content.js] Starting invoice processing via message");
        sendResponse({ started: true });
        runMainOnce().catch((error) => {
          console.error("[metaadscom_content.js] Error:", error);
        });
        return false;
      }
    });
  }
})();
