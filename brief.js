/* Shared app code for the brief (index.html) and the Service Texts page
   (services.html, <body data-page="services">). */
(function () {
  "use strict";

  var app = document.getElementById("app");
  var dayCache = {};
  var index = null;
  var fastingData = null;
  var serviceOrder = [];
  var currentDate = null;
  var PAGE = document.body.getAttribute("data-page") || "brief";
  var renderDate = null;      // the day being rendered (for section links)
  var orthodoxLives = null;   // data/orthodox_lives.json (saints page)
  /* Each section of the brief opens on its own page in a new tab (like the
     fasting calendar), so long sections scroll as a normal page. */
  var SECTION_PAGES = { synaxarion: "saints", catechism: "catechism", parish: "parish", readings: "readings" };
  var PAGE_TITLES = { saints: "Saints Commemorated", catechism: "Catechism", parish: "Parish Events & Prayer List", readings: "Daily Bible Readings" };

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }

  function parseISODate(s) {
    var parts = s.split("-").map(Number);
    return new Date(parts[0], parts[1] - 1, parts[2]);
  }

  function formatISODate(d) {
    var y = d.getFullYear();
    var m = String(d.getMonth() + 1).padStart(2, "0");
    var day = String(d.getDate()).padStart(2, "0");
    return y + "-" + m + "-" + day;
  }

  function addDays(dateStr, n) {
    var d = parseISODate(dateStr);
    d.setDate(d.getDate() + n);
    return formatISODate(d);
  }

  // The calendar date in America/Chicago, used if data/index.json is stale
  // (the daily fetch last ran 2026-11-28, leaving "today" stuck).
  function clockToday() {
    return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  }
  function chicagoHour() {
    var parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", hour: "numeric", hourCycle: "h23" }).formatToParts(new Date());
    var h = parts.filter(function (p) { return p.type === "hour"; })[0];
    return h ? parseInt(h.value, 10) : 0;
  }
  function effectiveToday() {
    var clock = clockToday();
    if (index && index.available_dates && index.available_dates.indexOf(clock) !== -1) return clock;
    return index && index.today ? index.today : clock;
  }

  /* Vespers (and Litia, which follows it at a vigil) is served the evening
     before its liturgical day. Antiochian lists those texts on the evening's
     calendar page; we say so on the chip, e.g. "Great Vespers, Saturday
     evening, for Sunday, December 6". */
  function serviceDisplayLabel(label, dateStr) {
    if (!/vespers|litia|artoklasia/i.test(label || "")) return label;
    dateStr = dateStr || renderDate;
    if (!dateStr) return label;
    var fd = friendlyDate(dateStr);
    var next = addDays(dateStr, 1);
    var nd = friendlyDate(next);
    var nextShort = parseISODate(next).toLocaleDateString(undefined, { month: "long", day: "numeric" });
    return label + ", " + fd.weekday + " evening, for " + nd.weekday + ", " + nextShort;
  }

  function friendlyDate(dateStr) {
    var d = parseISODate(dateStr);
    var weekday = d.toLocaleDateString(undefined, { weekday: "long" });
    var rest = d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" });
    return { weekday: weekday, date: rest };
  }

  function formatEventTime(sqlDateTime) {
    if (!sqlDateTime) return "";
    var iso = sqlDateTime.replace(" ", "T");
    var d = new Date(iso);
    if (isNaN(d.getTime())) return "";
    var isMidnight = d.getHours() === 0 && d.getMinutes() === 0;
    if (isMidnight) return "All day";
    return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }

  function fetchJSON(url) {
    return fetch(url, { cache: "no-store" }).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status + " for " + url);
      return r.json();
    });
  }

  function loadIndex() {
    return fetchJSON("data/index.json").then(function (data) {
      index = data;
    });
  }

  var parish = null;
  function loadParish() {
    return fetchJSON("data/parish.json").then(function (d) { parish = d; }).catch(function () { parish = null; });
  }

  function loadDay(dateStr) {
    if (dayCache[dateStr]) return Promise.resolve(dayCache[dateStr]);
    return fetchJSON("data/days/" + dateStr + ".json").then(function (data) {
      dayCache[dateStr] = data;
      return data;
    });
  }

  function relativeStaleness(iso) {
    if (!iso) return "never";
    var then = new Date(iso).getTime();
    if (isNaN(then)) return "unknown";
    var diffH = Math.round((Date.now() - then) / 36e5);
    if (diffH < 1) return "just now";
    if (diffH < 24) return diffH + "h ago";
    var diffD = Math.round(diffH / 24);
    return diffD + "d ago";
  }

  function renderFeastSection(lit) {
    if (!lit || !lit.feasts || !lit.feasts.length) return "";
    var badge = "";
    var heading = "Recognizing";
    if (lit.great_feast) {
      heading = "Feast";
      var label = lit.great_feast.is_pascha ? "Pascha" : "Great Feast";
      badge = '<p class="great-feast-badge">&#10022; ' + esc(label) + "</p>";
    }
    return (
      "<section class=\"card\"><h2>" + esc(heading) + "</h2>" +
      badge +
      '<p class="feast-title">' +
      lit.feasts.map(esc).join(" &middot; ") +
      "</p></section>"
    );
  }

  /* A collapsible section: thin bar (title, optional one-line meta, chevron),
     collapsed by default. See wireCollapsibles(). */
  function renderCollapsible(id, title, meta, inner, extraClass, foot) {
    if (PAGE === "brief" && SECTION_PAGES[id]) return renderSectionLink(id, title, meta, extraClass);
    if (PAGE !== "brief") extraClass = (extraClass ? extraClass + " " : "") + "page-mode";
    return (
      '<section class="card cs' + (extraClass ? " " + extraClass : "") + '" data-cs="' + esc(id) + '">' +
      '<button type="button" class="cs-bar" aria-expanded="false" aria-controls="cs-body-' + esc(id) + '">' +
      '<span class="cs-titles"><span class="cs-title">' + esc(title) + '</span><span class="cs-meta">' + (meta ? esc(meta) : "") + "</span></span>" +
      '<span class="cs-chevron" aria-hidden="true"></span></button>' +
      '<div class="cs-body" id="cs-body-' + esc(id) + '" role="region" aria-label="' + esc(title) + '" hidden>' + inner + "</div>" +
      (foot || "") +
      "</section>"
    );
  }

  // On the brief: a bar (title, one-line summary, ↗) that opens the section's page in a new tab.
  function renderSectionLink(id, title, meta, extraClass) {
    var href = SECTION_PAGES[id] + ".html?d=" + renderDate;
    return (
      '<section class="card cs cs-link-card' + (extraClass ? " " + extraClass : "") + '" data-cs="' + esc(id) + '">' +
      '<a class="cs-bar cs-link" href="' + esc(href) + '" target="_blank" rel="opener" aria-label="Open ' + esc(title) + ' in a new tab">' +
      '<span class="cs-titles"><span class="cs-title">' + esc(title) + '</span><span class="cs-meta">' + (meta ? esc(meta) : "") + "</span></span>" +
      '<span class="cs-open" aria-hidden="true">&#8599;</span></a></section>'
    );
  }

  function renderSaintsSection(lit) {
    if (!lit || !lit.saints || !lit.saints.length) return "";
    var summary = lit.summary_title ? '<p class="summary-title">' + esc(lit.summary_title) + "</p>" : "";
    var synaxarion = lit.synaxarion
      ? '<div class="synaxarion-panel">' +
        // Each text's source sits at its top (Aimee, Nov 2026).
        (lit.source === "antiochian"
          ? '<p class="src-label">Source: <a href="https://www.antiochian.org/liturgicday" target="_blank" rel="noopener">Antiochian Archdiocese</a> (Synaxarion from the day&rsquo;s Orthros text)</p>'
          : "") +
        '<div class="service-text-body">' + esc(lit.synaxarion) + "</div></div>"
      : "";
    return renderCollapsible("synaxarion", "Synaxarion · Saints Commemorated", lit.summary_title || lit.saints.slice(0, 2).join(" · "),
      summary + synaxarion + renderNewAdvent(lit));
  }

  /* Biographies from the Catholic Encyclopedia (1913) on newadvent.org,
     attached by fetch.py only when the match is unambiguous. */
  // New Advent excerpts made before the fetch.py fix can end on an
  // abbreviation ("…erected by St."): finish the sentence from the longer text.
  var ABBREV_END = /(?:\b(?:sts?|ss|ven|bl|fr|mt|mk|lk|jn|ca|cf|c|ch|vol|abp|bp)|\b[A-Z])\.$/i;
  function fixExcerpt(excerpt, more) {
    excerpt = (excerpt || "").trim();
    if (!ABBREV_END.test(excerpt) || !more) return excerpt;
    var flat = more.replace(/\s+/g, " "), ex = excerpt.replace(/\s+/g, " ");
    var start = flat.indexOf(ex);
    if (start < 0) return excerpt + "\u2026";
    excerpt = ex;
    var rest = flat.slice(start + ex.length);
    var re = /[.;](?=\s|$)/g, m;
    while ((m = re.exec(rest))) {
      var cand = excerpt + rest.slice(0, m.index + 1);
      if (!ABBREV_END.test(cand)) return cand.length < excerpt.length + 400 ? cand : excerpt + "\u2026";
    }
    return excerpt + "\u2026";
  }

  function bioBlock(b, source) {
    var excerpt = fixExcerpt(b.excerpt, b.more);
    var more = b.more && b.more.length > excerpt.length + 40;
    var linkText = source === "oca" ? "Full life on oca.org &#8599;" : "Full article on New Advent &#8599;";
    var label = source === "oca"
      ? 'Source: <a href="' + esc(b.url) + '" target="_blank" rel="noopener">Orthodox Church in America</a> (Lives of the Saints, oca.org)'
      : 'Source: <a href="' + esc(b.url) + '" target="_blank" rel="noopener">New Advent</a> (Catholic Encyclopedia, 1913)';
    return (
      '<details class="na-bio ' + (source === "oca" ? "bio-oca" : "bio-na") + '">' +
      '<summary><span class="src-label src-' + source + '">' + label + "</span>" +
      '<span class="na-title">' + esc(b.title) + '</span>' +
      '<span class="na-excerpt">' + esc(excerpt) + "</span>" +
      (more ? '<span class="na-more">Read more &#9662;</span>' : "") +
      "</summary>" +
      (more ? '<div class="na-full">' + b.more.split(/\n\n+/).map(function (para) { return "<p>" + esc(para) + "</p>"; }).join("") + "</div>" +
        '<button type="button" class="na-less">Read less &#9652;</button>' : "") +
      '<a class="na-link" href="' + esc(b.url) + '" target="_blank" rel="noopener">' + linkText + "</a>" +
      "</details>"
    );
  }

  /* Lives of the day's saints. An Orthodox life from the OCA comes first when
     fetch.py found one for the same saint (data/orthodox_lives.json); the
     Catholic Encyclopedia article (New Advent) is kept as a second, labeled
     source. Nothing here is written by us. */
  function renderNewAdvent(lit) {
    if (!lit.newadvent || !lit.newadvent.length) return "";
    var lives = (orthodoxLives && orthodoxLives.days && orthodoxLives.days[renderDate]) || [];
    var blocks = lit.newadvent.map(function (b) {
      var o = lives.filter(function (l) { return l.newadvent_url === b.url || l.commemoration === b.commemoration; })[0];
      if (!o) return '<div class="saint-life">' + bioBlock(b, "na") + "</div>";
      return '<div class="saint-life">' + bioBlock(o, "oca") +
        '<div class="also-na"><p class="also-na-head">Also in the Catholic Encyclopedia</p>' + bioBlock(b, "na") + "</div></div>";
    }).join("");
    return (
      '<div class="na-section"><h3 class="na-heading">Lives of today&rsquo;s saints</h3>' +
      blocks +
      '<p class="na-note">New Advent is a Catholic site: its Catholic Encyclopedia (1913) is written from a Roman Catholic perspective, and Orthodox lives of the saints may differ.</p></div>'
    );
  }

  function renderStoriesSection(lit) {
    if (!lit || !lit.stories || !lit.stories.length) return "";
    var blocks = lit.stories
      .map(function (s) {
        return (
          '<div class="story-block"><p class="story-title">' +
          esc(s.title) +
          '</p><div class="story-text">' +
          s.html +
          "</div></div>"
        );
      })
      .join("");
    return '<section class="card"><h2>About Today&rsquo;s Saints</h2>' + blocks + "</section>";
  }

  /* Compact current-month fasting calendar shown at the top of the brief.
     Tapping it opens the full calendar (fasting.html) in a new tab. */
  function renderMiniFastingCalendar(dateStr) {
    if (!fastingData || !window.Fasting) return "";
    var F = window.Fasting;
    var y = +dateStr.slice(0, 4), m = +dateStr.slice(5, 7);
    var info = F.dayInfo(fastingData, dateStr);
    if (!info.covered) return "";
    var today = F.todayCentral();
    var who = dateStr === today ? "Today" : "This day";
    var line = info.levelInfo
      ? who + ": <strong>" + F.esc(info.levelInfo.label) + "</strong>"
      : info.fastFree ? who + ": fast-free" : who + ": no fast";
    var context = info.season ? info.season.name : info.fastFree ? info.fastFree.name.replace(/^Fast-free: /, "") : "";
    if (context) line += " &middot; " + F.esc(context);
    var levels = F.levelsInMonth(fastingData, y, m);
    var href = "fasting.html?m=" + y + "-" + F.pad(m) + "&d=" + dateStr;
    return (
      '<a class="mini-fast" href="' + href + '" target="_blank" rel="opener" aria-label="Open the full fasting calendar">' +
      '<section class="card"><div class="mini-fast-head"><h2>Fasting &middot; ' + F.MONTHS[m - 1] + " " + y + "</h2>" +
      '<span class="mini-fast-open">Full calendar &#8599;</span></div>' +
      F.monthGrid(fastingData, y, m, { today: today, selected: dateStr, compact: true }) +
      F.legend(fastingData, levels, { free: F.hasFastFree(fastingData, y, m), today: true }) +
      '<p class="mini-fast-today">' + line + "</p>" +
      (info.provisional ? '<p class="mini-fast-note">Provisional &mdash; the Archdiocese hasn&rsquo;t published this year&rsquo;s calendar yet.</p>' : "") +
      "</section></a>"
    );
  }

  function renderReadingSection(lit) {
    if (!lit || !lit.readings || !lit.readings.length) return "";
    var blocks = lit.readings
      .map(function (r) {
        var source = r.source_label ? '<span class="reading-source">from ' + esc(serviceDisplayLabel(r.source_label, renderDate)) + "</span>" : "";
        return (
          '<div class="reading-block"><p class="reading-label">' +
          esc(r.display) +
          source +
          '</p><p class="reading-text">' +
          esc(r.text) +
          "</p></div>"
        );
      })
      .join("");
    var meta = lit.readings.map(function (r) { return r.display; }).join(" · ");
    return renderCollapsible("readings", "Daily Bible Readings", meta, blocks);
  }

  function renderTextChooser(groupId, items) {
    if (!items || !items.length) return "";
    // A dropdown, styled like the catechism lesson picker. The closed label is
    // the same evening framing the chips used ("Great Vespers, Saturday
    // evening, for Sunday…"). The list opens in the page so it can be used
    // from the menu.
    var options = items
      .map(function (it, i) {
        var display = it.displayLabel || it.label;
        return '<li role="presentation"><button type="button" class="text-select-option" role="option" aria-selected="false" data-group="' + esc(groupId) +
          '" data-index="' + i + '" data-label="' + esc(it.label) + '" data-display="' + esc(display) + '">' +
          esc(display) + "</button></li>";
      })
      .join("");
    var first = items[0];
    var firstDisplay = first.displayLabel || first.label;
    var panels = items
      .map(function (it, i) {
        var body = it.html
          ? it.html
          : it.text
          ? '<div class="service-text-body">' + esc(it.text) + "</div>"
          : '<div class="service-text-body">' +
            '<p>Text isn&rsquo;t available inline for this one.</p>' +
            (it.pdf_url ? '<a href="' + esc(it.pdf_url) + '" target="_blank" rel="noopener">Open PDF &rarr;</a>' : "") +
            "</div>";
        return '<div class="service-text-panel" data-group="' + esc(groupId) + '" data-index="' + i + '" data-view="service"' +
          (it.hasReadings ? ' data-has-readings="1"' : '') + ' hidden>' + body + "</div>";
      })
      .join("");
    return (
      '<div class="text-switch" data-group="' + esc(groupId) + '">' +
      '<div class="text-select-wrap"><button type="button" class="text-select" aria-haspopup="listbox" aria-expanded="false" aria-label="Choose a text">' +
      '<span class="text-select-label">' + esc(firstDisplay) + "</span></button>" +
      '<ul class="text-select-list" role="listbox" aria-label="Choose a text" hidden>' + options + "</ul></div>" +
      '<div class="view-toggle" data-group="' + esc(groupId) + '" role="tablist" aria-label="Service or readings" hidden>' +
      '<button type="button" class="view-toggle-btn is-on" role="tab" data-view="service" aria-selected="true">Service</button>' +
      '<button type="button" class="view-toggle-btn" role="tab" data-view="readings" aria-selected="false">Readings</button>' +
      "</div></div>" +
      '<div class="service-text-scroll">' + panels + "</div>"
    );
  }

  function isHeadingLine(p) {
    return !/[a-z]/.test(p) && /[A-Z]/.test(p);
  }

  var SPEAKER_TAG_PATTERN = /^(priest|deacon|reader|people|choir|all|bishop|subdeacon|metropolitan)\s*:/i;

  // The first few lines of a service text are usually a title/date/commemorations
  // preamble, not anything actually said in the service. That preamble ends at
  // the first heading or the first line spoken by someone.
  function countPreambleLines(paragraphs) {
    var cap = Math.min(paragraphs.length, 8);
    for (var i = 0; i < cap; i++) {
      if (isHeadingLine(paragraphs[i]) || SPEAKER_TAG_PATTERN.test(paragraphs[i])) return i;
    }
    return 0;
  }

  /* ---- Parish practice (Divine Liturgy Full Outline) --------------------
     Aimee's notes from attending Liturgy at her parish, applied to the Full
     Outline every day it appears. This never adds liturgical text: it only
     re-styles existing lines (title / instruction / reading), hides blocks
     behind a toggle, and adds short "Our parish" rubrics in her words.
     Choir responses are a separate render step (applyChoirResponses) so
     Vespers, Litia, and Orthros get them too.
     Paragraph indexes are untouched, so saved progress and pinned notes
     still line up. */
  var GOSPEL_BOOK_RE = /^(st\.?\s*)?(matthew|mark|luke|john)\b/i;
  function startsWithCI(p, prefix) { return p.toLowerCase().indexOf(prefix.toLowerCase()) === 0; }
  function findPara(paras, prefix, from) {
    for (var i = from || 0; i < paras.length; i++) if (startsWithCI(paras[i], prefix)) return i;
    return -1;
  }
  function verseSig(s) { var m = /[0-9]+:[0-9]+/.exec(s || ""); return m ? m[0] : null; }
  function isFallbackPara(p) { return /^\(See the parish bulletin/i.test(p); }

  function rowOf(pp, i) { return pp.rows[i] || (pp.rows[i] = { after: [] }); }

  /* Choir responses and "(thrice)" / "(3)", drawn at render time so the
     stored paragraphs and note anchors stay put. The Antiochian RTF says
     'The choir responds "Lord, have mercy" (thrice) to …'; the Liturgy
     outline says 'The choir responds Lord, have mercy to each petition.'
     The instruction line is hidden and the response it names is shown
     under each petition it covers. A trailing "(thrice)", "(twice)",
     "(3)", or "(2)" on a spoken line is written out that many times.
     Rubrics ("the choir sings it twice") and "thrice-holy" are left alone. */
  var REPEAT_WORD = { thrice: 3, "3": 3, "3x": 3, "three times": 3, twice: 2, "2": 2, "2x": 2 };
  function repeatCount(word) { return REPEAT_WORD[String(word || "").toLowerCase()] || 0; }
  function choirLine(response) {
    var t = String(response || "").replace(/^[“"'‘]+|[”"'’]+$/g, "").replace(/[.\s]+$/, "");
    return "Choir: " + t + ".";
  }
  function parseChoirInstruction(p) {
    var m = /^The choir responds\s+([\s\S]+)$/i.exec(String(p || "").trim());
    if (!m) return null;
    var rest = m[1].trim();
    var response, times = 1, tail;
    var quoted = /^[“"']([^”"']+)[”"']\s*(?:\(([^)]+)\))?\s+(to|for|in)\s+([\s\S]+)$/i.exec(rest);
    if (quoted) {
      response = quoted[1];
      if (quoted[2]) times = repeatCount(quoted[2]) || 1;
      tail = quoted[4];
    } else {
      var plain = /^([\s\S]+?)\s+(to|for|in)\s+([\s\S]+)$/i.exec(rest);
      if (!plain) return null;
      response = plain[1];
      tail = plain[3];
      var inlineCount = /\(([^)]+)\)\s*$/.exec(response);
      if (inlineCount && repeatCount(inlineCount[1])) {
        times = repeatCount(inlineCount[1]);
        response = response.slice(0, inlineCount.index).trim();
      }
    }
    tail = tail.replace(/[.\s]+$/, "").replace(/\s+until noted$/i, "").trim();
    var scope = null, count = 0;
    var first = /^the first\s+(\d+|one|two|three)\s+petitions?$/i.exec(tail);
    if (/^each(?:\s+petition)?s?$/i.test(tail) || /^this litany$/i.test(tail)) scope = "each";
    else if (/^each part of the phrase$/i.test(tail)) scope = "parts";
    else if (first) {
      scope = "first";
      count = { one: 1, two: 2, three: 3 }[first[1].toLowerCase()] || parseInt(first[1], 10);
    } else if (/^this and the (?:following|remaining)\s+petitions?$/i.test(tail)) scope = "this";
    else return null;
    response = response.replace(/^[“"'‘]+|[”"'’]+$/g, "").replace(/[.\s]+$/, "");
    if (!response || !scope || (scope === "first" && !(count > 0))) return null;
    return { response: response, times: times, scope: scope, count: count };
  }
  function choirStop(q, scope) {
    if (!q) return true;
    if (isHeadingLine(q) || /^The choir responds/i.test(q) || /^[·•]/.test(q)) return true;
    if (SPEAKER_TAG_PATTERN.test(q)) return true;
    if (scope === "parts" && q.length < 48 && !/[.;,!?]/.test(q) && q.split(/\s+/).length <= 4) return true;
    return false;
  }
  function choirPreviousCounts(q, scope) {
    if (!q || isHeadingLine(q) || /^The choir responds/i.test(q) || /^[·•]/.test(q)) return false;
    if (/^(choir|reader|people|all)\s*:/i.test(q)) return false;
    if (scope === "each") return /^(deacon|priest)\s*:/i.test(q);
    return true;
  }
  function applyChoirResponses(paras, pp) {
    paras.forEach(function (p, i) {
      var parsed = parseChoirInstruction(p);
      if (!parsed) return;
      var lines = [];
      var said = choirLine(parsed.response);
      for (var t = 0; t < parsed.times; t++) lines.push(said);
      rowOf(pp, i).mode = "instruction";
      var taken = 0;
      var prev = i - 1;
      if (prev >= 0 && choirPreviousCounts(paras[prev], parsed.scope)) {
        var prevRow = rowOf(pp, prev);
        if (!prevRow.resps) { prevRow.resps = lines; taken++; }
      }
      var limit = parsed.scope === "first" ? Math.max(0, parsed.count - taken) : paras.length;
      var n = 0;
      for (var j = i + 1; j < paras.length && n < limit; j++) {
        if (choirStop(paras[j], parsed.scope)) break;
        if (j + 1 < paras.length && /^\s*choir\s*:/i.test(paras[j + 1])) break;
        var jr = rowOf(pp, j);
        if (!jr.resps) jr.resps = lines;
        n++;
      }
    });
  }
  function applySpokenRepeats(paras, pp) {
    paras.forEach(function (p, i) {
      var existing = pp.rows[i];
      if (existing && (existing.mode === "instruction" || existing.mode === "title")) return;
      if (/^[·•]/.test(p) || isHeadingLine(p)) return;
      var whole = /^([\s\S]*?)\s*\((thrice|twice|3|2|3x|2x|three times)\)\s*\.?$/i.exec(p);
      if (whole && whole[1].trim()) {
        var times = repeatCount(whole[2]);
        if (!times) return;
        var base = whole[1].replace(/\s+$/, "");
        if (!/[.!?]$/.test(base)) base += ".";
        var spoken = base.replace(/^(priest|deacon|reader|people|choir|all|bishop|subdeacon|metropolitan)\s*:\s*/i, "");
        var row = rowOf(pp, i);
        row.displayText = base;
        var reps = [];
        for (var t = 1; t < times; t++) reps.push(spoken);
        if (reps.length) row.repeats = reps;
        return;
      }
      if (/\bLord, have mercy\.?\s*\((?:thrice|3|3x)\)/i.test(p)) {
        var shown = p.replace(/\bLord, have mercy\.?\s*\((?:thrice|3|3x)\)/gi, "Lord, have mercy. Lord, have mercy. Lord, have mercy.");
        rowOf(pp, i).displayText = shown.replace(/\s{2,}/g, " ").replace(/\.\.+/g, ".");
      }
    });
  }

  /* Homily marker. Not part of the service text, and not given a paragraph
     index, so notes, search, and scroll memory are unchanged. Divine Liturgy
     and Presanctified only, and only after the post-gospel "Glory to thee,
     O Lord, glory to thee" that the text itself prints before the Litany of
     Fervent Supplication (or, where that litany isn't in the text, before
     the homily sentence). */
  function homilyService(label) {
    if (!label || /variables/i.test(label)) return false;
    return /divine liturgy|presanctified/i.test(label);
  }
  function homilyMarkerHtml() {
    return '<aside class="homily-marker" role="note">' +
      '<p class="homily-marker-title">Homily usually here.</p>' +
      '<p class="homily-marker-sub">Before the Great Entrance.</p>' +
      "</aside>";
  }
  function applyHomilyMarker(label, paras, pp) {
    if (!homilyService(label)) return;
    var start = -1;
    for (var i = 0; i < paras.length; i++) {
      if (isHeadingLine(paras[i]) && /\bgospel\b/i.test(paras[i]) && !/eothinon|orthros/i.test(paras[i])) start = i;
    }
    if (start < 0) return;
    var glory = -1;
    for (var j = start + 1; j < paras.length; j++) {
      var q = paras[j];
      if (/litany of fervent supplication/i.test(q) || /^prayer for the catechumens\b/i.test(q) || /the priest preaches the homily/i.test(q)) break;
      if (/glory to thee,\s*o lord[.,]\s*glory to thee/i.test(q)) glory = j;
    }
    if (glory >= 0) rowOf(pp, glory).homily = true;
  }

  function parishPractice(label, paras, lit) {
    var pp = { rows: {}, skips: [] };
    if (!/full outline/i.test(label || "")) return pp;
    function row(i) { return pp.rows[i] || (pp.rows[i] = { after: [] }); }
    var readings = (lit && lit.readings) || [];
    function matchReading(ref) {
      var sig = verseSig(ref);
      if (!sig) return null;
      return readings.filter(function (r) { return verseSig(r.display) === sig; })[0] || null;
    }

    // 1-2. Epistle and Gospel laid out as readings, with their titles shown
    // where the reader / deacon announces them.
    function reading(kicker, introPrefix, endPrefix, announcePrefix, pickFallback, rubric) {
      var intro = findPara(paras, introPrefix);
      if (intro < 0) return;
      var t = intro + 1, end = findPara(paras, endPrefix, t);
      if (t >= paras.length || end < 0 || end - t > 12) return;
      var ref = paras[t], fill = null;
      if (isFallbackPara(paras[t])) {
        fill = pickFallback();
        if (!fill) return;
        ref = fill.display;
        row(t).mode = "reading-title"; row(t).kicker = kicker; row(t).display = ref; row(t).fill = fill.text;
      } else {
        var r = matchReading(ref);
        if (r) ref = r.display;
        row(t).mode = "reading-title"; row(t).kicker = kicker; row(t).display = ref;
        for (var i = t + 1; i < end; i++) row(i).mode = "reading";
      }
      if (rubric) row(end - 1).after.push(rubric);
      var ann = findPara(paras, announcePrefix);
      if (ann >= 0 && ann < t) row(ann).ref = ref;
    }
    reading("The Epistle", "The reader chants the appointed epistle", "PRIEST: Peace be to thee that readest",
      "READER: (says the title of the epistle)",
      function () { return readings.filter(function (r) { return r.text && !GOSPEL_BOOK_RE.test(r.display || ""); })[0]; }, null);
    reading("The Gospel", "DEACON: Let us attend. (and he chants the appointed lection)", "PRIEST: Peace be to thee that proclaimest",
      "DEACON: The reading from the holy gospel according to",
      function () { return readings.filter(function (r) { return r.text && GOSPEL_BOOK_RE.test(r.display || ""); })[0]; },
      "The Gospel is read in English, then in Arabic.");

    // 3. The homily is a section title, not a checkbox.
    var hom = findPara(paras, "The priest preaches the homily");
    if (hom >= 0) { row(hom).mode = "title"; row(hom).display = "THE HOMILY"; }

    // 7. Prayer for the catechumens: skipped here.
    var cat = findPara(paras, "PRAYER FOR THE CATECHUMENS");
    if (cat >= 0) {
      var catEnd = cat + 1;
      while (catEnd < paras.length && !isHeadingLine(paras[catEnd])) catEnd++;
      if (catEnd - 1 > cat) pp.skips.push({ start: cat + 1, end: catEnd - 1, label: "Skipped at our parish (done during the Great Entrance)" });
    }

    // Choir responses for every service (Vespers, Litia, Orthros, the
    // Liturgy outline, and the rest) are applied in applyChoirResponses.
    // This outline pass only restyles the Liturgy; it does not invent text.

    // 10-14. Short parish rubrics.
    var bow = findPara(paras, "PRIEST: The grace of our Lord Jesus Christ and the love of God the Father");
    if (bow >= 0) row(bow).after.push("We bow.");
    var hearts = findPara(paras, "PRIEST: Let us lift up our hearts");
    if (hearts >= 0) row(hearts).after.push("We hold out our hands.");
    var epi = paras.indexOf("THE EPICLESIS");
    if (epi >= 0) {
      row(epi).after.push("The people say many of the deacon\u2019s responses here, mostly the Amens.");
      row(epi).after.push("The offering is collected during the Epiclesis.");
    }
    var ofa = paras.indexOf("THE OUR FATHER");
    if (ofa >= 0) row(ofa).after.push("We hold out our hands. Said in English, then in Arabic.");

    // 15. The fraction dialogue isn't said aloud here.
    var dv = findPara(paras, "DEACON: Divide, master, the holy bread");
    var dvEnd = dv >= 0 ? findPara(paras, "DEACON: The warmth of the Holy Spirit", dv) : -1;
    if (dv >= 0 && dvEnd >= dv && dvEnd - dv < 15) pp.skips.push({ start: dv, end: dvEnd, label: "Not said aloud at our parish" });
    return pp;
  }

  /* The parish's own apolytikion (data/parish.json), sung every Sunday at
     the Little Entrance after the day's apolytikia and before the kontakion.
     Not added when the day's texts already have it (their feast, May 21). */
  var PARISH_APOLY_PRESENT_RE = /apolytikion\s+(?:of|for)\s+(?:ss|sts|saints)\.?\s+constantine\s+and\s+helen|Constantine who is Thine Apostle/i;
  function parishApolytikionFor(lit, dateStr) {
    var cfg = parish && parish.sunday_apolytikion;
    if (!cfg || !cfg.text || parseISODate(dateStr).getDay() !== 0) return null;
    var present = (lit.service_texts || []).some(function (s) { return PARISH_APOLY_PRESENT_RE.test(s.text || ""); });
    return present ? null : cfg;
  }
  // Index of the paragraph the parish apolytikion goes after, or -1.
  function parishApolytikionSlot(label, paras) {
    if (!/divine liturgy/i.test(label || "")) return -1;
    var i;
    if (/full outline/i.test(label)) {
      // After the apolytikia the choir chants following the eisodikon,
      // before the thrice-holy prayer line and the kontakion.
      var start = findPara(paras, "Then, the choir chants the appointed apolytikia");
      if (start < 0) return -1;
      for (i = start + 1; i < paras.length; i++) {
        if (/^The priest says the prayer of the thrice-holy hymn/i.test(paras[i]) || /^The clergy then chant the appointed kontakion/i.test(paras[i])) return i - 1;
        if (isHeadingLine(paras[i])) return -1;
      }
      return -1;
    }
    // Variables: right after "Now sing the apolytikion of the patron saint
    // or feast of the temple", else after the last apolytikion before the
    // first kontakion.
    for (i = 0; i < paras.length; i++) if (/apolytikion of the patron saint/i.test(paras[i])) return i;
    var lastApoly = -1;
    for (i = 0; i < paras.length; i++) {
      if (/^KONTAKION\b/.test(paras[i])) return lastApoly >= 0 ? i - 1 : -1;
      if (isHeadingLine(paras[i]) && /APOLYTIKION/.test(paras[i])) lastApoly = i;
    }
    return -1;
  }
  function parishApolytikionHtml(cfg) {
    return '<div class="parish-insert"><div class="parish-insert-head"><span class="parish-tag">Our parish</span> <span class="parish-insert-title">' + esc(cfg.heading) +
      '</span></div><p class="parish-insert-text"><span class="line-text">' + esc(cfg.text) + "</span></p></div>";
  }

  function parishRubricHtml(text) {
    return '<div class="parish-rubric"><span class="parish-tag">Our parish</span> <span class="parish-rubric-text">' + esc(text) + "</span></div>";
  }

  function renderCheckableBody(text, storageKey, serviceLabel, lit, apoly) {
    var paragraphs = text.split(/\n+/).map(function (p) { return p.trim(); }).filter(Boolean);
    var apolySlot = apoly ? parishApolytikionSlot(serviceLabel, paragraphs) : -1;
    var preambleCount = countPreambleLines(paragraphs);
    var pp = parishPractice(serviceLabel, paragraphs, lit);
    applyChoirResponses(paragraphs, pp);
    applySpokenRepeats(paragraphs, pp);
    applyHomilyMarker(serviceLabel, paragraphs, pp);
    function rowHtml(p, i) {
      var r = pp.rows[i] || { after: [] };
      var shown = r.displayText || p;
      var tail = (r.after || []).map(parishRubricHtml).join("") + (r.homily ? homilyMarkerHtml() : "");
      var repeats = (r.resps || []).concat(r.repeats || []).map(function (t) {
        return '<span class="choir-resp">' + esc(t) + "</span>";
      }).join("");
      if (i < preambleCount) {
        return '<div class="checkable-line meta-line" data-para="' + i + '"><span class="line-text">' + esc(shown) + "</span></div>" + repeats + tail;
      }
      if (r.mode === "title") {
        return '<div class="checkable-line heading-line parish-title" data-para="' + i + '"><span class="line-main"><span class="line-text">' + esc(r.display) + '</span><span class="title-sub">' + esc(p) + "</span></span></div>" + tail;
      }
      if (r.mode === "instruction") {
        return '<div class="checkable-line rubric-line" data-para="' + i + '"><span class="line-text">' + esc(p) + "</span></div>" + tail;
      }
      if (r.mode === "reading-title") {
        return '<div class="checkable-line reading-title" data-para="' + i + '"><span class="line-main"><span class="reading-kicker">&#x1F4D6; ' + esc(r.kicker) + '</span><span class="line-text">' + esc(r.display) + "</span></span></div>" +
          (r.fill ? '<div class="reading-fill"><p class="reading-fill-src">From today&rsquo;s readings</p><p>' + esc(r.fill) + "</p></div>" : "") + tail;
      }
      if (isHeadingLine(p)) {
        return '<div class="checkable-line heading-line" data-para="' + i + '"><span class="line-text">' + esc(shown) + "</span></div>" + repeats + tail;
      }
      var extra = repeats + (r.ref ? '<span class="line-ref">' + esc(r.ref) + "</span>" : "");
      return (
        '<label class="checkable-line' + (r.mode === "reading" ? " reading-line" : "") + '" data-para="' + i + '">' +
        '<input type="checkbox" class="line-check" data-index="' + i + '">' +
        (extra ? '<span class="line-main"><span class="line-text">' + esc(shown) + "</span>" + extra + "</span>" : '<span class="line-text">' + esc(shown) + "</span>") +
        "</label>" + tail
      );
    }
    var html = [];
    for (var i = 0; i < paragraphs.length; i++) {
      var sk = pp.skips.filter(function (s) { return s.start === i; })[0];
      if (sk) {
        var inner = [];
        for (var j = sk.start; j <= sk.end; j++) inner.push(rowHtml(paragraphs[j], j));
        html.push(
          '<div class="parish-skip collapsed">' +
          '<button type="button" class="parish-skip-toggle" aria-expanded="false">' +
          '<span class="parish-tag">Our parish</span> <span class="parish-rubric-text">' + esc(sk.label) + '</span><span class="parish-skip-show">Show text</span></button>' +
          '<div class="parish-skip-rows">' + inner.join("") + "</div></div>"
        );
        i = sk.end;
        continue;
      }
      html.push(rowHtml(paragraphs[i], i));
      if (i === apolySlot) html.push(parishApolytikionHtml(apoly));
    }
    var rows = html.join("");
    return (
      '<div class="checkable-body" data-storage-key="' + esc(storageKey) + '" data-service="' + esc(serviceLabel || "") + '">' +
      '<div class="checkable-header" data-for="' + esc(storageKey) + '">' +
      '<div class="header-actions">' +
      '<button type="button" class="jump-to-progress" aria-label="Jump to last checked line">&#8617; Resume where I left off</button>' +
      '<button type="button" class="add-note-btn" aria-label="Add a note at the top visible line">&#xFF0B; Note</button>' +
      "</div>" +
      '<div class="text-search-bar">' +
      '<input type="text" class="text-search-input" placeholder="Search this text&hellip;" autocomplete="off" autocapitalize="off">' +
      '<button type="button" class="text-search-clear" aria-label="Clear search" hidden>&times;</button>' +
      '<span class="text-search-count"></span>' +
      '<button type="button" class="text-search-nav" data-dir="-1" aria-label="Previous match">&uarr;</button>' +
      '<button type="button" class="text-search-nav" data-dir="1" aria-label="Next match">&darr;</button>' +
      "</div>" +
      "</div>" +
      '<div class="checkable-rows">' + rows + "</div>" +
      "</div>"
    );
  }

  /* Chip order: the Full Outline sits immediately before the Variables
     (she follows the Full Outline; the Variables are the reference). */
  function orderedServiceTexts(lit) {
    var list = (lit && lit.service_texts ? lit.service_texts : []).slice();
    var evening = [];
    var rest = [];
    list.forEach(function (s) {
      if (/vespers|litia|artoklasia/i.test(s.label || "")) evening.push(s);
      else rest.push(s);
    });
    // Litia follows Vespers at a vigil, so Vespers first among the evening texts.
    evening.sort(function (a, b) {
      var av = /vespers/i.test(a.label) ? 0 : 1;
      var bv = /vespers/i.test(b.label) ? 0 : 1;
      return av - bv;
    });
    list = evening.concat(rest);
    var fi = -1, vi = -1;
    list.forEach(function (s, i) {
      if (/full outline/i.test(s.label)) fi = i;
      else if (/divine liturgy variables/i.test(s.label)) vi = i;
    });
    if (fi > vi && vi >= 0) {
      var full = list.splice(fi, 1)[0];
      list.splice(vi, 0, full);
    }
    // Picker order: Orthros, then the Full Outline, then the Variables,
    // then everything else in the order above (Vespers, Litia, rubrics…).
    function pull(src, test) {
      var picked = [], rest = [];
      src.forEach(function (s) { (test(s.label || "") ? picked : rest).push(s); });
      return { picked: picked, rest: rest };
    }
    var orth = pull(list, function (label) { return /orthros/i.test(label); });
    var outline = pull(orth.rest, function (label) { return /full outline/i.test(label); });
    var variables = pull(outline.rest, function (label) { return /divine liturgy variables/i.test(label); });
    return orth.picked.concat(outline.picked, variables.picked, variables.rest);
  }

  /* On the brief, Service Texts is a bar that opens the Service Texts page
     (services.html) in a new tab, like the fasting calendar. */
  function renderServicesLink(lit, dateStr) {
    var texts = orderedServiceTexts(lit);
    if (!texts.length) return "";
    return (
      '<section class="card cs cs-link-card" data-cs="services">' +
      '<a class="cs-bar cs-link" href="services.html?d=' + esc(dateStr) + '" target="_blank" rel="opener" aria-label="Open the service texts in a new tab">' +
      '<span class="cs-titles"><span class="cs-title">Service Texts</span><span class="cs-meta">' +
      esc(texts.map(function (s) { return serviceDisplayLabel(s.label, dateStr); }).join(" · ")) + "</span>" +
      '<span class="cs-notes-count" data-date="' + esc(dateStr) + '">' + notesCountText(dateStr) + "</span></span>" +
      '<span class="cs-open" aria-hidden="true">&#8599;</span></a></section>'
    );
  }
  function notesCountText(dateStr) {
    var n = loadAnchored(dateStr).length;
    return n ? "&#x1F4DD; " + n + (n === 1 ? " note" : " notes") : "";
  }
  // Notes added on the services page (another tab) show up in the count here.
  window.addEventListener("storage", function () {
    document.querySelectorAll(".cs-notes-count").forEach(function (el) { el.innerHTML = notesCountText(el.getAttribute("data-date")); });
  });

  // The old Liturgy Notes box (removed): text she typed there is kept, shown
  // read-only on the services page with a Delete button, and sent with Send
  // to Doxy, so nothing is lost.
  function legacyLiturgyNotes(dateStr) {
    var v = localStorage.getItem("liturgyNotes:" + dateStr) || "";
    return v.split("\n").filter(function (l) { return l.replace(/[\u2022\s]/g, ""); }).join("\n").trim();
  }

  /* Appointed readings for one service: lessons taken from that text
     (Vespers paremias, an Orthros gospel), not the opening psalm, which is
     already the service. Divine Liturgy also gets the day's epistle and
     gospel; those aren't tagged with a service name. */
  function appointedReadings(lit, label) {
    var all = (lit && lit.readings) || [];
    var mine = [];
    var seen = {};
    function add(r) {
      if (!r || /^Psalm\s/i.test(r.display || "")) return;
      var k = r.display || "";
      if (seen[k]) return;
      seen[k] = 1;
      mine.push(r);
    }
    all.forEach(function (r) { if (r.source_label === label) add(r); });
    if (/divine liturgy/i.test(label || "")) all.forEach(function (r) { if (!r.source_label) add(r); });
    return mine;
  }

  function readingsViewHtml(readings) {
    var list = readings.map(function (r, i) {
      return '<article class="reading-block" data-reading="' + i + '"><p class="reading-label">' +
        esc(r.display) + "</p>" +
        (r.text ? '<p class="reading-text">' + esc(r.text) + "</p>" : "") +
        "</article>";
    }).join("");
    return '<div class="svc-view svc-view-readings" hidden><div class="svc-readings">' +
      '<h2 class="svc-readings-title">Readings at this service</h2>' + list + "</div></div>";
  }

  function renderServicesPageBody(lit, dateStr) {
    var texts = orderedServiceTexts(lit);
    var apoly = parishApolytikionFor(lit, dateStr);
    var items = texts.map(function (s) {
      var displayLabel = serviceDisplayLabel(s.label, dateStr);
      var storageKey = "serviceProgress:" + dateStr + ":" + s.label;
      var serviceReadings = appointedReadings(lit, s.label);
      var bodyText = s.text;
      var pdfLink = "";
      if (!bodyText) {
        bodyText = "This text isn\u2019t available inline.";
        if (s.pdf_url) {
          bodyText += " Open the PDF for the full text.";
          pdfLink = '<p class="text-pdf-link"><a href="' + esc(s.pdf_url) + '" target="_blank" rel="noopener">Open PDF \u2192</a></p>';
        }
      }
      var html = renderCheckableBody(bodyText, storageKey, s.label, lit, apoly) + pdfLink;
      if (serviceReadings.length) {
        html = '<div class="svc-view svc-view-service">' + html + "</div>" + readingsViewHtml(serviceReadings);
      }
      return { label: s.label, displayLabel: displayLabel, html: html, hasReadings: serviceReadings.length > 0 };
    });
    serviceOrder = texts.map(function (s) { return s.label; });
    return '<section class="card svc-page">' + renderTextChooser("service", items) + "</section>";
  }

  /* Parish Events and the Prayer List share one collapsible bar. Each part
     returns {body, meta} or null when there's nothing to show. */
  function eventsPart(day) {
    if (!day.events || !day.events.length) return null;
    var items = day.events
      .map(function (ev) {
        var time = formatEventTime(ev.start);
        var body = '<span class="event-time">' + esc(time) + '</span><span class="event-title">' + esc(ev.title) + "</span>";
        return (
          '<li class="event-item">' +
          (ev.url ? '<a href="' + esc(ev.url) + '" target="_blank" rel="noopener">' + body + "</a>" : body) +
          "</li>"
        );
      })
      .join("");
    return {
      meta: day.events.length + (day.events.length === 1 ? " event" : " events"),
      body: '<ul class="event-list">' + items +
        '</ul><p class="fast-cal-link" style="margin-top:0.6rem"><a href="' +
        esc(index.links.parish_calendar) +
        '" target="_blank" rel="noopener">Parish calendar &rarr;</a></p>',
    };
  }

  function prayerListPart() {
    var pl = index.prayer_list;
    if (!pl) return null;
    var groups = [
      { key: "sick", label: "For the health of body and soul" },
      { key: "military", label: "Serving in our armed forces" },
      { key: "catechumens", label: "Our catechumens" },
    ];
    var body = groups
      .map(function (g) {
        var names = pl[g.key];
        if (!names || !names.length) return "";
        return (
          '<div class="prayer-group"><h3>' +
          esc(g.label) +
          '</h3><p class="prayer-names">' +
          names.map(esc).join(", ") +
          "</p></div>"
        );
      })
      .join("");
    if (!body) return null;
    var total = groups.reduce(function (n, g) { return n + ((pl[g.key] || []).length); }, 0);
    return { meta: total + (total === 1 ? " name" : " names"), body: body };
  }

  function renderParishSection(day) {
    var ev = eventsPart(day), pr = prayerListPart();
    if (!ev && !pr) return "";
    var meta = [ev ? ev.meta : "No events today", pr ? pr.meta : ""].filter(Boolean).join(" · ");
    var inner =
      '<div class="parish-part parish-events"><h3 class="parish-sub">Parish Events Today</h3>' +
      (ev ? ev.body : '<p class="parish-none">No parish events today.</p>') + "</div>" +
      (pr ? '<div class="parish-part parish-prayer"><h3 class="parish-sub">Prayer List</h3>' + pr.body + "</div>" : "");
    return renderCollapsible("parish", "Parish Events & Prayer List", meta, inner);
  }

  function renderStalenessBanners() {
    var s = index.status || {};
    var messages = [];
    if (!s.liturgical_ok) messages.push("Couldn&rsquo;t reach the liturgical calendar this morning &mdash; showing the most recent data available.");
    if (!s.parish_events_ok) messages.push("Couldn&rsquo;t reach the parish calendar this morning &mdash; events shown may be out of date.");
    if (!s.bulletin_ok) messages.push("Couldn&rsquo;t find a new bulletin &mdash; linking to the last known one.");
    if (s.fasting_data_ok === false) messages.push("Couldn&rsquo;t refresh the fasting calendar &mdash; showing the last known one.");
    if (!s.prayer_list_ok) messages.push("Couldn&rsquo;t read the prayer list from the bulletin &mdash; showing the last known list.");
    if (!messages.length) return "";
    return messages.map(function (m) { return '<div class="banner">' + m + "</div>"; }).join("");
  }

  function renderFooter() {
    var ls = index.last_successful || {};
    return (
      "<footer>Liturgical data updated " +
      esc(relativeStaleness(ls.liturgical)) +
      " &middot; Parish calendar updated " +
      esc(relativeStaleness(ls.parish_events)) +
      "<br>Brief generated " +
      esc(relativeStaleness(index.generated_at)) +
      '<br><button type="button" class="sync-status sync-status-foot"></button>' +
      "</footer>"
    );
  }

  function canGoBack(dateStr) {
    return dateStr > index.available_dates[0];
  }
  function canGoForward(dateStr) {
    return dateStr < index.available_dates[index.available_dates.length - 1];
  }

  function renderNavBar(dateStr) {
    var fd = friendlyDate(dateStr);
    return (
      '<div class="nav-bar">' +
      '<button class="nav-btn" id="prevBtn" ' + (canGoBack(dateStr) ? "" : "disabled") + ' aria-label="Previous day">&larr;</button>' +
      '<button type="button" class="date-heading" id="datePickerBtn" aria-haspopup="dialog" aria-expanded="false" aria-label="Choose a date">' +
      '<span class="weekday">' + esc(fd.weekday) + '</span><span class="date">' + esc(fd.date) + ' <span class="date-caret">&#9662;</span></span></button>' +
      '<button class="nav-btn" id="nextBtn" ' + (canGoForward(dateStr) ? "" : "disabled") + ' aria-label="Next day">&rarr;</button>' +
      "</div>" +
      '<div class="date-picker" id="datePicker" role="dialog" aria-label="Choose a date" hidden>' +
      '<div class="date-picker-row">' +
      '<label><span>Year</span><select id="dpYear"></select></label>' +
      '<label><span>Month</span><select id="dpMonth"></select></label>' +
      '<label><span>Day</span><select id="dpDay"></select></label>' +
      "</div>" +
      '<div class="date-picker-actions">' +
      '<button type="button" class="dp-today" id="dpToday">Today</button>' +
      '<button type="button" class="dp-go" id="dpGo">Go</button>' +
      "</div></div>"
    );
  }

  var MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];

  function wireDatePicker(dateStr) {
    var btn = document.getElementById("datePickerBtn");
    var box = document.getElementById("datePicker");
    var ySel = document.getElementById("dpYear"), mSel = document.getElementById("dpMonth"), dSel = document.getElementById("dpDay");
    if (!btn || !box) return;
    var dates = index.available_dates;
    function uniq(arr) { return arr.filter(function (v, i) { return arr.indexOf(v) === i; }); }
    function fill(sel, values, labelFn, want) {
      sel.innerHTML = values.map(function (v) { return '<option value="' + v + '">' + esc(labelFn(v)) + "</option>"; }).join("");
      sel.value = values.indexOf(want) !== -1 ? want : values[0];
    }
    function fillMonths(wantM, wantD) {
      var months = uniq(dates.filter(function (d) { return d.slice(0, 4) === ySel.value; }).map(function (d) { return d.slice(5, 7); }));
      fill(mSel, months, function (m) { return MONTH_NAMES[+m - 1]; }, wantM);
      fillDays(wantD);
    }
    function fillDays(wantD) {
      var prefix = ySel.value + "-" + mSel.value + "-";
      var days = dates.filter(function (d) { return d.indexOf(prefix) === 0; }).map(function (d) { return d.slice(8, 10); });
      fill(dSel, days, function (d) {
        var wd = parseISODate(prefix + d).toLocaleDateString("en-US", { weekday: "short" });
        return +d + " (" + wd + ")";
      }, wantD);
    }
    function open() {
      fill(ySel, uniq(dates.map(function (d) { return d.slice(0, 4); })), function (y) { return y; }, dateStr.slice(0, 4));
      fillMonths(dateStr.slice(5, 7), dateStr.slice(8, 10));
      box.hidden = false;
      btn.setAttribute("aria-expanded", "true");
    }
    function close() { box.hidden = true; btn.setAttribute("aria-expanded", "false"); }
    btn.addEventListener("click", function () { if (box.hidden) open(); else close(); });
    ySel.addEventListener("change", function () { fillMonths(mSel.value, dSel.value); });
    mSel.addEventListener("change", function () { fillDays(dSel.value); });
    document.getElementById("dpGo").addEventListener("click", function () {
      close();
      goTo(ySel.value + "-" + mSel.value + "-" + dSel.value);
    });
    document.getElementById("dpToday").addEventListener("click", function () { close(); goTo(effectiveToday()); });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape") close(); }, { once: true });
  }

  // Arrows step to the nearest day we actually have (a backfill may leave gaps).
  function stepAvailable(dateStr, dir) {
    var dates = index.available_dates;
    if (dir > 0) {
      for (var i = 0; i < dates.length; i++) if (dates[i] > dateStr) return dates[i];
    } else {
      for (var j = dates.length - 1; j >= 0; j--) if (dates[j] < dateStr) return dates[j];
    }
    return null;
  }

  function wireNavBar(dateStr) {
    var prevBtn = document.getElementById("prevBtn");
    var nextBtn = document.getElementById("nextBtn");
    var todayBtn = document.getElementById("todayBtn");
    if (prevBtn) prevBtn.addEventListener("click", function () { var d = stepAvailable(dateStr, -1); if (d) goTo(d); });
    if (nextBtn) nextBtn.addEventListener("click", function () { var d = stepAvailable(dateStr, 1); if (d) goTo(d); });
    if (todayBtn) todayBtn.addEventListener("click", function () { goTo(effectiveToday()); });
    wireDatePicker(dateStr);
    DoxySync.renderStatus();
  }

  // Service | Readings. The service is the default whenever a text is opened.
  // Each side keeps the scroll place TextScroll already stores for that text.
  function applyServiceView(panel, view) {
    if (!panel) return;
    var has = panel.getAttribute("data-has-readings") === "1";
    if (!has) view = "service";
    panel.setAttribute("data-view", view);
    var service = panel.querySelector(".svc-view-service");
    var readings = panel.querySelector(".svc-view-readings");
    if (service) service.hidden = view === "readings";
    if (readings) readings.hidden = view !== "readings";
    showActiveToolbar();
    var toggle = document.querySelector('.view-toggle[data-group="' + panel.getAttribute("data-group") + '"]');
    if (toggle) {
      toggle.hidden = !has;
      toggle.querySelectorAll(".view-toggle-btn").forEach(function (b) {
        var on = has && b.getAttribute("data-view") === view;
        b.classList.toggle("is-on", on);
        b.setAttribute("aria-selected", on ? "true" : "false");
      });
    }
  }

  function wireTextChoosers() {
    document.querySelectorAll(".text-switch").forEach(function (sw) {
      var group = sw.getAttribute("data-group");
      var sec = sw.closest(".cs, .svc-page");
      // Stack the text's own sticky header (Resume / Note / search) right under the chips.
      function measure() { if (sec && sw.offsetHeight) sec.style.setProperty("--switch-h", sw.offsetHeight + "px"); }
      if (sec) sec.addEventListener("cs-toggle", function () { setTimeout(measure, 0); });
      window.addEventListener("resize", measure);
      measure();
      var toggle = sw.querySelector(".view-toggle");
      if (toggle) {
        toggle.addEventListener("click", function (e) {
          var btn = e.target.closest(".view-toggle-btn");
          if (!btn || btn.getAttribute("aria-selected") === "true") return;
          var panel = document.querySelector('.service-text-panel[data-group="' + group + '"]:not([hidden])');
          if (!panel || panel.getAttribute("data-has-readings") !== "1") return;
          if (PAGE === "services") TextScroll.save(true);
          applyServiceView(panel, btn.getAttribute("data-view"));
          measure();
          if (PAGE === "services") TextScroll.restore();
        });
      }
      var selectBtn = sw.querySelector(".text-select");
      var selectList = sw.querySelector(".text-select-list");
      function setListOpen(on) {
        if (selectList) selectList.hidden = !on;
        if (selectBtn) selectBtn.setAttribute("aria-expanded", on ? "true" : "false");
        measure();
      }
      function showText(idx) {
        var opt = sw.querySelector('.text-select-option[data-index="' + idx + '"]');
        if (!opt) return;
        if (PAGE === "services") TextScroll.save(true);
        var label = sw.querySelector(".text-select-label");
        if (label) label.textContent = opt.getAttribute("data-display") || opt.textContent;
        sw.querySelectorAll(".text-select-option").forEach(function (c) {
          c.setAttribute("aria-selected", c === opt ? "true" : "false");
        });
        document.querySelectorAll('.service-text-panel[data-group="' + group + '"]').forEach(function (p) {
          p.hidden = p.getAttribute("data-index") !== String(idx);
        });
        var panel = document.querySelector('.service-text-panel[data-group="' + group + '"][data-index="' + idx + '"]');
        applyServiceView(panel, "service");
        var scroller = sw.closest(".cs-body");
        if (scroller && panel) scroller.scrollTop = Math.max(0, panel.offsetTop - scroller.offsetTop - sw.offsetHeight);
        setListOpen(false);
        if (PAGE === "services") {
          try { localStorage.setItem("serviceTextChoice:" + currentDate, opt.getAttribute("data-label") || ""); } catch (e) {}
          TextScroll.restore();
        }
      }
      sw.showText = showText;
      if (selectBtn) selectBtn.addEventListener("click", function () {
        setListOpen(selectList && selectList.hidden);
      });
      sw.addEventListener("click", function (e) {
        var opt = e.target.closest(".text-select-option");
        if (!opt || opt.getAttribute("data-group") !== group) return;
        showText(opt.getAttribute("data-index"));
      });
      document.addEventListener("click", function (e) {
        if (!sw.contains(e.target)) setListOpen(false);
      });
      document.addEventListener("keydown", function (e) {
        if (e.key === "Escape") setListOpen(false);
      });
    });
  }

  /* Per-text scroll memory on services.html (Aimee, Nov 2026: "when I switch
     between service texts, it picks up where I left off"). Keyed by date +
     chip label in localStorage (`serviceTextScroll:<date>:<label>`), so it
     survives reloads. The Readings side of the same text uses that key plus
     `:readings`. The spot is stored as the first line visible under the
     pinned header + chips + search bar ({para, off}, or {reading, off} on
     the readings side), with a pixel fallback, so it holds even if fonts or
     notes shift the layout. Resume (last checked line) and search jumps are
     explicit jumps: they just scroll, and the place they land is remembered
     like any other scroll. */
  var TextScroll = (function () {
    var restoring = 0, timer = null, userMoved = false, gen = 0;
    function activePanel() { return document.querySelector(".svc-page .service-text-panel:not([hidden])"); }
    function key(panel) {
      var opt = document.querySelector('.text-select-option[data-group="' + panel.getAttribute("data-group") + '"][data-index="' + panel.getAttribute("data-index") + '"]');
      if (!opt || !currentDate) return null;
      var k = "serviceTextScroll:" + currentDate + ":" + (opt.getAttribute("data-display") || opt.textContent);
      if (panel.getAttribute("data-view") === "readings") k += ":readings";
      return k;
    }
    // The text pane is the only scroller. Its top edge is where a line counts
    // as visible; the menu sits above it and does not cover the text.
    function scroller() { return document.getElementById("svcScroller"); }
    function viewTop(sc) { return sc.getBoundingClientRect().top; }
    function save(force) {
      var panel = activePanel();
      var sc = scroller();
      if (!panel || !sc || (restoring && !force)) return;
      var k = key(panel);
      if (!k) return;
      var top = viewTop(sc), rec = { y: Math.round(sc.scrollTop) };
      if (panel.getAttribute("data-view") === "readings") {
        var blocks = panel.querySelectorAll(".svc-view-readings .reading-block");
        for (var b = 0; b < blocks.length; b++) {
          var rb = blocks[b].getBoundingClientRect();
          if (rb.height && rb.bottom > top + 1) { rec.reading = b; rec.off = Math.round(rb.top - top); break; }
        }
      } else {
        var lines = panel.querySelectorAll(".checkable-line[data-para]");
        for (var i = 0; i < lines.length; i++) {
          var r = lines[i].getBoundingClientRect();
          if (r.height && r.bottom > top + 1) { rec.para = +lines[i].getAttribute("data-para"); rec.off = Math.round(r.top - top); break; }
        }
      }
      if (sc.scrollTop < 2) rec = { top: true };
      try { localStorage.setItem(k, JSON.stringify(rec)); } catch (e) {}
    }
    function apply(panel, rec) {
      var sc = scroller();
      if (!sc) return;
      if (!rec || rec.top) { sc.scrollTop = 0; return; }
      if (panel.getAttribute("data-view") === "readings" && rec.reading != null) {
        var block = panel.querySelectorAll(".svc-view-readings .reading-block")[rec.reading];
        if (block && block.getBoundingClientRect().height) {
          sc.scrollTop += block.getBoundingClientRect().top - viewTop(sc) - (rec.off || 0);
          return;
        }
      }
      var line = rec.para != null && panel.getAttribute("data-view") !== "readings"
        ? panel.querySelector('.checkable-line[data-para="' + rec.para + '"]') : null;
      if (line && line.getBoundingClientRect().height) {
        sc.scrollTop += line.getBoundingClientRect().top - viewTop(sc) - (rec.off || 0);
      } else if (rec.y != null) {
        sc.scrollTop = rec.y;
      }
    }
    function restore() {
      var panel = activePanel();
      if (!panel) return;
      var my = ++gen;
      var view = panel.getAttribute("data-view") || "service";
      var k = key(panel), rec = null;
      try { rec = k && JSON.parse(localStorage.getItem(k) || "null"); } catch (e) {}
      restoring = 1; userMoved = false;
      apply(panel, rec);
      // Settle once more after late layout (fonts, measured sticky heights),
      // unless she has started scrolling herself or switched views.
      setTimeout(function () {
        if (my !== gen || userMoved || activePanel() !== panel || (panel.getAttribute("data-view") || "service") !== view) return;
        apply(panel, rec);
      }, 250);
      setTimeout(function () { if (my === gen) restoring = 0; }, 450);
    }
    function onScroll() {
      if (restoring) return;
      clearTimeout(timer);
      timer = setTimeout(save, 250);
    }
    function wire() {
      if ("scrollRestoration" in history) history.scrollRestoration = "manual";
      var sc = scroller();
      if (sc) sc.addEventListener("scroll", onScroll, { passive: true });
      ["touchstart", "wheel", "keydown", "mousedown"].forEach(function (ev) {
        (sc || window).addEventListener(ev, function (e) {
          if (!sc || (e.target && sc.contains(e.target))) userMoved = true;
        }, { passive: true });
      });
      window.addEventListener("pagehide", function () { clearTimeout(timer); save(); });
      document.addEventListener("visibilitychange", function () { if (document.hidden) { clearTimeout(timer); save(); } });
    }
    return { save: save, restore: restore, wire: wire };
  })();

  function applyProgress(container, n) {
    container.querySelectorAll(".line-check").forEach(function (cb) {
      cb.checked = parseInt(cb.getAttribute("data-index"), 10) < n;
    });
  }

  function wireCheckableBodies() {
    document.querySelectorAll(".checkable-body").forEach(function (container) {
      var key = container.getAttribute("data-storage-key");
      var saved = parseInt(localStorage.getItem(key) || "0", 10);
      applyProgress(container, saved);
      container.addEventListener("change", function (e) {
        if (!e.target.classList.contains("line-check")) return;
        var idx = parseInt(e.target.getAttribute("data-index"), 10);
        var n = e.target.checked ? idx + 1 : idx;
        applyProgress(container, n);
        localStorage.setItem(key, String(n));
      });
    });
  }

  function wireJumpButtons() {
    document.querySelectorAll(".checkable-body").forEach(function (container) {
      var bar = toolbarFor(container);
      var btn = bar && bar.querySelector(".jump-to-progress");
      if (!btn) return;
      btn.addEventListener("click", function () {
        var key = container.getAttribute("data-storage-key");
        var n = parseInt(localStorage.getItem(key) || "0", 10);
        if (n <= 0) return;
        var line = null;
        container.querySelectorAll(".checkable-rows .checkable-line[data-para]").forEach(function (r) {
          if (+r.getAttribute("data-para") <= n - 1) line = r;
        });
        if (!line) return;
        ensureSectionOpen(line);
        scrollInPane(line);
        line.classList.add("search-current");
        setTimeout(function () { line.classList.remove("search-current"); }, 1500);
      });
    });
  }

  function wireTextSearch() {
    document.querySelectorAll(".checkable-body").forEach(function (container) {
      var bar = toolbarFor(container);
      if (!bar) return;
      var input = bar.querySelector(".text-search-input");
      var clearBtn = bar.querySelector(".text-search-clear");
      var countEl = bar.querySelector(".text-search-count");
      var lineEls = [];
      container.querySelectorAll(".line-text, .title-sub").forEach(function (el) {
        if (el.closest(".homily-marker") || el.closest(".choir-resp") || el.closest(".rubric-line")) return;
        lineEls.push(el);
      });
      container.querySelectorAll(".reading-fill p:not(.reading-fill-src)").forEach(function (el) { lineEls.push(el); });
      var matches = [];
      var currentIndex = -1;

      function matchRow(el) {
        return (el && el.closest && (el.closest(".checkable-line") || el.closest(".reading-fill") || el.closest(".reading-block"))) || el;
      }
      function goToMatch(i) {
        if (!matches.length) return;
        currentIndex = ((i % matches.length) + matches.length) % matches.length;
        matches.forEach(function (el) { var row = matchRow(el); if (row) row.classList.remove("search-current"); });
        var target = matches[currentIndex];
        var row = matchRow(target);
        ensureSectionOpen(row || target);
        if (row) row.classList.add("search-current");
        scrollInPane(row || target);
        countEl.textContent = (currentIndex + 1) + " of " + matches.length;
      }

      function runSearch() {
        var query = input.value.trim().toLowerCase();
        clearBtn.hidden = !input.value;
        matches = [];
        currentIndex = -1;
        lineEls.forEach(function (el) {
          var row = matchRow(el);
          if (row) row.classList.remove("search-current");
          var text = el.textContent;
          if (!query) {
            el.textContent = text;
            return;
          }
          var idx = text.toLowerCase().indexOf(query);
          if (idx === -1) {
            el.textContent = text;
            return;
          }
          el.innerHTML =
            esc(text.slice(0, idx)) +
            "<mark>" + esc(text.slice(idx, idx + query.length)) + "</mark>" +
            esc(text.slice(idx + query.length));
          matches.push(el);
        });
        if (matches.length) {
          goToMatch(0);
        } else {
          countEl.textContent = query ? "No matches" : "";
        }
      }

      input.addEventListener("input", runSearch);
      // Clearing must not pop the keyboard up or move her place in the text:
      // keep the tap from focusing anything, clear, then blur the input and
      // restore the scroll positions the keyboard/relayout may have nudged.
      // (mousedown, not touchstart: cancelling touchstart would also cancel
      // the click on touch screens.)
      ["pointerdown", "mousedown"].forEach(function (evt) {
        clearBtn.addEventListener(evt, function (e) { e.preventDefault(); });
      });
      clearBtn.addEventListener("click", function (e) {
        e.preventDefault();
        var sc = servicesScroller();
        var kept = sc ? sc.scrollTop : window.scrollY;
        input.value = "";
        runSearch();
        input.blur();
        if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
        if (sc) sc.scrollTop = kept;
        else window.scrollTo(window.scrollX, kept);
      });
      bar.querySelectorAll(".text-search-nav").forEach(function (btn) {
        btn.addEventListener("click", function () {
          goToMatch(currentIndex + parseInt(btn.getAttribute("data-dir"), 10));
        });
      });
    });
  }

  /* ---- Anchored notes -------------------------------------------------
     Notes pinned to a line of a service text, saved on this device only
     (localStorage, one list per day). Press-and-hold a line, or tap
     "＋ Note" to pin to the top visible line. */
  function anchoredKey(dateStr) { return "anchoredNotes:" + dateStr; }
  function loadAnchored(dateStr) {
    try { return JSON.parse(localStorage.getItem(anchoredKey(dateStr)) || "[]"); } catch (e) { return []; }
  }
  function saveAnchored(dateStr, list) {
    if (list.length) localStorage.setItem(anchoredKey(dateStr), JSON.stringify(list));
    else localStorage.removeItem(anchoredKey(dateStr));
    DoxySync.changed(dateStr);
  }
  function quoteOf(text, words) {
    var w = text.trim().split(/\s+/);
    return w.slice(0, words).join(" ") + (w.length > words ? "…" : "");
  }
  function sortedAnchored(dateStr) {
    return loadAnchored(dateStr).slice().sort(function (a, b) {
      var sa = serviceOrder.indexOf(a.service), sb = serviceOrder.indexOf(b.service);
      if (sa !== sb) return (sa < 0 ? 999 : sa) - (sb < 0 ? 999 : sb);
      return a.para - b.para;
    });
  }

  function renderAnchoredMarkers(dateStr) {
    var notes = loadAnchored(dateStr);
    document.querySelectorAll(".checkable-body .anchored-note").forEach(function (el) { el.remove(); });
    notes.forEach(function (n) {
      document.querySelectorAll(".checkable-body").forEach(function (body) {
        if (body.getAttribute("data-service") !== n.service) return;
        var row = body.querySelector('.checkable-line[data-para="' + n.para + '"]');
        if (!row) return;
        var btn = document.createElement("button");
        btn.type = "button";
        btn.className = "anchored-note";
        btn.setAttribute("data-note-id", n.id);
        btn.textContent = n.text;
        row.insertAdjacentElement("afterend", btn);
      });
    });
    var summary = document.querySelector(".anchored-summary");
    if (summary) {
      var counts = {};
      notes.forEach(function (n) { counts[n.service] = (counts[n.service] || 0) + 1; });
      summary.innerHTML = notes.length
        ? "&#x1F4DD; " + notes.length + (notes.length === 1 ? " note" : " notes") + " in " +
          Object.keys(counts).length + (Object.keys(counts).length === 1 ? " text" : " texts")
        : "No notes yet &middot; press and hold a line to add one";
    }
  }

  function openNoteSheet(dateStr, opts) {
    // opts: {id} to edit, or {service, para, lineText} to add
    var list = loadAnchored(dateStr);
    var existing = opts.id ? list.filter(function (n) { return n.id === opts.id; })[0] : null;
    var quote = existing ? existing.quote : quoteOf(opts.lineText, 8);
    var service = existing ? existing.service : opts.service;
    var backdrop = document.createElement("div");
    backdrop.className = "note-sheet-backdrop";
    backdrop.innerHTML =
      '<div class="note-sheet" role="dialog" aria-label="Note">' +
      "<h3>Note &middot; " + esc(service) + "</h3>" +
      '<p class="note-quote">&ldquo;' + esc(quote) + "&rdquo;</p>" +
      '<textarea class="notes-textarea" autocapitalize="sentences" placeholder="Your note…"></textarea>' +
      '<div class="note-sheet-actions">' +
      (existing ? '<button type="button" class="note-delete">Delete</button>' : "") +
      '<button type="button" class="note-cancel">Cancel</button>' +
      '<button type="button" class="note-save">Save</button>' +
      "</div></div>";
    document.body.appendChild(backdrop);
    var ta = backdrop.querySelector("textarea");
    ta.value = existing ? existing.text : "";
    setTimeout(function () { ta.focus(); }, 50);
    function close() { backdrop.remove(); }
    backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
    backdrop.querySelector(".note-cancel").addEventListener("click", close);
    backdrop.querySelector(".note-save").addEventListener("click", function () {
      var text = ta.value.trim();
      var cur = loadAnchored(dateStr);
      if (existing) {
        cur = cur.map(function (n) { return n.id === existing.id ? Object.assign({}, n, { text: text, updated: new Date().toISOString() }) : n; });
        if (!text) cur = cur.filter(function (n) { return n.id !== existing.id; });
      } else if (text) {
        cur.push({ id: "n" + Date.now().toString(36), service: service, para: opts.para, quote: quote, text: text, updated: new Date().toISOString() });
      }
      saveAnchored(dateStr, cur);
      close();
      renderAnchoredMarkers(dateStr);
    });
    var del = backdrop.querySelector(".note-delete");
    if (del) del.addEventListener("click", function () {
      if (!confirm("Delete this note?")) return;
      saveAnchored(dateStr, loadAnchored(dateStr).filter(function (n) { return n.id !== existing.id; }));
      close();
      renderAnchoredMarkers(dateStr);
    });
  }

  function wireAnchoredNotes(dateStr) {
    document.querySelectorAll(".checkable-body").forEach(function (body) {
      var service = body.getAttribute("data-service");
      var rows = body.querySelector(".checkable-rows");
      var timer = null, pressed = null, suppressClick = false, startX = 0, startY = 0;
      function cancel() {
        if (timer) clearTimeout(timer);
        timer = null;
        if (pressed) pressed.classList.remove("note-pressing");
        pressed = null;
      }
      rows.addEventListener("pointerdown", function (e) {
        var row = e.target.closest(".checkable-line");
        if (!row || e.target.closest(".anchored-note")) return;
        startX = e.clientX; startY = e.clientY;
        pressed = row;
        row.classList.add("note-pressing");
        timer = setTimeout(function () {
          timer = null;
          row.classList.remove("note-pressing");
          suppressClick = true;
          if (navigator.vibrate) navigator.vibrate(15);
          openNoteSheet(dateStr, { service: service, para: +row.getAttribute("data-para"), lineText: row.querySelector(".line-text").textContent });
        }, 550);
      });
      rows.addEventListener("pointermove", function (e) {
        if (timer && (Math.abs(e.clientX - startX) > 8 || Math.abs(e.clientY - startY) > 8)) cancel();
      });
      ["pointerup", "pointercancel", "pointerleave"].forEach(function (t) { rows.addEventListener(t, cancel); });
      rows.addEventListener("contextmenu", function (e) { if (e.target.closest(".checkable-line")) e.preventDefault(); });
      // A long-press must not also toggle the line's checkbox.
      rows.addEventListener("click", function (e) {
        if (suppressClick) { suppressClick = false; e.preventDefault(); e.stopPropagation(); return; }
        var marker = e.target.closest(".anchored-note");
        if (marker) { e.preventDefault(); openNoteSheet(dateStr, { id: marker.getAttribute("data-note-id") }); }
      }, true);

      var noteBar = toolbarFor(body);
      var noteBtn = noteBar && noteBar.querySelector(".add-note-btn");
      if (noteBtn) noteBtn.addEventListener("click", function () {
        // Pin to the first line visible in the text pane.
        var sc = servicesScroller();
        var minTop = sc ? sc.getBoundingClientRect().top : 0;
        var target = null;
        body.querySelectorAll(".checkable-rows .checkable-line").forEach(function (row) {
          if (target) return;
          if (row.getBoundingClientRect().bottom > minTop + 4) target = row;
        });
        if (!target) return;
        openNoteSheet(dateStr, { service: service, para: +target.getAttribute("data-para"), lineText: target.querySelector(".line-text").textContent });
      });
    });
    renderAnchoredMarkers(dateStr);
  }

  document.addEventListener("click", onDoxyClick);
  function onDoxyClick(e) {
    var btn = e.target.closest(".notes-doxy");
    if (!btn) return;
    window.open(doxyIssueUrl(currentDate, legacyLiturgyNotes(currentDate)), "_blank", "noopener");
  }

  /* "Send to Doxy": a prefilled GitHub new-issue link. No token or secret is
     involved; GitHub asks her to sign in and she submits it herself. */
  var DOXY_ISSUE_BASE = "https://github.com/aimee-blanchard/daily-orthodox-brief/issues/new";
  var DOXY_MAX_URL = 7500;

  function doxyTitle(dateStr) {
    var fd = friendlyDate(dateStr);
    return "Service notes – " + fd.weekday + ", " + fd.date;
  }

  // Markdown body for a day's notes (manual link and auto-send share it).
  // `limit` clips each note (only needed to fit the manual link's URL).
  function doxyNotesBody(dateStr, generalNote, limit) {
    var fd = friendlyDate(dateStr);
    var general = (generalNote || "").replace(/^[•\s]+$/, "").trim();
    var anchored = sortedAnchored(dateStr);
    function clip(t, n) { return n == null || t.length <= n ? t : t.slice(0, n) + "…"; }
    var out = "**Date:** " + fd.weekday + ", " + fd.date + " (" + dateStr + ")\n";
    var lastService = null;
    anchored.forEach(function (n, i) {
      if (n.service !== lastService) {
        out += "\n### " + n.service + "\n";
        lastService = n.service;
      }
      out += "\n**" + (i + 1) + ".** At “" + n.quote + "” (paragraph " + (n.para + 1) + ")\n\n" +
        clip(n.text, limit).split("\n").map(function (l) { return "> " + l; }).join("\n") + "\n";
    });
    if (general) out += "\n### Liturgy Notes (earlier notes box)\n\n" + clip(general, limit) + "\n";
    if (!anchored.length && !general) out += "\n(No notes yet.)\n";
    return { body: out, count: anchored.length + (general ? 1 : 0) };
  }

  function doxyIssueUrl(dateStr, generalNote) {
    var title = doxyTitle(dateStr);
    function build(limit) {
      var out = doxyNotesBody(dateStr, generalNote, limit).body;
      if (limit != null) out += "\n> ⚠️ Some notes were too long for a link and were cut off (marked …). Paste the rest below.\n";
      return DOXY_ISSUE_BASE + "?labels=doxy-notes&title=" + encodeURIComponent(title) + "&body=" + encodeURIComponent(out);
    }
    var url = build(null);
    if (url.length <= DOXY_MAX_URL) return url;
    var lo = 20, hi = 5000;
    while (lo < hi) {
      var mid = Math.ceil((lo + hi) / 2);
      if (build(mid).length <= DOXY_MAX_URL) lo = mid; else hi = mid - 1;
    }
    return build(lo);
  }

  /* ---- Auto-send notes to Doxy ------------------------------------------
     Optional. Aimee creates a fine-grained GitHub token once, scoped to this
     repo with Issues read/write only, and pastes it on her phone. It's kept
     only in that phone's localStorage (never in the repo or the page code).
     Then each day's service notes are copied to ONE GitHub issue per day
     (label doxy-notes, title "Service notes – <day>"; the body carries a
     hidden <!-- doxy-sync date=YYYY-MM-DD --> marker), created on the first
     note and updated in place a few seconds after every change, when she
     leaves the page, and when the phone comes back online. Notes always save
     locally first, so they work offline and with auto-send off; the manual
     Send to Doxy link stays as a fallback. */
  var DoxySync = (function () {
    var OWNER = "aimee-blanchard", REPO = OWNER + "/daily-orthodox-brief";
    var API = "https://api.github.com";
    var TOKEN_KEY = "doxySync:token", STATE_KEY = "doxySync:state", LOCK_KEY = "doxySync:lock";
    var DEBOUNCE_MS = 4000;
    var TOKEN_URL = "https://github.com/settings/personal-access-tokens/new?" + [
      "name=" + encodeURIComponent("Doxy notes auto-send"),
      "description=" + encodeURIComponent("Daily Orthodox Brief: lets the phone file service notes as issues in aimee-blanchard/daily-orthodox-brief. Issues only."),
      "target_name=" + OWNER, "expires_in=366", "issues=write"].join("&");
    var timer = null, busy = false, again = false, sending = false;

    function token() { try { return localStorage.getItem(TOKEN_KEY) || ""; } catch (e) { return ""; } }
    function enabled() { return !!token(); }
    function state() {
      var s = null;
      try { s = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); } catch (e) {}
      s = s || {};
      s.dates = s.dates || {}; s.dirty = s.dirty || {};
      return s;
    }
    function setState(s) { try { localStorage.setItem(STATE_KEY, JSON.stringify(s)); } catch (e) {} }
    function hash(str) {
      var h = 5381;
      for (var i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0;
      return (h >>> 0).toString(36);
    }
    function marker(d) { return "<!-- doxy-sync date=" + d + " -->"; }
    function chicago(iso) {
      try {
        return new Date(iso).toLocaleString("en-US", { timeZone: "America/Chicago", weekday: "short", month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZoneName: "short" });
      } catch (e) { return iso; }
    }
    function timeOnly(iso) {
      try { return new Date(iso).toLocaleTimeString("en-US", { timeZone: "America/Chicago", hour: "numeric", minute: "2-digit" }); } catch (e) { return ""; }
    }
    function issueFor(d) {
      var nb = doxyNotesBody(d, legacyLiturgyNotes(d), null);
      var body = nb.body + "\n---\n_Sent automatically from the Daily Orthodox Brief · " + nb.count +
        (nb.count === 1 ? " note" : " notes") + " · last updated " + chicago(new Date().toISOString()) + "_\n" + marker(d) + "\n";
      // The hash ignores the timestamp so an unchanged day isn't re-sent.
      return { title: doxyTitle(d), body: body, count: nb.count, hash: hash(doxyTitle(d) + nb.body) };
    }

    function api(method, path, body, opts) {
      var init = {
        method: method,
        headers: { Accept: "application/vnd.github+json", Authorization: "Bearer " + ((opts && opts.token) || token()), "X-GitHub-Api-Version": "2022-11-28" },
        cache: "no-store",
      };
      if (body !== undefined) { init.headers["Content-Type"] = "application/json"; init.body = JSON.stringify(body); }
      if (opts && opts.keepalive) init.keepalive = true;
      return fetch(API + path, init).then(function (r) {
        return r.text().then(function (t) {
          var j = null;
          try { j = t ? JSON.parse(t) : null; } catch (e) {}
          return { status: r.status, ok: r.ok, json: j };
        });
      });
    }

    function changed(d) {
      if (!enabled() || !d) { renderStatus(); return; }
      var s = state();
      s.dirty[d] = Date.now();
      setState(s);
      renderStatus();
      schedule(DEBOUNCE_MS);
    }
    function schedule(ms) {
      clearTimeout(timer);
      timer = setTimeout(flush, ms);
    }

    function takeLock() {
      var now = Date.now(), held = +(localStorage.getItem(LOCK_KEY) || 0);
      if (held && now - held < 20000) return false;
      localStorage.setItem(LOCK_KEY, String(now));
      return true;
    }
    function dropLock() { localStorage.removeItem(LOCK_KEY); }

    function flush() {
      if (!enabled()) return Promise.resolve();
      if (busy) { again = true; return Promise.resolve(); }
      var s = state();
      var dates = Object.keys(s.dirty).sort();
      if (!dates.length) { renderStatus(); return Promise.resolve(); }
      if (navigator.onLine === false) { renderStatus(); return Promise.resolve(); }
      if (!takeLock()) { schedule(5000); return Promise.resolve(); }
      busy = true; sending = true; renderStatus();
      var chain = Promise.resolve();
      dates.forEach(function (d) { chain = chain.then(function () { return syncDate(d); }); });
      return chain.then(function () {
        var st = state(); st.error = null; setState(st);
      }).catch(function (err) {
        var st = state();
        st.error = { kind: err && err.kind || "network", status: err && err.status || 0, at: new Date().toISOString() };
        setState(st);
        // Network trouble: try again later; key problems wait for her.
        if (!err || err.kind === "network" || err.kind === "server") schedule(60000);
      }).then(function () {
        busy = false; sending = false; dropLock(); renderStatus();
        if (again) { again = false; schedule(1000); }
      });
    }

    function fail(r) {
      var e = new Error("GitHub " + r.status);
      e.status = r.status;
      e.kind = r.status === 401 ? "auth" : (r.status === 403 || r.status === 404) ? "access" : r.status >= 500 ? "server" : "other";
      if (r.status === 403 && r.json && /rate limit/i.test(r.json.message || "")) e.kind = "server";
      return e;
    }
    function net() { var e = new Error("network"); e.kind = "network"; return e; }

    function findIssue(d) {
      return api("GET", "/repos/" + REPO + "/issues?labels=doxy-notes&state=all&creator=" + OWNER + "&per_page=100&sort=created&direction=desc")
        .catch(function () { throw net(); })
        .then(function (r) {
          if (!r.ok) throw fail(r);
          var hit = (r.json || []).filter(function (i) { return !i.pull_request && (i.body || "").indexOf(marker(d)) !== -1; })[0];
          return hit || null;
        });
    }

    function syncDate(d) {
      var s = state(), rec = s.dates[d] || {}, iss = issueFor(d);
      function done(issue) {
        var st = state();
        st.dates[d] = { issue: issue.number, url: issue.html_url, hash: iss.hash, sentAt: new Date().toISOString(), count: iss.count };
        // A change made while this request was in flight stays queued.
        if (st.dirty[d] && st.dirty[d] <= (s.dirty[d] || 0)) delete st.dirty[d];
        setState(st);
      }
      function clearDirty() { var st = state(); if (st.dirty[d] <= (s.dirty[d] || 0)) delete st.dirty[d]; setState(st); }
      if (rec.hash === iss.hash && rec.issue) { clearDirty(); return Promise.resolve(); }
      function create() {
        if (!iss.count) { clearDirty(); return Promise.resolve(); } // nothing to send yet
        return api("POST", "/repos/" + REPO + "/issues", { title: iss.title, body: iss.body, labels: ["doxy-notes"] })
          .catch(function () { throw net(); })
          .then(function (r) { if (!r.ok) throw fail(r); done(r.json); });
      }
      function update(num) {
        var patch = { title: iss.title, body: iss.body };
        if (iss.count) patch.state = "open"; // new notes reopen a day Doxy already closed
        return api("PATCH", "/repos/" + REPO + "/issues/" + num, patch)
          .catch(function () { throw net(); })
          .then(function (r) {
            if (r.status === 404 || r.status === 410) { var st = state(); delete st.dates[d]; setState(st); return create(); }
            if (!r.ok) throw fail(r);
            done(r.json);
          });
      }
      if (rec.issue) return update(rec.issue);
      return findIssue(d).then(function (found) { return found ? update(found.number) : create(); });
    }

    // Leaving the page: send what we can in one go (needs a known issue).
    function flushOnHide() {
      if (!enabled() || navigator.onLine === false) return;
      clearTimeout(timer);
      var s = state();
      Object.keys(s.dirty).forEach(function (d) {
        var rec = s.dates[d];
        if (!rec || !rec.issue) return;
        var iss = issueFor(d);
        if (iss.hash === rec.hash) return;
        var patch = { title: iss.title, body: iss.body };
        if (iss.count) patch.state = "open";
        try { api("PATCH", "/repos/" + REPO + "/issues/" + rec.issue, patch, { keepalive: true }).then(function (r) { if (r.ok) { var st = state(); st.dates[d].hash = iss.hash; st.dates[d].sentAt = new Date().toISOString(); delete st.dirty[d]; setState(st); } }).catch(function () {}); } catch (e) {}
      });
    }

    /* -- status line + setup sheet -- */
    function statusText(d) {
      if (!enabled()) return { cls: "off", html: "Auto-send to Doxy: off &middot; <u>Set up</u>" };
      var s = state(), dirty = Object.keys(s.dirty).length;
      if (s.error && (s.error.kind === "auth" || s.error.kind === "access"))
        return { cls: "err", html: "&#9888;&#xFE0E; Auto-send paused: " + (s.error.kind === "auth" ? "GitHub key expired or removed" : "key can&rsquo;t reach this repo") + " &middot; <u>Fix</u>" };
      if (sending) return { cls: "busy", html: "Auto-send: sending&hellip;" };
      if (dirty && navigator.onLine === false) return { cls: "wait", html: "Auto-send: offline &middot; will send when back online" };
      if (dirty) return { cls: "wait", html: "Auto-send: waiting to send&hellip;" };
      var rec = d && s.dates[d];
      if (rec && rec.sentAt) return { cls: "ok", html: "&#10003; Auto-sent to Doxy " + esc(timeOnly(rec.sentAt)) };
      return { cls: "ok", html: "&#10003; Auto-send to Doxy is on" };
    }
    function renderStatus() {
      document.querySelectorAll(".sync-status").forEach(function (el) {
        var st = statusText(el.getAttribute("data-date") || (typeof renderDate === "string" ? renderDate : null));
        el.innerHTML = st.html;
        el.className = el.className.replace(/\bsync-(off|err|busy|wait|ok)\b/g, "").trim() + " sync-" + st.cls;
      });
    }

    function openSheet() {
      var on = enabled(), s = state();
      var backdrop = document.createElement("div");
      backdrop.className = "note-sheet-backdrop";
      var recent = Object.keys(s.dates).sort().reverse().slice(0, 5).map(function (d) {
        var r = s.dates[d];
        return '<li><a href="' + esc(r.url || "#") + '" target="_blank" rel="noopener">' + esc(doxyTitle(d)) + "</a> &middot; " +
          (r.count || 0) + (r.count === 1 ? " note" : " notes") + " &middot; " + esc(chicago(r.sentAt)) + "</li>";
      }).join("");
      var err = s.error && (s.error.kind === "auth" || s.error.kind === "access")
        ? '<p class="sync-msg sync-msg-err">' + (s.error.kind === "auth"
          ? "GitHub says the key has expired or was deleted. Make a new one below and paste it in."
          : "The key can&rsquo;t reach this repository. Make sure it&rsquo;s set to <b>Only select repositories &rarr; daily-orthodox-brief</b> with <b>Issues: Read and write</b>.") + "</p>"
        : "";
      var setup =
        '<ol class="sync-steps">' +
        '<li><a class="sync-token-link" href="' + esc(TOKEN_URL) + '" target="_blank" rel="noopener">Open GitHub to make the key &#8599;</a><br>' +
        "Sign in as <b>" + OWNER + "</b> if asked. The name, expiry (1 year) and <b>Issues: Read and write</b> are filled in.</li>" +
        "<li>Under <b>Repository access</b>, choose <b>Only select repositories</b> and pick <b>daily-orthodox-brief</b>. Leave everything else as it is.</li>" +
        "<li>Tap <b>Generate token</b>, then copy the key (it starts with <code>github_pat_</code>).</li>" +
        '<li>Come back here, paste it, and tap Save.<br><input type="password" class="sync-token-input" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="github_pat_…">' +
        '<button type="button" class="sync-save">Save</button></li></ol>';
      backdrop.innerHTML =
        '<div class="note-sheet sync-sheet" role="dialog" aria-label="Auto-send notes to Doxy">' +
        "<h3>Auto-send notes to Doxy</h3>" +
        (on
          ? '<p class="sync-lead">On for this phone. Each day&rsquo;s service notes go to one GitHub issue for Doxy, a few seconds after you change them.</p>' + err +
            (recent ? '<ul class="sync-recent">' + recent + "</ul>" : '<p class="sync-lead">Nothing sent yet: add a note and it&rsquo;ll go out on its own.</p>') +
            '<div class="note-sheet-actions"><button type="button" class="sync-now">Send now</button><button type="button" class="sync-off">Turn off</button><button type="button" class="note-cancel">Close</button></div>' +
            '<details class="sync-replace"' + (err ? " open" : "") + "><summary>Replace the key</summary>" + setup + "</details>"
          : '<p class="sync-lead">Your notes already save on this phone. Set this up once and each day&rsquo;s notes are sent to Doxy automatically, so you don&rsquo;t have to tap Send to Doxy.</p>' + err + setup +
            '<div class="note-sheet-actions"><button type="button" class="note-cancel">Not now</button></div>') +
        '<p class="sync-status-msg" aria-live="polite"></p>' +
        '<p class="sync-fine">The key stays only on this phone (not in the app&rsquo;s code or on GitHub Pages) and can only open and edit issues in this one repository. Notes keep saving offline and with auto-send off, and the Send to Doxy button still works. &ldquo;Turn off&rdquo; removes the key from this phone; you can also delete it any time in GitHub &rarr; Settings &rarr; Developer settings &rarr; Fine-grained tokens.</p>' +
        "</div>";
      document.body.appendChild(backdrop);
      var msg = backdrop.querySelector(".sync-status-msg");
      function close() { backdrop.remove(); renderStatus(); }
      backdrop.addEventListener("click", function (e) { if (e.target === backdrop) close(); });
      backdrop.querySelectorAll(".note-cancel").forEach(function (b) { b.addEventListener("click", close); });
      var save = backdrop.querySelector(".sync-save");
      if (save) save.addEventListener("click", function () {
        var t = backdrop.querySelector(".sync-token-input").value.trim();
        save.disabled = true;
        msg.textContent = "Checking the key with GitHub…";
        verify(t).then(function () {
          localStorage.setItem(TOKEN_KEY, t);
          var st = state(); st.error = null;
          // Start with today's and recent days' notes (not old ones already sent by hand).
          Object.keys(localStorage).forEach(function (k) {
            var m = /^(?:anchoredNotes|liturgyNotes):(\d{4}-\d{2}-\d{2})$/.exec(k);
            if (m && m[1] >= recentCutoff()) st.dirty[m[1]] = Date.now();
          });
          setState(st);
          msg.textContent = "Saved. Auto-send is on.";
          setTimeout(function () { close(); flush(); }, 700);
        }).catch(function (e) {
          save.disabled = false;
          msg.textContent = e.message;
        });
      });
      var now = backdrop.querySelector(".sync-now");
      if (now) now.addEventListener("click", function () {
        var st = state(); st.error = null;
        Object.keys(localStorage).forEach(function (k) {
          var m = /^(?:anchoredNotes|liturgyNotes):(\d{4}-\d{2}-\d{2})$/.exec(k);
          if (m && m[1] >= recentCutoff()) st.dirty[m[1]] = Date.now();
        });
        if (typeof currentDate === "string" && currentDate) st.dirty[currentDate] = Date.now();
        setState(st);
        msg.textContent = "Sending…";
        flush().then(function () {
          var e = state().error;
          msg.textContent = e ? "Couldn’t send (" + (e.kind === "network" ? "no connection, will retry" : "GitHub " + e.status) + ")." : "Sent.";
        });
      });
      var off = backdrop.querySelector(".sync-off");
      if (off) off.addEventListener("click", function () {
        if (!confirm("Turn off auto-send on this phone? Your notes stay here; use Send to Doxy to send them.")) return;
        localStorage.removeItem(TOKEN_KEY);
        var st = state(); st.dirty = {}; st.error = null; setState(st);
        close();
      });
    }
    function recentCutoff() {
      var d = new Date(Date.now() - 2 * 86400000);
      return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0");
    }

    // Check a pasted key without changing anything on GitHub.
    function verify(t) {
      if (!t) return Promise.reject(new Error("Paste the key first."));
      if (/^(ghp|gho|ghu|ghs)_/.test(t)) return Promise.reject(new Error("That's a classic token, which can reach everything in your account. Please make a fine-grained one with the link in step 1."));
      if (!/^github_pat_[A-Za-z0-9_]{30,}$/.test(t)) return Promise.reject(new Error("That doesn't look like a GitHub fine-grained key (it should start with github_pat_)."));
      var o = { token: t };
      function netErr() { throw new Error("Couldn't reach GitHub. Check the connection and try again."); }
      return api("GET", "/user", undefined, o).catch(netErr).then(function (r) {
        if (r.status === 401) throw new Error("GitHub didn't accept that key. Copy it again (the whole thing) and paste it.");
        if (!r.ok) throw new Error("GitHub said " + r.status + " when checking the key.");
        var login = (r.json && r.json.login) || "";
        if (login.toLowerCase() !== OWNER) throw new Error("That key belongs to " + login + ", not " + OWNER + ". Make it while signed in as " + OWNER + ".");
        return api("GET", "/repos/" + REPO + "/issues?labels=doxy-notes&per_page=1", undefined, o).catch(netErr);
      }).then(function (r) {
        if (!r.ok) throw new Error("The key can't read this repository's issues. Choose Only select repositories → daily-orthodox-brief.");
        // An empty issue is refused (422) only after GitHub has checked the
        // key may create issues here; 403 means it may not. Nothing is created.
        return api("POST", "/repos/" + REPO + "/issues", {}, o).catch(netErr);
      }).then(function (r) {
        if (r.status === 422) return true;
        if (r.status === 403 || r.status === 404) throw new Error("The key can't create issues. Set Issues to Read and write for daily-orthodox-brief.");
        throw new Error("Unexpected answer from GitHub (" + r.status + ").");
      });
    }

    document.addEventListener("click", function (e) {
      var b = e.target.closest && e.target.closest(".sync-status");
      if (b) { e.preventDefault(); openSheet(); }
    });
    window.addEventListener("pagehide", flushOnHide);
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) flushOnHide(); else if (enabled()) schedule(500);
    });
    window.addEventListener("online", function () { renderStatus(); if (enabled()) schedule(500); });
    window.addEventListener("offline", renderStatus);
    window.addEventListener("storage", function (e) {
      if (e.key === STATE_KEY || e.key === TOKEN_KEY) renderStatus();
    });
    if (enabled()) setTimeout(function () { if (Object.keys(state().dirty).length) flush(); }, 1500);

    return { changed: changed, flush: flush, renderStatus: renderStatus, open: openSheet, enabled: enabled, _state: state };
  })();
  window.BriefSync = { renderStatus: function () { DoxySync.renderStatus(); } };

  /* Prayers Aimee asked to keep on the brief. The first four are the
     Great Vespers text (service notes, 12 Dec 2026); "Choir:" is a speaker
     label, not part of the prayer. "O Gladstone night" is Gladsome Light;
     the book does not begin that hymn with "O". The fifth is the priest's
     prayer at the reception of catechumens, from her baptism service book
     (pages 146–147); "Priest:" is left off the same way. */
  var MEMORIZE = [
    {
      name: "Gladsome Light",
      text: "Gladsome Light of the holy glory of the immortal, heavenly, holy and blessed Father: O Jesus Christ. In that we are come unto the setting of the sun and behold the light of evening, we hymn thee: Father, Son and Holy Spirit, God. For meet it is that at all times thou shouldest be magnified by voices holy, O Son of God who bestowest life; for which cause all the world doth glorify thee.",
    },
    {
      name: "Song of Simeon",
      text: "Lord, now lettest thou thy servant depart in peace, according to thy word. For mine eyes have seen thy salvation, which thou hast prepared before the face of all people, a light to lighten the Gentiles and the glory of thy people Israel.",
    },
    {
      name: "Our Father",
      text: "Our Father, who art in heaven, hallowed be thy Name; thy kingdom come; thy will be done on earth as it is in heaven. Give us this day our daily bread; and forgive us our trespasses, as we forgive those who trespass against us; and lead us not into temptation, but deliver us from the evil one.",
    },
    {
      name: "More Honorable than the Cherubim",
      text: "More honorable than the cherubim and more glorious beyond compare than the Seraphim, thou who without corruption didst bear God the Word and art truly Theotokos: we magnify thee.",
    },
    {
      name: "Prayer at the Reception of Catechumens",
      source: "From the Prayers at the Reception of Catechumens",
      text: "In thy Name, O Lord God of truth, and in the Name of thine Only-begotten Son, and of thy Holy Spirit, I lay my hand upon thy servant, N., who hath been found worthy to flee unto thy Holy Name, and to take refuge under the shelter of thy wings. Remove far from him his former delusion and fill him with the faith, hope and love which are in thee; that he may know that thou art the only true God with thine Only-begotten Son, our Lord Jesus Christ, and thy Holy Spirit. Enable him to walk in all thy commandments, and to fulfill those things which are well pleasing unto thee; for if a man do those things, he shall find life in them. Inscribe him in thy Book of Life, and unite him to the flock of thine inheritance. And may thy Holy Name be glorified in him, together with that of thy beloved Son, our Lord Jesus Christ, and of thy life-giving Spirit. Let thine eyes ever regard him with mercy, and let thine ears attend unto the voice of his supplication. Make him to rejoice in the works of his hands, and in all his generation; that he may render praise unto thee, may sing worship and glorify thy great and exalted Name always, all the days of his life. For all the Powers of Heaven sing praises unto thee, and thine is the Glory; of the Father, and of the Son, and of the Holy Spirit: now and ever, and unto ages of ages.",
    },
  ];

  function renderMemorizeCard() {
    var pieces = MEMORIZE.map(function (item) {
      var src = item.source ? '<p class="memorize-src">' + esc(item.source) + "</p>" : "";
      return (
        '<details class="memorize-piece">' +
        "<summary>" +
        '<span class="memorize-row">' +
        '<span class="memorize-name">' + esc(item.name) + "</span>" +
        '<span class="memorize-chevron" aria-hidden="true"></span>' +
        "</span></summary>" +
        src +
        '<p class="memorize-text">' + esc(item.text) + "</p>" +
        "</details>"
      );
    }).join("");
    return (
      '<section class="card memorize" aria-labelledby="memorize-title">' +
      '<h2 id="memorize-title">Things to memorize</h2>' +
      '<p class="memorize-note">The same words each day.</p>' +
      pieces + "</section>"
    );
  }

  function render(dateStr, day) {
    var lit = day.liturgical && day.liturgical.status === "ok" ? day.liturgical : null;
    renderDate = dateStr;

    var html = "";
    html += renderMiniFastingCalendar(dateStr);
    html += renderNavBar(dateStr);

    if (dateStr !== effectiveToday()) {
      html += '<button class="today-btn" id="todayBtn">Back to today</button>';
    }

    html += renderStalenessBanners();
    html += renderFeastSection(lit);
    html += renderSaintsSection(lit);
    html += renderStoriesSection(lit);
    html += renderServicesLink(lit, dateStr);
    html += '<div id="catechismSlot"></div>';
    html += renderParishSection(day);
    html += renderReadingSection(lit);
    html += renderMemorizeCard();
    html += renderFooter();

    if (!lit) {
      html =
        renderMiniFastingCalendar(dateStr) +
        renderNavBar(dateStr) +
        '<div class="banner">Couldn&rsquo;t reach the liturgical calendar for this day.</div>' +
        '<div id="catechismSlot"></div>' +
        renderParishSection(day) +
        renderMemorizeCard() +
        renderFooter();
    }

    app.innerHTML = html;
    currentDate = dateStr;
    wireNavBar(dateStr);
    if (window.Catechism) {
      window.Catechism.mount(document.getElementById("catechismSlot"), { dateStr: dateStr, today: effectiveToday(), events: day.events });
    }
  }

  /* Collapsible sections. Several can be open at once. window.BriefSections
     lets other code (catechism.js, jumps to a note or search hit) open one. */
  function setSectionOpen(sec, open) {
    if (!sec) return;
    var bar = sec.querySelector(".cs-bar"), body = sec.querySelector(".cs-body");
    sec.classList.toggle("open", open);
    bar.setAttribute("aria-expanded", open ? "true" : "false");
    body.hidden = !open;
    sec.dispatchEvent(new CustomEvent("cs-toggle", { detail: { open: open }, bubbles: true }));
  }
  function ensureSectionOpen(el) {
    var sec = el && el.closest ? el.closest(".cs") : null;
    if (sec && !sec.classList.contains("open")) setSectionOpen(sec, true);
    var skip = el && el.closest ? el.closest(".parish-skip.collapsed") : null;
    if (skip) setSkipOpen(skip, true);
  }
  function setSkipOpen(skip, open) {
    skip.classList.toggle("collapsed", !open);
    var b = skip.querySelector(".parish-skip-toggle");
    b.setAttribute("aria-expanded", open ? "true" : "false");
    b.querySelector(".parish-skip-show").textContent = open ? "Hide text" : "Show text";
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".parish-skip-toggle");
    if (b) setSkipOpen(b.closest(".parish-skip"), b.getAttribute("aria-expanded") !== "true");
  });
  window.BriefSections = { render: renderCollapsible, open: function (id) { setSectionOpen(document.querySelector('.cs[data-cs="' + id + '"]'), true); }, ensureOpen: ensureSectionOpen, setOpen: setSectionOpen };
  document.addEventListener("click", function (e) {
    var bar = e.target.closest && e.target.closest(".cs-bar");
    if (!bar || bar.classList.contains("cs-link")) return;
    var sec = bar.closest(".cs");
    var opening = !sec.classList.contains("open");
    setSectionOpen(sec, opening);
    // When closing a section she had scrolled into, bring its bar back into view.
    if (!opening && sec.getBoundingClientRect().top < pageHeadH()) sec.scrollIntoView({ block: "start" });
  });

  // "Read less" collapses a New Advent biography and brings its start back into view.
  document.addEventListener("click", function (e) {
    var btn = e.target.closest && e.target.closest(".na-less");
    if (!btn) return;
    var bio = btn.closest("details.na-bio");
    if (!bio) return;
    e.preventDefault();
    bio.open = false;
    var top = bio.getBoundingClientRect().top;
    if (top < pageHeadH() || top > window.innerHeight * 0.6) bio.scrollIntoView({ block: "start" });
  });

  /* ---- Service Texts page (services.html) ------------------------------ */
  function briefHref(dateStr) { return "index.html?d=" + dateStr; }
  function briefOpener() {
    try {
      var o = window.opener;
      if (!o || o.closed || o.location.origin !== location.origin) return null;
      var path = o.location.pathname, base = location.pathname.replace(/[^\/]*$/, "");
      return (path === base || path === base + "index.html") ? o : null;
    } catch (e) { return null; }
  }
  document.addEventListener("click", function (e) {
    var a = e.target.closest && e.target.closest("#backToBrief");
    if (!a) return;
    var o = briefOpener();
    if (!o) return; // plain link to the brief
    e.preventDefault();
    try { o.focus(); } catch (err) {}
    window.close();
    setTimeout(function () { if (!window.closed) location.href = a.href; }, 300);
  });
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest(".legacy-notes-delete");
    if (!b) return;
    if (!window.confirm("Delete these earlier Liturgy Notes? This can't be undone.")) return;
    localStorage.removeItem("liturgyNotes:" + currentDate);
    DoxySync.changed(currentDate);
    var card = b.closest(".legacy-notes");
    if (card) card.remove();
  });

  /* Section pages: "← Back to brief", the title and the date stay pinned at
     the top while the page scrolls (Aimee, Nov 2026). Its height goes into
     --page-head-h so the chips, search header and lesson picker stack under it. */
  function pageHead(title, fd, dateStr, withMenu) {
    var back = '<a class="back-link" id="backToBrief" href="' + esc(briefHref(dateStr)) + '">&larr; Back to brief</a>';
    var menuBtn = withMenu
      ? '<button type="button" class="menu-toggle" id="menuToggle" aria-expanded="true" aria-controls="svcMenu"><span class="menu-toggle-label">Menu</span><span class="menu-chevron" aria-hidden="true"></span></button>'
      : "";
    return '<div class="page-head-sticky" id="pageHead">' +
      '<div class="back-bar">' + back + menuBtn + "</div>" +
      '<header class="svc-page-head"><h1>' + esc(title) + "</h1><p>" + esc(fd.weekday + ", " + fd.date) + "</p></header></div>";
  }

  function servicesScroller() { return document.getElementById("svcScroller"); }

  function toolbarFor(container) {
    if (!container) return null;
    var id = container.getAttribute("data-storage-key");
    if (id) {
      var bars = document.querySelectorAll(".checkable-header");
      for (var i = 0; i < bars.length; i++) if (bars[i].getAttribute("data-for") === id) return bars[i];
    }
    return container.querySelector(".checkable-header");
  }

  // Center a line in the text pane. The window itself does not scroll.
  function scrollInPane(el) {
    var sc = servicesScroller();
    if (!sc || !el) {
      if (el) el.scrollIntoView({ block: "center" });
      return;
    }
    var er = el.getBoundingClientRect(), sr = sc.getBoundingClientRect();
    sc.scrollTop += er.top - sr.top - (sr.height - er.height) / 2;
  }

  function showActiveToolbar() {
    var panel = document.querySelector(".svc-page .service-text-panel:not([hidden])");
    var readings = panel && panel.getAttribute("data-view") === "readings";
    var body = panel && panel.querySelector(".checkable-body");
    var id = body ? body.getAttribute("data-storage-key") : null;
    document.querySelectorAll(".svc-toolbars .checkable-header").forEach(function (h) {
      h.hidden = !id || readings || h.getAttribute("data-for") !== id;
    });
  }

  var SERVICE_MENU_KEY = "serviceMenuOpen";
  function wireMenuToggle() {
    var btn = document.getElementById("menuToggle");
    var menu = document.getElementById("svcMenu");
    if (!btn || !menu) return;
    function setOpen(on) {
      menu.classList.toggle("is-collapsed", !on);
      btn.setAttribute("aria-expanded", on ? "true" : "false");
      btn.classList.toggle("is-collapsed", !on);
      try { localStorage.setItem(SERVICE_MENU_KEY, on ? "1" : "0"); } catch (e) {}
    }
    var saved = null;
    try { saved = localStorage.getItem(SERVICE_MENU_KEY); } catch (e) {}
    setOpen(saved !== "0");
    btn.addEventListener("click", function () {
      setOpen(btn.getAttribute("aria-expanded") !== "true");
    });
  }

  // Header and menu stay put. Only #svcScroller moves, so collapsing the
  // menu does not change the text's scroll offset.
  function layoutServicesShell() {
    var appEl = document.getElementById("app");
    appEl.classList.add("svc-shell");
    var menu = document.createElement("div");
    menu.id = "svcMenu";
    menu.className = "svc-menu";
    var hint = appEl.querySelector(".notes-hint");
    var sw = appEl.querySelector(".svc-page .text-switch");
    var prompt = appEl.querySelector(".text-switch-prompt");
    var foot = appEl.querySelector(".svc-page-foot");
    if (hint) menu.appendChild(hint);
    if (sw) menu.appendChild(sw);
    if (prompt) menu.appendChild(prompt);
    var bars = document.createElement("div");
    bars.className = "svc-toolbars";
    appEl.querySelectorAll(".checkable-header").forEach(function (h) { h.hidden = true; bars.appendChild(h); });
    menu.appendChild(bars);
    if (foot) menu.appendChild(foot);
    var scroller = document.createElement("div");
    scroller.id = "svcScroller";
    scroller.className = "svc-scroller";
    scroller.setAttribute("tabindex", "-1");
    var head = document.getElementById("pageHead");
    if (head && head.nextSibling) appEl.insertBefore(menu, head.nextSibling);
    else appEl.appendChild(menu);
    while (menu.nextSibling) scroller.appendChild(menu.nextSibling);
    appEl.appendChild(scroller);
    wireMenuToggle();
  }
  function pageHeadH() {
    var h = document.getElementById("pageHead");
    return h ? h.offsetHeight : 0;
  }
  function measurePageHead() {
    var h = pageHeadH();
    if (h) document.documentElement.style.setProperty("--page-head-h", h + "px");
  }
  window.addEventListener("resize", measurePageHead);

  function layoutCatechismShell() {
    var appEl = document.getElementById("app");
    appEl.classList.add("svc-shell");
    document.body.classList.add("text-shell");
    var menu = document.createElement("div");
    menu.id = "svcMenu";
    menu.className = "svc-menu";
    var scroller = document.createElement("div");
    scroller.id = "svcScroller";
    scroller.className = "svc-scroller";
    scroller.setAttribute("tabindex", "-1");
    var slot = document.getElementById("catechismSlot");
    var head = document.getElementById("pageHead");
    if (head && head.nextSibling) appEl.insertBefore(menu, head.nextSibling);
    else appEl.appendChild(menu);
    appEl.appendChild(scroller);
    if (slot) scroller.appendChild(slot);
    wireMenuToggle();
    if ("scrollRestoration" in history) history.scrollRestoration = "manual";
  }

  function renderSectionPage(page, dateStr, day) {
    var lit = day.liturgical && day.liturgical.status === "ok" ? day.liturgical : null;
    renderDate = dateStr;
    var fd = friendlyDate(dateStr);
    document.title = PAGE_TITLES[page] + " \u2013 " + fd.weekday + ", " + fd.date;
    var html = pageHead(PAGE_TITLES[page], fd, dateStr, page === "catechism");
    var body = "";
    if (page === "saints") body = lit ? renderSaintsSection(lit) + renderStoriesSection(lit) : "";
    else if (page === "parish") body = renderParishSection(day);
    else if (page === "readings") body = renderReadingSection(lit);
    else if (page === "catechism") body = '<div id="catechismSlot"></div>';
    html += body || '<div class="banner">Nothing for this day.</div>';
    app.innerHTML = html;
    if (page === "catechism") layoutCatechismShell();
    measurePageHead();
    currentDate = dateStr;
    if (page === "catechism" && window.Catechism) {
      window.Catechism.mount(document.getElementById("catechismSlot"), {
        dateStr: dateStr, today: effectiveToday(), events: day.events,
        view: new URLSearchParams(location.search).get("view") || null,
      });
    }
    // On its own page the section is simply open (no collapsing).
    document.querySelectorAll(".cs.page-mode").forEach(function (sec) { setSectionOpen(sec, true); });
  }

  function renderServicesPage(dateStr, day) {
    var lit = day.liturgical && day.liturgical.status === "ok" ? day.liturgical : null;
    var fd = friendlyDate(dateStr);
    document.title = "Service Texts – " + fd.weekday + ", " + fd.date;
    var html = pageHead("Service Texts", fd, dateStr, true);
    var body = lit ? renderServicesPageBody(lit, dateStr) : "";
    if (!body || !orderedServiceTexts(lit).length) {
      html += '<div class="banner">No service texts for this day.</div>';
    } else {
      html += '<p class="notes-hint">Tip: press and hold any line (or tap &ldquo;&#xFF0B; Note&rdquo;) to add a note there. Send to Doxy sends every note from every text for this day.</p>' + body;
    }
    var legacy = legacyLiturgyNotes(dateStr);
    if (legacy) {
      html += '<section class="card legacy-notes"><h2>Earlier Liturgy Notes</h2>' +
        '<p class="legacy-notes-hint">From the old notes box. Read-only; they&rsquo;re included when you Send to Doxy.</p>' +
        '<div class="legacy-notes-text">' + esc(legacy) + "</div>" +
        '<button type="button" class="legacy-notes-delete">Delete these notes</button></section>';
    }
    html += '<div class="svc-page-foot"><span class="foot-left"><span class="anchored-summary"></span>' +
      '<button type="button" class="sync-status" data-date="' + esc(dateStr) + '"></button></span>' +
      '<button type="button" class="notes-doxy">Send to Doxy &#8599;</button></div>';
    app.innerHTML = html;
    document.body.classList.add("text-shell");
    layoutServicesShell();
    measurePageHead();
    currentDate = dateStr;
    wireTextChoosers();
    wireCheckableBodies();
    wireTextSearch();
    wireJumpButtons();
    wireAnchoredNotes(dateStr);
    DoxySync.renderStatus();
    // Open the text she last had open for this day. After 3pm Central, if she
    // hasn't chosen one, open Vespers. Otherwise the first text with words.
    var choiceKey = "serviceTextChoice:" + dateStr;
    var options = [].slice.call(document.querySelectorAll(".text-select-option"));
    var saved = localStorage.getItem(choiceKey);
    var pick = options.filter(function (c) { return c.getAttribute("data-label") === saved; })[0];
    if (!pick && chicagoHour() >= 15) {
      pick = options.filter(function (c) { return /vespers/i.test(c.getAttribute("data-label") || ""); })[0];
    }
    if (!pick) pick = options.filter(function (c) { return document.querySelector('.service-text-panel[data-index="' + c.getAttribute("data-index") + '"] .checkable-body'); })[0] || options[0];
    TextScroll.wire();
    var sw = document.querySelector('.text-switch[data-group="service"]');
    if (pick && sw && sw.showText) sw.showText(pick.getAttribute("data-index"));
  }

  function goTo(dateStr) {
    if (index.available_dates.indexOf(dateStr) === -1) return;
    app.innerHTML = '<div class="empty-state">Loading&hellip;</div>';
    loadDay(dateStr)
      .then(function (day) { render(dateStr, day); })
      .catch(function () {
        app.innerHTML = renderNavBar(dateStr) + '<div class="banner">Couldn&rsquo;t load this day. Pull to refresh or try again later.</div>';
        currentDate = dateStr;
        wireNavBar(dateStr);
      });
  }

  var fastingReady = window.Fasting
    ? window.Fasting.load().then(function (d) { fastingData = d; }).catch(function () { fastingData = null; })
    : Promise.resolve();

  // Optional ?d=YYYY-MM-DD opens the brief (or the services page) on that day.
  var startDate = null;
  var ready = PAGE === "brief" ? [loadIndex(), fastingReady, loadParish()]
    : PAGE === "saints" ? [loadIndex(), fetchJSON("data/orthodox_lives.json").then(function (d) { orthodoxLives = d; }).catch(function () {})]
    : [loadIndex(), loadParish()];
  Promise.all(ready)
    .then(function () {
      var q = new URLSearchParams(location.search).get("d") || "";
      startDate = (/^\d{4}-\d{2}-\d{2}$/.test(q) && index.available_dates.indexOf(q) !== -1) ? q : effectiveToday();
      return loadDay(startDate);
    })
    .then(function (day) {
      if (PAGE === "services") renderServicesPage(startDate, day);
      else if (PAGE_TITLES[PAGE]) renderSectionPage(PAGE, startDate, day);
      else render(startDate, day);
    })
    .catch(function (err) {
      app.innerHTML = '<div class="empty-state">Couldn&rsquo;t load the brief.<br><span style="font-size:0.8rem">' + esc(err.message) + "</span></div>";
    });
})();
