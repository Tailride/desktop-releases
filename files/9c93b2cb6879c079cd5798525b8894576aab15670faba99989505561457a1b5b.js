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

  // node_modules/date-fns/constants.js
  var daysInYear = 365.2425;
  var maxTime = Math.pow(10, 8) * 24 * 60 * 60 * 1e3;
  var minTime = -maxTime;
  var millisecondsInWeek = 6048e5;
  var millisecondsInMinute = 6e4;
  var millisecondsInHour = 36e5;
  var millisecondsInSecond = 1e3;
  var secondsInHour = 3600;
  var secondsInDay = secondsInHour * 24;
  var secondsInWeek = secondsInDay * 7;
  var secondsInYear = secondsInDay * daysInYear;
  var secondsInMonth = secondsInYear / 12;
  var secondsInQuarter = secondsInMonth * 3;
  var constructFromSymbol = Symbol.for("constructDateFrom");

  // node_modules/date-fns/constructFrom.js
  function constructFrom(date, value) {
    if (typeof date === "function") return date(value);
    if (date && typeof date === "object" && constructFromSymbol in date)
      return date[constructFromSymbol](value);
    if (date instanceof Date) return new date.constructor(value);
    return new Date(value);
  }

  // node_modules/date-fns/toDate.js
  function toDate(argument, context) {
    return constructFrom(context || argument, argument);
  }

  // node_modules/date-fns/addDays.js
  function addDays(date, amount, options) {
    const _date = toDate(date, options?.in);
    if (isNaN(amount)) return constructFrom(options?.in || date, NaN);
    if (!amount) return _date;
    _date.setDate(_date.getDate() + amount);
    return _date;
  }

  // node_modules/date-fns/_lib/defaultOptions.js
  var defaultOptions = {};
  function getDefaultOptions() {
    return defaultOptions;
  }

  // node_modules/date-fns/startOfWeek.js
  function startOfWeek(date, options) {
    const defaultOptions2 = getDefaultOptions();
    const weekStartsOn = options?.weekStartsOn ?? options?.locale?.options?.weekStartsOn ?? defaultOptions2.weekStartsOn ?? defaultOptions2.locale?.options?.weekStartsOn ?? 0;
    const _date = toDate(date, options?.in);
    const day = _date.getDay();
    const diff = (day < weekStartsOn ? 7 : 0) + day - weekStartsOn;
    _date.setDate(_date.getDate() - diff);
    _date.setHours(0, 0, 0, 0);
    return _date;
  }

  // node_modules/date-fns/startOfISOWeek.js
  function startOfISOWeek(date, options) {
    return startOfWeek(date, { ...options, weekStartsOn: 1 });
  }

  // node_modules/date-fns/getISOWeekYear.js
  function getISOWeekYear(date, options) {
    const _date = toDate(date, options?.in);
    const year = _date.getFullYear();
    const fourthOfJanuaryOfNextYear = constructFrom(_date, 0);
    fourthOfJanuaryOfNextYear.setFullYear(year + 1, 0, 4);
    fourthOfJanuaryOfNextYear.setHours(0, 0, 0, 0);
    const startOfNextYear = startOfISOWeek(fourthOfJanuaryOfNextYear);
    const fourthOfJanuaryOfThisYear = constructFrom(_date, 0);
    fourthOfJanuaryOfThisYear.setFullYear(year, 0, 4);
    fourthOfJanuaryOfThisYear.setHours(0, 0, 0, 0);
    const startOfThisYear = startOfISOWeek(fourthOfJanuaryOfThisYear);
    if (_date.getTime() >= startOfNextYear.getTime()) {
      return year + 1;
    } else if (_date.getTime() >= startOfThisYear.getTime()) {
      return year;
    } else {
      return year - 1;
    }
  }

  // node_modules/date-fns/_lib/getTimezoneOffsetInMilliseconds.js
  function getTimezoneOffsetInMilliseconds(date) {
    const _date = toDate(date);
    const utcDate = new Date(
      Date.UTC(
        _date.getFullYear(),
        _date.getMonth(),
        _date.getDate(),
        _date.getHours(),
        _date.getMinutes(),
        _date.getSeconds(),
        _date.getMilliseconds()
      )
    );
    utcDate.setUTCFullYear(_date.getFullYear());
    return +date - +utcDate;
  }

  // node_modules/date-fns/_lib/normalizeDates.js
  function normalizeDates(context, ...dates) {
    const normalize = constructFrom.bind(
      null,
      context || dates.find((date) => typeof date === "object")
    );
    return dates.map(normalize);
  }

  // node_modules/date-fns/startOfISOWeekYear.js
  function startOfISOWeekYear(date, options) {
    const year = getISOWeekYear(date, options);
    const fourthOfJanuary = constructFrom(options?.in || date, 0);
    fourthOfJanuary.setFullYear(year, 0, 4);
    fourthOfJanuary.setHours(0, 0, 0, 0);
    return startOfISOWeek(fourthOfJanuary);
  }

  // node_modules/date-fns/locale/en-US/_lib/formatDistance.js
  var formatDistanceLocale = {
    lessThanXSeconds: {
      one: "less than a second",
      other: "less than {{count}} seconds"
    },
    xSeconds: {
      one: "1 second",
      other: "{{count}} seconds"
    },
    halfAMinute: "half a minute",
    lessThanXMinutes: {
      one: "less than a minute",
      other: "less than {{count}} minutes"
    },
    xMinutes: {
      one: "1 minute",
      other: "{{count}} minutes"
    },
    aboutXHours: {
      one: "about 1 hour",
      other: "about {{count}} hours"
    },
    xHours: {
      one: "1 hour",
      other: "{{count}} hours"
    },
    xDays: {
      one: "1 day",
      other: "{{count}} days"
    },
    aboutXWeeks: {
      one: "about 1 week",
      other: "about {{count}} weeks"
    },
    xWeeks: {
      one: "1 week",
      other: "{{count}} weeks"
    },
    aboutXMonths: {
      one: "about 1 month",
      other: "about {{count}} months"
    },
    xMonths: {
      one: "1 month",
      other: "{{count}} months"
    },
    aboutXYears: {
      one: "about 1 year",
      other: "about {{count}} years"
    },
    xYears: {
      one: "1 year",
      other: "{{count}} years"
    },
    overXYears: {
      one: "over 1 year",
      other: "over {{count}} years"
    },
    almostXYears: {
      one: "almost 1 year",
      other: "almost {{count}} years"
    }
  };
  var formatDistance = (token, count, options) => {
    let result;
    const tokenValue = formatDistanceLocale[token];
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      result = tokenValue.one;
    } else {
      result = tokenValue.other.replace("{{count}}", count.toString());
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "in " + result;
      } else {
        return result + " ago";
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/_lib/buildFormatLongFn.js
  function buildFormatLongFn(args) {
    return (options = {}) => {
      const width = options.width ? String(options.width) : args.defaultWidth;
      const format = args.formats[width] || args.formats[args.defaultWidth];
      return format;
    };
  }

  // node_modules/date-fns/locale/en-US/_lib/formatLong.js
  var dateFormats = {
    full: "EEEE, MMMM do, y",
    long: "MMMM do, y",
    medium: "MMM d, y",
    short: "MM/dd/yyyy"
  };
  var timeFormats = {
    full: "h:mm:ss a zzzz",
    long: "h:mm:ss a z",
    medium: "h:mm:ss a",
    short: "h:mm a"
  };
  var dateTimeFormats = {
    full: "{{date}} 'at' {{time}}",
    long: "{{date}} 'at' {{time}}",
    medium: "{{date}}, {{time}}",
    short: "{{date}}, {{time}}"
  };
  var formatLong = {
    date: buildFormatLongFn({
      formats: dateFormats,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/en-US/_lib/formatRelative.js
  var formatRelativeLocale = {
    lastWeek: "'last' eeee 'at' p",
    yesterday: "'yesterday at' p",
    today: "'today at' p",
    tomorrow: "'tomorrow at' p",
    nextWeek: "eeee 'at' p",
    other: "P"
  };
  var formatRelative = (token, _date, _baseDate, _options) => formatRelativeLocale[token];

  // node_modules/date-fns/locale/_lib/buildLocalizeFn.js
  function buildLocalizeFn(args) {
    return (value, options) => {
      const context = options?.context ? String(options.context) : "standalone";
      let valuesArray;
      if (context === "formatting" && args.formattingValues) {
        const defaultWidth = args.defaultFormattingWidth || args.defaultWidth;
        const width = options?.width ? String(options.width) : defaultWidth;
        valuesArray = args.formattingValues[width] || args.formattingValues[defaultWidth];
      } else {
        const defaultWidth = args.defaultWidth;
        const width = options?.width ? String(options.width) : args.defaultWidth;
        valuesArray = args.values[width] || args.values[defaultWidth];
      }
      const index = args.argumentCallback ? args.argumentCallback(value) : value;
      return valuesArray[index];
    };
  }

  // node_modules/date-fns/locale/en-US/_lib/localize.js
  var eraValues = {
    narrow: ["B", "A"],
    abbreviated: ["BC", "AD"],
    wide: ["Before Christ", "Anno Domini"]
  };
  var quarterValues = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["Q1", "Q2", "Q3", "Q4"],
    wide: ["1st quarter", "2nd quarter", "3rd quarter", "4th quarter"]
  };
  var monthValues = {
    narrow: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
    abbreviated: [
      "Jan",
      "Feb",
      "Mar",
      "Apr",
      "May",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Oct",
      "Nov",
      "Dec"
    ],
    wide: [
      "January",
      "February",
      "March",
      "April",
      "May",
      "June",
      "July",
      "August",
      "September",
      "October",
      "November",
      "December"
    ]
  };
  var dayValues = {
    narrow: ["S", "M", "T", "W", "T", "F", "S"],
    short: ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"],
    abbreviated: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"],
    wide: [
      "Sunday",
      "Monday",
      "Tuesday",
      "Wednesday",
      "Thursday",
      "Friday",
      "Saturday"
    ]
  };
  var dayPeriodValues = {
    narrow: {
      am: "a",
      pm: "p",
      midnight: "mi",
      noon: "n",
      morning: "morning",
      afternoon: "afternoon",
      evening: "evening",
      night: "night"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "midnight",
      noon: "noon",
      morning: "morning",
      afternoon: "afternoon",
      evening: "evening",
      night: "night"
    },
    wide: {
      am: "a.m.",
      pm: "p.m.",
      midnight: "midnight",
      noon: "noon",
      morning: "morning",
      afternoon: "afternoon",
      evening: "evening",
      night: "night"
    }
  };
  var formattingDayPeriodValues = {
    narrow: {
      am: "a",
      pm: "p",
      midnight: "mi",
      noon: "n",
      morning: "in the morning",
      afternoon: "in the afternoon",
      evening: "in the evening",
      night: "at night"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "midnight",
      noon: "noon",
      morning: "in the morning",
      afternoon: "in the afternoon",
      evening: "in the evening",
      night: "at night"
    },
    wide: {
      am: "a.m.",
      pm: "p.m.",
      midnight: "midnight",
      noon: "noon",
      morning: "in the morning",
      afternoon: "in the afternoon",
      evening: "in the evening",
      night: "at night"
    }
  };
  var ordinalNumber = (dirtyNumber, _options) => {
    const number = Number(dirtyNumber);
    const rem100 = number % 100;
    if (rem100 > 20 || rem100 < 10) {
      switch (rem100 % 10) {
        case 1:
          return number + "st";
        case 2:
          return number + "nd";
        case 3:
          return number + "rd";
      }
    }
    return number + "th";
  };
  var localize = {
    ordinalNumber,
    era: buildLocalizeFn({
      values: eraValues,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/_lib/buildMatchFn.js
  function buildMatchFn(args) {
    return (string, options = {}) => {
      const width = options.width;
      const matchPattern = width && args.matchPatterns[width] || args.matchPatterns[args.defaultMatchWidth];
      const matchResult = string.match(matchPattern);
      if (!matchResult) {
        return null;
      }
      const matchedString = matchResult[0];
      const parsePatterns = width && args.parsePatterns[width] || args.parsePatterns[args.defaultParseWidth];
      const key = Array.isArray(parsePatterns) ? findIndex(parsePatterns, (pattern) => pattern.test(matchedString)) : (
        // [TODO] -- I challenge you to fix the type
        findKey(parsePatterns, (pattern) => pattern.test(matchedString))
      );
      let value;
      value = args.valueCallback ? args.valueCallback(key) : key;
      value = options.valueCallback ? (
        // [TODO] -- I challenge you to fix the type
        options.valueCallback(value)
      ) : value;
      const rest = string.slice(matchedString.length);
      return { value, rest };
    };
  }
  function findKey(object, predicate) {
    for (const key in object) {
      if (Object.prototype.hasOwnProperty.call(object, key) && predicate(object[key])) {
        return key;
      }
    }
    return void 0;
  }
  function findIndex(array, predicate) {
    for (let key = 0; key < array.length; key++) {
      if (predicate(array[key])) {
        return key;
      }
    }
    return void 0;
  }

  // node_modules/date-fns/locale/_lib/buildMatchPatternFn.js
  function buildMatchPatternFn(args) {
    return (string, options = {}) => {
      const matchResult = string.match(args.matchPattern);
      if (!matchResult) return null;
      const matchedString = matchResult[0];
      const parseResult = string.match(args.parsePattern);
      if (!parseResult) return null;
      let value = args.valueCallback ? args.valueCallback(parseResult[0]) : parseResult[0];
      value = options.valueCallback ? options.valueCallback(value) : value;
      const rest = string.slice(matchedString.length);
      return { value, rest };
    };
  }

  // node_modules/date-fns/locale/en-US/_lib/match.js
  var matchOrdinalNumberPattern = /^(\d+)(th|st|nd|rd)?/i;
  var parseOrdinalNumberPattern = /\d+/i;
  var matchEraPatterns = {
    narrow: /^(b|a)/i,
    abbreviated: /^(b\.?\s?c\.?|b\.?\s?c\.?\s?e\.?|a\.?\s?d\.?|c\.?\s?e\.?)/i,
    wide: /^(before christ|before common era|anno domini|common era)/i
  };
  var parseEraPatterns = {
    any: [/^b/i, /^(a|c)/i]
  };
  var matchQuarterPatterns = {
    narrow: /^[1234]/i,
    abbreviated: /^q[1234]/i,
    wide: /^[1234](th|st|nd|rd)? quarter/i
  };
  var parseQuarterPatterns = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns = {
    narrow: /^[jfmasond]/i,
    abbreviated: /^(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)/i,
    wide: /^(january|february|march|april|may|june|july|august|september|october|november|december)/i
  };
  var parseMonthPatterns = {
    narrow: [
      /^j/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^j/i,
      /^j/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^ja/i,
      /^f/i,
      /^mar/i,
      /^ap/i,
      /^may/i,
      /^jun/i,
      /^jul/i,
      /^au/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ]
  };
  var matchDayPatterns = {
    narrow: /^[smtwf]/i,
    short: /^(su|mo|tu|we|th|fr|sa)/i,
    abbreviated: /^(sun|mon|tue|wed|thu|fri|sat)/i,
    wide: /^(sunday|monday|tuesday|wednesday|thursday|friday|saturday)/i
  };
  var parseDayPatterns = {
    narrow: [/^s/i, /^m/i, /^t/i, /^w/i, /^t/i, /^f/i, /^s/i],
    any: [/^su/i, /^m/i, /^tu/i, /^w/i, /^th/i, /^f/i, /^sa/i]
  };
  var matchDayPeriodPatterns = {
    narrow: /^(a|p|mi|n|(in the|at) (morning|afternoon|evening|night))/i,
    any: /^([ap]\.?\s?m\.?|midnight|noon|(in the|at) (morning|afternoon|evening|night))/i
  };
  var parseDayPeriodPatterns = {
    any: {
      am: /^a/i,
      pm: /^p/i,
      midnight: /^mi/i,
      noon: /^no/i,
      morning: /morning/i,
      afternoon: /afternoon/i,
      evening: /evening/i,
      night: /night/i
    }
  };
  var match = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern,
      parsePattern: parseOrdinalNumberPattern,
      valueCallback: (value) => parseInt(value, 10)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/en-US.js
  var enUS = {
    code: "en-US",
    formatDistance,
    formatLong,
    formatRelative,
    localize,
    match,
    options: {
      weekStartsOn: 0,
      firstWeekContainsDate: 1
    }
  };

  // node_modules/date-fns/getISOWeek.js
  function getISOWeek(date, options) {
    const _date = toDate(date, options?.in);
    const diff = +startOfISOWeek(_date) - +startOfISOWeekYear(_date);
    return Math.round(diff / millisecondsInWeek) + 1;
  }

  // node_modules/date-fns/getWeekYear.js
  function getWeekYear(date, options) {
    const _date = toDate(date, options?.in);
    const year = _date.getFullYear();
    const defaultOptions2 = getDefaultOptions();
    const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
    const firstWeekOfNextYear = constructFrom(options?.in || date, 0);
    firstWeekOfNextYear.setFullYear(year + 1, 0, firstWeekContainsDate);
    firstWeekOfNextYear.setHours(0, 0, 0, 0);
    const startOfNextYear = startOfWeek(firstWeekOfNextYear, options);
    const firstWeekOfThisYear = constructFrom(options?.in || date, 0);
    firstWeekOfThisYear.setFullYear(year, 0, firstWeekContainsDate);
    firstWeekOfThisYear.setHours(0, 0, 0, 0);
    const startOfThisYear = startOfWeek(firstWeekOfThisYear, options);
    if (+_date >= +startOfNextYear) {
      return year + 1;
    } else if (+_date >= +startOfThisYear) {
      return year;
    } else {
      return year - 1;
    }
  }

  // node_modules/date-fns/startOfWeekYear.js
  function startOfWeekYear(date, options) {
    const defaultOptions2 = getDefaultOptions();
    const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
    const year = getWeekYear(date, options);
    const firstWeek = constructFrom(options?.in || date, 0);
    firstWeek.setFullYear(year, 0, firstWeekContainsDate);
    firstWeek.setHours(0, 0, 0, 0);
    const _date = startOfWeek(firstWeek, options);
    return _date;
  }

  // node_modules/date-fns/getWeek.js
  function getWeek(date, options) {
    const _date = toDate(date, options?.in);
    const diff = +startOfWeek(_date, options) - +startOfWeekYear(_date, options);
    return Math.round(diff / millisecondsInWeek) + 1;
  }

  // node_modules/date-fns/_lib/format/longFormatters.js
  var dateLongFormatter = (pattern, formatLong10) => {
    switch (pattern) {
      case "P":
        return formatLong10.date({ width: "short" });
      case "PP":
        return formatLong10.date({ width: "medium" });
      case "PPP":
        return formatLong10.date({ width: "long" });
      case "PPPP":
      default:
        return formatLong10.date({ width: "full" });
    }
  };
  var timeLongFormatter = (pattern, formatLong10) => {
    switch (pattern) {
      case "p":
        return formatLong10.time({ width: "short" });
      case "pp":
        return formatLong10.time({ width: "medium" });
      case "ppp":
        return formatLong10.time({ width: "long" });
      case "pppp":
      default:
        return formatLong10.time({ width: "full" });
    }
  };
  var dateTimeLongFormatter = (pattern, formatLong10) => {
    const matchResult = pattern.match(/(P+)(p+)?/) || [];
    const datePattern = matchResult[1];
    const timePattern = matchResult[2];
    if (!timePattern) {
      return dateLongFormatter(pattern, formatLong10);
    }
    let dateTimeFormat;
    switch (datePattern) {
      case "P":
        dateTimeFormat = formatLong10.dateTime({ width: "short" });
        break;
      case "PP":
        dateTimeFormat = formatLong10.dateTime({ width: "medium" });
        break;
      case "PPP":
        dateTimeFormat = formatLong10.dateTime({ width: "long" });
        break;
      case "PPPP":
      default:
        dateTimeFormat = formatLong10.dateTime({ width: "full" });
        break;
    }
    return dateTimeFormat.replace("{{date}}", dateLongFormatter(datePattern, formatLong10)).replace("{{time}}", timeLongFormatter(timePattern, formatLong10));
  };
  var longFormatters = {
    p: timeLongFormatter,
    P: dateTimeLongFormatter
  };

  // node_modules/date-fns/_lib/protectedTokens.js
  var dayOfYearTokenRE = /^D+$/;
  var weekYearTokenRE = /^Y+$/;
  var throwTokens = ["D", "DD", "YY", "YYYY"];
  function isProtectedDayOfYearToken(token) {
    return dayOfYearTokenRE.test(token);
  }
  function isProtectedWeekYearToken(token) {
    return weekYearTokenRE.test(token);
  }
  function warnOrThrowProtectedError(token, format, input) {
    const _message = message(token, format, input);
    console.warn(_message);
    if (throwTokens.includes(token)) throw new RangeError(_message);
  }
  function message(token, format, input) {
    const subject = token[0] === "Y" ? "years" : "days of the month";
    return `Use \`${token.toLowerCase()}\` instead of \`${token}\` (in \`${format}\`) for formatting ${subject} to the input \`${input}\`; see: https://github.com/date-fns/date-fns/blob/master/docs/unicodeTokens.md`;
  }

  // node_modules/date-fns/getDefaultOptions.js
  function getDefaultOptions2() {
    return Object.assign({}, getDefaultOptions());
  }

  // node_modules/date-fns/getISODay.js
  function getISODay(date, options) {
    const day = toDate(date, options?.in).getDay();
    return day === 0 ? 7 : day;
  }

  // node_modules/date-fns/transpose.js
  function transpose(date, constructor) {
    const date_ = isConstructor(constructor) ? new constructor(0) : constructFrom(constructor, 0);
    date_.setFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    date_.setHours(
      date.getHours(),
      date.getMinutes(),
      date.getSeconds(),
      date.getMilliseconds()
    );
    return date_;
  }
  function isConstructor(constructor) {
    return typeof constructor === "function" && constructor.prototype?.constructor === constructor;
  }

  // node_modules/date-fns/parse/_lib/Setter.js
  var TIMEZONE_UNIT_PRIORITY = 10;
  var Setter = class {
    subPriority = 0;
    validate(_utcDate, _options) {
      return true;
    }
  };
  var ValueSetter = class extends Setter {
    constructor(value, validateValue, setValue, priority, subPriority) {
      super();
      this.value = value;
      this.validateValue = validateValue;
      this.setValue = setValue;
      this.priority = priority;
      if (subPriority) {
        this.subPriority = subPriority;
      }
    }
    validate(date, options) {
      return this.validateValue(date, this.value, options);
    }
    set(date, flags, options) {
      return this.setValue(date, flags, this.value, options);
    }
  };
  var DateTimezoneSetter = class extends Setter {
    priority = TIMEZONE_UNIT_PRIORITY;
    subPriority = -1;
    constructor(context, reference) {
      super();
      this.context = context || ((date) => constructFrom(reference, date));
    }
    set(date, flags) {
      if (flags.timestampIsSet) return date;
      return constructFrom(date, transpose(date, this.context));
    }
  };

  // node_modules/date-fns/parse/_lib/Parser.js
  var Parser = class {
    run(dateString, token, match9, options) {
      const result = this.parse(dateString, token, match9, options);
      if (!result) {
        return null;
      }
      return {
        setter: new ValueSetter(
          result.value,
          this.validate,
          this.set,
          this.priority,
          this.subPriority
        ),
        rest: result.rest
      };
    }
    validate(_utcDate, _value, _options) {
      return true;
    }
  };

  // node_modules/date-fns/parse/_lib/parsers/EraParser.js
  var EraParser = class extends Parser {
    priority = 140;
    parse(dateString, token, match9) {
      switch (token) {
        // AD, BC
        case "G":
        case "GG":
        case "GGG":
          return match9.era(dateString, { width: "abbreviated" }) || match9.era(dateString, { width: "narrow" });
        // A, B
        case "GGGGG":
          return match9.era(dateString, { width: "narrow" });
        // Anno Domini, Before Christ
        case "GGGG":
        default:
          return match9.era(dateString, { width: "wide" }) || match9.era(dateString, { width: "abbreviated" }) || match9.era(dateString, { width: "narrow" });
      }
    }
    set(date, flags, value) {
      flags.era = value;
      date.setFullYear(value, 0, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["R", "u", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/constants.js
  var numericPatterns = {
    month: /^(1[0-2]|0?\d)/,
    // 0 to 12
    date: /^(3[0-1]|[0-2]?\d)/,
    // 0 to 31
    dayOfYear: /^(36[0-6]|3[0-5]\d|[0-2]?\d?\d)/,
    // 0 to 366
    week: /^(5[0-3]|[0-4]?\d)/,
    // 0 to 53
    hour23h: /^(2[0-3]|[0-1]?\d)/,
    // 0 to 23
    hour24h: /^(2[0-4]|[0-1]?\d)/,
    // 0 to 24
    hour11h: /^(1[0-1]|0?\d)/,
    // 0 to 11
    hour12h: /^(1[0-2]|0?\d)/,
    // 0 to 12
    minute: /^[0-5]?\d/,
    // 0 to 59
    second: /^[0-5]?\d/,
    // 0 to 59
    singleDigit: /^\d/,
    // 0 to 9
    twoDigits: /^\d{1,2}/,
    // 0 to 99
    threeDigits: /^\d{1,3}/,
    // 0 to 999
    fourDigits: /^\d{1,4}/,
    // 0 to 9999
    anyDigitsSigned: /^-?\d+/,
    singleDigitSigned: /^-?\d/,
    // 0 to 9, -0 to -9
    twoDigitsSigned: /^-?\d{1,2}/,
    // 0 to 99, -0 to -99
    threeDigitsSigned: /^-?\d{1,3}/,
    // 0 to 999, -0 to -999
    fourDigitsSigned: /^-?\d{1,4}/
    // 0 to 9999, -0 to -9999
  };
  var timezonePatterns = {
    basicOptionalMinutes: /^([+-])(\d{2})(\d{2})?|Z/,
    basic: /^([+-])(\d{2})(\d{2})|Z/,
    basicOptionalSeconds: /^([+-])(\d{2})(\d{2})((\d{2}))?|Z/,
    extended: /^([+-])(\d{2}):(\d{2})|Z/,
    extendedOptionalSeconds: /^([+-])(\d{2}):(\d{2})(:(\d{2}))?|Z/
  };

  // node_modules/date-fns/parse/_lib/utils.js
  function mapValue(parseFnResult, mapFn) {
    if (!parseFnResult) {
      return parseFnResult;
    }
    return {
      value: mapFn(parseFnResult.value),
      rest: parseFnResult.rest
    };
  }
  function parseNumericPattern(pattern, dateString) {
    const matchResult = dateString.match(pattern);
    if (!matchResult) {
      return null;
    }
    return {
      value: parseInt(matchResult[0], 10),
      rest: dateString.slice(matchResult[0].length)
    };
  }
  function parseTimezonePattern(pattern, dateString) {
    const matchResult = dateString.match(pattern);
    if (!matchResult) {
      return null;
    }
    if (matchResult[0] === "Z") {
      return {
        value: 0,
        rest: dateString.slice(1)
      };
    }
    const sign = matchResult[1] === "+" ? 1 : -1;
    const hours = matchResult[2] ? parseInt(matchResult[2], 10) : 0;
    const minutes = matchResult[3] ? parseInt(matchResult[3], 10) : 0;
    const seconds = matchResult[5] ? parseInt(matchResult[5], 10) : 0;
    return {
      value: sign * (hours * millisecondsInHour + minutes * millisecondsInMinute + seconds * millisecondsInSecond),
      rest: dateString.slice(matchResult[0].length)
    };
  }
  function parseAnyDigitsSigned(dateString) {
    return parseNumericPattern(numericPatterns.anyDigitsSigned, dateString);
  }
  function parseNDigits(n, dateString) {
    switch (n) {
      case 1:
        return parseNumericPattern(numericPatterns.singleDigit, dateString);
      case 2:
        return parseNumericPattern(numericPatterns.twoDigits, dateString);
      case 3:
        return parseNumericPattern(numericPatterns.threeDigits, dateString);
      case 4:
        return parseNumericPattern(numericPatterns.fourDigits, dateString);
      default:
        return parseNumericPattern(new RegExp("^\\d{1," + n + "}"), dateString);
    }
  }
  function parseNDigitsSigned(n, dateString) {
    switch (n) {
      case 1:
        return parseNumericPattern(numericPatterns.singleDigitSigned, dateString);
      case 2:
        return parseNumericPattern(numericPatterns.twoDigitsSigned, dateString);
      case 3:
        return parseNumericPattern(numericPatterns.threeDigitsSigned, dateString);
      case 4:
        return parseNumericPattern(numericPatterns.fourDigitsSigned, dateString);
      default:
        return parseNumericPattern(new RegExp("^-?\\d{1," + n + "}"), dateString);
    }
  }
  function dayPeriodEnumToHours(dayPeriod) {
    switch (dayPeriod) {
      case "morning":
        return 4;
      case "evening":
        return 17;
      case "pm":
      case "noon":
      case "afternoon":
        return 12;
      case "am":
      case "midnight":
      case "night":
      default:
        return 0;
    }
  }
  function normalizeTwoDigitYear(twoDigitYear, currentYear) {
    const isCommonEra = currentYear > 0;
    const absCurrentYear = isCommonEra ? currentYear : 1 - currentYear;
    let result;
    if (absCurrentYear <= 50) {
      result = twoDigitYear || 100;
    } else {
      const rangeEnd = absCurrentYear + 50;
      const rangeEndCentury = Math.trunc(rangeEnd / 100) * 100;
      const isPreviousCentury = twoDigitYear >= rangeEnd % 100;
      result = twoDigitYear + rangeEndCentury - (isPreviousCentury ? 100 : 0);
    }
    return isCommonEra ? result : 1 - result;
  }
  function isLeapYearIndex(year) {
    return year % 400 === 0 || year % 4 === 0 && year % 100 !== 0;
  }

  // node_modules/date-fns/parse/_lib/parsers/YearParser.js
  var YearParser = class extends Parser {
    priority = 130;
    incompatibleTokens = ["Y", "R", "u", "w", "I", "i", "e", "c", "t", "T"];
    parse(dateString, token, match9) {
      const valueCallback = (year) => ({
        year,
        isTwoDigitYear: token === "yy"
      });
      switch (token) {
        case "y":
          return mapValue(parseNDigits(4, dateString), valueCallback);
        case "yo":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "year"
            }),
            valueCallback
          );
        default:
          return mapValue(parseNDigits(token.length, dateString), valueCallback);
      }
    }
    validate(_date, value) {
      return value.isTwoDigitYear || value.year > 0;
    }
    set(date, flags, value) {
      const currentYear = date.getFullYear();
      if (value.isTwoDigitYear) {
        const normalizedTwoDigitYear = normalizeTwoDigitYear(
          value.year,
          currentYear
        );
        date.setFullYear(normalizedTwoDigitYear, 0, 1);
        date.setHours(0, 0, 0, 0);
        return date;
      }
      const year = !("era" in flags) || flags.era === 1 ? value.year : 1 - value.year;
      date.setFullYear(year, 0, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
  };

  // node_modules/date-fns/parse/_lib/parsers/LocalWeekYearParser.js
  var LocalWeekYearParser = class extends Parser {
    priority = 130;
    parse(dateString, token, match9) {
      const valueCallback = (year) => ({
        year,
        isTwoDigitYear: token === "YY"
      });
      switch (token) {
        case "Y":
          return mapValue(parseNDigits(4, dateString), valueCallback);
        case "Yo":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "year"
            }),
            valueCallback
          );
        default:
          return mapValue(parseNDigits(token.length, dateString), valueCallback);
      }
    }
    validate(_date, value) {
      return value.isTwoDigitYear || value.year > 0;
    }
    set(date, flags, value, options) {
      const currentYear = getWeekYear(date, options);
      if (value.isTwoDigitYear) {
        const normalizedTwoDigitYear = normalizeTwoDigitYear(
          value.year,
          currentYear
        );
        date.setFullYear(
          normalizedTwoDigitYear,
          0,
          options.firstWeekContainsDate
        );
        date.setHours(0, 0, 0, 0);
        return startOfWeek(date, options);
      }
      const year = !("era" in flags) || flags.era === 1 ? value.year : 1 - value.year;
      date.setFullYear(year, 0, options.firstWeekContainsDate);
      date.setHours(0, 0, 0, 0);
      return startOfWeek(date, options);
    }
    incompatibleTokens = [
      "y",
      "R",
      "u",
      "Q",
      "q",
      "M",
      "L",
      "I",
      "d",
      "D",
      "i",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/ISOWeekYearParser.js
  var ISOWeekYearParser = class extends Parser {
    priority = 130;
    parse(dateString, token) {
      if (token === "R") {
        return parseNDigitsSigned(4, dateString);
      }
      return parseNDigitsSigned(token.length, dateString);
    }
    set(date, _flags, value) {
      const firstWeekOfYear = constructFrom(date, 0);
      firstWeekOfYear.setFullYear(value, 0, 4);
      firstWeekOfYear.setHours(0, 0, 0, 0);
      return startOfISOWeek(firstWeekOfYear);
    }
    incompatibleTokens = [
      "G",
      "y",
      "Y",
      "u",
      "Q",
      "q",
      "M",
      "L",
      "w",
      "d",
      "D",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/ExtendedYearParser.js
  var ExtendedYearParser = class extends Parser {
    priority = 130;
    parse(dateString, token) {
      if (token === "u") {
        return parseNDigitsSigned(4, dateString);
      }
      return parseNDigitsSigned(token.length, dateString);
    }
    set(date, _flags, value) {
      date.setFullYear(value, 0, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["G", "y", "Y", "R", "w", "I", "i", "e", "c", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/QuarterParser.js
  var QuarterParser = class extends Parser {
    priority = 120;
    parse(dateString, token, match9) {
      switch (token) {
        // 1, 2, 3, 4
        case "Q":
        case "QQ":
          return parseNDigits(token.length, dateString);
        // 1st, 2nd, 3rd, 4th
        case "Qo":
          return match9.ordinalNumber(dateString, { unit: "quarter" });
        // Q1, Q2, Q3, Q4
        case "QQQ":
          return match9.quarter(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.quarter(dateString, {
            width: "narrow",
            context: "formatting"
          });
        // 1, 2, 3, 4 (narrow quarter; could be not numerical)
        case "QQQQQ":
          return match9.quarter(dateString, {
            width: "narrow",
            context: "formatting"
          });
        // 1st quarter, 2nd quarter, ...
        case "QQQQ":
        default:
          return match9.quarter(dateString, {
            width: "wide",
            context: "formatting"
          }) || match9.quarter(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.quarter(dateString, {
            width: "narrow",
            context: "formatting"
          });
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 4;
    }
    set(date, _flags, value) {
      date.setMonth((value - 1) * 3, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "Y",
      "R",
      "q",
      "M",
      "L",
      "w",
      "I",
      "d",
      "D",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/StandAloneQuarterParser.js
  var StandAloneQuarterParser = class extends Parser {
    priority = 120;
    parse(dateString, token, match9) {
      switch (token) {
        // 1, 2, 3, 4
        case "q":
        case "qq":
          return parseNDigits(token.length, dateString);
        // 1st, 2nd, 3rd, 4th
        case "qo":
          return match9.ordinalNumber(dateString, { unit: "quarter" });
        // Q1, Q2, Q3, Q4
        case "qqq":
          return match9.quarter(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.quarter(dateString, {
            width: "narrow",
            context: "standalone"
          });
        // 1, 2, 3, 4 (narrow quarter; could be not numerical)
        case "qqqqq":
          return match9.quarter(dateString, {
            width: "narrow",
            context: "standalone"
          });
        // 1st quarter, 2nd quarter, ...
        case "qqqq":
        default:
          return match9.quarter(dateString, {
            width: "wide",
            context: "standalone"
          }) || match9.quarter(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.quarter(dateString, {
            width: "narrow",
            context: "standalone"
          });
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 4;
    }
    set(date, _flags, value) {
      date.setMonth((value - 1) * 3, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "Y",
      "R",
      "Q",
      "M",
      "L",
      "w",
      "I",
      "d",
      "D",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/MonthParser.js
  var MonthParser = class extends Parser {
    incompatibleTokens = [
      "Y",
      "R",
      "q",
      "Q",
      "L",
      "w",
      "I",
      "D",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
    priority = 110;
    parse(dateString, token, match9) {
      const valueCallback = (value) => value - 1;
      switch (token) {
        // 1, 2, ..., 12
        case "M":
          return mapValue(
            parseNumericPattern(numericPatterns.month, dateString),
            valueCallback
          );
        // 01, 02, ..., 12
        case "MM":
          return mapValue(parseNDigits(2, dateString), valueCallback);
        // 1st, 2nd, ..., 12th
        case "Mo":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "month"
            }),
            valueCallback
          );
        // Jan, Feb, ..., Dec
        case "MMM":
          return match9.month(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.month(dateString, { width: "narrow", context: "formatting" });
        // J, F, ..., D
        case "MMMMM":
          return match9.month(dateString, {
            width: "narrow",
            context: "formatting"
          });
        // January, February, ..., December
        case "MMMM":
        default:
          return match9.month(dateString, { width: "wide", context: "formatting" }) || match9.month(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.month(dateString, { width: "narrow", context: "formatting" });
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 11;
    }
    set(date, _flags, value) {
      date.setMonth(value, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
  };

  // node_modules/date-fns/parse/_lib/parsers/StandAloneMonthParser.js
  var StandAloneMonthParser = class extends Parser {
    priority = 110;
    parse(dateString, token, match9) {
      const valueCallback = (value) => value - 1;
      switch (token) {
        // 1, 2, ..., 12
        case "L":
          return mapValue(
            parseNumericPattern(numericPatterns.month, dateString),
            valueCallback
          );
        // 01, 02, ..., 12
        case "LL":
          return mapValue(parseNDigits(2, dateString), valueCallback);
        // 1st, 2nd, ..., 12th
        case "Lo":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "month"
            }),
            valueCallback
          );
        // Jan, Feb, ..., Dec
        case "LLL":
          return match9.month(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.month(dateString, { width: "narrow", context: "standalone" });
        // J, F, ..., D
        case "LLLLL":
          return match9.month(dateString, {
            width: "narrow",
            context: "standalone"
          });
        // January, February, ..., December
        case "LLLL":
        default:
          return match9.month(dateString, { width: "wide", context: "standalone" }) || match9.month(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.month(dateString, { width: "narrow", context: "standalone" });
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 11;
    }
    set(date, _flags, value) {
      date.setMonth(value, 1);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "Y",
      "R",
      "q",
      "Q",
      "M",
      "w",
      "I",
      "D",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/setWeek.js
  function setWeek(date, week, options) {
    const date_ = toDate(date, options?.in);
    const diff = getWeek(date_, options) - week;
    date_.setDate(date_.getDate() - diff * 7);
    return toDate(date_, options?.in);
  }

  // node_modules/date-fns/parse/_lib/parsers/LocalWeekParser.js
  var LocalWeekParser = class extends Parser {
    priority = 100;
    parse(dateString, token, match9) {
      switch (token) {
        case "w":
          return parseNumericPattern(numericPatterns.week, dateString);
        case "wo":
          return match9.ordinalNumber(dateString, { unit: "week" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 53;
    }
    set(date, _flags, value, options) {
      return startOfWeek(setWeek(date, value, options), options);
    }
    incompatibleTokens = [
      "y",
      "R",
      "u",
      "q",
      "Q",
      "M",
      "L",
      "I",
      "d",
      "D",
      "i",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/setISOWeek.js
  function setISOWeek(date, week, options) {
    const _date = toDate(date, options?.in);
    const diff = getISOWeek(_date, options) - week;
    _date.setDate(_date.getDate() - diff * 7);
    return _date;
  }

  // node_modules/date-fns/parse/_lib/parsers/ISOWeekParser.js
  var ISOWeekParser = class extends Parser {
    priority = 100;
    parse(dateString, token, match9) {
      switch (token) {
        case "I":
          return parseNumericPattern(numericPatterns.week, dateString);
        case "Io":
          return match9.ordinalNumber(dateString, { unit: "week" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 53;
    }
    set(date, _flags, value) {
      return startOfISOWeek(setISOWeek(date, value));
    }
    incompatibleTokens = [
      "y",
      "Y",
      "u",
      "q",
      "Q",
      "M",
      "L",
      "w",
      "d",
      "D",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/DateParser.js
  var DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
  var DAYS_IN_MONTH_LEAP_YEAR = [
    31,
    29,
    31,
    30,
    31,
    30,
    31,
    31,
    30,
    31,
    30,
    31
  ];
  var DateParser = class extends Parser {
    priority = 90;
    subPriority = 1;
    parse(dateString, token, match9) {
      switch (token) {
        case "d":
          return parseNumericPattern(numericPatterns.date, dateString);
        case "do":
          return match9.ordinalNumber(dateString, { unit: "date" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(date, value) {
      const year = date.getFullYear();
      const isLeapYear = isLeapYearIndex(year);
      const month = date.getMonth();
      if (isLeapYear) {
        return value >= 1 && value <= DAYS_IN_MONTH_LEAP_YEAR[month];
      } else {
        return value >= 1 && value <= DAYS_IN_MONTH[month];
      }
    }
    set(date, _flags, value) {
      date.setDate(value);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "Y",
      "R",
      "q",
      "Q",
      "w",
      "I",
      "D",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/DayOfYearParser.js
  var DayOfYearParser = class extends Parser {
    priority = 90;
    subpriority = 1;
    parse(dateString, token, match9) {
      switch (token) {
        case "D":
        case "DD":
          return parseNumericPattern(numericPatterns.dayOfYear, dateString);
        case "Do":
          return match9.ordinalNumber(dateString, { unit: "date" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(date, value) {
      const year = date.getFullYear();
      const isLeapYear = isLeapYearIndex(year);
      if (isLeapYear) {
        return value >= 1 && value <= 366;
      } else {
        return value >= 1 && value <= 365;
      }
    }
    set(date, _flags, value) {
      date.setMonth(0, value);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "Y",
      "R",
      "q",
      "Q",
      "M",
      "L",
      "w",
      "I",
      "d",
      "E",
      "i",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/setDay.js
  function setDay(date, day, options) {
    const defaultOptions2 = getDefaultOptions();
    const weekStartsOn = options?.weekStartsOn ?? options?.locale?.options?.weekStartsOn ?? defaultOptions2.weekStartsOn ?? defaultOptions2.locale?.options?.weekStartsOn ?? 0;
    const date_ = toDate(date, options?.in);
    const currentDay = date_.getDay();
    const remainder = day % 7;
    const dayIndex = (remainder + 7) % 7;
    const delta = 7 - weekStartsOn;
    const diff = day < 0 || day > 6 ? day - (currentDay + delta) % 7 : (dayIndex + delta) % 7 - (currentDay + delta) % 7;
    return addDays(date_, diff, options);
  }

  // node_modules/date-fns/parse/_lib/parsers/DayParser.js
  var DayParser = class extends Parser {
    priority = 90;
    parse(dateString, token, match9) {
      switch (token) {
        // Tue
        case "E":
        case "EE":
        case "EEE":
          return match9.day(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
        // T
        case "EEEEE":
          return match9.day(dateString, {
            width: "narrow",
            context: "formatting"
          });
        // Tu
        case "EEEEEE":
          return match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
        // Tuesday
        case "EEEE":
        default:
          return match9.day(dateString, { width: "wide", context: "formatting" }) || match9.day(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 6;
    }
    set(date, _flags, value, options) {
      date = setDay(date, value, options);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["D", "i", "e", "c", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/LocalDayParser.js
  var LocalDayParser = class extends Parser {
    priority = 90;
    parse(dateString, token, match9, options) {
      const valueCallback = (value) => {
        const wholeWeekDays = Math.floor((value - 1) / 7) * 7;
        return (value + options.weekStartsOn + 6) % 7 + wholeWeekDays;
      };
      switch (token) {
        // 3
        case "e":
        case "ee":
          return mapValue(parseNDigits(token.length, dateString), valueCallback);
        // 3rd
        case "eo":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "day"
            }),
            valueCallback
          );
        // Tue
        case "eee":
          return match9.day(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
        // T
        case "eeeee":
          return match9.day(dateString, {
            width: "narrow",
            context: "formatting"
          });
        // Tu
        case "eeeeee":
          return match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
        // Tuesday
        case "eeee":
        default:
          return match9.day(dateString, { width: "wide", context: "formatting" }) || match9.day(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.day(dateString, { width: "short", context: "formatting" }) || match9.day(dateString, { width: "narrow", context: "formatting" });
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 6;
    }
    set(date, _flags, value, options) {
      date = setDay(date, value, options);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "y",
      "R",
      "u",
      "q",
      "Q",
      "M",
      "L",
      "I",
      "d",
      "D",
      "E",
      "i",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/StandAloneLocalDayParser.js
  var StandAloneLocalDayParser = class extends Parser {
    priority = 90;
    parse(dateString, token, match9, options) {
      const valueCallback = (value) => {
        const wholeWeekDays = Math.floor((value - 1) / 7) * 7;
        return (value + options.weekStartsOn + 6) % 7 + wholeWeekDays;
      };
      switch (token) {
        // 3
        case "c":
        case "cc":
          return mapValue(parseNDigits(token.length, dateString), valueCallback);
        // 3rd
        case "co":
          return mapValue(
            match9.ordinalNumber(dateString, {
              unit: "day"
            }),
            valueCallback
          );
        // Tue
        case "ccc":
          return match9.day(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.day(dateString, { width: "short", context: "standalone" }) || match9.day(dateString, { width: "narrow", context: "standalone" });
        // T
        case "ccccc":
          return match9.day(dateString, {
            width: "narrow",
            context: "standalone"
          });
        // Tu
        case "cccccc":
          return match9.day(dateString, { width: "short", context: "standalone" }) || match9.day(dateString, { width: "narrow", context: "standalone" });
        // Tuesday
        case "cccc":
        default:
          return match9.day(dateString, { width: "wide", context: "standalone" }) || match9.day(dateString, {
            width: "abbreviated",
            context: "standalone"
          }) || match9.day(dateString, { width: "short", context: "standalone" }) || match9.day(dateString, { width: "narrow", context: "standalone" });
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 6;
    }
    set(date, _flags, value, options) {
      date = setDay(date, value, options);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "y",
      "R",
      "u",
      "q",
      "Q",
      "M",
      "L",
      "I",
      "d",
      "D",
      "E",
      "i",
      "e",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/setISODay.js
  function setISODay(date, day, options) {
    const date_ = toDate(date, options?.in);
    const currentDay = getISODay(date_, options);
    const diff = day - currentDay;
    return addDays(date_, diff, options);
  }

  // node_modules/date-fns/parse/_lib/parsers/ISODayParser.js
  var ISODayParser = class extends Parser {
    priority = 90;
    parse(dateString, token, match9) {
      const valueCallback = (value) => {
        if (value === 0) {
          return 7;
        }
        return value;
      };
      switch (token) {
        // 2
        case "i":
        case "ii":
          return parseNDigits(token.length, dateString);
        // 2nd
        case "io":
          return match9.ordinalNumber(dateString, { unit: "day" });
        // Tue
        case "iii":
          return mapValue(
            match9.day(dateString, {
              width: "abbreviated",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "short",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "narrow",
              context: "formatting"
            }),
            valueCallback
          );
        // T
        case "iiiii":
          return mapValue(
            match9.day(dateString, {
              width: "narrow",
              context: "formatting"
            }),
            valueCallback
          );
        // Tu
        case "iiiiii":
          return mapValue(
            match9.day(dateString, {
              width: "short",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "narrow",
              context: "formatting"
            }),
            valueCallback
          );
        // Tuesday
        case "iiii":
        default:
          return mapValue(
            match9.day(dateString, {
              width: "wide",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "abbreviated",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "short",
              context: "formatting"
            }) || match9.day(dateString, {
              width: "narrow",
              context: "formatting"
            }),
            valueCallback
          );
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 7;
    }
    set(date, _flags, value) {
      date = setISODay(date, value);
      date.setHours(0, 0, 0, 0);
      return date;
    }
    incompatibleTokens = [
      "y",
      "Y",
      "u",
      "q",
      "Q",
      "M",
      "L",
      "w",
      "d",
      "D",
      "E",
      "e",
      "c",
      "t",
      "T"
    ];
  };

  // node_modules/date-fns/parse/_lib/parsers/AMPMParser.js
  var AMPMParser = class extends Parser {
    priority = 80;
    parse(dateString, token, match9) {
      switch (token) {
        case "a":
        case "aa":
        case "aaa":
          return match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "aaaaa":
          return match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "aaaa":
        default:
          return match9.dayPeriod(dateString, {
            width: "wide",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
      }
    }
    set(date, _flags, value) {
      date.setHours(dayPeriodEnumToHours(value), 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["b", "B", "H", "k", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/AMPMMidnightParser.js
  var AMPMMidnightParser = class extends Parser {
    priority = 80;
    parse(dateString, token, match9) {
      switch (token) {
        case "b":
        case "bb":
        case "bbb":
          return match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "bbbbb":
          return match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "bbbb":
        default:
          return match9.dayPeriod(dateString, {
            width: "wide",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
      }
    }
    set(date, _flags, value) {
      date.setHours(dayPeriodEnumToHours(value), 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["a", "B", "H", "k", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/DayPeriodParser.js
  var DayPeriodParser = class extends Parser {
    priority = 80;
    parse(dateString, token, match9) {
      switch (token) {
        case "B":
        case "BB":
        case "BBB":
          return match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "BBBBB":
          return match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
        case "BBBB":
        default:
          return match9.dayPeriod(dateString, {
            width: "wide",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "abbreviated",
            context: "formatting"
          }) || match9.dayPeriod(dateString, {
            width: "narrow",
            context: "formatting"
          });
      }
    }
    set(date, _flags, value) {
      date.setHours(dayPeriodEnumToHours(value), 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["a", "b", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/Hour1to12Parser.js
  var Hour1to12Parser = class extends Parser {
    priority = 70;
    parse(dateString, token, match9) {
      switch (token) {
        case "h":
          return parseNumericPattern(numericPatterns.hour12h, dateString);
        case "ho":
          return match9.ordinalNumber(dateString, { unit: "hour" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 12;
    }
    set(date, _flags, value) {
      const isPM = date.getHours() >= 12;
      if (isPM && value < 12) {
        date.setHours(value + 12, 0, 0, 0);
      } else if (!isPM && value === 12) {
        date.setHours(0, 0, 0, 0);
      } else {
        date.setHours(value, 0, 0, 0);
      }
      return date;
    }
    incompatibleTokens = ["H", "K", "k", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/Hour0to23Parser.js
  var Hour0to23Parser = class extends Parser {
    priority = 70;
    parse(dateString, token, match9) {
      switch (token) {
        case "H":
          return parseNumericPattern(numericPatterns.hour23h, dateString);
        case "Ho":
          return match9.ordinalNumber(dateString, { unit: "hour" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 23;
    }
    set(date, _flags, value) {
      date.setHours(value, 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["a", "b", "h", "K", "k", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/Hour0To11Parser.js
  var Hour0To11Parser = class extends Parser {
    priority = 70;
    parse(dateString, token, match9) {
      switch (token) {
        case "K":
          return parseNumericPattern(numericPatterns.hour11h, dateString);
        case "Ko":
          return match9.ordinalNumber(dateString, { unit: "hour" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 11;
    }
    set(date, _flags, value) {
      const isPM = date.getHours() >= 12;
      if (isPM && value < 12) {
        date.setHours(value + 12, 0, 0, 0);
      } else {
        date.setHours(value, 0, 0, 0);
      }
      return date;
    }
    incompatibleTokens = ["h", "H", "k", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/Hour1To24Parser.js
  var Hour1To24Parser = class extends Parser {
    priority = 70;
    parse(dateString, token, match9) {
      switch (token) {
        case "k":
          return parseNumericPattern(numericPatterns.hour24h, dateString);
        case "ko":
          return match9.ordinalNumber(dateString, { unit: "hour" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 1 && value <= 24;
    }
    set(date, _flags, value) {
      const hours = value <= 24 ? value % 24 : value;
      date.setHours(hours, 0, 0, 0);
      return date;
    }
    incompatibleTokens = ["a", "b", "h", "H", "K", "t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/MinuteParser.js
  var MinuteParser = class extends Parser {
    priority = 60;
    parse(dateString, token, match9) {
      switch (token) {
        case "m":
          return parseNumericPattern(numericPatterns.minute, dateString);
        case "mo":
          return match9.ordinalNumber(dateString, { unit: "minute" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 59;
    }
    set(date, _flags, value) {
      date.setMinutes(value, 0, 0);
      return date;
    }
    incompatibleTokens = ["t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/SecondParser.js
  var SecondParser = class extends Parser {
    priority = 50;
    parse(dateString, token, match9) {
      switch (token) {
        case "s":
          return parseNumericPattern(numericPatterns.second, dateString);
        case "so":
          return match9.ordinalNumber(dateString, { unit: "second" });
        default:
          return parseNDigits(token.length, dateString);
      }
    }
    validate(_date, value) {
      return value >= 0 && value <= 59;
    }
    set(date, _flags, value) {
      date.setSeconds(value, 0);
      return date;
    }
    incompatibleTokens = ["t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/FractionOfSecondParser.js
  var FractionOfSecondParser = class extends Parser {
    priority = 30;
    parse(dateString, token) {
      const valueCallback = (value) => Math.trunc(value * Math.pow(10, -token.length + 3));
      return mapValue(parseNDigits(token.length, dateString), valueCallback);
    }
    set(date, _flags, value) {
      date.setMilliseconds(value);
      return date;
    }
    incompatibleTokens = ["t", "T"];
  };

  // node_modules/date-fns/parse/_lib/parsers/ISOTimezoneWithZParser.js
  var ISOTimezoneWithZParser = class extends Parser {
    priority = 10;
    parse(dateString, token) {
      switch (token) {
        case "X":
          return parseTimezonePattern(
            timezonePatterns.basicOptionalMinutes,
            dateString
          );
        case "XX":
          return parseTimezonePattern(timezonePatterns.basic, dateString);
        case "XXXX":
          return parseTimezonePattern(
            timezonePatterns.basicOptionalSeconds,
            dateString
          );
        case "XXXXX":
          return parseTimezonePattern(
            timezonePatterns.extendedOptionalSeconds,
            dateString
          );
        case "XXX":
        default:
          return parseTimezonePattern(timezonePatterns.extended, dateString);
      }
    }
    set(date, flags, value) {
      if (flags.timestampIsSet) return date;
      return constructFrom(
        date,
        date.getTime() - getTimezoneOffsetInMilliseconds(date) - value
      );
    }
    incompatibleTokens = ["t", "T", "x"];
  };

  // node_modules/date-fns/parse/_lib/parsers/ISOTimezoneParser.js
  var ISOTimezoneParser = class extends Parser {
    priority = 10;
    parse(dateString, token) {
      switch (token) {
        case "x":
          return parseTimezonePattern(
            timezonePatterns.basicOptionalMinutes,
            dateString
          );
        case "xx":
          return parseTimezonePattern(timezonePatterns.basic, dateString);
        case "xxxx":
          return parseTimezonePattern(
            timezonePatterns.basicOptionalSeconds,
            dateString
          );
        case "xxxxx":
          return parseTimezonePattern(
            timezonePatterns.extendedOptionalSeconds,
            dateString
          );
        case "xxx":
        default:
          return parseTimezonePattern(timezonePatterns.extended, dateString);
      }
    }
    set(date, flags, value) {
      if (flags.timestampIsSet) return date;
      return constructFrom(
        date,
        date.getTime() - getTimezoneOffsetInMilliseconds(date) - value
      );
    }
    incompatibleTokens = ["t", "T", "X"];
  };

  // node_modules/date-fns/parse/_lib/parsers/TimestampSecondsParser.js
  var TimestampSecondsParser = class extends Parser {
    priority = 40;
    parse(dateString) {
      return parseAnyDigitsSigned(dateString);
    }
    set(date, _flags, value) {
      return [constructFrom(date, value * 1e3), { timestampIsSet: true }];
    }
    incompatibleTokens = "*";
  };

  // node_modules/date-fns/parse/_lib/parsers/TimestampMillisecondsParser.js
  var TimestampMillisecondsParser = class extends Parser {
    priority = 20;
    parse(dateString) {
      return parseAnyDigitsSigned(dateString);
    }
    set(date, _flags, value) {
      return [constructFrom(date, value), { timestampIsSet: true }];
    }
    incompatibleTokens = "*";
  };

  // node_modules/date-fns/parse/_lib/parsers.js
  var parsers = {
    G: new EraParser(),
    y: new YearParser(),
    Y: new LocalWeekYearParser(),
    R: new ISOWeekYearParser(),
    u: new ExtendedYearParser(),
    Q: new QuarterParser(),
    q: new StandAloneQuarterParser(),
    M: new MonthParser(),
    L: new StandAloneMonthParser(),
    w: new LocalWeekParser(),
    I: new ISOWeekParser(),
    d: new DateParser(),
    D: new DayOfYearParser(),
    E: new DayParser(),
    e: new LocalDayParser(),
    c: new StandAloneLocalDayParser(),
    i: new ISODayParser(),
    a: new AMPMParser(),
    b: new AMPMMidnightParser(),
    B: new DayPeriodParser(),
    h: new Hour1to12Parser(),
    H: new Hour0to23Parser(),
    K: new Hour0To11Parser(),
    k: new Hour1To24Parser(),
    m: new MinuteParser(),
    s: new SecondParser(),
    S: new FractionOfSecondParser(),
    X: new ISOTimezoneWithZParser(),
    x: new ISOTimezoneParser(),
    t: new TimestampSecondsParser(),
    T: new TimestampMillisecondsParser()
  };

  // node_modules/date-fns/parse.js
  var formattingTokensRegExp = /[yYQqMLwIdDecihHKkms]o|(\w)\1*|''|'(''|[^'])+('|$)|./g;
  var longFormattingTokensRegExp = /P+p+|P+|p+|''|'(''|[^'])+('|$)|./g;
  var escapedStringRegExp = /^'([^]*?)'?$/;
  var doubleQuoteRegExp = /''/g;
  var notWhitespaceRegExp = /\S/;
  var unescapedLatinCharacterRegExp = /[a-zA-Z]/;
  function parse(dateStr, formatStr, referenceDate, options) {
    const invalidDate = () => constructFrom(options?.in || referenceDate, NaN);
    const defaultOptions2 = getDefaultOptions2();
    const locale = options?.locale ?? defaultOptions2.locale ?? enUS;
    const firstWeekContainsDate = options?.firstWeekContainsDate ?? options?.locale?.options?.firstWeekContainsDate ?? defaultOptions2.firstWeekContainsDate ?? defaultOptions2.locale?.options?.firstWeekContainsDate ?? 1;
    const weekStartsOn = options?.weekStartsOn ?? options?.locale?.options?.weekStartsOn ?? defaultOptions2.weekStartsOn ?? defaultOptions2.locale?.options?.weekStartsOn ?? 0;
    if (!formatStr)
      return dateStr ? invalidDate() : toDate(referenceDate, options?.in);
    const subFnOptions = {
      firstWeekContainsDate,
      weekStartsOn,
      locale
    };
    const setters = [new DateTimezoneSetter(options?.in, referenceDate)];
    const tokens = formatStr.match(longFormattingTokensRegExp).map((substring) => {
      const firstCharacter = substring[0];
      if (firstCharacter in longFormatters) {
        const longFormatter = longFormatters[firstCharacter];
        return longFormatter(substring, locale.formatLong);
      }
      return substring;
    }).join("").match(formattingTokensRegExp);
    const usedTokens = [];
    for (let token of tokens) {
      if (!options?.useAdditionalWeekYearTokens && isProtectedWeekYearToken(token)) {
        warnOrThrowProtectedError(token, formatStr, dateStr);
      }
      if (!options?.useAdditionalDayOfYearTokens && isProtectedDayOfYearToken(token)) {
        warnOrThrowProtectedError(token, formatStr, dateStr);
      }
      const firstCharacter = token[0];
      const parser = parsers[firstCharacter];
      if (parser) {
        const { incompatibleTokens } = parser;
        if (Array.isArray(incompatibleTokens)) {
          const incompatibleToken = usedTokens.find(
            (usedToken) => incompatibleTokens.includes(usedToken.token) || usedToken.token === firstCharacter
          );
          if (incompatibleToken) {
            throw new RangeError(
              `The format string mustn't contain \`${incompatibleToken.fullToken}\` and \`${token}\` at the same time`
            );
          }
        } else if (parser.incompatibleTokens === "*" && usedTokens.length > 0) {
          throw new RangeError(
            `The format string mustn't contain \`${token}\` and any other token at the same time`
          );
        }
        usedTokens.push({ token: firstCharacter, fullToken: token });
        const parseResult = parser.run(
          dateStr,
          token,
          locale.match,
          subFnOptions
        );
        if (!parseResult) {
          return invalidDate();
        }
        setters.push(parseResult.setter);
        dateStr = parseResult.rest;
      } else {
        if (firstCharacter.match(unescapedLatinCharacterRegExp)) {
          throw new RangeError(
            "Format string contains an unescaped latin alphabet character `" + firstCharacter + "`"
          );
        }
        if (token === "''") {
          token = "'";
        } else if (firstCharacter === "'") {
          token = cleanEscapedString(token);
        }
        if (dateStr.indexOf(token) === 0) {
          dateStr = dateStr.slice(token.length);
        } else {
          return invalidDate();
        }
      }
    }
    if (dateStr.length > 0 && notWhitespaceRegExp.test(dateStr)) {
      return invalidDate();
    }
    const uniquePrioritySetters = setters.map((setter) => setter.priority).sort((a, b) => b - a).filter((priority, index, array) => array.indexOf(priority) === index).map(
      (priority) => setters.filter((setter) => setter.priority === priority).sort((a, b) => b.subPriority - a.subPriority)
    ).map((setterArray) => setterArray[0]);
    let date = toDate(referenceDate, options?.in);
    if (isNaN(+date)) return invalidDate();
    const flags = {};
    for (const setter of uniquePrioritySetters) {
      if (!setter.validate(date, subFnOptions)) {
        return invalidDate();
      }
      const result = setter.set(date, flags, subFnOptions);
      if (Array.isArray(result)) {
        date = result[0];
        Object.assign(flags, result[1]);
      } else {
        date = result;
      }
    }
    return date;
  }
  function cleanEscapedString(input) {
    return input.match(escapedStringRegExp)[1].replace(doubleQuoteRegExp, "'");
  }

  // node_modules/date-fns/isSameWeek.js
  function isSameWeek(laterDate, earlierDate, options) {
    const [laterDate_, earlierDate_] = normalizeDates(
      options?.in,
      laterDate,
      earlierDate
    );
    return +startOfWeek(laterDate_, options) === +startOfWeek(earlierDate_, options);
  }

  // node_modules/date-fns/locale/de/_lib/formatDistance.js
  var formatDistanceLocale2 = {
    lessThanXSeconds: {
      standalone: {
        one: "weniger als 1 Sekunde",
        other: "weniger als {{count}} Sekunden"
      },
      withPreposition: {
        one: "weniger als 1 Sekunde",
        other: "weniger als {{count}} Sekunden"
      }
    },
    xSeconds: {
      standalone: {
        one: "1 Sekunde",
        other: "{{count}} Sekunden"
      },
      withPreposition: {
        one: "1 Sekunde",
        other: "{{count}} Sekunden"
      }
    },
    halfAMinute: {
      standalone: "eine halbe Minute",
      withPreposition: "einer halben Minute"
    },
    lessThanXMinutes: {
      standalone: {
        one: "weniger als 1 Minute",
        other: "weniger als {{count}} Minuten"
      },
      withPreposition: {
        one: "weniger als 1 Minute",
        other: "weniger als {{count}} Minuten"
      }
    },
    xMinutes: {
      standalone: {
        one: "1 Minute",
        other: "{{count}} Minuten"
      },
      withPreposition: {
        one: "1 Minute",
        other: "{{count}} Minuten"
      }
    },
    aboutXHours: {
      standalone: {
        one: "etwa 1 Stunde",
        other: "etwa {{count}} Stunden"
      },
      withPreposition: {
        one: "etwa 1 Stunde",
        other: "etwa {{count}} Stunden"
      }
    },
    xHours: {
      standalone: {
        one: "1 Stunde",
        other: "{{count}} Stunden"
      },
      withPreposition: {
        one: "1 Stunde",
        other: "{{count}} Stunden"
      }
    },
    xDays: {
      standalone: {
        one: "1 Tag",
        other: "{{count}} Tage"
      },
      withPreposition: {
        one: "1 Tag",
        other: "{{count}} Tagen"
      }
    },
    aboutXWeeks: {
      standalone: {
        one: "etwa 1 Woche",
        other: "etwa {{count}} Wochen"
      },
      withPreposition: {
        one: "etwa 1 Woche",
        other: "etwa {{count}} Wochen"
      }
    },
    xWeeks: {
      standalone: {
        one: "1 Woche",
        other: "{{count}} Wochen"
      },
      withPreposition: {
        one: "1 Woche",
        other: "{{count}} Wochen"
      }
    },
    aboutXMonths: {
      standalone: {
        one: "etwa 1 Monat",
        other: "etwa {{count}} Monate"
      },
      withPreposition: {
        one: "etwa 1 Monat",
        other: "etwa {{count}} Monaten"
      }
    },
    xMonths: {
      standalone: {
        one: "1 Monat",
        other: "{{count}} Monate"
      },
      withPreposition: {
        one: "1 Monat",
        other: "{{count}} Monaten"
      }
    },
    aboutXYears: {
      standalone: {
        one: "etwa 1 Jahr",
        other: "etwa {{count}} Jahre"
      },
      withPreposition: {
        one: "etwa 1 Jahr",
        other: "etwa {{count}} Jahren"
      }
    },
    xYears: {
      standalone: {
        one: "1 Jahr",
        other: "{{count}} Jahre"
      },
      withPreposition: {
        one: "1 Jahr",
        other: "{{count}} Jahren"
      }
    },
    overXYears: {
      standalone: {
        one: "mehr als 1 Jahr",
        other: "mehr als {{count}} Jahre"
      },
      withPreposition: {
        one: "mehr als 1 Jahr",
        other: "mehr als {{count}} Jahren"
      }
    },
    almostXYears: {
      standalone: {
        one: "fast 1 Jahr",
        other: "fast {{count}} Jahre"
      },
      withPreposition: {
        one: "fast 1 Jahr",
        other: "fast {{count}} Jahren"
      }
    }
  };
  var formatDistance2 = (token, count, options) => {
    let result;
    const tokenValue = options?.addSuffix ? formatDistanceLocale2[token].withPreposition : formatDistanceLocale2[token].standalone;
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      result = tokenValue.one;
    } else {
      result = tokenValue.other.replace("{{count}}", String(count));
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "in " + result;
      } else {
        return "vor " + result;
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/de/_lib/formatLong.js
  var dateFormats2 = {
    full: "EEEE, do MMMM y",
    // Montag, 7. Januar 2018
    long: "do MMMM y",
    // 7. Januar 2018
    medium: "do MMM y",
    // 7. Jan. 2018
    short: "dd.MM.y"
    // 07.01.2018
  };
  var timeFormats2 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats2 = {
    full: "{{date}} 'um' {{time}}",
    long: "{{date}} 'um' {{time}}",
    medium: "{{date}} {{time}}",
    short: "{{date}} {{time}}"
  };
  var formatLong2 = {
    date: buildFormatLongFn({
      formats: dateFormats2,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats2,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats2,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/de/_lib/formatRelative.js
  var formatRelativeLocale2 = {
    lastWeek: "'letzten' eeee 'um' p",
    yesterday: "'gestern um' p",
    today: "'heute um' p",
    tomorrow: "'morgen um' p",
    nextWeek: "eeee 'um' p",
    other: "P"
  };
  var formatRelative2 = (token, _date, _baseDate, _options) => formatRelativeLocale2[token];

  // node_modules/date-fns/locale/de/_lib/localize.js
  var eraValues2 = {
    narrow: ["v.Chr.", "n.Chr."],
    abbreviated: ["v.Chr.", "n.Chr."],
    wide: ["vor Christus", "nach Christus"]
  };
  var quarterValues2 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["Q1", "Q2", "Q3", "Q4"],
    wide: ["1. Quartal", "2. Quartal", "3. Quartal", "4. Quartal"]
  };
  var monthValues2 = {
    narrow: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
    abbreviated: [
      "Jan",
      "Feb",
      "M\xE4r",
      "Apr",
      "Mai",
      "Jun",
      "Jul",
      "Aug",
      "Sep",
      "Okt",
      "Nov",
      "Dez"
    ],
    wide: [
      "Januar",
      "Februar",
      "M\xE4rz",
      "April",
      "Mai",
      "Juni",
      "Juli",
      "August",
      "September",
      "Oktober",
      "November",
      "Dezember"
    ]
  };
  var formattingMonthValues = {
    narrow: monthValues2.narrow,
    abbreviated: [
      "Jan.",
      "Feb.",
      "M\xE4rz",
      "Apr.",
      "Mai",
      "Juni",
      "Juli",
      "Aug.",
      "Sep.",
      "Okt.",
      "Nov.",
      "Dez."
    ],
    wide: monthValues2.wide
  };
  var dayValues2 = {
    narrow: ["S", "M", "D", "M", "D", "F", "S"],
    short: ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"],
    abbreviated: ["So.", "Mo.", "Di.", "Mi.", "Do.", "Fr.", "Sa."],
    wide: [
      "Sonntag",
      "Montag",
      "Dienstag",
      "Mittwoch",
      "Donnerstag",
      "Freitag",
      "Samstag"
    ]
  };
  var dayPeriodValues2 = {
    narrow: {
      am: "vm.",
      pm: "nm.",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "Morgen",
      afternoon: "Nachm.",
      evening: "Abend",
      night: "Nacht"
    },
    abbreviated: {
      am: "vorm.",
      pm: "nachm.",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "Morgen",
      afternoon: "Nachmittag",
      evening: "Abend",
      night: "Nacht"
    },
    wide: {
      am: "vormittags",
      pm: "nachmittags",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "Morgen",
      afternoon: "Nachmittag",
      evening: "Abend",
      night: "Nacht"
    }
  };
  var formattingDayPeriodValues2 = {
    narrow: {
      am: "vm.",
      pm: "nm.",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "morgens",
      afternoon: "nachm.",
      evening: "abends",
      night: "nachts"
    },
    abbreviated: {
      am: "vorm.",
      pm: "nachm.",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "morgens",
      afternoon: "nachmittags",
      evening: "abends",
      night: "nachts"
    },
    wide: {
      am: "vormittags",
      pm: "nachmittags",
      midnight: "Mitternacht",
      noon: "Mittag",
      morning: "morgens",
      afternoon: "nachmittags",
      evening: "abends",
      night: "nachts"
    }
  };
  var ordinalNumber2 = (dirtyNumber) => {
    const number = Number(dirtyNumber);
    return number + ".";
  };
  var localize2 = {
    ordinalNumber: ordinalNumber2,
    era: buildLocalizeFn({
      values: eraValues2,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues2,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues2,
      formattingValues: formattingMonthValues,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues2,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues2,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues2,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/de/_lib/match.js
  var matchOrdinalNumberPattern2 = /^(\d+)(\.)?/i;
  var parseOrdinalNumberPattern2 = /\d+/i;
  var matchEraPatterns2 = {
    narrow: /^(v\.? ?Chr\.?|n\.? ?Chr\.?)/i,
    abbreviated: /^(v\.? ?Chr\.?|n\.? ?Chr\.?)/i,
    wide: /^(vor Christus|vor unserer Zeitrechnung|nach Christus|unserer Zeitrechnung)/i
  };
  var parseEraPatterns2 = {
    any: [/^v/i, /^n/i]
  };
  var matchQuarterPatterns2 = {
    narrow: /^[1234]/i,
    abbreviated: /^q[1234]/i,
    wide: /^[1234](\.)? Quartal/i
  };
  var parseQuarterPatterns2 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns2 = {
    narrow: /^[jfmasond]/i,
    abbreviated: /^(j[aä]n|feb|mär[z]?|apr|mai|jun[i]?|jul[i]?|aug|sep|okt|nov|dez)\.?/i,
    wide: /^(jänner|januar|februar|märz|april|mai|juni|juli|august|september|oktober|november|dezember)/i
  };
  var parseMonthPatterns2 = {
    narrow: [
      /^j/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^j/i,
      /^j/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^j[aä]/i,
      /^f/i,
      /^mär/i,
      /^ap/i,
      /^mai/i,
      /^jun/i,
      /^jul/i,
      /^au/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ]
  };
  var matchDayPatterns2 = {
    narrow: /^[smdmf]/i,
    short: /^(so|mo|di|mi|do|fr|sa)/i,
    abbreviated: /^(son?|mon?|die?|mit?|don?|fre?|sam?)\.?/i,
    wide: /^(sonntag|montag|dienstag|mittwoch|donnerstag|freitag|samstag)/i
  };
  var parseDayPatterns2 = {
    any: [/^so/i, /^mo/i, /^di/i, /^mi/i, /^do/i, /^f/i, /^sa/i]
  };
  var matchDayPeriodPatterns2 = {
    narrow: /^(vm\.?|nm\.?|Mitternacht|Mittag|morgens|nachm\.?|abends|nachts)/i,
    abbreviated: /^(vorm\.?|nachm\.?|Mitternacht|Mittag|morgens|nachm\.?|abends|nachts)/i,
    wide: /^(vormittags|nachmittags|Mitternacht|Mittag|morgens|nachmittags|abends|nachts)/i
  };
  var parseDayPeriodPatterns2 = {
    any: {
      am: /^v/i,
      pm: /^n/i,
      midnight: /^Mitte/i,
      noon: /^Mitta/i,
      morning: /morgens/i,
      afternoon: /nachmittags/i,
      // will never be matched. Afternoon is matched by `pm`
      evening: /abends/i,
      night: /nachts/i
      // will never be matched. Night is matched by `pm`
    }
  };
  var match2 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern2,
      parsePattern: parseOrdinalNumberPattern2,
      valueCallback: (value) => parseInt(value)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns2,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns2,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns2,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns2,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns2,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns2,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns2,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns2,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns2,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPeriodPatterns2,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/de.js
  var de = {
    code: "de",
    formatDistance: formatDistance2,
    formatLong: formatLong2,
    formatRelative: formatRelative2,
    localize: localize2,
    match: match2,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 4
    }
  };

  // node_modules/date-fns/locale/en-GB/_lib/formatLong.js
  var dateFormats3 = {
    full: "EEEE, d MMMM yyyy",
    long: "d MMMM yyyy",
    medium: "d MMM yyyy",
    short: "dd/MM/yyyy"
  };
  var timeFormats3 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats3 = {
    full: "{{date}} 'at' {{time}}",
    long: "{{date}} 'at' {{time}}",
    medium: "{{date}}, {{time}}",
    short: "{{date}}, {{time}}"
  };
  var formatLong3 = {
    date: buildFormatLongFn({
      formats: dateFormats3,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats3,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats3,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/en-GB.js
  var enGB = {
    code: "en-GB",
    formatDistance,
    formatLong: formatLong3,
    formatRelative,
    localize,
    match,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 4
    }
  };

  // node_modules/date-fns/locale/es/_lib/formatDistance.js
  var formatDistanceLocale3 = {
    lessThanXSeconds: {
      one: "menos de un segundo",
      other: "menos de {{count}} segundos"
    },
    xSeconds: {
      one: "1 segundo",
      other: "{{count}} segundos"
    },
    halfAMinute: "medio minuto",
    lessThanXMinutes: {
      one: "menos de un minuto",
      other: "menos de {{count}} minutos"
    },
    xMinutes: {
      one: "1 minuto",
      other: "{{count}} minutos"
    },
    aboutXHours: {
      one: "alrededor de 1 hora",
      other: "alrededor de {{count}} horas"
    },
    xHours: {
      one: "1 hora",
      other: "{{count}} horas"
    },
    xDays: {
      one: "1 d\xEDa",
      other: "{{count}} d\xEDas"
    },
    aboutXWeeks: {
      one: "alrededor de 1 semana",
      other: "alrededor de {{count}} semanas"
    },
    xWeeks: {
      one: "1 semana",
      other: "{{count}} semanas"
    },
    aboutXMonths: {
      one: "alrededor de 1 mes",
      other: "alrededor de {{count}} meses"
    },
    xMonths: {
      one: "1 mes",
      other: "{{count}} meses"
    },
    aboutXYears: {
      one: "alrededor de 1 a\xF1o",
      other: "alrededor de {{count}} a\xF1os"
    },
    xYears: {
      one: "1 a\xF1o",
      other: "{{count}} a\xF1os"
    },
    overXYears: {
      one: "m\xE1s de 1 a\xF1o",
      other: "m\xE1s de {{count}} a\xF1os"
    },
    almostXYears: {
      one: "casi 1 a\xF1o",
      other: "casi {{count}} a\xF1os"
    }
  };
  var formatDistance3 = (token, count, options) => {
    let result;
    const tokenValue = formatDistanceLocale3[token];
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      result = tokenValue.one;
    } else {
      result = tokenValue.other.replace("{{count}}", count.toString());
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "en " + result;
      } else {
        return "hace " + result;
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/es/_lib/formatLong.js
  var dateFormats4 = {
    full: "EEEE, d 'de' MMMM 'de' y",
    long: "d 'de' MMMM 'de' y",
    medium: "d MMM y",
    short: "dd/MM/y"
  };
  var timeFormats4 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats4 = {
    full: "{{date}} 'a las' {{time}}",
    long: "{{date}} 'a las' {{time}}",
    medium: "{{date}}, {{time}}",
    short: "{{date}}, {{time}}"
  };
  var formatLong4 = {
    date: buildFormatLongFn({
      formats: dateFormats4,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats4,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats4,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/es/_lib/formatRelative.js
  var formatRelativeLocale3 = {
    lastWeek: "'el' eeee 'pasado a la' p",
    yesterday: "'ayer a la' p",
    today: "'hoy a la' p",
    tomorrow: "'ma\xF1ana a la' p",
    nextWeek: "eeee 'a la' p",
    other: "P"
  };
  var formatRelativeLocalePlural = {
    lastWeek: "'el' eeee 'pasado a las' p",
    yesterday: "'ayer a las' p",
    today: "'hoy a las' p",
    tomorrow: "'ma\xF1ana a las' p",
    nextWeek: "eeee 'a las' p",
    other: "P"
  };
  var formatRelative3 = (token, date, _baseDate, _options) => {
    if (date.getHours() !== 1) {
      return formatRelativeLocalePlural[token];
    } else {
      return formatRelativeLocale3[token];
    }
  };

  // node_modules/date-fns/locale/es/_lib/localize.js
  var eraValues3 = {
    narrow: ["AC", "DC"],
    abbreviated: ["AC", "DC"],
    wide: ["antes de cristo", "despu\xE9s de cristo"]
  };
  var quarterValues3 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["T1", "T2", "T3", "T4"],
    wide: ["1\xBA trimestre", "2\xBA trimestre", "3\xBA trimestre", "4\xBA trimestre"]
  };
  var monthValues3 = {
    narrow: ["e", "f", "m", "a", "m", "j", "j", "a", "s", "o", "n", "d"],
    abbreviated: [
      "ene",
      "feb",
      "mar",
      "abr",
      "may",
      "jun",
      "jul",
      "ago",
      "sep",
      "oct",
      "nov",
      "dic"
    ],
    wide: [
      "enero",
      "febrero",
      "marzo",
      "abril",
      "mayo",
      "junio",
      "julio",
      "agosto",
      "septiembre",
      "octubre",
      "noviembre",
      "diciembre"
    ]
  };
  var dayValues3 = {
    narrow: ["d", "l", "m", "m", "j", "v", "s"],
    short: ["do", "lu", "ma", "mi", "ju", "vi", "s\xE1"],
    abbreviated: ["dom", "lun", "mar", "mi\xE9", "jue", "vie", "s\xE1b"],
    wide: [
      "domingo",
      "lunes",
      "martes",
      "mi\xE9rcoles",
      "jueves",
      "viernes",
      "s\xE1bado"
    ]
  };
  var dayPeriodValues3 = {
    narrow: {
      am: "a",
      pm: "p",
      midnight: "mn",
      noon: "md",
      morning: "ma\xF1ana",
      afternoon: "tarde",
      evening: "tarde",
      night: "noche"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "medianoche",
      noon: "mediodia",
      morning: "ma\xF1ana",
      afternoon: "tarde",
      evening: "tarde",
      night: "noche"
    },
    wide: {
      am: "a.m.",
      pm: "p.m.",
      midnight: "medianoche",
      noon: "mediodia",
      morning: "ma\xF1ana",
      afternoon: "tarde",
      evening: "tarde",
      night: "noche"
    }
  };
  var formattingDayPeriodValues3 = {
    narrow: {
      am: "a",
      pm: "p",
      midnight: "mn",
      noon: "md",
      morning: "de la ma\xF1ana",
      afternoon: "de la tarde",
      evening: "de la tarde",
      night: "de la noche"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "medianoche",
      noon: "mediodia",
      morning: "de la ma\xF1ana",
      afternoon: "de la tarde",
      evening: "de la tarde",
      night: "de la noche"
    },
    wide: {
      am: "a.m.",
      pm: "p.m.",
      midnight: "medianoche",
      noon: "mediodia",
      morning: "de la ma\xF1ana",
      afternoon: "de la tarde",
      evening: "de la tarde",
      night: "de la noche"
    }
  };
  var ordinalNumber3 = (dirtyNumber, _options) => {
    const number = Number(dirtyNumber);
    return number + "\xBA";
  };
  var localize3 = {
    ordinalNumber: ordinalNumber3,
    era: buildLocalizeFn({
      values: eraValues3,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues3,
      defaultWidth: "wide",
      argumentCallback: (quarter) => Number(quarter) - 1
    }),
    month: buildLocalizeFn({
      values: monthValues3,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues3,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues3,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues3,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/es/_lib/match.js
  var matchOrdinalNumberPattern3 = /^(\d+)(º)?/i;
  var parseOrdinalNumberPattern3 = /\d+/i;
  var matchEraPatterns3 = {
    narrow: /^(ac|dc|a|d)/i,
    abbreviated: /^(a\.?\s?c\.?|a\.?\s?e\.?\s?c\.?|d\.?\s?c\.?|e\.?\s?c\.?)/i,
    wide: /^(antes de cristo|antes de la era com[uú]n|despu[eé]s de cristo|era com[uú]n)/i
  };
  var parseEraPatterns3 = {
    any: [/^ac/i, /^dc/i],
    wide: [
      /^(antes de cristo|antes de la era com[uú]n)/i,
      /^(despu[eé]s de cristo|era com[uú]n)/i
    ]
  };
  var matchQuarterPatterns3 = {
    narrow: /^[1234]/i,
    abbreviated: /^T[1234]/i,
    wide: /^[1234](º)? trimestre/i
  };
  var parseQuarterPatterns3 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns3 = {
    narrow: /^[efmajsond]/i,
    abbreviated: /^(ene|feb|mar|abr|may|jun|jul|ago|sep|oct|nov|dic)/i,
    wide: /^(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|octubre|noviembre|diciembre)/i
  };
  var parseMonthPatterns3 = {
    narrow: [
      /^e/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^j/i,
      /^j/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^en/i,
      /^feb/i,
      /^mar/i,
      /^abr/i,
      /^may/i,
      /^jun/i,
      /^jul/i,
      /^ago/i,
      /^sep/i,
      /^oct/i,
      /^nov/i,
      /^dic/i
    ]
  };
  var matchDayPatterns3 = {
    narrow: /^[dlmjvs]/i,
    short: /^(do|lu|ma|mi|ju|vi|s[áa])/i,
    abbreviated: /^(dom|lun|mar|mi[ée]|jue|vie|s[áa]b)/i,
    wide: /^(domingo|lunes|martes|mi[ée]rcoles|jueves|viernes|s[áa]bado)/i
  };
  var parseDayPatterns3 = {
    narrow: [/^d/i, /^l/i, /^m/i, /^m/i, /^j/i, /^v/i, /^s/i],
    any: [/^do/i, /^lu/i, /^ma/i, /^mi/i, /^ju/i, /^vi/i, /^sa/i]
  };
  var matchDayPeriodPatterns3 = {
    narrow: /^(a|p|mn|md|(de la|a las) (mañana|tarde|noche))/i,
    any: /^([ap]\.?\s?m\.?|medianoche|mediodia|(de la|a las) (mañana|tarde|noche))/i
  };
  var parseDayPeriodPatterns3 = {
    any: {
      am: /^a/i,
      pm: /^p/i,
      midnight: /^mn/i,
      noon: /^md/i,
      morning: /mañana/i,
      afternoon: /tarde/i,
      evening: /tarde/i,
      night: /noche/i
    }
  };
  var match3 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern3,
      parsePattern: parseOrdinalNumberPattern3,
      valueCallback: function(value) {
        return parseInt(value, 10);
      }
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns3,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns3,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns3,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns3,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns3,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns3,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns3,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns3,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns3,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns3,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/es.js
  var es = {
    code: "es",
    formatDistance: formatDistance3,
    formatLong: formatLong4,
    formatRelative: formatRelative3,
    localize: localize3,
    match: match3,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 1
    }
  };

  // node_modules/date-fns/locale/fr/_lib/formatDistance.js
  var formatDistanceLocale4 = {
    lessThanXSeconds: {
      one: "moins d\u2019une seconde",
      other: "moins de {{count}} secondes"
    },
    xSeconds: {
      one: "1 seconde",
      other: "{{count}} secondes"
    },
    halfAMinute: "30 secondes",
    lessThanXMinutes: {
      one: "moins d\u2019une minute",
      other: "moins de {{count}} minutes"
    },
    xMinutes: {
      one: "1 minute",
      other: "{{count}} minutes"
    },
    aboutXHours: {
      one: "environ 1 heure",
      other: "environ {{count}} heures"
    },
    xHours: {
      one: "1 heure",
      other: "{{count}} heures"
    },
    xDays: {
      one: "1 jour",
      other: "{{count}} jours"
    },
    aboutXWeeks: {
      one: "environ 1 semaine",
      other: "environ {{count}} semaines"
    },
    xWeeks: {
      one: "1 semaine",
      other: "{{count}} semaines"
    },
    aboutXMonths: {
      one: "environ 1 mois",
      other: "environ {{count}} mois"
    },
    xMonths: {
      one: "1 mois",
      other: "{{count}} mois"
    },
    aboutXYears: {
      one: "environ 1 an",
      other: "environ {{count}} ans"
    },
    xYears: {
      one: "1 an",
      other: "{{count}} ans"
    },
    overXYears: {
      one: "plus d\u2019un an",
      other: "plus de {{count}} ans"
    },
    almostXYears: {
      one: "presqu\u2019un an",
      other: "presque {{count}} ans"
    }
  };
  var formatDistance4 = (token, count, options) => {
    let result;
    const form = formatDistanceLocale4[token];
    if (typeof form === "string") {
      result = form;
    } else if (count === 1) {
      result = form.one;
    } else {
      result = form.other.replace("{{count}}", String(count));
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "dans " + result;
      } else {
        return "il y a " + result;
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/fr/_lib/formatLong.js
  var dateFormats5 = {
    full: "EEEE d MMMM y",
    long: "d MMMM y",
    medium: "d MMM y",
    short: "dd/MM/y"
  };
  var timeFormats5 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats5 = {
    full: "{{date}} '\xE0' {{time}}",
    long: "{{date}} '\xE0' {{time}}",
    medium: "{{date}}, {{time}}",
    short: "{{date}}, {{time}}"
  };
  var formatLong5 = {
    date: buildFormatLongFn({
      formats: dateFormats5,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats5,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats5,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/fr/_lib/formatRelative.js
  var formatRelativeLocale4 = {
    lastWeek: "eeee 'dernier \xE0' p",
    yesterday: "'hier \xE0' p",
    today: "'aujourd\u2019hui \xE0' p",
    tomorrow: "'demain \xE0' p'",
    nextWeek: "eeee 'prochain \xE0' p",
    other: "P"
  };
  var formatRelative4 = (token, _date, _baseDate, _options) => formatRelativeLocale4[token];

  // node_modules/date-fns/locale/fr/_lib/localize.js
  var eraValues4 = {
    narrow: ["av. J.-C", "ap. J.-C"],
    abbreviated: ["av. J.-C", "ap. J.-C"],
    wide: ["avant J\xE9sus-Christ", "apr\xE8s J\xE9sus-Christ"]
  };
  var quarterValues4 = {
    narrow: ["T1", "T2", "T3", "T4"],
    abbreviated: ["1er trim.", "2\xE8me trim.", "3\xE8me trim.", "4\xE8me trim."],
    wide: ["1er trimestre", "2\xE8me trimestre", "3\xE8me trimestre", "4\xE8me trimestre"]
  };
  var monthValues4 = {
    narrow: ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"],
    abbreviated: [
      "janv.",
      "f\xE9vr.",
      "mars",
      "avr.",
      "mai",
      "juin",
      "juil.",
      "ao\xFBt",
      "sept.",
      "oct.",
      "nov.",
      "d\xE9c."
    ],
    wide: [
      "janvier",
      "f\xE9vrier",
      "mars",
      "avril",
      "mai",
      "juin",
      "juillet",
      "ao\xFBt",
      "septembre",
      "octobre",
      "novembre",
      "d\xE9cembre"
    ]
  };
  var dayValues4 = {
    narrow: ["D", "L", "M", "M", "J", "V", "S"],
    short: ["di", "lu", "ma", "me", "je", "ve", "sa"],
    abbreviated: ["dim.", "lun.", "mar.", "mer.", "jeu.", "ven.", "sam."],
    wide: [
      "dimanche",
      "lundi",
      "mardi",
      "mercredi",
      "jeudi",
      "vendredi",
      "samedi"
    ]
  };
  var dayPeriodValues4 = {
    narrow: {
      am: "AM",
      pm: "PM",
      midnight: "minuit",
      noon: "midi",
      morning: "mat.",
      afternoon: "ap.m.",
      evening: "soir",
      night: "mat."
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "minuit",
      noon: "midi",
      morning: "matin",
      afternoon: "apr\xE8s-midi",
      evening: "soir",
      night: "matin"
    },
    wide: {
      am: "AM",
      pm: "PM",
      midnight: "minuit",
      noon: "midi",
      morning: "du matin",
      afternoon: "de l\u2019apr\xE8s-midi",
      evening: "du soir",
      night: "du matin"
    }
  };
  var ordinalNumber4 = (dirtyNumber, options) => {
    const number = Number(dirtyNumber);
    const unit = options?.unit;
    if (number === 0) return "0";
    const feminineUnits = ["year", "week", "hour", "minute", "second"];
    let suffix;
    if (number === 1) {
      suffix = unit && feminineUnits.includes(unit) ? "\xE8re" : "er";
    } else {
      suffix = "\xE8me";
    }
    return number + suffix;
  };
  var LONG_MONTHS_TOKENS = ["MMM", "MMMM"];
  var localize4 = {
    preprocessor: (date, parts) => {
      if (date.getDate() === 1) return parts;
      const hasLongMonthToken = parts.some(
        (part) => part.isToken && LONG_MONTHS_TOKENS.includes(part.value)
      );
      if (!hasLongMonthToken) return parts;
      return parts.map(
        (part) => part.isToken && part.value === "do" ? { isToken: true, value: "d" } : part
      );
    },
    ordinalNumber: ordinalNumber4,
    era: buildLocalizeFn({
      values: eraValues4,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues4,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues4,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues4,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues4,
      defaultWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/fr/_lib/match.js
  var matchOrdinalNumberPattern4 = /^(\d+)(ième|ère|ème|er|e)?/i;
  var parseOrdinalNumberPattern4 = /\d+/i;
  var matchEraPatterns4 = {
    narrow: /^(av\.J\.C|ap\.J\.C|ap\.J\.-C)/i,
    abbreviated: /^(av\.J\.-C|av\.J-C|apr\.J\.-C|apr\.J-C|ap\.J-C)/i,
    wide: /^(avant Jésus-Christ|après Jésus-Christ)/i
  };
  var parseEraPatterns4 = {
    any: [/^av/i, /^ap/i]
  };
  var matchQuarterPatterns4 = {
    narrow: /^T?[1234]/i,
    abbreviated: /^[1234](er|ème|e)? trim\.?/i,
    wide: /^[1234](er|ème|e)? trimestre/i
  };
  var parseQuarterPatterns4 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns4 = {
    narrow: /^[jfmasond]/i,
    abbreviated: /^(janv|févr|mars|avr|mai|juin|juill|juil|août|sept|oct|nov|déc)\.?/i,
    wide: /^(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)/i
  };
  var parseMonthPatterns4 = {
    narrow: [
      /^j/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^j/i,
      /^j/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^ja/i,
      /^f/i,
      /^mar/i,
      /^av/i,
      /^ma/i,
      /^juin/i,
      /^juil/i,
      /^ao/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ]
  };
  var matchDayPatterns4 = {
    narrow: /^[lmjvsd]/i,
    short: /^(di|lu|ma|me|je|ve|sa)/i,
    abbreviated: /^(dim|lun|mar|mer|jeu|ven|sam)\.?/i,
    wide: /^(dimanche|lundi|mardi|mercredi|jeudi|vendredi|samedi)/i
  };
  var parseDayPatterns4 = {
    narrow: [/^d/i, /^l/i, /^m/i, /^m/i, /^j/i, /^v/i, /^s/i],
    any: [/^di/i, /^lu/i, /^ma/i, /^me/i, /^je/i, /^ve/i, /^sa/i]
  };
  var matchDayPeriodPatterns4 = {
    narrow: /^(a|p|minuit|midi|mat\.?|ap\.?m\.?|soir|nuit)/i,
    any: /^([ap]\.?\s?m\.?|du matin|de l'après[-\s]midi|du soir|de la nuit)/i
  };
  var parseDayPeriodPatterns4 = {
    any: {
      am: /^a/i,
      pm: /^p/i,
      midnight: /^min/i,
      noon: /^mid/i,
      morning: /mat/i,
      afternoon: /ap/i,
      evening: /soir/i,
      night: /nuit/i
    }
  };
  var match4 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern4,
      parsePattern: parseOrdinalNumberPattern4,
      valueCallback: (value) => parseInt(value)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns4,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns4,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns4,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns4,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns4,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns4,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns4,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns4,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns4,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns4,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/fr.js
  var fr = {
    code: "fr",
    formatDistance: formatDistance4,
    formatLong: formatLong5,
    formatRelative: formatRelative4,
    localize: localize4,
    match: match4,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 4
    }
  };

  // node_modules/date-fns/locale/it/_lib/formatDistance.js
  var formatDistanceLocale5 = {
    lessThanXSeconds: {
      one: "meno di un secondo",
      other: "meno di {{count}} secondi"
    },
    xSeconds: {
      one: "un secondo",
      other: "{{count}} secondi"
    },
    halfAMinute: "alcuni secondi",
    lessThanXMinutes: {
      one: "meno di un minuto",
      other: "meno di {{count}} minuti"
    },
    xMinutes: {
      one: "un minuto",
      other: "{{count}} minuti"
    },
    aboutXHours: {
      one: "circa un'ora",
      other: "circa {{count}} ore"
    },
    xHours: {
      one: "un'ora",
      other: "{{count}} ore"
    },
    xDays: {
      one: "un giorno",
      other: "{{count}} giorni"
    },
    aboutXWeeks: {
      one: "circa una settimana",
      other: "circa {{count}} settimane"
    },
    xWeeks: {
      one: "una settimana",
      other: "{{count}} settimane"
    },
    aboutXMonths: {
      one: "circa un mese",
      other: "circa {{count}} mesi"
    },
    xMonths: {
      one: "un mese",
      other: "{{count}} mesi"
    },
    aboutXYears: {
      one: "circa un anno",
      other: "circa {{count}} anni"
    },
    xYears: {
      one: "un anno",
      other: "{{count}} anni"
    },
    overXYears: {
      one: "pi\xF9 di un anno",
      other: "pi\xF9 di {{count}} anni"
    },
    almostXYears: {
      one: "quasi un anno",
      other: "quasi {{count}} anni"
    }
  };
  var formatDistance5 = (token, count, options) => {
    let result;
    const tokenValue = formatDistanceLocale5[token];
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      result = tokenValue.one;
    } else {
      result = tokenValue.other.replace("{{count}}", count.toString());
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "tra " + result;
      } else {
        return result + " fa";
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/it/_lib/formatLong.js
  var dateFormats6 = {
    full: "EEEE d MMMM y",
    long: "d MMMM y",
    medium: "d MMM y",
    short: "dd/MM/y"
  };
  var timeFormats6 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats6 = {
    full: "{{date}} {{time}}",
    long: "{{date}} {{time}}",
    medium: "{{date}} {{time}}",
    short: "{{date}} {{time}}"
  };
  var formatLong6 = {
    date: buildFormatLongFn({
      formats: dateFormats6,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats6,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats6,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/it/_lib/formatRelative.js
  var weekdays = [
    "domenica",
    "luned\xEC",
    "marted\xEC",
    "mercoled\xEC",
    "gioved\xEC",
    "venerd\xEC",
    "sabato"
  ];
  function lastWeek(day) {
    switch (day) {
      case 0:
        return "'domenica scorsa alle' p";
      default:
        return "'" + weekdays[day] + " scorso alle' p";
    }
  }
  function thisWeek(day) {
    return "'" + weekdays[day] + " alle' p";
  }
  function nextWeek(day) {
    switch (day) {
      case 0:
        return "'domenica prossima alle' p";
      default:
        return "'" + weekdays[day] + " prossimo alle' p";
    }
  }
  var formatRelativeLocale5 = {
    lastWeek: (date, baseDate, options) => {
      const day = date.getDay();
      if (isSameWeek(date, baseDate, options)) {
        return thisWeek(day);
      } else {
        return lastWeek(day);
      }
    },
    yesterday: "'ieri alle' p",
    today: "'oggi alle' p",
    tomorrow: "'domani alle' p",
    nextWeek: (date, baseDate, options) => {
      const day = date.getDay();
      if (isSameWeek(date, baseDate, options)) {
        return thisWeek(day);
      } else {
        return nextWeek(day);
      }
    },
    other: "P"
  };
  var formatRelative5 = (token, date, baseDate, options) => {
    const format = formatRelativeLocale5[token];
    if (typeof format === "function") {
      return format(date, baseDate, options);
    }
    return format;
  };

  // node_modules/date-fns/locale/it/_lib/localize.js
  var eraValues5 = {
    narrow: ["aC", "dC"],
    abbreviated: ["a.C.", "d.C."],
    wide: ["avanti Cristo", "dopo Cristo"]
  };
  var quarterValues5 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["T1", "T2", "T3", "T4"],
    wide: ["1\xBA trimestre", "2\xBA trimestre", "3\xBA trimestre", "4\xBA trimestre"]
  };
  var monthValues5 = {
    narrow: ["G", "F", "M", "A", "M", "G", "L", "A", "S", "O", "N", "D"],
    abbreviated: [
      "gen",
      "feb",
      "mar",
      "apr",
      "mag",
      "giu",
      "lug",
      "ago",
      "set",
      "ott",
      "nov",
      "dic"
    ],
    wide: [
      "gennaio",
      "febbraio",
      "marzo",
      "aprile",
      "maggio",
      "giugno",
      "luglio",
      "agosto",
      "settembre",
      "ottobre",
      "novembre",
      "dicembre"
    ]
  };
  var dayValues5 = {
    narrow: ["D", "L", "M", "M", "G", "V", "S"],
    short: ["dom", "lun", "mar", "mer", "gio", "ven", "sab"],
    abbreviated: ["dom", "lun", "mar", "mer", "gio", "ven", "sab"],
    wide: [
      "domenica",
      "luned\xEC",
      "marted\xEC",
      "mercoled\xEC",
      "gioved\xEC",
      "venerd\xEC",
      "sabato"
    ]
  };
  var dayPeriodValues5 = {
    narrow: {
      am: "m.",
      pm: "p.",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "mattina",
      afternoon: "pomeriggio",
      evening: "sera",
      night: "notte"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "mattina",
      afternoon: "pomeriggio",
      evening: "sera",
      night: "notte"
    },
    wide: {
      am: "AM",
      pm: "PM",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "mattina",
      afternoon: "pomeriggio",
      evening: "sera",
      night: "notte"
    }
  };
  var formattingDayPeriodValues4 = {
    narrow: {
      am: "m.",
      pm: "p.",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "di mattina",
      afternoon: "del pomeriggio",
      evening: "di sera",
      night: "di notte"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "di mattina",
      afternoon: "del pomeriggio",
      evening: "di sera",
      night: "di notte"
    },
    wide: {
      am: "AM",
      pm: "PM",
      midnight: "mezzanotte",
      noon: "mezzogiorno",
      morning: "di mattina",
      afternoon: "del pomeriggio",
      evening: "di sera",
      night: "di notte"
    }
  };
  var ordinalNumber5 = (dirtyNumber, _options) => {
    const number = Number(dirtyNumber);
    return String(number);
  };
  var localize5 = {
    ordinalNumber: ordinalNumber5,
    era: buildLocalizeFn({
      values: eraValues5,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues5,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues5,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues5,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues5,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues4,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/it/_lib/match.js
  var matchOrdinalNumberPattern5 = /^(\d+)(º)?/i;
  var parseOrdinalNumberPattern5 = /\d+/i;
  var matchEraPatterns5 = {
    narrow: /^(aC|dC)/i,
    abbreviated: /^(a\.?\s?C\.?|a\.?\s?e\.?\s?v\.?|d\.?\s?C\.?|e\.?\s?v\.?)/i,
    wide: /^(avanti Cristo|avanti Era Volgare|dopo Cristo|Era Volgare)/i
  };
  var parseEraPatterns5 = {
    any: [/^a/i, /^(d|e)/i]
  };
  var matchQuarterPatterns5 = {
    narrow: /^[1234]/i,
    abbreviated: /^t[1234]/i,
    wide: /^[1234](º)? trimestre/i
  };
  var parseQuarterPatterns5 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns5 = {
    narrow: /^[gfmalsond]/i,
    abbreviated: /^(gen|feb|mar|apr|mag|giu|lug|ago|set|ott|nov|dic)/i,
    wide: /^(gennaio|febbraio|marzo|aprile|maggio|giugno|luglio|agosto|settembre|ottobre|novembre|dicembre)/i
  };
  var parseMonthPatterns5 = {
    narrow: [
      /^g/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^g/i,
      /^l/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^ge/i,
      /^f/i,
      /^mar/i,
      /^ap/i,
      /^mag/i,
      /^gi/i,
      /^l/i,
      /^ag/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ]
  };
  var matchDayPatterns5 = {
    narrow: /^[dlmgvs]/i,
    short: /^(do|lu|ma|me|gi|ve|sa)/i,
    abbreviated: /^(dom|lun|mar|mer|gio|ven|sab)/i,
    wide: /^(domenica|luned[i|ì]|marted[i|ì]|mercoled[i|ì]|gioved[i|ì]|venerd[i|ì]|sabato)/i
  };
  var parseDayPatterns5 = {
    narrow: [/^d/i, /^l/i, /^m/i, /^m/i, /^g/i, /^v/i, /^s/i],
    any: [/^d/i, /^l/i, /^ma/i, /^me/i, /^g/i, /^v/i, /^s/i]
  };
  var matchDayPeriodPatterns5 = {
    narrow: /^(a|m\.|p|mezzanotte|mezzogiorno|(di|del) (mattina|pomeriggio|sera|notte))/i,
    any: /^([ap]\.?\s?m\.?|mezzanotte|mezzogiorno|(di|del) (mattina|pomeriggio|sera|notte))/i
  };
  var parseDayPeriodPatterns5 = {
    any: {
      am: /^a/i,
      pm: /^p/i,
      midnight: /^mezza/i,
      noon: /^mezzo/i,
      morning: /mattina/i,
      afternoon: /pomeriggio/i,
      evening: /sera/i,
      night: /notte/i
    }
  };
  var match5 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern5,
      parsePattern: parseOrdinalNumberPattern5,
      valueCallback: (value) => parseInt(value, 10)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns5,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns5,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns5,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns5,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns5,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns5,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns5,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns5,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns5,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns5,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/it.js
  var it = {
    code: "it",
    formatDistance: formatDistance5,
    formatLong: formatLong6,
    formatRelative: formatRelative5,
    localize: localize5,
    match: match5,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 4
    }
  };

  // node_modules/date-fns/locale/ja/_lib/formatDistance.js
  var formatDistanceLocale6 = {
    lessThanXSeconds: {
      one: "1\u79D2\u672A\u6E80",
      other: "{{count}}\u79D2\u672A\u6E80",
      oneWithSuffix: "\u7D041\u79D2",
      otherWithSuffix: "\u7D04{{count}}\u79D2"
    },
    xSeconds: {
      one: "1\u79D2",
      other: "{{count}}\u79D2"
    },
    halfAMinute: "30\u79D2",
    lessThanXMinutes: {
      one: "1\u5206\u672A\u6E80",
      other: "{{count}}\u5206\u672A\u6E80",
      oneWithSuffix: "\u7D041\u5206",
      otherWithSuffix: "\u7D04{{count}}\u5206"
    },
    xMinutes: {
      one: "1\u5206",
      other: "{{count}}\u5206"
    },
    aboutXHours: {
      one: "\u7D041\u6642\u9593",
      other: "\u7D04{{count}}\u6642\u9593"
    },
    xHours: {
      one: "1\u6642\u9593",
      other: "{{count}}\u6642\u9593"
    },
    xDays: {
      one: "1\u65E5",
      other: "{{count}}\u65E5"
    },
    aboutXWeeks: {
      one: "\u7D041\u9031\u9593",
      other: "\u7D04{{count}}\u9031\u9593"
    },
    xWeeks: {
      one: "1\u9031\u9593",
      other: "{{count}}\u9031\u9593"
    },
    aboutXMonths: {
      one: "\u7D041\u304B\u6708",
      other: "\u7D04{{count}}\u304B\u6708"
    },
    xMonths: {
      one: "1\u304B\u6708",
      other: "{{count}}\u304B\u6708"
    },
    aboutXYears: {
      one: "\u7D041\u5E74",
      other: "\u7D04{{count}}\u5E74"
    },
    xYears: {
      one: "1\u5E74",
      other: "{{count}}\u5E74"
    },
    overXYears: {
      one: "1\u5E74\u4EE5\u4E0A",
      other: "{{count}}\u5E74\u4EE5\u4E0A"
    },
    almostXYears: {
      one: "1\u5E74\u8FD1\u304F",
      other: "{{count}}\u5E74\u8FD1\u304F"
    }
  };
  var formatDistance6 = (token, count, options) => {
    options = options || {};
    let result;
    const tokenValue = formatDistanceLocale6[token];
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      if (options.addSuffix && tokenValue.oneWithSuffix) {
        result = tokenValue.oneWithSuffix;
      } else {
        result = tokenValue.one;
      }
    } else {
      if (options.addSuffix && tokenValue.otherWithSuffix) {
        result = tokenValue.otherWithSuffix.replace("{{count}}", String(count));
      } else {
        result = tokenValue.other.replace("{{count}}", String(count));
      }
    }
    if (options.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return result + "\u5F8C";
      } else {
        return result + "\u524D";
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/ja/_lib/formatLong.js
  var dateFormats7 = {
    full: "y\u5E74M\u6708d\u65E5EEEE",
    long: "y\u5E74M\u6708d\u65E5",
    medium: "y/MM/dd",
    short: "y/MM/dd"
  };
  var timeFormats7 = {
    full: "H\u6642mm\u5206ss\u79D2 zzzz",
    long: "H:mm:ss z",
    medium: "H:mm:ss",
    short: "H:mm"
  };
  var dateTimeFormats7 = {
    full: "{{date}} {{time}}",
    long: "{{date}} {{time}}",
    medium: "{{date}} {{time}}",
    short: "{{date}} {{time}}"
  };
  var formatLong7 = {
    date: buildFormatLongFn({
      formats: dateFormats7,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats7,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats7,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/ja/_lib/formatRelative.js
  var formatRelativeLocale6 = {
    lastWeek: "\u5148\u9031\u306Eeeee\u306Ep",
    yesterday: "\u6628\u65E5\u306Ep",
    today: "\u4ECA\u65E5\u306Ep",
    tomorrow: "\u660E\u65E5\u306Ep",
    nextWeek: "\u7FCC\u9031\u306Eeeee\u306Ep",
    other: "P"
  };
  var formatRelative6 = (token, _date, _baseDate, _options) => {
    return formatRelativeLocale6[token];
  };

  // node_modules/date-fns/locale/ja/_lib/localize.js
  var eraValues6 = {
    narrow: ["BC", "AC"],
    abbreviated: ["\u7D00\u5143\u524D", "\u897F\u66A6"],
    wide: ["\u7D00\u5143\u524D", "\u897F\u66A6"]
  };
  var quarterValues6 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["Q1", "Q2", "Q3", "Q4"],
    wide: ["\u7B2C1\u56DB\u534A\u671F", "\u7B2C2\u56DB\u534A\u671F", "\u7B2C3\u56DB\u534A\u671F", "\u7B2C4\u56DB\u534A\u671F"]
  };
  var monthValues6 = {
    narrow: ["1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11", "12"],
    abbreviated: [
      "1\u6708",
      "2\u6708",
      "3\u6708",
      "4\u6708",
      "5\u6708",
      "6\u6708",
      "7\u6708",
      "8\u6708",
      "9\u6708",
      "10\u6708",
      "11\u6708",
      "12\u6708"
    ],
    wide: [
      "1\u6708",
      "2\u6708",
      "3\u6708",
      "4\u6708",
      "5\u6708",
      "6\u6708",
      "7\u6708",
      "8\u6708",
      "9\u6708",
      "10\u6708",
      "11\u6708",
      "12\u6708"
    ]
  };
  var dayValues6 = {
    narrow: ["\u65E5", "\u6708", "\u706B", "\u6C34", "\u6728", "\u91D1", "\u571F"],
    short: ["\u65E5", "\u6708", "\u706B", "\u6C34", "\u6728", "\u91D1", "\u571F"],
    abbreviated: ["\u65E5", "\u6708", "\u706B", "\u6C34", "\u6728", "\u91D1", "\u571F"],
    wide: ["\u65E5\u66DC\u65E5", "\u6708\u66DC\u65E5", "\u706B\u66DC\u65E5", "\u6C34\u66DC\u65E5", "\u6728\u66DC\u65E5", "\u91D1\u66DC\u65E5", "\u571F\u66DC\u65E5"]
  };
  var dayPeriodValues6 = {
    narrow: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    },
    abbreviated: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    },
    wide: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    }
  };
  var formattingDayPeriodValues5 = {
    narrow: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    },
    abbreviated: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    },
    wide: {
      am: "\u5348\u524D",
      pm: "\u5348\u5F8C",
      midnight: "\u6DF1\u591C",
      noon: "\u6B63\u5348",
      morning: "\u671D",
      afternoon: "\u5348\u5F8C",
      evening: "\u591C",
      night: "\u6DF1\u591C"
    }
  };
  var ordinalNumber6 = (dirtyNumber, options) => {
    const number = Number(dirtyNumber);
    const unit = String(options?.unit);
    switch (unit) {
      case "year":
        return `${number}\u5E74`;
      case "quarter":
        return `\u7B2C${number}\u56DB\u534A\u671F`;
      case "month":
        return `${number}\u6708`;
      case "week":
        return `\u7B2C${number}\u9031`;
      case "date":
        return `${number}\u65E5`;
      case "hour":
        return `${number}\u6642`;
      case "minute":
        return `${number}\u5206`;
      case "second":
        return `${number}\u79D2`;
      default:
        return `${number}`;
    }
  };
  var localize6 = {
    ordinalNumber: ordinalNumber6,
    era: buildLocalizeFn({
      values: eraValues6,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues6,
      defaultWidth: "wide",
      argumentCallback: (quarter) => Number(quarter) - 1
    }),
    month: buildLocalizeFn({
      values: monthValues6,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues6,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues6,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues5,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/ja/_lib/match.js
  var matchOrdinalNumberPattern6 = /^第?\d+(年|四半期|月|週|日|時|分|秒)?/i;
  var parseOrdinalNumberPattern6 = /\d+/i;
  var matchEraPatterns6 = {
    narrow: /^(B\.?C\.?|A\.?D\.?)/i,
    abbreviated: /^(紀元[前後]|西暦)/i,
    wide: /^(紀元[前後]|西暦)/i
  };
  var parseEraPatterns6 = {
    narrow: [/^B/i, /^A/i],
    any: [/^(紀元前)/i, /^(西暦|紀元後)/i]
  };
  var matchQuarterPatterns6 = {
    narrow: /^[1234]/i,
    abbreviated: /^Q[1234]/i,
    wide: /^第[1234一二三四１２３４]四半期/i
  };
  var parseQuarterPatterns6 = {
    any: [/(1|一|１)/i, /(2|二|２)/i, /(3|三|３)/i, /(4|四|４)/i]
  };
  var matchMonthPatterns6 = {
    narrow: /^([123456789]|1[012])/,
    abbreviated: /^([123456789]|1[012])月/i,
    wide: /^([123456789]|1[012])月/i
  };
  var parseMonthPatterns6 = {
    any: [
      /^1\D/,
      /^2/,
      /^3/,
      /^4/,
      /^5/,
      /^6/,
      /^7/,
      /^8/,
      /^9/,
      /^10/,
      /^11/,
      /^12/
    ]
  };
  var matchDayPatterns6 = {
    narrow: /^[日月火水木金土]/,
    short: /^[日月火水木金土]/,
    abbreviated: /^[日月火水木金土]/,
    wide: /^[日月火水木金土]曜日/
  };
  var parseDayPatterns6 = {
    any: [/^日/, /^月/, /^火/, /^水/, /^木/, /^金/, /^土/]
  };
  var matchDayPeriodPatterns6 = {
    any: /^(AM|PM|午前|午後|正午|深夜|真夜中|夜|朝)/i
  };
  var parseDayPeriodPatterns6 = {
    any: {
      am: /^(A|午前)/i,
      pm: /^(P|午後)/i,
      midnight: /^深夜|真夜中/i,
      noon: /^正午/i,
      morning: /^朝/i,
      afternoon: /^午後/i,
      evening: /^夜/i,
      night: /^深夜/i
    }
  };
  var match6 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern6,
      parsePattern: parseOrdinalNumberPattern6,
      valueCallback: function(value) {
        return parseInt(value, 10);
      }
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns6,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns6,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns6,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns6,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns6,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns6,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns6,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns6,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns6,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns6,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/ja.js
  var ja = {
    code: "ja",
    formatDistance: formatDistance6,
    formatLong: formatLong7,
    formatRelative: formatRelative6,
    localize: localize6,
    match: match6,
    options: {
      weekStartsOn: 0,
      firstWeekContainsDate: 1
    }
  };

  // node_modules/date-fns/locale/pt/_lib/formatDistance.js
  var formatDistanceLocale7 = {
    lessThanXSeconds: {
      one: "menos de um segundo",
      other: "menos de {{count}} segundos"
    },
    xSeconds: {
      one: "1 segundo",
      other: "{{count}} segundos"
    },
    halfAMinute: "meio minuto",
    lessThanXMinutes: {
      one: "menos de um minuto",
      other: "menos de {{count}} minutos"
    },
    xMinutes: {
      one: "1 minuto",
      other: "{{count}} minutos"
    },
    aboutXHours: {
      one: "aproximadamente 1 hora",
      other: "aproximadamente {{count}} horas"
    },
    xHours: {
      one: "1 hora",
      other: "{{count}} horas"
    },
    xDays: {
      one: "1 dia",
      other: "{{count}} dias"
    },
    aboutXWeeks: {
      one: "aproximadamente 1 semana",
      other: "aproximadamente {{count}} semanas"
    },
    xWeeks: {
      one: "1 semana",
      other: "{{count}} semanas"
    },
    aboutXMonths: {
      one: "aproximadamente 1 m\xEAs",
      other: "aproximadamente {{count}} meses"
    },
    xMonths: {
      one: "1 m\xEAs",
      other: "{{count}} meses"
    },
    aboutXYears: {
      one: "aproximadamente 1 ano",
      other: "aproximadamente {{count}} anos"
    },
    xYears: {
      one: "1 ano",
      other: "{{count}} anos"
    },
    overXYears: {
      one: "mais de 1 ano",
      other: "mais de {{count}} anos"
    },
    almostXYears: {
      one: "quase 1 ano",
      other: "quase {{count}} anos"
    }
  };
  var formatDistance7 = (token, count, options) => {
    let result;
    const tokenValue = formatDistanceLocale7[token];
    if (typeof tokenValue === "string") {
      result = tokenValue;
    } else if (count === 1) {
      result = tokenValue.one;
    } else {
      result = tokenValue.other.replace("{{count}}", String(count));
    }
    if (options?.addSuffix) {
      if (options.comparison && options.comparison > 0) {
        return "daqui a " + result;
      } else {
        return "h\xE1 " + result;
      }
    }
    return result;
  };

  // node_modules/date-fns/locale/pt/_lib/formatLong.js
  var dateFormats8 = {
    full: "EEEE, d 'de' MMMM 'de' y",
    long: "d 'de' MMMM 'de' y",
    medium: "d 'de' MMM 'de' y",
    short: "dd/MM/y"
  };
  var timeFormats8 = {
    full: "HH:mm:ss zzzz",
    long: "HH:mm:ss z",
    medium: "HH:mm:ss",
    short: "HH:mm"
  };
  var dateTimeFormats8 = {
    full: "{{date}} '\xE0s' {{time}}",
    long: "{{date}} '\xE0s' {{time}}",
    medium: "{{date}}, {{time}}",
    short: "{{date}}, {{time}}"
  };
  var formatLong8 = {
    date: buildFormatLongFn({
      formats: dateFormats8,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats8,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats8,
      defaultWidth: "full"
    })
  };

  // node_modules/date-fns/locale/pt/_lib/formatRelative.js
  var formatRelativeLocale7 = {
    lastWeek: (date) => {
      const weekday = date.getDay();
      const last = weekday === 0 || weekday === 6 ? "\xFAltimo" : "\xFAltima";
      return "'" + last + "' eeee '\xE0s' p";
    },
    yesterday: "'ontem \xE0s' p",
    today: "'hoje \xE0s' p",
    tomorrow: "'amanh\xE3 \xE0s' p",
    nextWeek: "eeee '\xE0s' p",
    other: "P"
  };
  var formatRelative7 = (token, date, _baseDate, _options) => {
    const format = formatRelativeLocale7[token];
    if (typeof format === "function") {
      return format(date);
    }
    return format;
  };

  // node_modules/date-fns/locale/pt/_lib/localize.js
  var eraValues7 = {
    narrow: ["aC", "dC"],
    abbreviated: ["a.C.", "d.C."],
    wide: ["antes de Cristo", "depois de Cristo"]
  };
  var quarterValues7 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["T1", "T2", "T3", "T4"],
    wide: ["1\xBA trimestre", "2\xBA trimestre", "3\xBA trimestre", "4\xBA trimestre"]
  };
  var monthValues7 = {
    narrow: ["j", "f", "m", "a", "m", "j", "j", "a", "s", "o", "n", "d"],
    abbreviated: [
      "jan",
      "fev",
      "mar",
      "abr",
      "mai",
      "jun",
      "jul",
      "ago",
      "set",
      "out",
      "nov",
      "dez"
    ],
    wide: [
      "janeiro",
      "fevereiro",
      "mar\xE7o",
      "abril",
      "maio",
      "junho",
      "julho",
      "agosto",
      "setembro",
      "outubro",
      "novembro",
      "dezembro"
    ]
  };
  var dayValues7 = {
    narrow: ["d", "s", "t", "q", "q", "s", "s"],
    short: ["dom", "seg", "ter", "qua", "qui", "sex", "s\xE1b"],
    abbreviated: ["dom", "seg", "ter", "qua", "qui", "sex", "s\xE1b"],
    wide: [
      "domingo",
      "segunda-feira",
      "ter\xE7a-feira",
      "quarta-feira",
      "quinta-feira",
      "sexta-feira",
      "s\xE1bado"
    ]
  };
  var dayPeriodValues7 = {
    narrow: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "manh\xE3",
      afternoon: "tarde",
      evening: "noite",
      night: "madrugada"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "manh\xE3",
      afternoon: "tarde",
      evening: "noite",
      night: "madrugada"
    },
    wide: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "manh\xE3",
      afternoon: "tarde",
      evening: "noite",
      night: "madrugada"
    }
  };
  var formattingDayPeriodValues6 = {
    narrow: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "da manh\xE3",
      afternoon: "da tarde",
      evening: "da noite",
      night: "da madrugada"
    },
    abbreviated: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "da manh\xE3",
      afternoon: "da tarde",
      evening: "da noite",
      night: "da madrugada"
    },
    wide: {
      am: "AM",
      pm: "PM",
      midnight: "meia-noite",
      noon: "meio-dia",
      morning: "da manh\xE3",
      afternoon: "da tarde",
      evening: "da noite",
      night: "da madrugada"
    }
  };
  var ordinalNumber7 = (dirtyNumber, _options) => {
    const number = Number(dirtyNumber);
    return number + "\xBA";
  };
  var localize7 = {
    ordinalNumber: ordinalNumber7,
    era: buildLocalizeFn({
      values: eraValues7,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues7,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues7,
      defaultWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues7,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues7,
      defaultWidth: "wide",
      formattingValues: formattingDayPeriodValues6,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/pt/_lib/match.js
  var matchOrdinalNumberPattern7 = /^(\d+)(º|ª)?/i;
  var parseOrdinalNumberPattern7 = /\d+/i;
  var matchEraPatterns7 = {
    narrow: /^(ac|dc|a|d)/i,
    abbreviated: /^(a\.?\s?c\.?|a\.?\s?e\.?\s?c\.?|d\.?\s?c\.?|e\.?\s?c\.?)/i,
    wide: /^(antes de cristo|antes da era comum|depois de cristo|era comum)/i
  };
  var parseEraPatterns7 = {
    any: [/^ac/i, /^dc/i],
    wide: [
      /^(antes de cristo|antes da era comum)/i,
      /^(depois de cristo|era comum)/i
    ]
  };
  var matchQuarterPatterns7 = {
    narrow: /^[1234]/i,
    abbreviated: /^T[1234]/i,
    wide: /^[1234](º|ª)? trimestre/i
  };
  var parseQuarterPatterns7 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns7 = {
    narrow: /^[jfmasond]/i,
    abbreviated: /^(jan|fev|mar|abr|mai|jun|jul|ago|set|out|nov|dez)/i,
    wide: /^(janeiro|fevereiro|março|abril|maio|junho|julho|agosto|setembro|outubro|novembro|dezembro)/i
  };
  var parseMonthPatterns7 = {
    narrow: [
      /^j/i,
      /^f/i,
      /^m/i,
      /^a/i,
      /^m/i,
      /^j/i,
      /^j/i,
      /^a/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ],
    any: [
      /^ja/i,
      /^f/i,
      /^mar/i,
      /^ab/i,
      /^mai/i,
      /^jun/i,
      /^jul/i,
      /^ag/i,
      /^s/i,
      /^o/i,
      /^n/i,
      /^d/i
    ]
  };
  var matchDayPatterns7 = {
    narrow: /^[dstq]/i,
    short: /^(dom|seg|ter|qua|qui|sex|s[áa]b)/i,
    abbreviated: /^(dom|seg|ter|qua|qui|sex|s[áa]b)/i,
    wide: /^(domingo|segunda-?\s?feira|terça-?\s?feira|quarta-?\s?feira|quinta-?\s?feira|sexta-?\s?feira|s[áa]bado)/i
  };
  var parseDayPatterns7 = {
    narrow: [/^d/i, /^s/i, /^t/i, /^q/i, /^q/i, /^s/i, /^s/i],
    any: [/^d/i, /^seg/i, /^t/i, /^qua/i, /^qui/i, /^sex/i, /^s[áa]/i]
  };
  var matchDayPeriodPatterns7 = {
    narrow: /^(a|p|meia-?\s?noite|meio-?\s?dia|(da) (manh[ãa]|tarde|noite|madrugada))/i,
    any: /^([ap]\.?\s?m\.?|meia-?\s?noite|meio-?\s?dia|(da) (manh[ãa]|tarde|noite|madrugada))/i
  };
  var parseDayPeriodPatterns7 = {
    any: {
      am: /^a/i,
      pm: /^p/i,
      midnight: /^meia/i,
      noon: /^meio/i,
      morning: /manh[ãa]/i,
      afternoon: /tarde/i,
      evening: /noite/i,
      night: /madrugada/i
    }
  };
  var match7 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern7,
      parsePattern: parseOrdinalNumberPattern7,
      valueCallback: (value) => parseInt(value, 10)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns7,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns7,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns7,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns7,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns7,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns7,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns7,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns7,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns7,
      defaultMatchWidth: "any",
      parsePatterns: parseDayPeriodPatterns7,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/pt.js
  var pt = {
    code: "pt",
    formatDistance: formatDistance7,
    formatLong: formatLong8,
    formatRelative: formatRelative7,
    localize: localize7,
    match: match7,
    options: {
      weekStartsOn: 0,
      firstWeekContainsDate: 4
    }
  };

  // node_modules/date-fns/locale/ru/_lib/formatDistance.js
  function declension(scheme, count) {
    if (scheme.one !== void 0 && count === 1) {
      return scheme.one;
    }
    const rem10 = count % 10;
    const rem100 = count % 100;
    if (rem10 === 1 && rem100 !== 11) {
      return scheme.singularNominative.replace("{{count}}", String(count));
    } else if (rem10 >= 2 && rem10 <= 4 && (rem100 < 10 || rem100 > 20)) {
      return scheme.singularGenitive.replace("{{count}}", String(count));
    } else {
      return scheme.pluralGenitive.replace("{{count}}", String(count));
    }
  }
  function buildLocalizeTokenFn(scheme) {
    return (count, options) => {
      if (options?.addSuffix) {
        if (options.comparison && options.comparison > 0) {
          if (scheme.future) {
            return declension(scheme.future, count);
          } else {
            return "\u0447\u0435\u0440\u0435\u0437 " + declension(scheme.regular, count);
          }
        } else {
          if (scheme.past) {
            return declension(scheme.past, count);
          } else {
            return declension(scheme.regular, count) + " \u043D\u0430\u0437\u0430\u0434";
          }
        }
      } else {
        return declension(scheme.regular, count);
      }
    };
  }
  var formatDistanceLocale8 = {
    lessThanXSeconds: buildLocalizeTokenFn({
      regular: {
        one: "\u043C\u0435\u043D\u044C\u0448\u0435 \u0441\u0435\u043A\u0443\u043D\u0434\u044B",
        singularNominative: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u044B",
        singularGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434",
        pluralGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434"
      },
      future: {
        one: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 \u0441\u0435\u043A\u0443\u043D\u0434\u0443",
        singularNominative: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u0443",
        singularGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u044B",
        pluralGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434"
      }
    }),
    xSeconds: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u0430",
        singularGenitive: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u044B",
        pluralGenitive: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434"
      },
      past: {
        singularNominative: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u0443 \u043D\u0430\u0437\u0430\u0434",
        singularGenitive: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u044B \u043D\u0430\u0437\u0430\u0434",
        pluralGenitive: "{{count}} \u0441\u0435\u043A\u0443\u043D\u0434 \u043D\u0430\u0437\u0430\u0434"
      },
      future: {
        singularNominative: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u0443",
        singularGenitive: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434\u044B",
        pluralGenitive: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u0441\u0435\u043A\u0443\u043D\u0434"
      }
    }),
    halfAMinute: (_count, options) => {
      if (options?.addSuffix) {
        if (options.comparison && options.comparison > 0) {
          return "\u0447\u0435\u0440\u0435\u0437 \u043F\u043E\u043B\u043C\u0438\u043D\u0443\u0442\u044B";
        } else {
          return "\u043F\u043E\u043B\u043C\u0438\u043D\u0443\u0442\u044B \u043D\u0430\u0437\u0430\u0434";
        }
      }
      return "\u043F\u043E\u043B\u043C\u0438\u043D\u0443\u0442\u044B";
    },
    lessThanXMinutes: buildLocalizeTokenFn({
      regular: {
        one: "\u043C\u0435\u043D\u044C\u0448\u0435 \u043C\u0438\u043D\u0443\u0442\u044B",
        singularNominative: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u043C\u0438\u043D\u0443\u0442\u044B",
        singularGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u043C\u0438\u043D\u0443\u0442",
        pluralGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435 {{count}} \u043C\u0438\u043D\u0443\u0442"
      },
      future: {
        one: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 \u043C\u0438\u043D\u0443\u0442\u0443",
        singularNominative: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442\u0443",
        singularGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442\u044B",
        pluralGenitive: "\u043C\u0435\u043D\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442"
      }
    }),
    xMinutes: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u043C\u0438\u043D\u0443\u0442\u0430",
        singularGenitive: "{{count}} \u043C\u0438\u043D\u0443\u0442\u044B",
        pluralGenitive: "{{count}} \u043C\u0438\u043D\u0443\u0442"
      },
      past: {
        singularNominative: "{{count}} \u043C\u0438\u043D\u0443\u0442\u0443 \u043D\u0430\u0437\u0430\u0434",
        singularGenitive: "{{count}} \u043C\u0438\u043D\u0443\u0442\u044B \u043D\u0430\u0437\u0430\u0434",
        pluralGenitive: "{{count}} \u043C\u0438\u043D\u0443\u0442 \u043D\u0430\u0437\u0430\u0434"
      },
      future: {
        singularNominative: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442\u0443",
        singularGenitive: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442\u044B",
        pluralGenitive: "\u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0438\u043D\u0443\u0442"
      }
    }),
    aboutXHours: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u043E\u043A\u043E\u043B\u043E {{count}} \u0447\u0430\u0441\u0430",
        singularGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u0447\u0430\u0441\u043E\u0432",
        pluralGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u0447\u0430\u0441\u043E\u0432"
      },
      future: {
        singularNominative: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u0447\u0430\u0441",
        singularGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u0447\u0430\u0441\u0430",
        pluralGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u0447\u0430\u0441\u043E\u0432"
      }
    }),
    xHours: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u0447\u0430\u0441",
        singularGenitive: "{{count}} \u0447\u0430\u0441\u0430",
        pluralGenitive: "{{count}} \u0447\u0430\u0441\u043E\u0432"
      }
    }),
    xDays: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u0434\u0435\u043D\u044C",
        singularGenitive: "{{count}} \u0434\u043D\u044F",
        pluralGenitive: "{{count}} \u0434\u043D\u0435\u0439"
      }
    }),
    aboutXWeeks: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043D\u0435\u0434\u0435\u043B\u0438",
        singularGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043D\u0435\u0434\u0435\u043B\u044C",
        pluralGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043D\u0435\u0434\u0435\u043B\u044C"
      },
      future: {
        singularNominative: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043D\u0435\u0434\u0435\u043B\u044E",
        singularGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043D\u0435\u0434\u0435\u043B\u0438",
        pluralGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043D\u0435\u0434\u0435\u043B\u044C"
      }
    }),
    xWeeks: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u043D\u0435\u0434\u0435\u043B\u044F",
        singularGenitive: "{{count}} \u043D\u0435\u0434\u0435\u043B\u0438",
        pluralGenitive: "{{count}} \u043D\u0435\u0434\u0435\u043B\u044C"
      }
    }),
    aboutXMonths: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043C\u0435\u0441\u044F\u0446\u0430",
        singularGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043C\u0435\u0441\u044F\u0446\u0435\u0432",
        pluralGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043C\u0435\u0441\u044F\u0446\u0435\u0432"
      },
      future: {
        singularNominative: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0435\u0441\u044F\u0446",
        singularGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0435\u0441\u044F\u0446\u0430",
        pluralGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043C\u0435\u0441\u044F\u0446\u0435\u0432"
      }
    }),
    xMonths: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u043C\u0435\u0441\u044F\u0446",
        singularGenitive: "{{count}} \u043C\u0435\u0441\u044F\u0446\u0430",
        pluralGenitive: "{{count}} \u043C\u0435\u0441\u044F\u0446\u0435\u0432"
      }
    }),
    aboutXYears: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u043E\u043A\u043E\u043B\u043E {{count}} \u0433\u043E\u0434\u0430",
        singularGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043B\u0435\u0442",
        pluralGenitive: "\u043E\u043A\u043E\u043B\u043E {{count}} \u043B\u0435\u0442"
      },
      future: {
        singularNominative: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434",
        singularGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434\u0430",
        pluralGenitive: "\u043F\u0440\u0438\u0431\u043B\u0438\u0437\u0438\u0442\u0435\u043B\u044C\u043D\u043E \u0447\u0435\u0440\u0435\u0437 {{count}} \u043B\u0435\u0442"
      }
    }),
    xYears: buildLocalizeTokenFn({
      regular: {
        singularNominative: "{{count}} \u0433\u043E\u0434",
        singularGenitive: "{{count}} \u0433\u043E\u0434\u0430",
        pluralGenitive: "{{count}} \u043B\u0435\u0442"
      }
    }),
    overXYears: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u0431\u043E\u043B\u044C\u0448\u0435 {{count}} \u0433\u043E\u0434\u0430",
        singularGenitive: "\u0431\u043E\u043B\u044C\u0448\u0435 {{count}} \u043B\u0435\u0442",
        pluralGenitive: "\u0431\u043E\u043B\u044C\u0448\u0435 {{count}} \u043B\u0435\u0442"
      },
      future: {
        singularNominative: "\u0431\u043E\u043B\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434",
        singularGenitive: "\u0431\u043E\u043B\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434\u0430",
        pluralGenitive: "\u0431\u043E\u043B\u044C\u0448\u0435, \u0447\u0435\u043C \u0447\u0435\u0440\u0435\u0437 {{count}} \u043B\u0435\u0442"
      }
    }),
    almostXYears: buildLocalizeTokenFn({
      regular: {
        singularNominative: "\u043F\u043E\u0447\u0442\u0438 {{count}} \u0433\u043E\u0434",
        singularGenitive: "\u043F\u043E\u0447\u0442\u0438 {{count}} \u0433\u043E\u0434\u0430",
        pluralGenitive: "\u043F\u043E\u0447\u0442\u0438 {{count}} \u043B\u0435\u0442"
      },
      future: {
        singularNominative: "\u043F\u043E\u0447\u0442\u0438 \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434",
        singularGenitive: "\u043F\u043E\u0447\u0442\u0438 \u0447\u0435\u0440\u0435\u0437 {{count}} \u0433\u043E\u0434\u0430",
        pluralGenitive: "\u043F\u043E\u0447\u0442\u0438 \u0447\u0435\u0440\u0435\u0437 {{count}} \u043B\u0435\u0442"
      }
    })
  };
  var formatDistance8 = (token, count, options) => {
    return formatDistanceLocale8[token](count, options);
  };

  // node_modules/date-fns/locale/ru/_lib/formatLong.js
  var dateFormats9 = {
    full: "EEEE, d MMMM y '\u0433.'",
    long: "d MMMM y '\u0433.'",
    medium: "d MMM y '\u0433.'",
    short: "dd.MM.y"
  };
  var timeFormats9 = {
    full: "H:mm:ss zzzz",
    long: "H:mm:ss z",
    medium: "H:mm:ss",
    short: "H:mm"
  };
  var dateTimeFormats9 = {
    any: "{{date}}, {{time}}"
  };
  var formatLong9 = {
    date: buildFormatLongFn({
      formats: dateFormats9,
      defaultWidth: "full"
    }),
    time: buildFormatLongFn({
      formats: timeFormats9,
      defaultWidth: "full"
    }),
    dateTime: buildFormatLongFn({
      formats: dateTimeFormats9,
      defaultWidth: "any"
    })
  };

  // node_modules/date-fns/locale/ru/_lib/formatRelative.js
  var accusativeWeekdays = [
    "\u0432\u043E\u0441\u043A\u0440\u0435\u0441\u0435\u043D\u044C\u0435",
    "\u043F\u043E\u043D\u0435\u0434\u0435\u043B\u044C\u043D\u0438\u043A",
    "\u0432\u0442\u043E\u0440\u043D\u0438\u043A",
    "\u0441\u0440\u0435\u0434\u0443",
    "\u0447\u0435\u0442\u0432\u0435\u0440\u0433",
    "\u043F\u044F\u0442\u043D\u0438\u0446\u0443",
    "\u0441\u0443\u0431\u0431\u043E\u0442\u0443"
  ];
  function lastWeek2(day) {
    const weekday = accusativeWeekdays[day];
    switch (day) {
      case 0:
        return "'\u0432 \u043F\u0440\u043E\u0448\u043B\u043E\u0435 " + weekday + " \u0432' p";
      case 1:
      case 2:
      case 4:
        return "'\u0432 \u043F\u0440\u043E\u0448\u043B\u044B\u0439 " + weekday + " \u0432' p";
      case 3:
      case 5:
      case 6:
        return "'\u0432 \u043F\u0440\u043E\u0448\u043B\u0443\u044E " + weekday + " \u0432' p";
    }
  }
  function thisWeek2(day) {
    const weekday = accusativeWeekdays[day];
    if (day === 2) {
      return "'\u0432\u043E " + weekday + " \u0432' p";
    } else {
      return "'\u0432 " + weekday + " \u0432' p";
    }
  }
  function nextWeek2(day) {
    const weekday = accusativeWeekdays[day];
    switch (day) {
      case 0:
        return "'\u0432 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0435\u0435 " + weekday + " \u0432' p";
      case 1:
      case 2:
      case 4:
        return "'\u0432 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0438\u0439 " + weekday + " \u0432' p";
      case 3:
      case 5:
      case 6:
        return "'\u0432 \u0441\u043B\u0435\u0434\u0443\u044E\u0449\u0443\u044E " + weekday + " \u0432' p";
    }
  }
  var formatRelativeLocale8 = {
    lastWeek: (date, baseDate, options) => {
      const day = date.getDay();
      if (isSameWeek(date, baseDate, options)) {
        return thisWeek2(day);
      } else {
        return lastWeek2(day);
      }
    },
    yesterday: "'\u0432\u0447\u0435\u0440\u0430 \u0432' p",
    today: "'\u0441\u0435\u0433\u043E\u0434\u043D\u044F \u0432' p",
    tomorrow: "'\u0437\u0430\u0432\u0442\u0440\u0430 \u0432' p",
    nextWeek: (date, baseDate, options) => {
      const day = date.getDay();
      if (isSameWeek(date, baseDate, options)) {
        return thisWeek2(day);
      } else {
        return nextWeek2(day);
      }
    },
    other: "P"
  };
  var formatRelative8 = (token, date, baseDate, options) => {
    const format = formatRelativeLocale8[token];
    if (typeof format === "function") {
      return format(date, baseDate, options);
    }
    return format;
  };

  // node_modules/date-fns/locale/ru/_lib/localize.js
  var eraValues8 = {
    narrow: ["\u0434\u043E \u043D.\u044D.", "\u043D.\u044D."],
    abbreviated: ["\u0434\u043E \u043D. \u044D.", "\u043D. \u044D."],
    wide: ["\u0434\u043E \u043D\u0430\u0448\u0435\u0439 \u044D\u0440\u044B", "\u043D\u0430\u0448\u0435\u0439 \u044D\u0440\u044B"]
  };
  var quarterValues8 = {
    narrow: ["1", "2", "3", "4"],
    abbreviated: ["1-\u0439 \u043A\u0432.", "2-\u0439 \u043A\u0432.", "3-\u0439 \u043A\u0432.", "4-\u0439 \u043A\u0432."],
    wide: ["1-\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B", "2-\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B", "3-\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B", "4-\u0439 \u043A\u0432\u0430\u0440\u0442\u0430\u043B"]
  };
  var monthValues8 = {
    narrow: ["\u042F", "\u0424", "\u041C", "\u0410", "\u041C", "\u0418", "\u0418", "\u0410", "\u0421", "\u041E", "\u041D", "\u0414"],
    abbreviated: [
      "\u044F\u043D\u0432.",
      "\u0444\u0435\u0432.",
      "\u043C\u0430\u0440\u0442",
      "\u0430\u043F\u0440.",
      "\u043C\u0430\u0439",
      "\u0438\u044E\u043D\u044C",
      "\u0438\u044E\u043B\u044C",
      "\u0430\u0432\u0433.",
      "\u0441\u0435\u043D\u0442.",
      "\u043E\u043A\u0442.",
      "\u043D\u043E\u044F\u0431.",
      "\u0434\u0435\u043A."
    ],
    wide: [
      "\u044F\u043D\u0432\u0430\u0440\u044C",
      "\u0444\u0435\u0432\u0440\u0430\u043B\u044C",
      "\u043C\u0430\u0440\u0442",
      "\u0430\u043F\u0440\u0435\u043B\u044C",
      "\u043C\u0430\u0439",
      "\u0438\u044E\u043D\u044C",
      "\u0438\u044E\u043B\u044C",
      "\u0430\u0432\u0433\u0443\u0441\u0442",
      "\u0441\u0435\u043D\u0442\u044F\u0431\u0440\u044C",
      "\u043E\u043A\u0442\u044F\u0431\u0440\u044C",
      "\u043D\u043E\u044F\u0431\u0440\u044C",
      "\u0434\u0435\u043A\u0430\u0431\u0440\u044C"
    ]
  };
  var formattingMonthValues2 = {
    narrow: ["\u042F", "\u0424", "\u041C", "\u0410", "\u041C", "\u0418", "\u0418", "\u0410", "\u0421", "\u041E", "\u041D", "\u0414"],
    abbreviated: [
      "\u044F\u043D\u0432.",
      "\u0444\u0435\u0432.",
      "\u043C\u0430\u0440.",
      "\u0430\u043F\u0440.",
      "\u043C\u0430\u044F",
      "\u0438\u044E\u043D.",
      "\u0438\u044E\u043B.",
      "\u0430\u0432\u0433.",
      "\u0441\u0435\u043D\u0442.",
      "\u043E\u043A\u0442.",
      "\u043D\u043E\u044F\u0431.",
      "\u0434\u0435\u043A."
    ],
    wide: [
      "\u044F\u043D\u0432\u0430\u0440\u044F",
      "\u0444\u0435\u0432\u0440\u0430\u043B\u044F",
      "\u043C\u0430\u0440\u0442\u0430",
      "\u0430\u043F\u0440\u0435\u043B\u044F",
      "\u043C\u0430\u044F",
      "\u0438\u044E\u043D\u044F",
      "\u0438\u044E\u043B\u044F",
      "\u0430\u0432\u0433\u0443\u0441\u0442\u0430",
      "\u0441\u0435\u043D\u0442\u044F\u0431\u0440\u044F",
      "\u043E\u043A\u0442\u044F\u0431\u0440\u044F",
      "\u043D\u043E\u044F\u0431\u0440\u044F",
      "\u0434\u0435\u043A\u0430\u0431\u0440\u044F"
    ]
  };
  var dayValues8 = {
    narrow: ["\u0412", "\u041F", "\u0412", "\u0421", "\u0427", "\u041F", "\u0421"],
    short: ["\u0432\u0441", "\u043F\u043D", "\u0432\u0442", "\u0441\u0440", "\u0447\u0442", "\u043F\u0442", "\u0441\u0431"],
    abbreviated: ["\u0432\u0441\u043A", "\u043F\u043D\u0434", "\u0432\u0442\u0440", "\u0441\u0440\u0434", "\u0447\u0442\u0432", "\u043F\u0442\u043D", "\u0441\u0443\u0431"],
    wide: [
      "\u0432\u043E\u0441\u043A\u0440\u0435\u0441\u0435\u043D\u044C\u0435",
      "\u043F\u043E\u043D\u0435\u0434\u0435\u043B\u044C\u043D\u0438\u043A",
      "\u0432\u0442\u043E\u0440\u043D\u0438\u043A",
      "\u0441\u0440\u0435\u0434\u0430",
      "\u0447\u0435\u0442\u0432\u0435\u0440\u0433",
      "\u043F\u044F\u0442\u043D\u0438\u0446\u0430",
      "\u0441\u0443\u0431\u0431\u043E\u0442\u0430"
    ]
  };
  var dayPeriodValues8 = {
    narrow: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D.",
      noon: "\u043F\u043E\u043B\u0434.",
      morning: "\u0443\u0442\u0440\u043E",
      afternoon: "\u0434\u0435\u043D\u044C",
      evening: "\u0432\u0435\u0447.",
      night: "\u043D\u043E\u0447\u044C"
    },
    abbreviated: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D.",
      noon: "\u043F\u043E\u043B\u0434.",
      morning: "\u0443\u0442\u0440\u043E",
      afternoon: "\u0434\u0435\u043D\u044C",
      evening: "\u0432\u0435\u0447.",
      night: "\u043D\u043E\u0447\u044C"
    },
    wide: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D\u043E\u0447\u044C",
      noon: "\u043F\u043E\u043B\u0434\u0435\u043D\u044C",
      morning: "\u0443\u0442\u0440\u043E",
      afternoon: "\u0434\u0435\u043D\u044C",
      evening: "\u0432\u0435\u0447\u0435\u0440",
      night: "\u043D\u043E\u0447\u044C"
    }
  };
  var formattingDayPeriodValues7 = {
    narrow: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D.",
      noon: "\u043F\u043E\u043B\u0434.",
      morning: "\u0443\u0442\u0440\u0430",
      afternoon: "\u0434\u043D\u044F",
      evening: "\u0432\u0435\u0447.",
      night: "\u043D\u043E\u0447\u0438"
    },
    abbreviated: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D.",
      noon: "\u043F\u043E\u043B\u0434.",
      morning: "\u0443\u0442\u0440\u0430",
      afternoon: "\u0434\u043D\u044F",
      evening: "\u0432\u0435\u0447.",
      night: "\u043D\u043E\u0447\u0438"
    },
    wide: {
      am: "\u0414\u041F",
      pm: "\u041F\u041F",
      midnight: "\u043F\u043E\u043B\u043D\u043E\u0447\u044C",
      noon: "\u043F\u043E\u043B\u0434\u0435\u043D\u044C",
      morning: "\u0443\u0442\u0440\u0430",
      afternoon: "\u0434\u043D\u044F",
      evening: "\u0432\u0435\u0447\u0435\u0440\u0430",
      night: "\u043D\u043E\u0447\u0438"
    }
  };
  var ordinalNumber8 = (dirtyNumber, options) => {
    const number = Number(dirtyNumber);
    const unit = options?.unit;
    let suffix;
    if (unit === "date") {
      suffix = "-\u0435";
    } else if (unit === "week" || unit === "minute" || unit === "second") {
      suffix = "-\u044F";
    } else {
      suffix = "-\u0439";
    }
    return number + suffix;
  };
  var localize8 = {
    ordinalNumber: ordinalNumber8,
    era: buildLocalizeFn({
      values: eraValues8,
      defaultWidth: "wide"
    }),
    quarter: buildLocalizeFn({
      values: quarterValues8,
      defaultWidth: "wide",
      argumentCallback: (quarter) => quarter - 1
    }),
    month: buildLocalizeFn({
      values: monthValues8,
      defaultWidth: "wide",
      formattingValues: formattingMonthValues2,
      defaultFormattingWidth: "wide"
    }),
    day: buildLocalizeFn({
      values: dayValues8,
      defaultWidth: "wide"
    }),
    dayPeriod: buildLocalizeFn({
      values: dayPeriodValues8,
      defaultWidth: "any",
      formattingValues: formattingDayPeriodValues7,
      defaultFormattingWidth: "wide"
    })
  };

  // node_modules/date-fns/locale/ru/_lib/match.js
  var matchOrdinalNumberPattern8 = /^(\d+)(-?(е|я|й|ое|ье|ая|ья|ый|ой|ий|ый))?/i;
  var parseOrdinalNumberPattern8 = /\d+/i;
  var matchEraPatterns8 = {
    narrow: /^((до )?н\.?\s?э\.?)/i,
    abbreviated: /^((до )?н\.?\s?э\.?)/i,
    wide: /^(до нашей эры|нашей эры|наша эра)/i
  };
  var parseEraPatterns8 = {
    any: [/^д/i, /^н/i]
  };
  var matchQuarterPatterns8 = {
    narrow: /^[1234]/i,
    abbreviated: /^[1234](-?[ыои]?й?)? кв.?/i,
    wide: /^[1234](-?[ыои]?й?)? квартал/i
  };
  var parseQuarterPatterns8 = {
    any: [/1/i, /2/i, /3/i, /4/i]
  };
  var matchMonthPatterns8 = {
    narrow: /^[яфмаисонд]/i,
    abbreviated: /^(янв|фев|март?|апр|ма[йя]|июн[ья]?|июл[ья]?|авг|сент?|окт|нояб?|дек)\.?/i,
    wide: /^(январ[ья]|феврал[ья]|марта?|апрел[ья]|ма[йя]|июн[ья]|июл[ья]|августа?|сентябр[ья]|октябр[ья]|октябр[ья]|ноябр[ья]|декабр[ья])/i
  };
  var parseMonthPatterns8 = {
    narrow: [
      /^я/i,
      /^ф/i,
      /^м/i,
      /^а/i,
      /^м/i,
      /^и/i,
      /^и/i,
      /^а/i,
      /^с/i,
      /^о/i,
      /^н/i,
      /^я/i
    ],
    any: [
      /^я/i,
      /^ф/i,
      /^мар/i,
      /^ап/i,
      /^ма[йя]/i,
      /^июн/i,
      /^июл/i,
      /^ав/i,
      /^с/i,
      /^о/i,
      /^н/i,
      /^д/i
    ]
  };
  var matchDayPatterns8 = {
    narrow: /^[впсч]/i,
    short: /^(вс|во|пн|по|вт|ср|чт|че|пт|пя|сб|су)\.?/i,
    abbreviated: /^(вск|вос|пнд|пон|втр|вто|срд|сре|чтв|чет|птн|пят|суб).?/i,
    wide: /^(воскресень[ея]|понедельника?|вторника?|сред[аы]|четверга?|пятниц[аы]|суббот[аы])/i
  };
  var parseDayPatterns8 = {
    narrow: [/^в/i, /^п/i, /^в/i, /^с/i, /^ч/i, /^п/i, /^с/i],
    any: [/^в[ос]/i, /^п[он]/i, /^в/i, /^ср/i, /^ч/i, /^п[ят]/i, /^с[уб]/i]
  };
  var matchDayPeriodPatterns8 = {
    narrow: /^([дп]п|полн\.?|полд\.?|утр[оа]|день|дня|веч\.?|ноч[ьи])/i,
    abbreviated: /^([дп]п|полн\.?|полд\.?|утр[оа]|день|дня|веч\.?|ноч[ьи])/i,
    wide: /^([дп]п|полночь|полдень|утр[оа]|день|дня|вечера?|ноч[ьи])/i
  };
  var parseDayPeriodPatterns8 = {
    any: {
      am: /^дп/i,
      pm: /^пп/i,
      midnight: /^полн/i,
      noon: /^полд/i,
      morning: /^у/i,
      afternoon: /^д[ен]/i,
      evening: /^в/i,
      night: /^н/i
    }
  };
  var match8 = {
    ordinalNumber: buildMatchPatternFn({
      matchPattern: matchOrdinalNumberPattern8,
      parsePattern: parseOrdinalNumberPattern8,
      valueCallback: (value) => parseInt(value, 10)
    }),
    era: buildMatchFn({
      matchPatterns: matchEraPatterns8,
      defaultMatchWidth: "wide",
      parsePatterns: parseEraPatterns8,
      defaultParseWidth: "any"
    }),
    quarter: buildMatchFn({
      matchPatterns: matchQuarterPatterns8,
      defaultMatchWidth: "wide",
      parsePatterns: parseQuarterPatterns8,
      defaultParseWidth: "any",
      valueCallback: (index) => index + 1
    }),
    month: buildMatchFn({
      matchPatterns: matchMonthPatterns8,
      defaultMatchWidth: "wide",
      parsePatterns: parseMonthPatterns8,
      defaultParseWidth: "any"
    }),
    day: buildMatchFn({
      matchPatterns: matchDayPatterns8,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPatterns8,
      defaultParseWidth: "any"
    }),
    dayPeriod: buildMatchFn({
      matchPatterns: matchDayPeriodPatterns8,
      defaultMatchWidth: "wide",
      parsePatterns: parseDayPeriodPatterns8,
      defaultParseWidth: "any"
    })
  };

  // node_modules/date-fns/locale/ru.js
  var ru = {
    code: "ru",
    formatDistance: formatDistance8,
    formatLong: formatLong9,
    formatRelative: formatRelative8,
    localize: localize8,
    match: match8,
    options: {
      weekStartsOn: 1,
      firstWeekContainsDate: 1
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
    return template.replace(/\{(\w+)\}/g, (match9, name) => name in subs ? String(subs[name]) : match9);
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
      for (const match9 of template.matchAll(/\{(\w+)\}/g)) {
        const name = match9[1];
        const start = match9.index ?? 0;
        if (!(name in values)) continue;
        if (start > index) parts.push(template.slice(index, start));
        parts.push(values[name]);
        index = start + match9[0].length;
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
  var LOCALES = {
    ru,
    es,
    pt,
    fr,
    it,
    ja,
    de,
    en: enGB
  };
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
  var msg_downloadedInvoices = async function(invoices, supplier, recent) {
    await chrome.runtime.sendMessage({ action: 4 /* downloadedInvoices */, invoices, supplier, recent });
  };
  function parseDateI18nAdobe(dateStr, preferredLocales = ["ru", "en"]) {
    let cleaned = dateStr.replace(/г\.?\s*$/i, "").replace(/\s+/g, " ").trim();
    const formats = [
      "d MMM. yyyy",
      "d MMM yyyy",
      "d MMMM yyyy",
      "d. MMMM yyyy",
      // German format: "18. August 2025"
      "dd. MMMM yyyy",
      // German format: "18. August 2025" (with leading zero)
      "dd.MM.yyyy"
    ];
    const formatLocalDate = (date) => {
      const year = date.getFullYear();
      const month = String(date.getMonth() + 1).padStart(2, "0");
      const day = String(date.getDate()).padStart(2, "0");
      return `${year}-${month}-${day}`;
    };
    for (const lang of preferredLocales) {
      const locale = LOCALES[lang];
      if (!locale) continue;
      for (const fmt of formats) {
        try {
          const parsed = parse(cleaned, fmt, /* @__PURE__ */ new Date(), { locale });
          if (!isNaN(parsed.getTime())) {
            return formatLocalDate(parsed);
          }
        } catch {
        }
      }
      try {
        const noDot = cleaned.replace(/\.$/, "");
        const parsed = parse(noDot, "d MMM yyyy", /* @__PURE__ */ new Date(), { locale });
        if (!isNaN(parsed.getTime())) {
          return formatLocalDate(parsed);
        }
      } catch {
      }
    }
    const triedLocales = new Set(preferredLocales);
    for (const lang of Object.keys(LOCALES)) {
      if (triedLocales.has(lang)) continue;
      const locale = LOCALES[lang];
      for (const fmt of formats) {
        try {
          const parsed = parse(cleaned, fmt, /* @__PURE__ */ new Date(), { locale });
          if (!isNaN(parsed.getTime())) {
            return formatLocalDate(parsed);
          }
        } catch {
        }
      }
    }
    const fallback = new Date(cleaned);
    if (!isNaN(fallback.getTime())) {
      return formatLocalDate(fallback);
    }
    return formatLocalDate(/* @__PURE__ */ new Date());
  }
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
    const match9 = String(priceText ?? "").match(/\d+(?:[\s .,'’]\d{3})*(?:[.,]\d{1,2})?/);
    if (!match9) return NaN;
    const s = match9[0].replace(/[\s '’]/g, "");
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
  function showProgressBanner(message2, isComplete = false) {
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
      renderBannerBody(_progressBannerContent, message2, true);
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
      renderBannerBody(_progressBannerContent, message2, false);
    }
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message2) => {
      if (message2?.action !== "updateProgress" || message2.generic !== true) return false;
      if (typeof message2.text === "string" && message2.text) showProgressBanner(message2.text, message2.done === true);
      return false;
    });
  }
  var BANNER_STYLE = `
    @keyframes spin { to { transform: rotate(360deg); } }
    .banner-content { display: flex; align-items: center; justify-content: center; gap: 12px; }
    .spinner { width: 20px; height: 20px; border: 3px solid rgba(255,255,255,0.3); border-top-color: white; border-radius: 50%; animation: spin 1s linear infinite; }
    .banner-text { font-size: 15px; font-weight: 600; color: white; }
`;
  function renderBannerBody(container, message2, isComplete) {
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
    text.textContent = message2;
    body.appendChild(text);
    container.replaceChildren(style, body);
  }

  // src/shared/suppliers/linkedincom_content.js
  var SUPPLIER_KEY = "linkedincom";
  var DEFAULT_DECORATION = "com.linkedin.cab.achub.recipe.acHubInvoiceFullProjection-18";
  var PAGE_SIZE = 50;
  var MAX_ROWS = 1e3;
  var FALLBACK_MAX_PAGES = 100;
  var MENU_WAIT_MS = 1800;
  var SURFACE_WAIT_MS = 6e4;
  var MENU_DOWNLOAD_RE = /download|receipt|invoice|скачать|загрузить|квитанц|сч[её]т|herunterladen|rechnung|quittung|t[ée]l[ée]charger|facture|re[çc]u|descargar|factura|recibo|scaricare|fattura|ricevuta|baixar/i;
  var STRICT_DOWNLOAD_RE = /download|receipt|скачать|загрузить|квитанц|herunterladen|t[ée]l[ée]charger|descargar|scaricare|baixar/i;
  console.log("linkedincom");
  function tryParseLocalizedDate(raw) {
    if (!raw) return null;
    const cleaned = String(raw).trim();
    for (const fn of [parseDateI18nAdobe, parseDateI18n]) {
      try {
        const d = fn(cleaned);
        if (d && !d.includes("NaN")) return d;
      } catch {
      }
    }
    return null;
  }
  function getCsrfToken() {
    const m = document.cookie.match(/JSESSIONID="?([^";]+)"?/);
    if (m) return m[1];
    const meta = document.querySelector('meta[name="csrf-token"]');
    return meta?.getAttribute("content") || "";
  }
  function makeLinkedInHeaders(csrfToken) {
    return {
      "csrf-token": csrfToken,
      "x-restli-protocol-version": "2.0.0"
    };
  }
  function decodeAcHubAccountContext(cookieString = document.cookie) {
    const m = (cookieString || "").match(/li_ep_auth_context=([^;]+)/);
    if (!m) return null;
    let raw = m[1];
    try {
      raw = decodeURIComponent(raw);
    } catch {
    }
    try {
      let b64 = raw.replace(/-/g, "+").replace(/_/g, "/");
      while (b64.length % 4) b64 += "=";
      const decoder = typeof atob === "function" ? atob : (s) => Buffer.from(s, "base64").toString("binary");
      const decoded = decoder(b64);
      const aid = decoded.match(/aid=(\d+)/);
      if (!aid) return null;
      const iid = decoded.match(/iid=(\d+)/);
      return { accountId: aid[1], instanceId: iid ? iid[1] : null };
    } catch {
      return null;
    }
  }
  function getLiLang() {
    const lang = typeof navigator !== "undefined" && navigator.language || "en-US";
    return lang.replace("-", "_");
  }
  function makeApiHeaders(csrfToken) {
    const headers = {
      "csrf-token": csrfToken,
      "x-restli-protocol-version": "2.0.0",
      accept: "application/vnd.linkedin.normalized+json+2.1",
      "x-li-lang": getLiLang()
    };
    const ctx = decodeAcHubAccountContext();
    if (ctx) {
      headers["x-li-ac-hub-account-urn"] = `urn:li:acHubAccount:${ctx.accountId}`;
      if (ctx.instanceId) {
        headers["x-li-ac-hub-app-instance-urn"] = `urn:li:acHubApplicationInstance:(urn:li:acHubAccount:${ctx.accountId},${ctx.instanceId})`;
      }
    }
    return headers;
  }
  function epochToIso(value) {
    if (value == null) return null;
    let n = typeof value === "string" ? Number(value) : value;
    if (typeof n !== "number" || !Number.isFinite(n) || n <= 0) return null;
    if (n < 1e12) n *= 1e3;
    const d = new Date(n);
    if (Number.isNaN(d.getTime())) return null;
    return d.toISOString().split("T")[0];
  }
  function extractCustomerUrnFromHtml(html) {
    if (!html || typeof html !== "string") return null;
    const plainMatches = [...html.matchAll(/urn:li:acHubCustomer:\d+/g)].map((m) => m[0]);
    const idx = html.indexOf("acHubApiInvoices");
    if (idx >= 0) {
      const windowSlice = html.slice(idx, idx + 1200);
      const nearEnc = windowSlice.match(/urn%3Ali%3AacHubCustomer%3A(\d+)/i);
      if (nearEnc) return `urn:li:acHubCustomer:${nearEnc[1]}`;
      const nearPlain = windowSlice.match(/urn:li:acHubCustomer:\d+/);
      if (nearPlain) return nearPlain[0];
    }
    if (plainMatches.length) return plainMatches[0];
    const encGlobal = html.match(/urn%3Ali%3AacHubCustomer%3A(\d+)/i);
    if (encGlobal) return `urn:li:acHubCustomer:${encGlobal[1]}`;
    return null;
  }
  function extractInvoiceDecorationIdFromHtml(html) {
    if (!html || typeof html !== "string") return DEFAULT_DECORATION;
    const m = html.match(/acHubInvoiceFullProjection-(\d+)/);
    return m ? `com.linkedin.cab.achub.recipe.acHubInvoiceFullProjection-${m[1]}` : DEFAULT_DECORATION;
  }
  function isLikelyInvoiceUrl(url) {
    if (!url || typeof url !== "string") return false;
    const s = url.trim();
    if (!/^https?:\/\//i.test(s)) return false;
    return /\.pdf(\?|#|$)/i.test(s) || /invoice/i.test(s) || /receipt/i.test(s) || /download/i.test(s);
  }
  function findHttpsPdfUrl(node, seen = /* @__PURE__ */ new WeakSet(), maxDepth = 40) {
    if (maxDepth <= 0 || node == null) return null;
    if (typeof node === "string") {
      const s = node.trim();
      if (isLikelyInvoiceUrl(s)) return s;
      return null;
    }
    if (typeof node !== "object") return null;
    if (seen.has(node)) return null;
    seen.add(node);
    if (Array.isArray(node)) {
      for (const item of node) {
        const u = findHttpsPdfUrl(item, seen, maxDepth - 1);
        if (u) return u;
      }
      return null;
    }
    for (const v of Object.values(node)) {
      const u = findHttpsPdfUrl(v, seen, maxDepth - 1);
      if (u) return u;
    }
    return null;
  }
  function structuredDateToIso(obj) {
    if (!obj || typeof obj !== "object") return null;
    const rec = (
      /** @type {Record<string, unknown>} */
      obj
    );
    const y = rec.year ?? rec.yearNum;
    const m = rec.month ?? rec.monthNum;
    const d = rec.day ?? rec.dayNum;
    if (y == null || m == null || d == null) return null;
    const yi = Number(y);
    const mi = Number(m);
    const di = Number(d);
    if (!Number.isFinite(yi) || !Number.isFinite(mi) || !Number.isFinite(di)) return null;
    return `${yi}-${String(mi).padStart(2, "0")}-${String(di).padStart(2, "0")}`;
  }
  function extractInvoiceNumberFromElement(element) {
    const direct = element.invoiceNumber ?? element.invoiceId ?? element.formattedInvoiceNumber ?? element.displayInvoiceNumber;
    if (direct != null && String(direct).trim()) return String(direct).trim();
    const urn = element.entityUrn || element.invoiceUrn;
    if (typeof urn === "string") {
      const m = urn.match(/(\d{6,})/);
      if (m) return m[1];
    }
    return "";
  }
  function extractPriceFromInvoiceElement(element) {
    const ta = element.totalAmount ?? element.amount ?? element.total;
    if (ta && typeof ta === "object") {
      const rec = (
        /** @type {Record<string, unknown>} */
        ta
      );
      const raw = rec.amount ?? rec.amountNumber ?? rec.value;
      if (typeof raw === "number" && !Number.isNaN(raw)) return raw;
      if (typeof raw === "string") {
        const p = parsePrice(raw);
        return Number.isFinite(p) ? p : 0;
      }
    }
    return 0;
  }
  function extractIssueDateIsoFromElement(element) {
    const iso = structuredDateToIso(
      /** @type {Record<string, unknown> | undefined} */
      element.issueDate
    ) || structuredDateToIso(
      /** @type {Record<string, unknown> | undefined} */
      element.invoiceDate
    );
    if (iso) return iso;
    const epochIso = epochToIso(element.issuedAt ?? element.invoicedAt ?? element.dueAt);
    if (epochIso) return epochIso;
    for (const v of Object.values(element)) {
      if (typeof v !== "string") continue;
      if (!/\d{4}/.test(v)) continue;
      try {
        const parsed = parseDateI18n(v);
        if (parsed && !parsed.includes("NaN")) return parsed;
      } catch {
      }
    }
    return null;
  }
  function extractReceiptUrlFromInvoice(element) {
    const receipts = element.transactionReceipts;
    if (!Array.isArray(receipts)) return null;
    for (const r of receipts) {
      if (!r || typeof r !== "object") continue;
      const rec = (
        /** @type {Record<string, unknown>} */
        r
      );
      const u = rec.receiptDownloadUrl ?? rec.downloadUrl;
      if (typeof u === "string" && /^https?:\/\//i.test(u)) return u;
    }
    return null;
  }
  function buildReceiptDownloadUrl(element, customerUrn) {
    const el = (
      /** @type {Record<string, unknown>} */
      element
    );
    const entityUrn = el.entityUrn || el["*invoice"] || el.invoiceUrn || "";
    if (typeof entityUrn !== "string" || !entityUrn) return null;
    const docElements = el.documents || el.invoiceDocuments;
    if (Array.isArray(docElements)) {
      for (const doc of docElements) {
        if (!doc || typeof doc !== "object") continue;
        const docUrn = doc.entityUrn || doc["*document"] || doc["*invoiceDocument"];
        if (typeof docUrn === "string" && docUrn) {
          return `/ac-hub-api/acHubApiInvoiceDocuments/${encodeURIComponent(docUrn)}?routingEntity=${encodeURIComponent(customerUrn)}`;
        }
      }
    }
    return `/ac-hub-api/acHubApiInvoiceDocuments?invoice=${encodeURIComponent(entityUrn)}&routingEntity=${encodeURIComponent(customerUrn)}&type=RECEIPT`;
  }
  function invoiceFromApiElement(element, customerUrn = "") {
    if (!element || typeof element !== "object" || Array.isArray(element)) return null;
    const el = (
      /** @type {Record<string, unknown>} */
      element
    );
    const id = extractInvoiceNumberFromElement(el);
    if (!id) return null;
    let url = extractReceiptUrlFromInvoice(el) || findHttpsPdfUrl(el);
    if (!url && customerUrn) {
      url = buildReceiptDownloadUrl(el, customerUrn);
    }
    if (!url) return null;
    let date = extractIssueDateIsoFromElement(el);
    const price = extractPriceFromInvoiceElement(el);
    if (!date) {
      date = (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
    }
    const fn = `${date}_linkedin_${price}_${id}.pdf`;
    return { url, fn, id, date, price };
  }
  async function prefetchPdfAsDataUrl(url, csrfToken) {
    try {
      const fullUrl = url.startsWith("/") ? `${window.location.origin}${url}` : url;
      const res = await fetch(fullUrl, {
        credentials: "include",
        headers: makeLinkedInHeaders(csrfToken)
      });
      if (!res.ok) {
        console.warn(`[linkedincom] PDF fetch ${res.status} for ${url}`);
        return null;
      }
      const contentType = res.headers.get("content-type") || "";
      if (contentType.includes("text/html") || contentType.includes("application/json")) {
        const text = await res.text();
        console.warn(`[linkedincom] Unexpected content-type "${contentType}" for receipt download. Body preview:`, text.slice(0, 500));
        return null;
      }
      const blob = await res.blob();
      if (blob.size < 200) {
        console.warn(`[linkedincom] PDF blob too small (${blob.size} bytes) for ${url}`);
        return null;
      }
      return await new Promise((resolve) => {
        const reader = new FileReader();
        reader.onloadend = () => resolve(
          /** @type {string} */
          reader.result
        );
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch (e) {
      console.warn("[linkedincom] prefetchPdfAsDataUrl error:", e);
      return null;
    }
  }
  function closeOpenMenus() {
    document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  }
  function snapshotAllHrefs() {
    const hrefs = /* @__PURE__ */ new Set();
    for (const a of document.querySelectorAll("a[href]")) {
      const h = a.getAttribute("href");
      if (h) hrefs.add(h);
    }
    return hrefs;
  }
  function extractUrlFromOpenMenu(preClickHrefs) {
    const toAbsolute = (href) => new URL(href, window.location.origin).toString();
    for (const menu of document.querySelectorAll('[role="menu"]')) {
      const rect = menu.getBoundingClientRect();
      if (rect.width < 10 || rect.height < 10) continue;
      for (const a of menu.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href") || "";
        if (!href || href === "#") continue;
        const txt = (a.textContent || "") + " " + (a.getAttribute("aria-label") || "");
        if (MENU_DOWNLOAD_RE.test(txt)) return toAbsolute(href);
      }
    }
    if (preClickHrefs) {
      for (const a of document.querySelectorAll("a[href]")) {
        const href = a.getAttribute("href") || "";
        if (!href || href === "#" || preClickHrefs.has(href)) continue;
        const txt = (a.textContent || "") + " " + (a.getAttribute("aria-label") || "");
        if (MENU_DOWNLOAD_RE.test(txt) || /ambry/i.test(href)) {
          return toAbsolute(href);
        }
      }
    }
    for (const a of document.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") || "";
      if (!href || href === "#") continue;
      const rect = a.getBoundingClientRect();
      if (rect.width === 0 || rect.height === 0) continue;
      const txt = (a.textContent || "") + " " + (a.getAttribute("aria-label") || "");
      if (STRICT_DOWNLOAD_RE.test(txt)) return toAbsolute(href);
    }
    return null;
  }
  function extractInvoiceRowsFromDom() {
    const reactiveRows = document.querySelectorAll('[role="row"].reactive-table__row');
    if (reactiveRows.length) return Array.from(reactiveRows);
    const rows = document.querySelectorAll("table tbody tr");
    if (rows.length) return Array.from(rows);
    const ariaRows = document.querySelectorAll('[role="row"]');
    const dataRows = Array.from(ariaRows).filter(
      (r) => r.querySelector('[role="cell"]') && !r.querySelector(".reactive-table__footer")
    );
    return dataRows;
  }
  function findActionsButton(row) {
    const direct = row.querySelector("[data-test-action-menu-trigger]");
    if (direct) return (
      /** @type {HTMLButtonElement} */
      direct
    );
    const btns = Array.from(row.querySelectorAll("button"));
    const byLabel = btns.find((b) => {
      const label = (b.getAttribute("aria-label") || "").toLowerCase();
      return /more actions|actions on|дополнительн|опци|aktion|optionen|opciones|azioni|op[çc][õo]es|action/.test(
        label
      ) || b.getAttribute("aria-haspopup") === "menu" || b.getAttribute("aria-haspopup") === "true";
    });
    return (
      /** @type {HTMLButtonElement | null} */
      byLabel || null
    );
  }
  function isInvoiceEntity(entity) {
    if (!entity || typeof entity !== "object" || Array.isArray(entity)) return false;
    const e = (
      /** @type {Record<string, unknown>} */
      entity
    );
    if (typeof e.invoiceNumber === "string" && e.invoiceNumber) return true;
    if (typeof e.$type === "string" && /AcHubInvoice$/.test(e.$type)) return true;
    if (Array.isArray(e.$recipeTypes) && e.$recipeTypes.some((t2) => /acHubInvoice/i.test(String(t2)))) {
      return true;
    }
    return false;
  }
  function getElementsFromInvoicesPayload(payload) {
    if (!payload || typeof payload !== "object") return [];
    const p = (
      /** @type {Record<string, unknown>} */
      payload
    );
    if (Array.isArray(p.elements)) return p.elements;
    const data = p.data;
    if (data && typeof data === "object") {
      const d = (
        /** @type {Record<string, unknown>} */
        data
      );
      if (Array.isArray(d.elements)) return d.elements;
    }
    if (Array.isArray(p.included)) {
      const invoices = p.included.filter(isInvoiceEntity);
      if (invoices.length) return invoices;
    }
    return [];
  }
  function getTotalFromInvoicesPayload(payload) {
    if (!payload || typeof payload !== "object") return null;
    const p = (
      /** @type {Record<string, unknown>} */
      payload
    );
    const paging = p.paging;
    if (paging && typeof paging === "object") {
      const total = (
        /** @type {Record<string, unknown>} */
        paging.total
      );
      if (typeof total === "number") return total;
    }
    const data = p.data;
    if (data && typeof data === "object") {
      const dPaging = (
        /** @type {Record<string, unknown>} */
        data.paging
      );
      if (dPaging && typeof dPaging === "object") {
        const total = (
          /** @type {Record<string, unknown>} */
          dPaging.total
        );
        if (typeof total === "number") return total;
      }
    }
    const meta = p.metadata;
    if (meta && typeof meta === "object") {
      const pg = (
        /** @type {Record<string, unknown>} */
        meta.paging
      );
      if (pg && typeof pg === "object") {
        const total = (
          /** @type {Record<string, unknown>} */
          pg.total
        );
        if (typeof total === "number") return total;
      }
    }
    return null;
  }
  async function fetchInvoicesPage(customerUrn, decorationId, start, count, csrfToken) {
    const params = new URLSearchParams({
      decorationId,
      count: String(count),
      customer: customerUrn,
      q: "billToCustomer",
      routingEntity: customerUrn,
      start: String(start)
    });
    const url = `/ac-hub-api/acHubApiInvoices?${params.toString()}`;
    const res = await fetch(url, {
      credentials: "include",
      headers: makeApiHeaders(csrfToken)
    });
    if (!res.ok) {
      throw new Error(`LinkedIn invoices API failed: ${res.status} ${res.statusText}`);
    }
    return (
      /** @type {unknown} */
      await res.json()
    );
  }
  function batchEntirelyOlderThanStart(elements, startDate) {
    if (!startDate || !elements.length) return false;
    for (const raw of elements) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const el = (
        /** @type {Record<string, unknown>} */
        raw
      );
      const d = extractIssueDateIsoFromElement(el);
      if (!d || d >= startDate) return false;
    }
    return true;
  }
  function batchContainsOlderThanStart(elements, startDate) {
    if (!startDate || !elements.length) return false;
    return elements.some((raw) => {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
      const el = (
        /** @type {Record<string, unknown>} */
        raw
      );
      const d = extractIssueDateIsoFromElement(el);
      return !!d && d < startDate;
    });
  }
  function matchCustomerUrn(text) {
    if (!text) return null;
    const direct = text.match(/urn:li:acHubCustomer:(\d+)/);
    if (direct) return `urn:li:acHubCustomer:${direct[1]}`;
    const customer = text.match(/urn:li:customer:(\d+)/);
    if (customer) return `urn:li:acHubCustomer:${customer[1]}`;
    return null;
  }
  async function fetchCustomerUrn(csrfToken) {
    const configUrl = "/ac-hub-api/acHubApiConfiguration?decorationId=com.linkedin.enterprise.achub.recipe.Configuration-11";
    try {
      const res = await fetch(configUrl, {
        credentials: "include",
        headers: makeApiHeaders(csrfToken)
      });
      if (res.ok) {
        const data = await res.json();
        const json = JSON.stringify(data);
        const urn = matchCustomerUrn(json);
        if (urn) {
          console.log("[linkedincom] Got customer URN from config API:", urn);
          return urn;
        }
        console.warn(
          "[linkedincom] config API ok but no customer URN in response. Body preview:",
          json.slice(0, 800)
        );
      } else {
        console.info(
          "[linkedincom] acHubApiConfiguration returned",
          res.status,
          "- falling back to page HTML for customer URN"
        );
      }
    } catch (e) {
      console.warn("[linkedincom] fetchCustomerUrn error:", e);
    }
    const html = document.documentElement?.innerHTML || "";
    const fromHtml = extractCustomerUrnFromHtml(html) || matchCustomerUrn(html);
    if (fromHtml) {
      console.log("[linkedincom] Got customer URN from HTML:", fromHtml);
    } else {
      console.warn("[linkedincom] No customer URN found in config API or page HTML");
    }
    return fromHtml;
  }
  async function main() {
    const href = window.location.href || "";
    if (!href.includes("/manage/purchases-payments/transactions")) {
      console.warn("[linkedincom] Not on transactions page:", href);
      return;
    }
    showProgressBanner(t("banner.processing", { portal: "LinkedIn" }), false);
    await waitForAccountParam();
    const hasSurface = await waitForTransactionsSurface();
    if (!hasSurface) {
      console.warn("[linkedincom] Transactions surface not found in time");
      showProgressBanner(t("banner.tableNotFound", { portal: "LinkedIn" }), true);
      await msg_downloadedInvoices([], SUPPLIER_KEY, 0);
      return;
    }
    const startDate = await getStartDate();
    const csrfToken = getCsrfToken();
    console.log("[linkedincom] CSRF token:", csrfToken ? "found" : "NOT FOUND");
    const decorationId = extractInvoiceDecorationIdFromHtml(
      document.documentElement?.innerHTML || ""
    );
    let finalInvoices = [];
    const customerUrn = await fetchCustomerUrn(csrfToken);
    if (customerUrn) {
      console.log("[linkedincom] Fetching invoices via API with URN:", customerUrn);
      showProgressBanner(t("banner.fetchingList", { portal: "LinkedIn" }), false);
      const apiInvoices = [];
      let start = 0;
      let total = null;
      try {
        while (start < MAX_ROWS) {
          const payload = await fetchInvoicesPage(
            customerUrn,
            decorationId,
            start,
            PAGE_SIZE,
            csrfToken
          );
          if (start === 0) {
            console.log("[linkedincom] First API page response keys:", Object.keys(payload || {}));
            const elements2 = getElementsFromInvoicesPayload(payload);
            if (elements2.length) {
              console.log("[linkedincom] First element keys:", Object.keys(elements2[0] || {}));
              console.log("[linkedincom] First element sample:", JSON.stringify(elements2[0]).slice(0, 1500));
            }
          }
          if (total == null) total = getTotalFromInvoicesPayload(payload);
          const elements = getElementsFromInvoicesPayload(payload);
          if (!elements.length) break;
          if (startDate && batchEntirelyOlderThanStart(elements, startDate)) break;
          const reachedStartDate = batchContainsOlderThanStart(elements, startDate);
          for (const raw of elements) {
            const inv = invoiceFromApiElement(raw, customerUrn);
            if (!inv) continue;
            if (startDate && inv.date < startDate) continue;
            apiInvoices.push(inv);
          }
          start += elements.length;
          if (reachedStartDate) break;
          if (elements.length < PAGE_SIZE) break;
          if (total != null && start >= total) break;
          await sleep(500);
        }
      } catch (e) {
        console.error("[linkedincom] API fetch error:", e);
      }
      console.log(`[linkedincom] API found ${apiInvoices.length} invoice(s) (before PDF prefetch)`);
      for (let i = 0; i < apiInvoices.length; i++) {
        const inv = apiInvoices[i];
        showProgressBanner(t("banner.downloadingReceipt", { current: i + 1, total: apiInvoices.length }), false);
        const dataUrl = await prefetchPdfAsDataUrl(inv.url, csrfToken);
        if (dataUrl) {
          inv.url = dataUrl;
        } else {
          console.warn(`[linkedincom] Could not prefetch PDF for ${inv.id}, trying full URL`);
          inv.url = inv.url.startsWith("/") ? `${window.location.origin}${inv.url}` : inv.url;
        }
        await sleep(300);
      }
      console.log(`[linkedincom] API invoices ready: ${apiInvoices.length}`);
      finalInvoices = apiInvoices;
    } else {
      console.warn("[linkedincom] Could not find acHubCustomer URN; using DOM fallback only");
    }
    if (!finalInvoices.length) {
      console.log("[linkedincom] API mode returned 0; trying DOM actions fallback with pagination");
      finalInvoices = await collectInvoicesFromDomWithPagination(startDate);
    }
    console.log(`[linkedincom] Collected ${finalInvoices.length} invoice(s)`);
    if (finalInvoices.length) {
      showProgressBanner(tn("banner.uploading", finalInvoices.length, { portal: "LinkedIn" }), false);
      msg_downloadInvoices(finalInvoices, SUPPLIER_KEY);
      return;
    }
    showProgressBanner(t("banner.none", { portal: "LinkedIn" }), true);
    await msg_downloadedInvoices([], SUPPLIER_KEY, 0);
  }
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((message2, sender, sendResponse) => {
      if (message2.action === "startProcessing") {
        console.log("[linkedincom_content.js] Starting invoice processing");
        sendResponse({ started: true });
        main().catch((error) => {
          console.error("[linkedincom_content.js]", error);
        });
        return false;
      }
      return false;
    });
  }
  async function waitForTransactionsSurface(timeoutMs = SURFACE_WAIT_MS) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const hasTable = !!document.querySelector("table");
      const hasRows = extractInvoiceRowsFromDom().length > 0;
      const hasCells = document.querySelectorAll('[role="cell"], td').length >= 6;
      const hasAnyMenuButtons = document.querySelectorAll('button[aria-haspopup="menu"], button[aria-expanded]').length >= 1;
      const hasInvoiceText = /(invoice|сч[её]т|facture|fattura|rechnung)/i.test(
        document.body?.innerText?.slice(0, 8e3) || ""
      );
      if (hasTable || hasRows || hasCells || hasAnyMenuButtons || hasInvoiceText) return true;
      await sleep(400);
    }
    return false;
  }
  var ACCOUNT_REDIRECT_FLAG = "tailride_li_account_redirected";
  async function waitForAccountParam(timeoutMs = 3e3) {
    const hasAccount = () => new URL(window.location.href).searchParams.has("account");
    if (hasAccount()) return true;
    let alreadyRedirected = false;
    try {
      alreadyRedirected = sessionStorage.getItem(ACCOUNT_REDIRECT_FLAG) === "1";
    } catch {
    }
    if (alreadyRedirected) return hasAccount();
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      if (hasAccount()) return true;
      const accountLink = Array.from(document.querySelectorAll('a[href*="account="]')).find(
        (a) => String(a.getAttribute("href") || "").includes("/manage/purchases-payments/transactions")
      );
      if (accountLink && accountLink.href) {
        try {
          sessionStorage.setItem(ACCOUNT_REDIRECT_FLAG, "1");
        } catch {
        }
        window.location.assign(accountLink.href);
        await sleep(1200);
        return hasAccount();
      }
      await sleep(400);
    }
    return hasAccount();
  }
  function getInvoiceRowDate(row) {
    const dateCell = row.querySelector("[data-test-date-cell]");
    if (dateCell) {
      const leaves = Array.from(dateCell.querySelectorAll("div")).filter(
        (d) => d.children.length === 0
      );
      for (const leaf of leaves) {
        const txt = (leaf.textContent || "").trim();
        if (txt && /\d{4}/.test(txt)) {
          const parsed = tryParseLocalizedDate(txt);
          if (parsed) return parsed;
        }
      }
    }
    const fullText = row.textContent || "";
    const dateMatch = fullText.match(/issue date\s+([A-Za-z]+\s+\d{1,2},?\s+\d{4})/i);
    const dateRaw = dateMatch ? dateMatch[1] : "";
    if (dateRaw) {
      const parsed = tryParseLocalizedDate(dateRaw);
      if (parsed) return parsed;
    }
    return (/* @__PURE__ */ new Date()).toISOString().split("T")[0];
  }
  function getInvoiceRowId(row) {
    const idEl = row.querySelector("[data-test-invoice-number-cell-text]");
    if (idEl) {
      const digits = (idEl.textContent || "").replace(/\D/g, "");
      if (digits.length >= 6) return digits;
    }
    const fullText = row.textContent || "";
    const idMatch = fullText.match(/invoice\s*number\s*(\d{6,})/i);
    return idMatch ? idMatch[1] : "";
  }
  function getInvoiceRowPrice(row) {
    const moneyEl = row.querySelector("[data-test-money-amount]");
    if (moneyEl) {
      const txt = (moneyEl.textContent || "").replace(/\u00a0/g, " ").trim();
      const m = txt.match(/[\d.,]+/);
      if (m) {
        const p = parsePrice(m[0]);
        if (Number.isFinite(p)) return p;
      }
    }
    const fullText = row.textContent || "";
    const priceMatch = fullText.match(/total\s+[($€£]*\s*([\d.,]+)/i) || fullText.match(/(?:[€£$₹]|USD|EUR|GBP)\s*([\d.,]+)/) || fullText.match(/([\d.,]+)\s*(?:[€£$₹]|USD|EUR|GBP)/);
    return priceMatch ? parsePrice(priceMatch[0]) || 0 : 0;
  }
  function parseInvoiceFromRow(row, startDate) {
    let cells = Array.from(row.querySelectorAll("td"));
    if (cells.length < 5) {
      cells = Array.from(row.querySelectorAll('[role="cell"]'));
    }
    if (cells.length < 5) return null;
    const date = getInvoiceRowDate(row);
    if (startDate && date < startDate) return null;
    const id = getInvoiceRowId(row);
    if (!id) return null;
    const price = getInvoiceRowPrice(row);
    const actionsBtn = findActionsButton(row);
    if (!actionsBtn) return null;
    return { date, id, price, actionsBtn };
  }
  function findNextButton() {
    const buttons = Array.from(document.querySelectorAll("button"));
    const textNext = buttons.find((btn) => {
      const t2 = ((btn.textContent || "").trim() + " " + (btn.getAttribute("aria-label") || "")).toLowerCase();
      const disabled = btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true";
      return !disabled && /\bnext\b/.test(t2);
    });
    if (textNext) return textNext;
    const nav = document.querySelector('nav[aria-label*="pagination" i], nav[aria-label*="page" i]');
    if (nav) {
      const candidates = Array.from(nav.querySelectorAll("button")).filter((btn) => {
        const disabled = btn.hasAttribute("disabled") || btn.getAttribute("aria-disabled") === "true";
        const current = btn.getAttribute("aria-current") === "true" || btn.getAttribute("aria-current") === "page";
        return !disabled && !current;
      });
      if (candidates.length) {
        const firstNumeric = candidates.find((b) => /^\d+$/.test((b.textContent || "").trim()));
        return firstNumeric || candidates[candidates.length - 1];
      }
    }
    return null;
  }
  function getFirstInvoiceIdOnPage() {
    const rows = extractInvoiceRowsFromDom();
    for (const row of rows) {
      const id = getInvoiceRowId(row);
      if (id) return id;
      const txt = row.textContent || "";
      const m = txt.match(/(\d{9,})/);
      if (m) return m[1];
    }
    return "";
  }
  async function waitForPageChange(previousFirstId, timeoutMs = 12e3) {
    const started = Date.now();
    while (Date.now() - started < timeoutMs) {
      const firstId = getFirstInvoiceIdOnPage();
      if (firstId && firstId !== previousFirstId) return true;
      await sleep(350);
    }
    return false;
  }
  function getTotalPagesFromUi() {
    const summaryEl = document.querySelector(".reactive-table__summary");
    let total = 0;
    if (summaryEl) {
      const nums = (summaryEl.textContent || "").match(/\d+/g);
      if (nums && nums.length) total = parseInt(nums[nums.length - 1], 10);
    }
    if (!total) {
      const paginationText = document.body?.innerText?.match(/showing\s+\d+-\d+\s+of\s+(\d+)/i);
      if (!paginationText) return null;
      total = parseInt(paginationText[1], 10);
    }
    const pageSelect = document.querySelector('select[aria-label*="page" i], [role="combobox"][aria-label*="page" i]');
    if (pageSelect) {
      const options = pageSelect.querySelectorAll("option");
      if (options.length) return options.length;
    }
    const pageButtons = document.querySelectorAll('nav[aria-label*="pagination" i] button, nav[aria-label*="page" i] button');
    let maxPage = 0;
    for (const btn of pageButtons) {
      const num = parseInt((btn.textContent || "").trim(), 10);
      if (num > maxPage) maxPage = num;
    }
    return maxPage || (total > 0 ? Math.ceil(total / 8) : null);
  }
  async function collectInvoicesFromDomWithPagination(startDate) {
    const invoices = [];
    const seenIds = /* @__PURE__ */ new Set();
    const seenUrls = /* @__PURE__ */ new Set();
    let page = 1;
    const totalPages = getTotalPagesFromUi();
    const maxPages = totalPages || FALLBACK_MAX_PAGES;
    console.log(`[linkedincom] Total pages from UI: ${totalPages}`);
    while (page <= maxPages) {
      const rows = extractInvoiceRowsFromDom();
      console.log(`[linkedincom] DOM page ${page}/${maxPages}: found ${rows.length} rows`);
      if (!rows.length) break;
      showProgressBanner(t("banner.readingPage", { portal: "LinkedIn", page, total: maxPages }), false);
      let allAlreadySeen = true;
      let reachedStartDate = false;
      for (const row of rows) {
        if (startDate && getInvoiceRowDate(row) < startDate) {
          reachedStartDate = true;
          break;
        }
        const parsed = parseInvoiceFromRow(row, startDate);
        if (!parsed) continue;
        if (seenIds.has(parsed.id)) continue;
        allAlreadySeen = false;
        seenIds.add(parsed.id);
        const preHrefs = snapshotAllHrefs();
        parsed.actionsBtn.click();
        await sleep(MENU_WAIT_MS);
        const url = extractUrlFromOpenMenu(preHrefs);
        closeOpenMenus();
        await sleep(250);
        if (!url) {
          console.log(`[linkedincom] No download URL for invoice ${parsed.id} from menu`);
          continue;
        }
        if (seenUrls.has(url)) {
          console.log(`[linkedincom] Duplicate URL for invoice ${parsed.id}, skipping`);
          continue;
        }
        seenUrls.add(url);
        console.log(`[linkedincom] Invoice ${parsed.id}: ${url.slice(0, 120)}`);
        invoices.push({
          url,
          fn: `${parsed.date}_linkedin_${parsed.price}_${parsed.id}.pdf`,
          id: parsed.id,
          date: parsed.date,
          price: parsed.price
        });
      }
      if (reachedStartDate) {
        console.log("[linkedincom] Reached invoice before startDate, stopping pagination");
        break;
      }
      if (allAlreadySeen) {
        console.log("[linkedincom] All invoices on this page already seen, stopping");
        break;
      }
      const nextBtn = findNextButton();
      if (!nextBtn) {
        console.log("[linkedincom] No next button found, stopping pagination");
        break;
      }
      const firstIdBefore = getFirstInvoiceIdOnPage();
      nextBtn.click();
      const changed = await waitForPageChange(firstIdBefore);
      if (!changed) {
        console.log("[linkedincom] Page did not change after clicking next");
        break;
      }
      page += 1;
      await sleep(600);
    }
    return invoices;
  }
})();
