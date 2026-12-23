'use strict';
/*
 * Identiss — import de données (script classique, aucune bibliothèque).
 *
 * API : window.IdentissImport = { parseImportFile, mergeImport, emptyState,
 *                                 normalizeState, countsFor }
 *
 * Formats reconnus : export Identiss (JSON), Simply Plural (JSON tolérant),
 * PluralSpace (ZIP avec data.json + médias, ou data.json seul),
 * OpenPlural / PluralPort (ZIP avec manifest.json + systems/<nom>/openplural.json,
 * plusieurs systèmes possibles, ou openplural.json seul).
 *
 * Aucune donnée de compte, de PIN ou de logo ne transite ici : l'état importé
 * ne contient que les données du système.
 */
(function () {
  var MAX_FILE_BYTES = 120 * 1024 * 1024;      // 120 Mio
  var MAX_ZIP_ENTRIES = 5000;
  var MAX_ENTRY_BYTES = 50 * 1024 * 1024;      // par fichier dans le ZIP
  var MAX_TOTAL_BYTES = 200 * 1024 * 1024;     // total décompressé
  var MAX_MEDIA_BYTES = 8 * 1024 * 1024;       // par image embarquée
  var EPOCH = '1970-01-01T00:00:00.000Z';
  var IMAGE_EXT = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg',
    jfif: 'image/jpeg', gif: 'image/gif', webp: 'image/webp',
    svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif',
    heic: 'image/heic', heif: 'image/heif', tif: 'image/tiff',
    tiff: 'image/tiff' };
  var VIDEO_EXT = { mp4: 1, mov: 1, webm: 1, mkv: 1, avi: 1, m4v: 1 };

  /* ---------------------------------------------------------- utilitaires */

  function isObj(v) { return !!v && typeof v === 'object' && !Array.isArray(v); }
  function has(o, k) { return isObj(o) && Object.prototype.hasOwnProperty.call(o, k); }

  // Tableau, ou objet-dictionnaire { id: élément } converti en tableau.
  function arrValues(v) {
    if (Array.isArray(v)) return v.slice();
    if (isObj(v)) {
      return Object.keys(v).map(function (k) {
        var item = v[k];
        if (isObj(item) && item.id == null && item._id == null) {
          var copy = {};
          Object.keys(item).forEach(function (kk) { copy[kk] = item[kk]; });
          copy.id = k;
          return copy;
        }
        return item;
      });
    }
    return [];
  }

  function str(v, def) {
    if (v == null) return def || '';
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number' || typeof v === 'boolean') return String(v);
    return def || '';
  }
  // Texte long : on garde le contenu, on enlève juste les bords.
  function text(v) {
    if (v == null) return '';
    if (typeof v === 'string') return v.trim();
    if (typeof v === 'number') return String(v);
    return '';
  }
  function num(v, def) {
    var n = typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.'));
    return isFinite(n) ? n : (def == null ? 0 : def);
  }
  function bool(v) {
    if (v === true || v === 1) return true;
    if (typeof v === 'string') {
      var s = v.trim().toLowerCase();
      return s === 'true' || s === 'oui' || s === 'yes' || s === '1';
    }
    return false;
  }
  function pick(o, aliases) {
    if (!isObj(o)) return undefined;
    for (var i = 0; i < aliases.length; i++) {
      var v = o[aliases[i]];
      if (v !== undefined && v !== null && v !== '') return v;
    }
    return undefined;
  }
  function pickStr(o, aliases) { return str(pick(o, aliases)); }
  function pickText(o, aliases) { return text(pick(o, aliases)); }

  function normKey(s) {
    return String(s == null ? '' : s).toLowerCase()
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .replace(/\s+/g, ' ').trim();
  }
  function slug(s) { return normKey(s).replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, ''); }

  function hash(s) {
    var h = 5381;
    s = String(s);
    for (var i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) >>> 0;
    return s.length + ':' + h.toString(36);
  }

  var uidCounter = 0;
  function uid(prefix) {
    uidCounter++;
    try {
      if (typeof crypto !== 'undefined' && crypto.randomUUID) {
        return (prefix || 'id') + '-' + crypto.randomUUID();
      }
    } catch (e) { /* on retombe sur le compteur */ }
    return (prefix || 'id') + '-' + Date.now().toString(36) + '-' +
      uidCounter.toString(36) + '-' + Math.floor(Math.random() * 1e9).toString(36);
  }

  function clone(v) { return v == null ? v : JSON.parse(JSON.stringify(v)); }

  // Dates tolérées : ISO, secondes, millisecondes, chaîne numérique.
  function parseDate(v) {
    if (v == null || v === '') return null;
    if (v instanceof Date) return isNaN(v.getTime()) ? null : v.toISOString();
    if (typeof v === 'number' && isFinite(v)) {
      var ms = v > 1e12 ? v : (v > 1e9 ? v * 1000 : v * 1000);
      var d = new Date(ms);
      return isNaN(d.getTime()) ? null : d.toISOString();
    }
    if (typeof v === 'string') {
      var s = v.trim();
      if (/^\d+(\.\d+)?$/.test(s)) return parseDate(parseFloat(s));
      if (/^(present|now|current|en cours|actuel)/i.test(s)) return null;
      var d2 = new Date(s.indexOf('T') === -1 ? s.replace(' ', 'T') : s);
      return isNaN(d2.getTime()) ? null : d2.toISOString();
    }
    if (isObj(v)) return parseDate(pick(v, ['$date', 'iso', 'value', 'timestamp']));
    return null;
  }
  function dateOr(v, fallback) { return parseDate(v) || fallback || EPOCH; }

  // Date importante d'alter : YYYY-MM-DD validé, ou ''.
  // Accepte aussi un birthday ISO, un timestamp, ou JJ/MM/AAAA.
  function validDay(y, mo, d) {
    var dt = new Date(y, mo - 1, d);
    if (dt.getFullYear() !== y || dt.getMonth() !== mo - 1 || dt.getDate() !== d) return '';
    var p = function (n) { return String(n).padStart(2, '0'); };
    return y + '-' + p(mo) + '-' + p(d);
  }
  function importantDateOf(v) {
    if (v == null || v === '') return '';
    if (typeof v === 'number') {
      var iso = parseDate(v);
      return iso ? importantDateOf(iso.slice(0, 10)) : '';
    }
    if (isObj(v)) return importantDateOf(pick(v, ['value', 'date', '$date', 'iso']));
    var s = String(v).trim();
    var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (m) return validDay(Number(m[1]), Number(m[2]), Number(m[3]));
    m = /^(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4})$/.exec(s);
    if (m) return validDay(Number(m[3]), Number(m[2]), Number(m[1]));
    return '';
  }

  function color(v) {
    var s = str(v);
    if (/^[0-9a-fA-F]{6}$/.test(s) || /^[0-9a-fA-F]{3}$/.test(s)) return '#' + s;
    return s;
  }

  function presence(v) {
    var s = normKey(v).replace(/[\s_-]+/g, '');
    if (s === 'cofront' || s === 'cofronter' || s === 'cofronting') return 'cofront';
    if (s === 'coconscient' || s === 'coconscious' || s === 'cocon' ||
        s === 'coconscience') return 'coconscient';
    return 'front';
  }
  function knowledgeValue(v) {
    var s = normKey(v).replace(/[\s_]+/g, '-');
    if (s === 'sait' || s === 'known' || s === 'know' || s === 'yes' || s === 'oui' ||
        s === 'true') return 'sait';
    if (s === 'a-transmettre' || s === 'to-transmit' || s === 'to-share' ||
        s === 'pending' || s === 'a-dire') return 'a-transmettre';
    if (s === 'pas-encore' || s === 'not-yet' || s === 'unknown' || s === 'no' ||
        s === 'non' || s === 'false') return 'pas-encore';
    return null;
  }

  function dedupeStrings(list) {
    var seen = {}, out = [];
    (list || []).forEach(function (s) {
      s = str(s);
      if (s && !seen[s]) { seen[s] = 1; out.push(s); }
    });
    if (out.length > 60) {
      var extra = out.length - 59;
      out = out.slice(0, 59);
      out.push('… et ' + extra + ' autre(s) élément(s) non repris (détail tronqué).');
    }
    return out;
  }

  /* ------------------------------------------------------------- état vide */

  function defaultSharing() {
    return {
      confiance: { front: true, alters: true, journal: false, notes: false,
        chat: false, sondages: true, inner: false },
      proche: { front: true, alters: true, journal: false, notes: false,
        chat: false, sondages: false, inner: false },
      ami: { front: false, alters: false, journal: false, notes: false,
        chat: false, sondages: false, inner: false }
    };
  }
  function defaultSettings() {
    return {
      theme: 'noel', access: 'standard', lockDelay: 0,
      sharing: defaultSharing(),
      publicFields: { systemName: false, front: false, alters: false, description: false }
    };
  }
  function emptyState() {
    return {
      version: 1, systemName: '', settings: defaultSettings(),
      members: [], groups: [], links: [], fronts: [], thoughts: [],
      journal: [], notes: [], chat: [], polls: [], places: [],
      importantNotes: [], people: [], gallery: []
    };
  }

  /* ---------------------------------------------------------- normalisation */

  function normalizeSharing(input) {
    var out = defaultSharing();
    if (!isObj(input)) return out;
    ['confiance', 'proche', 'ami'].forEach(function (role) {
      if (isObj(input[role])) {
        Object.keys(out[role]).forEach(function (k) {
          if (has(input[role], k)) out[role][k] = bool(input[role][k]);
        });
      }
    });
    return out;
  }
  function normalizeSettings(input) {
    var out = defaultSettings();
    if (!isObj(input)) return out;
    if (str(input.theme)) out.theme = str(input.theme);
    if (str(input.access)) out.access = str(input.access);
    if (input.lockDelay != null) out.lockDelay = Math.max(0, num(input.lockDelay, 0));
    out.sharing = normalizeSharing(input.sharing);
    if (isObj(input.publicFields)) {
      Object.keys(out.publicFields).forEach(function (k) {
        if (has(input.publicFields, k)) out.publicFields[k] = bool(input.publicFields[k]);
      });
    }
    return out;
  }

  function normalizeCustomInfos(v) {
    var out = [];
    if (Array.isArray(v)) {
      v.forEach(function (ci) {
        if (isObj(ci)) {
          var label = str(pick(ci, ['label', 'name', 'title', 'key']));
          var value = text(pick(ci, ['value', 'text', 'content']));
          if (label || value) out.push({ label: label || 'Info', value: value });
        } else if (typeof ci === 'string' && ci.trim()) {
          out.push({ label: 'Info', value: ci.trim() });
        }
      });
    } else if (isObj(v)) {
      Object.keys(v).forEach(function (k) {
        var val = v[k];
        if (val != null && typeof val !== 'object') {
          out.push({ label: k, value: text(val) });
        }
      });
    }
    return out;
  }

  function baseItem(raw, prefix, fallbackDate) {
    var created = dateOr(pick(raw, ['createdAt', 'created', 'dateCreated']), fallbackDate);
    return {
      id: str(pick(raw, ['id', '_id', 'uuid'])) || uid(prefix),
      createdAt: created,
      updatedAt: dateOr(pick(raw, ['updatedAt', 'updated', 'modifiedAt']), created),
      _src: str(raw && raw._src) || null
    };
  }

  function normalizeMember(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'm', fallbackDate);
    return {
      id: b.id,
      name: str(raw.name) || 'Alter sans nom',
      pronouns: str(raw.pronouns),
      role: str(raw.role),
      color: color(raw.color),
      symbol: str(raw.symbol),
      age: str(raw.age),
      music: str(raw.music),
      importantDate: importantDateOf(pick(raw, ['importantDate', 'birthday', 'birthdate'])),
      about: text(raw.about),
      soothes: text(raw.soothes),
      avoid: text(raw.avoid),
      customInfos: normalizeCustomInfos(raw.customInfos),
      privateNotes: text(raw.privateNotes),
      photo: str(raw.photo),
      banner: str(raw.banner),
      archived: bool(raw.archived),
      createdAt: b.createdAt, updatedAt: b.updatedAt, _src: b._src
    };
  }
  function idList(v) {
    return arrValues(v).map(function (x) {
      return isObj(x) ? str(pick(x, ['id', 'memberId', '_id', 'name'])) : str(x);
    }).filter(Boolean);
  }
  function normalizeGroup(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'g', fallbackDate);
    return {
      id: b.id, name: str(raw.name) || 'Groupe sans nom',
      color: color(raw.color), symbol: str(raw.symbol),
      description: text(raw.description),
      memberIds: idList(raw.memberIds),
      createdAt: b.createdAt, _src: b._src
    };
  }
  function normalizeLink(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'l', fallbackDate);
    return {
      id: b.id, fromId: str(raw.fromId), toId: str(raw.toId),
      type: str(raw.type), note: text(raw.note),
      createdAt: b.createdAt, _src: b._src
    };
  }
  function normalizeFront(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var start = dateOr(pick(raw, ['start', 'startTime', 'startedAt', 'from']), fallbackDate);
    var endRaw = pick(raw, ['end', 'endTime', 'endedAt', 'to']);
    var end = endRaw == null ? null : parseDate(endRaw);
    if (end && end < start) end = start;
    var entries = arrValues(raw.entries).map(function (e) {
      if (isObj(e)) {
        return { memberId: str(pick(e, ['memberId', 'id', '_id', 'member'])),
          presence: presence(e.presence) };
      }
      return { memberId: str(e), presence: 'front' };
    }).filter(function (e) { return e.memberId; });
    if (!entries.length && raw.memberId) {
      entries = [{ memberId: str(raw.memberId), presence: presence(raw.presence) }];
    }
    return {
      id: str(pick(raw, ['id', '_id', 'uuid'])) || uid('f'),
      start: start, end: end,
      comment: text(pick(raw, ['comment', 'note', 'customStatus'])),
      entries: entries,
      _src: str(raw._src) || null
    };
  }
  function normalizeThought(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 't', fallbackDate);
    var out = {
      id: b.id, text: text(raw.text),
      memberId: str(raw.memberId) || null,
      createdAt: b.createdAt, _src: b._src
    };
    if (str(raw.authorName)) out.authorName = str(raw.authorName);
    return out;
  }
  function normalizeEntry(raw, fallbackDate, prefix) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, prefix, fallbackDate);
    var out = {
      id: b.id, title: str(raw.title), text: text(raw.text),
      memberId: str(raw.memberId) || null,
      pinned: bool(raw.pinned),
      createdAt: b.createdAt, updatedAt: b.updatedAt, _src: b._src
    };
    if (str(raw.authorName)) out.authorName = str(raw.authorName);
    return out;
  }
  function normalizeChat(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'c', fallbackDate);
    return {
      id: b.id, text: text(raw.text),
      memberId: str(raw.memberId) || null,
      authorName: str(raw.authorName),
      channel: str(raw.channel),
      createdAt: b.createdAt, _src: b._src
    };
  }
  function normalizePoll(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'p', fallbackDate);
    var options = arrValues(raw.options).map(function (o, i) {
      if (isObj(o)) {
        return { id: str(pick(o, ['id', '_id'])) || (b.id + '-opt-' + i),
          text: text(pick(o, ['text', 'label', 'name', 'value'])) };
      }
      return { id: b.id + '-opt-' + i, text: text(o) };
    }).filter(function (o) { return o.text; });
    var votes = [];
    if (Array.isArray(raw.votes)) {
      raw.votes.forEach(function (v) {
        if (!isObj(v)) return;
        var optionIds = idList(pick(v, ['optionIds', 'options', 'choices', 'optionId', 'vote']));
        votes.push({ memberId: str(pick(v, ['memberId', 'id', 'voter', 'userId'])) || null,
          optionIds: optionIds });
      });
    } else if (isObj(raw.votes)) {
      Object.keys(raw.votes).forEach(function (memberId) {
        votes.push({ memberId: memberId, optionIds: idList(raw.votes[memberId]) });
      });
    }
    return {
      id: b.id, question: str(raw.question) || 'Sondage sans question',
      options: options, votes: votes,
      multiple: bool(raw.multiple),
      deadline: parseDate(raw.deadline),
      closed: bool(raw.closed),
      createdAt: b.createdAt, _src: b._src
    };
  }
  function clamp100(v, def) {
    var n = num(v, def);
    return Math.max(0, Math.min(100, n));
  }
  function normalizePlace(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'pl', fallbackDate);
    var pos = isObj(raw.position) ? raw.position : (isObj(raw.pos) ? raw.pos : {});
    return {
      id: b.id, name: str(raw.name) || 'Lieu sans nom',
      description: text(raw.description),
      image: str(raw.image), color: color(raw.color), symbol: str(raw.symbol),
      x: clamp100(raw.x != null ? raw.x : pos.x, 50),
      y: clamp100(raw.y != null ? raw.y : pos.y, 50),
      residentIds: idList(raw.residentIds),
      createdAt: b.createdAt, _src: b._src
    };
  }
  function normalizeKnowledge(v) {
    var out = {};
    if (isObj(v)) {
      Object.keys(v).forEach(function (k) {
        var val = knowledgeValue(v[k]);
        if (k && val) out[k] = val;
      });
    }
    return out;
  }
  function normalizeImportantNote(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'in', fallbackDate);
    return {
      id: b.id, title: str(raw.title), text: text(raw.text),
      category: str(raw.category), color: color(raw.color),
      pinned: bool(raw.pinned), archived: bool(raw.archived),
      memberId: str(raw.memberId) || null,
      personId: str(raw.personId) || null,
      knowledge: normalizeKnowledge(raw.knowledge),
      createdAt: b.createdAt, updatedAt: b.updatedAt, _src: b._src
    };
  }
  function normalizePerson(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var b = baseItem(raw, 'pe', fallbackDate);
    return {
      id: b.id, name: str(raw.name) || 'Proche sans nom',
      relation: str(raw.relation), photo: str(raw.photo),
      color: color(raw.color),
      knowledgeLevel: str(raw.knowledgeLevel),
      knowledgeText: text(raw.knowledgeText),
      knownMemberIds: idList(raw.knownMemberIds),
      nameToUse: str(raw.nameToUse),
      doNotSay: text(raw.doNotSay),
      helps: text(raw.helps),
      lastImportant: text(raw.lastImportant),
      lastImportantDate: parseDate(raw.lastImportantDate),
      notes: text(raw.notes),
      archived: bool(raw.archived),
      createdAt: b.createdAt, updatedAt: b.updatedAt, _src: b._src
    };
  }

  function normalizeGalleryItem(raw, fallbackDate) {
    raw = isObj(raw) ? raw : {};
    var image = str(pick(raw, ['image', 'src', 'url', 'data']));
    if (!/^data:image\//i.test(image) && !/^https?:\/\//i.test(image)) return null;
    var b = baseItem(raw, 'ga', fallbackDate);
    var shared = str(raw.sharedImage);
    if (!/^data:image\//i.test(shared) && !/^https?:\/\//i.test(shared)) shared = '';
    var visible = raw.visibleToFriends;
    if (visible == null) visible = raw.sharedWithFriends;
    return {
      id: b.id, image: image, sharedImage: shared, title: str(raw.title),
      description: str(pick(raw, ['description', 'desc'])),
      // Visible par les amis par défaut (anciens dessins compris) ;
      // seul un false explicite cache le dessin.
      visibleToFriends: visible !== false,
      authorId: str(pick(raw, ['authorId', 'memberId'])) || null,
      authorName: str(raw.authorName),
      createdAt: b.createdAt, updatedAt: b.updatedAt, _src: b._src
    };
  }

  function ensureUniqueIds(list) {
    var seen = {};
    list.forEach(function (item) {
      if (seen[item.id]) {
        var base = item.id, n = 2;
        while (seen[base + '-' + n]) n++;
        item.id = base + '-' + n;
      }
      seen[item.id] = 1;
    });
    return list;
  }

  function unwrapState(input) {
    if (!isObj(input)) return {};
    if (!input.members && isObj(input.state) &&
        (input.state.members || input.state.settings)) return input.state;
    if (!input.members && isObj(input.data) &&
        (input.data.members || input.data.settings)) return input.data;
    return input;
  }

  // normalizeState(input) — tolérant, complète tous les champs.
  // Un 2e argument interne { fallbackDate } sert à l'import (date du fichier).
  function normalizeState(input, opts) {
    var raw = unwrapState(input);
    var fallbackDate = (opts && parseDate(opts.fallbackDate)) || null;
    var out = emptyState();
    out.systemName = str(pick(raw, ['systemName', 'name']));
    out.settings = normalizeSettings(raw.settings);
    out.members = ensureUniqueIds(arrValues(raw.members)
      .filter(isObj).map(function (m) { return normalizeMember(m, fallbackDate); }));
    out.groups = ensureUniqueIds(arrValues(raw.groups)
      .filter(isObj).map(function (g) { return normalizeGroup(g, fallbackDate); }));
    out.links = ensureUniqueIds(arrValues(raw.links)
      .filter(isObj).map(function (l) { return normalizeLink(l, fallbackDate); }));
    out.fronts = ensureUniqueIds(arrValues(raw.fronts)
      .filter(isObj).map(function (f) { return normalizeFront(f, fallbackDate); }));
    out.thoughts = ensureUniqueIds(arrValues(raw.thoughts)
      .filter(isObj).map(function (t) { return normalizeThought(t, fallbackDate); }));
    out.journal = ensureUniqueIds(arrValues(raw.journal)
      .filter(isObj).map(function (j) { return normalizeEntry(j, fallbackDate, 'j'); }));
    out.notes = ensureUniqueIds(arrValues(raw.notes)
      .filter(isObj).map(function (n) { return normalizeEntry(n, fallbackDate, 'n'); }));
    out.chat = ensureUniqueIds(arrValues(raw.chat)
      .filter(isObj).map(function (c) { return normalizeChat(c, fallbackDate); }));
    out.polls = ensureUniqueIds(arrValues(raw.polls)
      .filter(isObj).map(function (p) { return normalizePoll(p, fallbackDate); }));
    out.places = ensureUniqueIds(arrValues(raw.places)
      .filter(isObj).map(function (p) { return normalizePlace(p, fallbackDate); }));
    out.importantNotes = ensureUniqueIds(arrValues(raw.importantNotes)
      .filter(isObj).map(function (n) { return normalizeImportantNote(n, fallbackDate); }));
    out.people = ensureUniqueIds(arrValues(raw.people)
      .filter(isObj).map(function (p) { return normalizePerson(p, fallbackDate); }));
    out.gallery = ensureUniqueIds(arrValues(raw.gallery)
      .filter(isObj).map(function (g) { return normalizeGalleryItem(g, fallbackDate); })
      .filter(Boolean));
    return out;
  }

  function countsFor(state) {
    var s = isObj(state) ? state : {};
    var members = arrValues(s.members).filter(isObj);
    return {
      alters: members.length,
      photos: members.filter(function (m) { return str(m.photo); }).length,
      bannieres: members.filter(function (m) { return str(m.banner); }).length,
      fronts: arrValues(s.fronts).length,
      groupes: arrValues(s.groups).length,
      liens: arrValues(s.links).length,
      journal: arrValues(s.journal).length,
      notes: arrValues(s.notes).length,
      chat: arrValues(s.chat).length,
      sondages: arrValues(s.polls).length,
      pensees: arrValues(s.thoughts).length,
      lieux: arrValues(s.places).length,
      infosImportantes: arrValues(s.importantNotes).length,
      proches: arrValues(s.people).length,
      galerie: arrValues(s.gallery).length
    };
  }

  /* --------------------------------------------------------------- médias */

  function extOf(name) {
    var m = /\.([a-z0-9]+)(?:\?.*)?$/i.exec(String(name || ''));
    return m ? m[1].toLowerCase() : '';
  }
  function baseName(path) {
    return String(path || '').replace(/\\/g, '/').split('/').pop() || '';
  }
  function stemOf(path) {
    var b = baseName(path);
    var i = b.lastIndexOf('.');
    return i > 0 ? b.slice(0, i) : b;
  }
  function bytesToBase64(bytes) {
    var bin = '';
    var chunk = 0x8000;
    for (var i = 0; i < bytes.length; i += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(i, i + chunk));
    }
    if (typeof btoa === 'function') return btoa(bin);
    if (typeof Buffer !== 'undefined') return Buffer.from(bytes).toString('base64');
    throw new Error('Impossible d’encoder les images de ce fichier sur cet appareil.');
  }

  // Contexte médias d'un ZIP (ou vide pour un JSON seul).
  function makeMediaContext(entries, notImported) {
    var images = entries.filter(function (e) { return IMAGE_EXT[extOf(e.name)]; });
    var used = {};
    var missing = {};
    var videos = {};

    function normPath(value) {
      var v = String(value == null ? '' : value).replace(/\\/g, '/');
      try { v = decodeURIComponent(v); } catch (e) { /* valeur telle quelle */ }
      v = v.split(/[?#]/)[0].replace(/\/{2,}/g, '/')
        .replace(/^(\.\/)+/, '').replace(/^\/+/, '');
      // Accents composés/décomposés (macOS vs Windows) : même forme des deux côtés.
      try { v = v.normalize('NFC'); } catch (e) { /* ancien navigateur */ }
      return v.toLowerCase();
    }
    function findEntry(value) {
      var lower = normPath(value);
      if (!lower) return null;
      var i, e, en;
      for (i = 0; i < entries.length; i++) {
        if (normPath(entries[i].name) === lower) return entries[i];
      }
      // Référence plus courte que le chemin ZIP (avatars/x.png -> media/avatars/x.png)
      // ou plus longue (media/avatars/x.png -> avatars/x.png).
      var suffix = entries.filter(function (entry) {
        en = normPath(entry.name);
        return en.endsWith('/' + lower) || lower.endsWith('/' + en);
      });
      if (suffix.length) {
        suffix.sort(function (a, b) { return a.name.length - b.name.length; });
        return suffix[0];
      }
      var bn = baseName(lower);
      var matches = entries.filter(function (entry) {
        return baseName(normPath(entry.name)) === bn;
      });
      if (matches.length) {
        matches.sort(function (a, b) { return a.name.length - b.name.length; });
        return matches[0];
      }
      // Référence sans extension ou identifiant de média : même nom sans extension.
      var stem = stemOf(lower);
      if (stem) {
        var stemMatches = entries.filter(function (entry) {
          if (!IMAGE_EXT[extOf(entry.name)]) return false;
          en = normPath(entry.name);
          return stemOf(en) === stem || baseName(stemOf(en)) === baseName(stem) ||
            en.endsWith('/' + stem) || stem.endsWith('/' + stemOf(en));
        });
        if (stemMatches.length === 1) return stemMatches[0];
        if (stemMatches.length > 1) {
          // Plusieurs extensions pour le même nom : préférer les formats
          // affichables partout plutôt que de perdre l'image.
          var pref = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'bmp', 'svg'];
          stemMatches.sort(function (a, b) {
            return pref.indexOf(extOf(a.name)) - pref.indexOf(extOf(b.name));
          });
          return stemMatches[0];
        }
      }
      return null;
    }

    var dataUriCache = {};
    function entryToDataUri(entry) {
      used[entry.name] = 1; // synchrone : évite qu'une autre association le reprenne
      if (dataUriCache[entry.name]) return dataUriCache[entry.name];
      dataUriCache[entry.name] = entry.extract().then(function (bytes) {
        if (bytes.length > MAX_MEDIA_BYTES) {
          notImported.push('Image trop lourde non reprise : ' + entry.name +
            ' (' + Math.round(bytes.length / 1024 / 1024) + ' Mio).');
          return '';
        }
        return 'data:' + IMAGE_EXT[extOf(entry.name)] + ';base64,' + bytesToBase64(bytes);
      }).catch(function (err) {
        notImported.push('Image illisible dans le fichier, non reprise : ' +
          entry.name + ' (' + (err && err.message ? err.message : 'erreur') + ').');
        return '';
      });
      return dataUriCache[entry.name];
    }

    // Résout une référence photo/bannière/image. Retourne une promesse de chaîne.
    function resolve(value, label) {
      if (isObj(value)) {
        value = pick(value, ['data_uri', 'dataUri', 'uri', 'url', 'path',
          'file_path', 'filePath', 'file_name', 'fileName', 'name', 'src']);
        if (isObj(value)) value = '';
      }
      var v = str(value);
      if (!v) return Promise.resolve('');
      if (/^data:image\//i.test(v)) return Promise.resolve(v);
      if (/^data:/i.test(v)) {
        notImported.push('Média non-image non repris pour ' + label + '.');
        return Promise.resolve('');
      }
      if (/^https?:\/\//i.test(v)) return Promise.resolve(v); // URL gardée telle quelle
      var ext = extOf(v);
      if (VIDEO_EXT[ext]) {
        if (!videos[v]) {
          videos[v] = 1;
          notImported.push('Vidéo non reprise (seules les images sont importées) : ' +
            baseName(v));
        }
        return Promise.resolve('');
      }
      if (!IMAGE_EXT[ext] && v.indexOf('/') === -1 && !findEntry(v)) {
        // Ni URL, ni chemin d'image, ni fichier du ZIP : probablement un
        // symbole ou un identifiant sans média, pas une photo.
        return Promise.resolve('');
      }
      var entry = entries.length ? findEntry(v) : null;
      if (!entry) {
        if (!missing[v]) {
          missing[v] = 1;
          notImported.push('Média introuvable dans le fichier, non repris : ' + v);
        }
        return Promise.resolve('');
      }
      if (VIDEO_EXT[extOf(entry.name)]) {
        notImported.push('Vidéo non reprise (seules les images sont importées) : ' +
          entry.name);
        return Promise.resolve('');
      }
      if (!IMAGE_EXT[extOf(entry.name)]) {
        notImported.push('Média non-image non repris : ' + entry.name);
        return Promise.resolve('');
      }
      return entryToDataUri(entry);
    }

    // Association raisonnable : media/<id ou nom>.png, avatars/<nom>.jpg, etc.
    // opts.requireHint : le chemin doit indiquer le type (bannières).
    // opts.exclude : mots qui disqualifient (une bannière n'est pas une photo).
    function findAssociated(keys, kindHints, opts) {
      opts = opts || {};
      var wanted = keys.filter(Boolean).map(function (k) { return slug(k); })
        .filter(Boolean);
      if (!wanted.length) return null;
      var best = null, bestScore = 0;
      images.forEach(function (e) {
        if (used[e.name]) return;
        var stem = slug(stemOf(e.name));
        var path = e.name.toLowerCase();
        if ((opts.exclude || []).some(function (word) {
          return path.indexOf(word) !== -1;
        })) return;
        var score = 0;
        wanted.forEach(function (w) {
          if (stem === w) score = Math.max(score, 3);
          else if (stem.indexOf(w + '-') === 0 || stem.indexOf(w + '_') === 0 ||
                   stem === w + '-avatar' || stem === w + '-photo') {
            score = Math.max(score, 2);
          }
        });
        if (!score) return;
        var hintFound = false;
        kindHints.forEach(function (hint) {
          if (path.indexOf(hint) !== -1 || stem.indexOf(hint) !== -1) {
            score += 2;
            hintFound = true;
          }
        });
        if (opts.requireHint && !hintFound) return;
        if (score > bestScore) { bestScore = score; best = e; }
      });
      return bestScore >= 3 ? best : null;
    }

    function resolveAssociated(keys, kindHints, opts) {
      var entry = findAssociated(keys, kindHints, opts);
      return entry ? entryToDataUri(entry) : Promise.resolve('');
    }

    function reportUnused() {
      var unused = images.filter(function (e) { return !used[e.name]; });
      if (unused.length) {
        notImported.push(unused.length + ' image(s) du fichier non associée(s) ' +
          'à un alter, un lieu ou un proche : non reprise(s).');
      }
      var vids = entries.filter(function (e) { return VIDEO_EXT[extOf(e.name)]; });
      if (vids.length) {
        notImported.push(vids.length + ' vidéo(s) du fichier non reprise(s) ' +
          '(seules les images sont importées).');
      }
    }

    return { resolve: resolve, resolveAssociated: resolveAssociated,
      reportUnused: reportUnused, hasEntries: entries.length > 0 };
  }

  /* ------------------------------------------------------------------ ZIP */

  function readU16(bytes, off) { return bytes[off] | (bytes[off + 1] << 8); }
  function readU32(bytes, off) {
    return (bytes[off] | (bytes[off + 1] << 8) | (bytes[off + 2] << 16) |
      (bytes[off + 3] << 24)) >>> 0;
  }

  function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      return Promise.reject(new Error(
        'Ce navigateur ne sait pas décompresser ce ZIP (DecompressionStream absent). ' +
        'Essayez depuis un navigateur plus récent, ou importez le JSON seul.'));
    }
    var stream = new Blob([bytes]).stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    return new Response(stream).arrayBuffer().then(function (buf) {
      return new Uint8Array(buf);
    });
  }

  // Parse le répertoire central d'un ZIP. Retourne des entrées paresseuses.
  function parseZip(bytes, notImported) {
    var len = bytes.length;
    var eocd = -1;
    var start = Math.max(0, len - 22 - 65536);
    for (var i = len - 22; i >= start; i--) {
      if (bytes[i] === 0x50 && bytes[i + 1] === 0x4b &&
          bytes[i + 2] === 0x05 && bytes[i + 3] === 0x06) { eocd = i; break; }
    }
    if (eocd === -1) {
      throw new Error('Ce fichier ZIP semble incomplet ou abîmé : ' +
        'impossible de lire son sommaire.');
    }
    var total = readU16(bytes, eocd + 10);
    var cdOffset = readU32(bytes, eocd + 16);
    if (total === 0xffff || cdOffset === 0xffffffff) {
      throw new Error('Ce ZIP est au format ZIP64, non pris en charge. ' +
        'Réexportez-le en ZIP classique ou importez le JSON seul.');
    }
    if (total > MAX_ZIP_ENTRIES) {
      throw new Error('Ce ZIP contient trop de fichiers (' + total +
        ', limite ' + MAX_ZIP_ENTRIES + ').');
    }
    var decoder = new TextDecoder('utf-8');
    // ZIP anciens sans drapeau UTF-8 : noms encodés en CP437 (accents).
    var CP437 = 'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»' +
      '░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀' +
      'αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
    function decodeName(bytesSlice, flags) {
      if (flags & 0x800) return decoder.decode(bytesSlice);
      var out = '';
      for (var i = 0; i < bytesSlice.length; i++) {
        var b = bytesSlice[i];
        out += b < 128 ? String.fromCharCode(b) : (CP437[b - 128] || '�');
      }
      // Si le décodage CP437 donne des caractères de contrôle, c'était de l'UTF-8.
      if (/[\u0000-\u0008\u000e-\u001f]/.test(out)) return decoder.decode(bytesSlice);
      return out;
    }
    var entries = [];
    var totalUncompressed = 0;
    var off = cdOffset;
    for (var n = 0; n < total; n++) {
      if (off + 46 > len || readU32(bytes, off) !== 0x02014b50) {
        throw new Error('Ce fichier ZIP semble abîmé : sommaire illisible.');
      }
      var flags = readU16(bytes, off + 8);
      var method = readU16(bytes, off + 10);
      var compSize = readU32(bytes, off + 20);
      var uncompSize = readU32(bytes, off + 24);
      var nameLen = readU16(bytes, off + 28);
      var extraLen = readU16(bytes, off + 30);
      var commentLen = readU16(bytes, off + 32);
      var localOffset = readU32(bytes, off + 42);
      var name = decodeName(bytes.subarray(off + 46, off + 46 + nameLen), flags);
      off += 46 + nameLen + extraLen + commentLen;

      if (!name || name.endsWith('/')) continue; // dossier
      var normalized = name.replace(/\\/g, '/');
      var segments = normalized.split('/');
      if (normalized.charAt(0) === '/' || segments.indexOf('..') !== -1) {
        notImported.push('Chemin dangereux ignoré dans le ZIP : ' + name);
        continue;
      }
      if (uncompSize > MAX_ENTRY_BYTES) {
        notImported.push('Fichier trop lourd ignoré dans le ZIP : ' + name);
        continue;
      }
      totalUncompressed += uncompSize;
      if (totalUncompressed > MAX_TOTAL_BYTES) {
        throw new Error('Ce ZIP est trop gros une fois décompressé (limite ' +
          Math.round(MAX_TOTAL_BYTES / 1024 / 1024) + ' Mio).');
      }
      (function (entryName, entryMethod, entryCompSize, entryLocalOffset) {
        var cache = null;
        entries.push({
          name: entryName,
          extract: function () {
            if (cache) return cache;
            cache = (function () {
              var lo = entryLocalOffset;
              if (lo + 30 > len || readU32(bytes, lo) !== 0x04034b50) {
                return Promise.reject(new Error(
                  'Fichier illisible dans le ZIP : ' + entryName));
              }
              var lNameLen = readU16(bytes, lo + 26);
              var lExtraLen = readU16(bytes, lo + 28);
              var dataStart = lo + 30 + lNameLen + lExtraLen;
              var data = bytes.subarray(dataStart, dataStart + entryCompSize);
              if (entryMethod === 0) return Promise.resolve(data.slice());
              if (entryMethod === 8) return inflateRaw(data);
              return Promise.reject(new Error(
                'Compression ZIP non prise en charge (méthode ' + entryMethod +
                ') pour ' + entryName + '. Réexportez en ZIP classique.'));
            })();
            return cache;
          }
        });
      })(normalized, method, compSize, localOffset);
    }
    return entries;
  }

  function entryText(entry) {
    return entry.extract().then(function (bytes) {
      return new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
    });
  }
  function parseJsonText(textValue, label) {
    try {
      return JSON.parse(textValue);
    } catch (e) {
      throw new Error('Le fichier ' + label + ' n’est pas un JSON lisible (' +
        e.message + '). Vérifiez que c’est bien un export complet.');
    }
  }

  /* ------------------------------------------- mapping générique tolérant */

  var COLLECTION_ALIASES = {
    members: ['members', 'alters', 'headmates', 'parts', 'identities', 'users'],
    groups: ['groups', 'member_groups', 'memberGroups', 'subsystems', 'subSystems', 'groupes', 'folders'],
    links: ['links', 'relationships', 'relations', 'liens'],
    fronts: ['fronts', 'frontHistory', 'front_history', 'switches', 'fronting',
      'frontLog', 'frontEntries'],
    thoughts: ['thoughts', 'dailyThoughts', 'pensees', 'thoughtOfTheDay'],
    journal: ['journal', 'journal_entries', 'journalEntries', 'diary', 'diaryEntries'],
    notes: ['notes', 'noteEntries', 'systemNotes'],
    chat: ['chat', 'chat_channels', 'chatChannels', 'chatMessages', 'messages', 'systemChat'],
    polls: ['polls', 'sondages'],
    places: ['places', 'innerPlaces', 'locations', 'lieux'],
    importantNotes: ['importantNotes', 'infosImportantes', 'sharedNotes',
      'blocNotes', 'pinnedNotes'],
    people: ['people', 'proches', 'contacts']
  };
  var KNOWN_ROOT_KEYS = {};
  Object.keys(COLLECTION_ALIASES).forEach(function (k) {
    COLLECTION_ALIASES[k].forEach(function (a) { KNOWN_ROOT_KEYS[a] = 1; });
  });
  ['version', 'format', 'app', 'system', 'systemName', 'name', 'description',
   'exportedAt', 'createdAt', 'updatedAt', 'id', '_id', 'settings', 'sharing',
   'publicFields', 'customFields', 'customFieldDefinitions', 'fields',
   'channels', 'chatChannels', 'innerWorld', 'dailyThought', 'state', 'data',
   'collections', 'front', 'currentFront', 'fronters', 'avatar', 'avatarUrl',
   'color', 'pronouns', 'banner', 'bannerUrl', 'memberCount', 'owner',
   'ownerId', 'uid', 'isSystem', 'plural', 'source', 'exportDate',
   'assets', 'media_files', 'mediaFiles', 'files', 'systems',
   'openplural_version', 'openpluralVersion', 'producer', 'capabilities',
   'group_memberships', 'taxonomy_terms', 'taxonomy_assignments',
   'custom_fields', 'custom_field_values', 'front_periods', 'front_events',
   'front_comments', 'warnings', 'extensions', 'member_groups',
   'journal_entries', 'chat_channels', 'export_date', 'system_name',
   'format_version', 'user_email', 'regulation_reference'
  ].forEach(function (k) { KNOWN_ROOT_KEYS[k] = 1; });

  // Champs d'alter connus ou à ignorer sans les transformer en infos libres.
  var MEMBER_KNOWN = {};
  ['id', '_id', 'uuid', 'memberId', 'name', 'displayName', 'label', 'pronouns',
   'pronoun', 'role', 'color', 'colour', 'symbol', 'emoji', 'icon', 'age',
   'about', 'desc', 'description', 'bio', 'info', 'soothes', 'avoid',
   'customInfos', 'customFields', 'customFieldValues', 'fields', 'privateNotes', 'music',
   'importantDate',
   'notes', 'photo', 'avatar', 'avatarUrl', 'avatar_url', 'image',
   'profilePicture', 'picture', 'banner', 'bannerUrl', 'banner_url', 'cover',
   'header', 'archived', 'isArchived', 'createdAt', 'created', 'updatedAt',
   'updated', 'uid', 'owner', 'ownerId', 'systemId', 'lastOperationTime',
   'pkId', 'privacy', 'private', 'isPrivate', 'visibility', 'preventFront',
   'preventsFronting', 'keepProxy', 'tupperboxId', 'proxyTags', 'groups',
   'groupIds', 'front', 'fronting', 'isFronting', 'lastFront', '_src',
   'birthday', 'birthdate', 'gender', 'species', 'source', 'origin',
   'display_name', 'is_archived', 'is_custom_front', 'avatar_path',
   'avatar_media_path', 'avatarPath', 'avatarMediaPath', 'avatar_asset_id',
   'avatarAssetId', 'banner_path', 'banner_media_path', 'bannerPath',
   'bannerMediaPath', 'banner_asset_id', 'bannerAssetId', 'photo_path',
   'image_path', 'profile_picture', 'system_id', 'systemId', 'sort_order',
   'custom_field_values', 'created_at', 'updated_at', 'source_refs',
   'extensions'
  ].forEach(function (k) { MEMBER_KNOWN[k] = 1; });

  function containersOf(root) {
    var list = [root];
    if (isObj(root.data)) list.push(root.data);
    if (isObj(root.system)) list.push(root.system);
    if (isObj(root.state)) list.push(root.state);
    if (isObj(root.collections)) list.push(root.collections);
    if (isObj(root.innerWorld)) list.push(root.innerWorld);
    return list;
  }
  function getCollection(root, aliases) {
    var containers = containersOf(root);
    for (var c = 0; c < containers.length; c++) {
      for (var a = 0; a < aliases.length; a++) {
        var v = containers[c][aliases[a]];
        if (Array.isArray(v) || isObj(v)) return arrValues(v);
      }
    }
    return null;
  }
  function rootPick(root, aliases) {
    var containers = containersOf(root);
    for (var c = 0; c < containers.length; c++) {
      var v = pick(containers[c], aliases);
      if (v !== undefined) return v;
    }
    return undefined;
  }
  function systemNameOf(root) {
    var direct = str(rootPick(root, ['systemName']));
    if (direct) return direct;
    if (isObj(root.system) && str(root.system.name)) return str(root.system.name);
    if (isObj(root.data) && str(root.data.systemName)) return str(root.data.systemName);
    // Nom à la racine seulement si des alters accompagnent (évite un nom d'alter).
    if (str(root.name) && (root.members || root.alters || root.headmates)) {
      return str(root.name);
    }
    return '';
  }

  function sourceIdOf(raw) {
    return str(pick(raw, ['id', '_id', 'uuid', 'memberId']));
  }

  /*
   * Mappe un objet exporté (Simply / PluralSpace / OpenPlural / JSON générique)
   * vers l'état Identiss. ctx : { format, media, notImported, fallbackDate }
   */
  function mapGeneric(root, ctx) {
    var notImported = ctx.notImported;
    var format = ctx.format;
    var fallbackDate = ctx.fallbackDate;
    var unknownAuthors = {};
    var droppedFields = {};

    function noteDropped(field, label) {
      if (!droppedFields[field]) {
        droppedFields[field] = 1;
        notImported.push(label);
      }
    }
    function srcOf(raw) {
      var sid = sourceIdOf(raw);
      return sid ? format + ':' + sid : null;
    }
    function idOf(raw, prefix, seen) {
      var sid = sourceIdOf(raw);
      var id = sid || uid(prefix);
      if (seen && seen[id]) id = uid(prefix);
      if (seen) seen[id] = 1;
      return id;
    }

    /* Définitions de champs personnalisés (Simply Plural & co). */
    var customFieldDefs = {}; // id -> libellé
    var defsRaw = getCollection(root,
      ['customFields', 'custom_fields', 'customFieldDefinitions',
       'fieldDefinitions']) || [];
    defsRaw.forEach(function (def) {
      if (!isObj(def)) return;
      var label = str(pick(def, ['name', 'label', 'title']));
      var did = sourceIdOf(def);
      if (did && label) customFieldDefs[did] = label;
      if (label) customFieldDefs[label] = label;
    });

    function memberCustomInfos(raw) {
      var infos = normalizeCustomInfos(raw.customInfos);
      var seen = {};
      infos.forEach(function (ci) { seen[normKey(ci.label) + '|' + normKey(ci.value)] = 1; });
      function add(label, value) {
        label = str(label); value = text(value);
        if (!label || !value) return;
        var k = normKey(label) + '|' + normKey(value);
        if (!seen[k]) { seen[k] = 1; infos.push({ label: label, value: value }); }
      }
      // Valeurs de champs personnalisés : tableau, objet, ou définitions liées.
      ['customFields', 'customFieldValues', 'custom_field_values',
       'fields'].forEach(function (key) {
        var v = raw[key];
        if (Array.isArray(v)) {
          v.forEach(function (item) {
            if (!isObj(item)) return;
            var fid = str(pick(item, ['id', 'fieldId', '_id', 'customFieldId']));
            var label = str(pick(item, ['name', 'label', 'title'])) ||
              customFieldDefs[fid] || fid;
            add(label, pick(item, ['value', 'text', 'content']));
          });
        } else if (isObj(v)) {
          Object.keys(v).forEach(function (k) {
            var val = v[k];
            if (isObj(val)) val = pick(val, ['value', 'text', 'content']);
            add(customFieldDefs[k] || k, val);
          });
        }
      });
      // Anniversaire : repris dans le champ date s'il est valide,
      // sinon gardé en info libre pour ne rien perdre.
      var birthdayRaw = pick(raw, ['birthday', 'birthdate']);
      if (birthdayRaw != null && typeof birthdayRaw !== 'object' &&
          !importantDateOf(birthdayRaw)) {
        add('Anniversaire', birthdayRaw);
      }
      // Champs scalaires utiles connus mais hors schéma -> infos libres.
      [['gender', 'Genre'], ['species', 'Espèce'], ['source', 'Source'],
       ['origin', 'Origine']].forEach(function (pair) {
        if (raw[pair[0]] != null && typeof raw[pair[0]] !== 'object') {
          add(pair[1], raw[pair[0]]);
        }
      });
      if (Array.isArray(raw.proxyTags) && raw.proxyTags.length) {
        add('Proxy tags', raw.proxyTags.map(function (t) {
          return isObj(t) ? str(pick(t, ['prefix', 'suffix', 'text'])) : str(t);
        }).filter(Boolean).join(' '));
      }
      // Autres champs scalaires inconnus : gardés en infos libres plutôt que perdus.
      Object.keys(raw).forEach(function (k) {
        if (MEMBER_KNOWN[k]) return;
        var v = raw[k];
        if (v != null && typeof v !== 'object' && String(v).trim() !== '') {
          add(k, v);
        } else if (v != null && typeof v === 'object' &&
                   !(Array.isArray(v) && !v.length)) {
          noteDropped('member-field-' + k,
            'Champ d’alter non repris : « ' + k + ' » (format non reconnu).');
        }
      });
      if (raw.privacy != null || raw.private != null || raw.isPrivate != null ||
          raw.visibility != null) {
        noteDropped('privacy',
          'Réglages de confidentialité des alters non repris (tout reste privé dans Identiss).');
      }
      if (raw.preventFront != null || raw.preventsFronting != null) {
        noteDropped('preventFront', 'Réglage « ne peut pas fronter » non repris.');
      }
      return infos;
    }

    /* Registre de médias : OpenPlural assets[] (avatar_asset_id -> asset),
       PluralSpace media_files[], ou files[]. Chaque entrée peut porter
       uri/path/file_name, data_uri ou data_base64. */
    var mediaRegistry = {};
    var mediaByMember = {}; // memberId + ':' + kind -> référence
    ['assets', 'media_files', 'mediaFiles', 'files', 'media'].forEach(function (key) {
      arrValues(root[key]).filter(isObj).forEach(function (asset) {
        var aid = str(pick(asset, ['id', '_id', 'uuid', 'asset_id', 'media_id']));
        var ref = mediaRefOf(asset);
        if (aid && ref) mediaRegistry[aid] = ref;
        var ownerId = str(pick(asset, ['member_id', 'memberId', 'owner_id',
          'ownerId', 'subject_id', 'subjectId']));
        var kind = normKey(pick(asset, ['kind', 'type', 'role', 'purpose']));
        if (ownerId && ref) {
          if (kind.indexOf('banner') !== -1 || kind.indexOf('cover') !== -1 ||
              kind.indexOf('header') !== -1) {
            mediaByMember[ownerId + ':banner'] = ref;
          } else if (kind.indexOf('avatar') !== -1 || kind.indexOf('photo') !== -1 ||
              kind.indexOf('profile') !== -1 || !kind) {
            mediaByMember[ownerId + ':photo'] = ref;
          }
        }
      });
    });
    function mediaRefOf(obj) {
      if (!isObj(obj)) return obj;
      var dataUri = str(pick(obj, ['data_uri', 'dataUri']));
      if (dataUri) return dataUri;
      var b64 = str(pick(obj, ['data_base64', 'dataBase64', 'base64', 'data']));
      if (b64 && /^[A-Za-z0-9+/=\s]+$/.test(b64) && b64.length > 40) {
        var mime = str(pick(obj, ['mime_type', 'mimeType', 'content_type',
          'contentType'])) || 'image/png';
        return 'data:' + mime + ';base64,' + b64.replace(/\s+/g, '');
      }
      return pick(obj, ['uri', 'url', 'path', 'file_path', 'filePath',
        'media_path', 'mediaPath', 'avatar_path', 'avatar_media_path',
        'file_name', 'fileName', 'filename', 'name', 'src']);
    }
    // Référence photo/bannière d'un enregistrement : champ direct, objet
    // média, identifiant d'asset du registre, ou asset rattaché au membre.
    function memberMediaRef(raw, aliases, kind) {
      var ref = pick(raw, aliases);
      if (isObj(ref)) ref = mediaRefOf(ref);
      if (ref != null && ref !== '' && mediaRegistry[String(ref)]) {
        return mediaRegistry[String(ref)];
      }
      if ((ref == null || ref === '') && kind) {
        var sid = sourceIdOf(raw);
        if (sid && mediaByMember[sid + ':' + kind]) {
          return mediaByMember[sid + ':' + kind];
        }
      }
      return ref;
    }

    /* Alters */
    var membersRaw = getCollection(root, COLLECTION_ALIASES.members) || [];
    // « users » Simply Plural peut contenir le compte, pas les alters :
    // si aucun champ d'alter, on le signale au lieu d'inventer des alters.
    var memberSeen = {};
    var members = [];
    var memberByRef = {};   // id source / id final / nom normalisé -> membre
    var mediaJobs = [];

    membersRaw.forEach(function (raw) {
      if (!isObj(raw)) return;
      var symbol = pickStr(raw, ['symbol', 'emoji']);
      if (!symbol) {
        var icon = pickStr(raw, ['icon']);
        if (icon && icon.length <= 4 && !IMAGE_EXT[extOf(icon)]) symbol = icon;
      }
      var member = {
        id: idOf(raw, 'm', memberSeen),
        name: pickStr(raw, ['name', 'displayName', 'display_name', 'label']) || 'Alter sans nom',
        pronouns: pickStr(raw, ['pronouns', 'pronoun']),
        role: Array.isArray(raw.role)
          ? raw.role.map(function (r) { return str(r); }).filter(Boolean).join(', ')
          : pickStr(raw, ['role', 'function']),
        color: color(pick(raw, ['color', 'colour'])),
        symbol: symbol,
        age: str(pick(raw, ['age'])),
        music: pickStr(raw, ['music']),
        importantDate: importantDateOf(pick(raw, ['importantDate', 'birthday', 'birthdate'])),
        about: pickText(raw, ['about', 'desc', 'description', 'bio', 'info']),
        soothes: pickText(raw, ['soothes', 'calms', 'comforts']),
        avoid: pickText(raw, ['avoid', 'avoids', 'triggersToAvoid']),
        customInfos: memberCustomInfos(raw),
        privateNotes: pickText(raw, ['privateNotes', 'notes', 'note']),
        photo: '', banner: '',
        archived: bool(pick(raw, ['archived', 'isArchived', 'is_archived'])),
        createdAt: dateOr(pick(raw, ['createdAt', 'created_at', 'created', 'dateCreated']), fallbackDate),
        updatedAt: null,
        _src: srcOf(raw)
      };
      member.updatedAt = dateOr(pick(raw, ['updatedAt', 'updated_at', 'updated']), member.createdAt);
      members.push(member);
      var sid = sourceIdOf(raw);
      if (sid) memberByRef[sid] = member;
      memberByRef[member.id] = member;
      if (!memberByRef[normKey(member.name)]) memberByRef[normKey(member.name)] = member;

      var photoRef = memberMediaRef(raw, ['photo', 'avatarUrl', 'avatar_url',
        'avatar_path', 'avatar_media_path', 'avatarPath', 'avatarMediaPath',
        'photo_path', 'image_path', 'avatar', 'profilePicture',
        'profile_picture', 'picture', 'image', 'avatar_asset_id',
        'avatarAssetId', 'avatar_id', 'avatarId'], 'photo');
      var bannerRef = memberMediaRef(raw, ['banner', 'bannerUrl', 'banner_url',
        'banner_path', 'banner_media_path', 'bannerPath', 'bannerMediaPath',
        'cover', 'header', 'banner_asset_id', 'bannerAssetId',
        'banner_id', 'bannerId'], 'banner');
      mediaJobs.push(ctx.media.resolve(photoRef, 'la photo de ' + member.name)
        .then(function (uri) {
          member.photo = uri;
          if (!uri && ctx.media.hasEntries) {
            return ctx.media.resolveAssociated(
              [sid, member.name], ['avatar', 'photo', 'profile', 'media', 'images'],
              { exclude: ['banner', 'cover', 'header'] })
              .then(function (found) { member.photo = found; });
          }
          return null;
        }));
      mediaJobs.push(ctx.media.resolve(bannerRef, 'la bannière de ' + member.name)
        .then(function (uri) {
          member.banner = uri;
          if (!uri && ctx.media.hasEntries) {
            return ctx.media.resolveAssociated(
              [sid, member.name], ['banner', 'cover', 'header'],
              { requireHint: true })
              .then(function (found) { member.banner = found; });
          }
          return null;
        }));
    });

    function resolveMember(ref) {
      if (ref == null || ref === '') return null;
      if (isObj(ref)) {
        return resolveMember(pick(ref, ['memberId', 'id', '_id', 'name', 'member']));
      }
      var key = String(ref);
      return memberByRef[key] || memberByRef[normKey(key)] || null;
    }
    // Auteur d'un contenu : { memberId, authorName } (nom gardé si inconnu).
    function authorOf(raw) {
      var ref = pick(raw, ['memberId', 'member_id', 'member', 'authorId',
        'author', 'senderId', 'sender', 'userId', 'user', 'createdBy', 'by',
        'created_by_member']);
      var nameHint = pickStr(raw, ['authorName', 'senderName', 'memberName',
        'member_name']);
      var member = resolveMember(ref);
      if (member) return { memberId: member.id, authorName: nameHint || '' };
      var unknown = nameHint || (typeof ref === 'string' && ref.length <= 60 &&
        !/^[0-9a-f-]{16,}$/i.test(ref) ? ref : '');
      if (unknown) unknownAuthors[unknown] = 1;
      else if (ref != null && ref !== '') unknownAuthors['(sans nom)'] = 1;
      return { memberId: null, authorName: unknown };
    }
    function resolveMemberIds(list, label) {
      var out = [], seen = {};
      arrValues(list).forEach(function (ref) {
        var m = resolveMember(ref);
        if (m) {
          if (!seen[m.id]) { seen[m.id] = 1; out.push(m.id); }
        } else if (ref != null && ref !== '') {
          noteDropped('unknown-member-' + label,
            'Référence à un alter inconnu ignorée dans ' + label + '.');
        }
      });
      return out;
    }

    /* Groupes / sous-systèmes */
    var groupSeen = {};
    var groups = (getCollection(root, COLLECTION_ALIASES.groups) || [])
      .filter(isObj).map(function (raw) {
        if (pick(raw, ['parentId', 'parent', 'parentGroupId', 'subgroups',
          'children', 'childGroups']) !== undefined) {
          noteDropped('group-hierarchy',
            'Hiérarchie de groupes aplatie : les sous-groupes deviennent des groupes ' +
            'au même niveau.');
        }
        var created = dateOr(pick(raw, ['createdAt', 'created']), fallbackDate);
        return {
          id: idOf(raw, 'g', groupSeen),
          name: pickStr(raw, ['name', 'label', 'title']) || 'Groupe sans nom',
          color: color(pick(raw, ['color', 'colour'])),
          symbol: pickStr(raw, ['symbol', 'emoji']),
          description: pickText(raw, ['description', 'desc', 'about']),
          memberIds: resolveMemberIds(
            pick(raw, ['memberIds', 'members', 'alters', 'headmates', 'member_ids']),
            'les groupes'),
          createdAt: created, _src: srcOf(raw)
        };
      });

    /* Liens entre alters */
    var linkSeen = {};
    var links = [];
    (getCollection(root, COLLECTION_ALIASES.links) || []).filter(isObj)
      .forEach(function (raw) {
        var from = resolveMember(pick(raw, ['fromId', 'from', 'member1', 'a',
          'sourceId', 'source', 'firstId']));
        var to = resolveMember(pick(raw, ['toId', 'to', 'member2', 'b',
          'targetId', 'target', 'secondId']));
        if (!from || !to) {
          noteDropped('link-unknown',
            'Lien(s) entre alters ignoré(s) : alter inconnu.');
          return;
        }
        links.push({
          id: idOf(raw, 'l', linkSeen), fromId: from.id, toId: to.id,
          type: pickStr(raw, ['type', 'relation', 'relationship', 'label', 'name']),
          note: pickText(raw, ['note', 'description', 'desc']),
          createdAt: dateOr(pick(raw, ['createdAt', 'created']), fallbackDate),
          _src: srcOf(raw)
        });
      });

    /* Fronts : intervalles par membre ou sessions, regroupés en sessions. */
    var frontsRaw = getCollection(root, COLLECTION_ALIASES.fronts) || [];
    var intervals = [];
    frontsRaw.filter(isObj).forEach(function (raw) {
      var start = parseDate(pick(raw, ['start', 'startTime', 'startedAt',
        'started_at', 'from', 'timestamp', 'date', 'createdAt', 'created_at']));
      if (!start) {
        noteDropped('front-nodate', 'Front(s) sans date de début ignoré(s).');
        return;
      }
      var endRaw = pick(raw, ['end', 'endTime', 'endedAt', 'ended_at', 'to', 'until']);
      var end = endRaw == null ? null : parseDate(endRaw);
      if (end && end < start) end = start;
      var comment = pickText(raw, ['comment', 'note', 'customStatus', 'desc']);
      var entriesRaw = pick(raw, ['entries', 'fronters', 'members', 'memberIds',
        'alters', 'fronting']);
      var added = 0;
      if (entriesRaw !== undefined) {
        arrValues(entriesRaw).forEach(function (e) {
          var member = resolveMember(e);
          if (!member) {
            noteDropped('front-unknown',
              'Front(s) : alter inconnu retiré de la session.');
            return;
          }
          intervals.push({
            memberId: member.id,
            presence: isObj(e) && e.presence ? presence(e.presence)
              : (raw.presence ? presence(raw.presence) : null),
            start: start, end: end, comment: comment,
            src: srcOf(raw), rawId: sourceIdOf(raw)
          });
          added++;
        });
      }
      if (!added) {
        var single = resolveMember(pick(raw, ['memberId', 'member_id', 'member',
          'alterId', 'alter', 'headmateId', 'userId']) ||
          (raw.member_name ? raw.member_name : undefined));
        if (single) {
          intervals.push({
            memberId: single.id,
            presence: raw.presence || raw.type || raw.frontType
              ? presence(pick(raw, ['presence', 'type', 'frontType'])) : null,
            start: start, end: end, comment: comment,
            src: srcOf(raw), rawId: sourceIdOf(raw)
          });
        } else {
          noteDropped('front-unknown',
            'Front(s) ignoré(s) : alter inconnu ou absent.');
        }
      }
    });
    var fronts = buildFrontSessions(intervals, format);

    /* Pensées du jour */
    var thoughtSeen = {};
    var thoughts = (getCollection(root, COLLECTION_ALIASES.thoughts) || [])
      .filter(isObj).map(function (raw) {
        var author = authorOf(raw);
        var out = {
          id: idOf(raw, 't', thoughtSeen),
          text: pickText(raw, ['text', 'thought', 'content', 'value']),
          memberId: author.memberId,
          createdAt: dateOr(pick(raw, ['createdAt', 'date', 'timestamp']), fallbackDate),
          _src: srcOf(raw)
        };
        if (!author.memberId && author.authorName) out.authorName = author.authorName;
        return out;
      }).filter(function (t) { return t.text; });
    var daily = rootPick(root, ['dailyThought']);
    if (typeof daily === 'string' && daily.trim()) {
      thoughts.push({ id: uid('t'), text: daily.trim(), memberId: null,
        createdAt: dateOr(rootPick(root, ['exportedAt']), fallbackDate), _src: null });
    } else if (isObj(daily) && pickText(daily, ['text', 'thought', 'content'])) {
      var dAuthor = authorOf(daily);
      thoughts.push({ id: uid('t'),
        text: pickText(daily, ['text', 'thought', 'content']),
        memberId: dAuthor.memberId,
        createdAt: dateOr(pick(daily, ['createdAt', 'date']), fallbackDate),
        _src: srcOf(daily) });
    }

    /* Journal et notes */
    function mapEntries(aliases, prefix) {
      var seen = {};
      return (getCollection(root, aliases) || []).filter(isObj).map(function (raw) {
        var author = authorOf(raw);
        var created = dateOr(pick(raw, ['createdAt', 'date', 'timestamp', 'created']),
          fallbackDate);
        if (raw.color) {
          noteDropped('entry-color', 'Couleurs du journal/des notes non reprises.');
        }
        var out = {
          id: idOf(raw, prefix, seen),
          title: pickStr(raw, ['title', 'name']),
          text: pickText(raw, ['text', 'content', 'body', 'note', 'desc', 'description']),
          memberId: author.memberId,
          pinned: bool(pick(raw, ['pinned', 'isPinned'])),
          createdAt: created,
          updatedAt: dateOr(pick(raw, ['updatedAt', 'updated']), created),
          _src: srcOf(raw)
        };
        if (!author.memberId && author.authorName) out.authorName = author.authorName;
        return out;
      }).filter(function (e) { return e.title || e.text; });
    }
    var journal = mapEntries(COLLECTION_ALIASES.journal, 'j');
    var notes = mapEntries(COLLECTION_ALIASES.notes, 'n');
    // « entries » générique seulement si aucun journal trouvé.
    if (!journal.length && Array.isArray(root.entries)) {
      journal = mapEntries(['entries'], 'j');
    }

    /* Chat du système (canaux aplatis, nom du canal conservé) */
    var chat = [];
    var chatSeen = {};
    function addChatMessage(raw, channelName) {
      if (!isObj(raw)) return;
      var author = authorOf(raw);
      var msgText = pickText(raw, ['text', 'message', 'content', 'body']);
      if (!msgText) return;
      chat.push({
        id: idOf(raw, 'c', chatSeen), text: msgText,
        memberId: author.memberId,
        authorName: author.authorName ||
          (author.memberId ? (memberByRef[author.memberId] || {}).name || '' : ''),
        channel: pickStr(raw, ['channel', 'channelName']) || channelName || '',
        createdAt: dateOr(pick(raw, ['createdAt', 'date', 'timestamp', 'sentAt']),
          fallbackDate),
        _src: srcOf(raw)
      });
    }
    (getCollection(root, COLLECTION_ALIASES.chat) || []).forEach(function (raw) {
      if (isObj(raw) && (Array.isArray(raw.messages) || Array.isArray(raw.chat))) {
        var channelName = pickStr(raw, ['name', 'channel', 'title', 'id']);
        arrValues(raw.messages || raw.chat).forEach(function (m) {
          addChatMessage(m, channelName);
        });
      } else {
        addChatMessage(raw, '');
      }
    });
    (getCollection(root, ['channels', 'chatChannels']) || []).forEach(function (raw) {
      if (!isObj(raw)) return;
      var channelName = pickStr(raw, ['name', 'channel', 'title', 'id']);
      arrValues(pick(raw, ['messages', 'chat', 'entries']) || []).forEach(function (m) {
        addChatMessage(m, channelName);
      });
    });

    /* Sondages */
    var pollSeen = {};
    var polls = (getCollection(root, COLLECTION_ALIASES.polls) || [])
      .filter(isObj).map(function (raw) {
        var pollId = idOf(raw, 'p', pollSeen);
        var optionsRaw = arrValues(pick(raw, ['options', 'choices', 'answers']) || []);
        var options = optionsRaw.map(function (o, i) {
          if (isObj(o)) {
            return { id: sourceIdOf(o) || (pollId + '-opt-' + i),
              text: pickText(o, ['text', 'label', 'name', 'value', 'option']) };
          }
          return { id: pollId + '-opt-' + i, text: text(o) };
        }).filter(function (o) { return o.text; });
        var optionByRef = {};
        options.forEach(function (o) {
          optionByRef[o.id] = o.id;
          optionByRef[normKey(o.text)] = o.id;
        });
        function resolveOptions(refs) {
          var out = [], seen = {};
          arrValues(refs).forEach(function (ref) {
            var key = isObj(ref) ? (sourceIdOf(ref) ||
              pickStr(ref, ['text', 'label', 'name'])) : String(ref);
            var oid = optionByRef[key] || optionByRef[normKey(key)];
            if (!oid && /^\d+$/.test(key) && options[parseInt(key, 10)]) {
              oid = options[parseInt(key, 10)].id; // vote par index
            }
            if (oid && !seen[oid]) { seen[oid] = 1; out.push(oid); }
          });
          return out;
        }
        var votesByMember = {};
        function addVote(memberRef, optionRefs) {
          var member = resolveMember(memberRef);
          if (!member) {
            noteDropped('poll-unknown-voter',
              'Vote(s) de sondage ignoré(s) : alter inconnu.');
            return;
          }
          var existing = votesByMember[member.id] ||
            (votesByMember[member.id] = { memberId: member.id, optionIds: [] });
          resolveOptions(optionRefs).forEach(function (oid) {
            if (existing.optionIds.indexOf(oid) === -1) existing.optionIds.push(oid);
          });
        }
        var votesRaw = pick(raw, ['votes', 'results', 'voters']);
        if (Array.isArray(votesRaw)) {
          votesRaw.forEach(function (v) {
            if (!isObj(v)) return;
            addVote(pick(v, ['memberId', 'member', 'voter', 'userId', 'id']),
              pick(v, ['optionIds', 'options', 'choices', 'optionId', 'vote', 'value']));
          });
        } else if (isObj(votesRaw)) {
          Object.keys(votesRaw).forEach(function (k) { addVote(k, votesRaw[k]); });
        }
        // Votes portés par les options elles-mêmes.
        optionsRaw.forEach(function (o, i) {
          if (!isObj(o) || !options[i]) return;
          arrValues(pick(o, ['votes', 'voters', 'votedBy']) || []).forEach(function (ref) {
            addVote(ref, [options[i].id]);
          });
        });
        var deadline = parseDate(pick(raw, ['deadline', 'endTime', 'endsAt',
          'endDate', 'closesAt']));
        return {
          id: pollId,
          question: pickStr(raw, ['question', 'name', 'title']) || 'Sondage sans question',
          options: options,
          votes: Object.keys(votesByMember).map(function (k) { return votesByMember[k]; }),
          multiple: bool(pick(raw, ['multiple', 'allowMultiple', 'multiChoice',
            'multipleChoice'])),
          deadline: deadline,
          closed: bool(pick(raw, ['closed', 'ended', 'isClosed'])) ||
            normKey(pick(raw, ['status'])) === 'closed',
          createdAt: dateOr(pick(raw, ['createdAt', 'date', 'created']), fallbackDate),
          _src: srcOf(raw)
        };
      });

    /* Lieux de l'inner */
    var placeSeen = {};
    var places = (getCollection(root, COLLECTION_ALIASES.places) || [])
      .filter(isObj).map(function (raw) {
        var pos = isObj(raw.position) ? raw.position
          : (isObj(raw.pos) ? raw.pos : {});
        var x = num(pick(raw, ['x']) != null ? raw.x : pos.x, 50);
        var y = num(pick(raw, ['y']) != null ? raw.y : pos.y, 50);
        if (x > 0 && x <= 1 && y > 0 && y <= 1) { x *= 100; y *= 100; } // fractions 0-1
        var place = {
          id: idOf(raw, 'pl', placeSeen),
          name: pickStr(raw, ['name', 'label', 'title']) || 'Lieu sans nom',
          description: pickText(raw, ['description', 'desc', 'about', 'notes']),
          image: '', color: color(pick(raw, ['color', 'colour'])),
          symbol: pickStr(raw, ['symbol', 'emoji']),
          x: clamp100(x, 50), y: clamp100(y, 50),
          residentIds: resolveMemberIds(
            pick(raw, ['residentIds', 'residents', 'habitants', 'memberIds',
              'members', 'alters']), 'les lieux'),
          createdAt: dateOr(pick(raw, ['createdAt', 'created']), fallbackDate),
          _src: srcOf(raw)
        };
        var imageRef = memberMediaRef(raw, ['image', 'imageUrl', 'image_url',
          'image_path', 'photo', 'picture', 'avatarUrl', 'avatar_path',
          'image_asset_id', 'asset_id'], 'photo');
        mediaJobs.push(ctx.media.resolve(imageRef, 'l’image du lieu ' + place.name)
          .then(function (uri) {
            place.image = uri;
            if (!uri && ctx.media.hasEntries) {
              return ctx.media.resolveAssociated(
                [sourceIdOf(raw), place.name], ['place', 'lieu', 'inner', 'media'])
                .then(function (found) { place.image = found; });
            }
            return null;
          }));
        return place;
      });

    /* Proches (avant les infos importantes, qui peuvent les référencer) */
    var peopleSeen = {};
    var people = [];
    var personByRef = {};
    (getCollection(root, COLLECTION_ALIASES.people) || []).filter(isObj)
      .forEach(function (raw) {
        var created = dateOr(pick(raw, ['createdAt', 'created']), fallbackDate);
        var person = {
          id: idOf(raw, 'pe', peopleSeen),
          name: pickStr(raw, ['name', 'label']) || 'Proche sans nom',
          relation: pickStr(raw, ['relation', 'relationship', 'lien']),
          photo: '', color: color(pick(raw, ['color', 'colour'])),
          knowledgeLevel: pickStr(raw, ['knowledgeLevel', 'level']),
          knowledgeText: pickText(raw, ['knowledgeText', 'knowledge', 'knowsWhat']),
          knownMemberIds: resolveMemberIds(
            pick(raw, ['knownMemberIds', 'knownMembers', 'knownAlters', 'members']),
            'les proches'),
          nameToUse: pickStr(raw, ['nameToUse', 'callMe', 'preferredName']),
          doNotSay: pickText(raw, ['doNotSay', 'avoidSaying']),
          helps: pickText(raw, ['helps', 'help', 'support']),
          lastImportant: pickText(raw, ['lastImportant']),
          lastImportantDate: parseDate(raw.lastImportantDate),
          notes: pickText(raw, ['notes', 'note', 'description', 'desc']),
          archived: bool(raw.archived),
          createdAt: created,
          updatedAt: dateOr(pick(raw, ['updatedAt', 'updated']), created),
          _src: srcOf(raw)
        };
        people.push(person);
        var sid = sourceIdOf(raw);
        if (sid) personByRef[sid] = person;
        personByRef[person.id] = person;
        if (!personByRef[normKey(person.name)]) personByRef[normKey(person.name)] = person;
        var photoRef = memberMediaRef(raw, ['photo', 'avatarUrl', 'avatar_url',
          'avatar_path', 'avatar_media_path', 'avatar', 'image', 'picture',
          'avatar_asset_id', 'asset_id'], 'photo');
        mediaJobs.push(ctx.media.resolve(photoRef, 'la photo de ' + person.name)
          .then(function (uri) {
            person.photo = uri;
            if (!uri && ctx.media.hasEntries) {
              return ctx.media.resolveAssociated(
                [sid, person.name], ['people', 'proche', 'photo', 'media'],
                { exclude: ['banner', 'cover', 'header'] })
                .then(function (found) { person.photo = found; });
            }
            return null;
          }));
      });

    /* Infos importantes / bloc-notes du système */
    var importantSeen = {};
    var importantNotes = (getCollection(root, COLLECTION_ALIASES.importantNotes) || [])
      .filter(isObj).map(function (raw) {
        var author = authorOf(raw);
        var personRef = pick(raw, ['personId', 'person', 'procheId']);
        var person = personRef != null
          ? (personByRef[String(personRef)] || personByRef[normKey(personRef)]) : null;
        var knowledge = {};
        if (isObj(raw.knowledge)) {
          Object.keys(raw.knowledge).forEach(function (k) {
            var member = resolveMember(k);
            var val = knowledgeValue(raw.knowledge[k]);
            if (member && val) knowledge[member.id] = val;
            else if (val) {
              noteDropped('knowledge-unknown',
                'État « qui sait quoi » ignoré pour un alter inconnu.');
            }
          });
        }
        var created = dateOr(pick(raw, ['createdAt', 'date', 'created']), fallbackDate);
        return {
          id: idOf(raw, 'in', importantSeen),
          title: pickStr(raw, ['title', 'name']),
          text: pickText(raw, ['text', 'content', 'body', 'note', 'desc']),
          category: pickStr(raw, ['category', 'categorie']),
          color: color(pick(raw, ['color', 'colour'])),
          pinned: bool(pick(raw, ['pinned', 'isPinned'])),
          archived: bool(raw.archived),
          memberId: author.memberId,
          personId: person ? person.id : null,
          knowledge: knowledge,
          createdAt: created,
          updatedAt: dateOr(pick(raw, ['updatedAt', 'updated']), created),
          _src: srcOf(raw)
        };
      }).filter(function (n) { return n.title || n.text; });

    /* Catégories racine inconnues : signalées, pas avalées en silence. */
    Object.keys(root).forEach(function (k) {
      if (KNOWN_ROOT_KEYS[k]) return;
      var v = root[k];
      if (k === 'friends' && (Array.isArray(v) || isObj(v))) {
        var count = arrValues(v).length;
        if (count) {
          notImported.push('Amis du compte source non repris (' + count +
            ') : Identiss ne relie pas de comptes entre eux.');
        }
        return;
      }
      if (Array.isArray(v) && v.length) {
        notImported.push('Catégorie non reprise : « ' + k + ' » (' + v.length +
          ' élément(s), format non reconnu).');
      } else if (isObj(v) && Object.keys(v).length) {
        notImported.push('Catégorie non reprise : « ' + k +
          ' » (format non reconnu).');
      } else if (typeof v === 'string' && v.trim().length > 2) {
        notImported.push('Champ non repris : « ' + k + ' ».');
      }
    });
    var sysDesc = isObj(root.system) ? text(root.system.description) : '';
    if (sysDesc) {
      notImported.push('Description du système non reprise telle quelle ' +
        '(pas d’emplacement dédié dans Identiss) : « ' +
        sysDesc.slice(0, 80) + (sysDesc.length > 80 ? '…' : '') + ' »');
    }
    var authorNames = Object.keys(unknownAuthors);
    if (authorNames.length) {
      notImported.push('Auteur(s) inconnu(s) gardé(s) en nom libre quand ' +
        'possible : ' + authorNames.slice(0, 8).join(', ') +
        (authorNames.length > 8 ? '…' : '') + '.');
    }

    return Promise.all(mediaJobs).then(function () {
      var state = emptyState();
      state.systemName = systemNameOf(root);
      state.members = members;
      state.groups = groups;
      state.links = links;
      state.fronts = fronts;
      state.thoughts = thoughts;
      state.journal = journal;
      state.notes = notes;
      state.chat = chat;
      state.polls = polls;
      state.places = places;
      state.importantNotes = importantNotes;
      state.people = people;
      return normalizeState(state, { fallbackDate: fallbackDate });
    });
  }

  // Intervalles (éventuellement par membre, qui se chevauchent) -> sessions.
  // Découpage aux bornes : l'ensemble des fronters reste constant par segment,
  // les segments voisins identiques sont refusionnés. Fin absente = en cours.
  function buildFrontSessions(intervals, format) {
    if (!intervals.length) return [];
    var bounds = {};
    intervals.forEach(function (iv) {
      bounds[iv.start] = 1;
      if (iv.end) bounds[iv.end] = 1;
    });
    var points = Object.keys(bounds).sort();
    var segments = [];
    for (var i = 0; i < points.length; i++) {
      var segStart = points[i];
      var segEnd = i + 1 < points.length ? points[i + 1] : null;
      var active = intervals.filter(function (iv) {
        return iv.start <= segStart && (iv.end === null || iv.end > segStart);
      });
      if (!active.length) continue;
      if (segEnd === null && !active.some(function (iv) { return iv.end === null; })) {
        continue; // dernier point = fin d'un intervalle fermé
      }
      var byMember = {};
      active.forEach(function (iv) {
        if (!byMember[iv.memberId]) byMember[iv.memberId] = iv;
      });
      var actives = Object.keys(byMember).map(function (k) { return byMember[k]; });
      var entries = actives.map(function (iv) {
        return {
          memberId: iv.memberId,
          presence: iv.presence || (actives.length > 1 ? 'cofront' : 'front')
        };
      }).sort(function (a, b) {
        return a.memberId < b.memberId ? -1 : 1;
      });
      var comments = [];
      actives.forEach(function (iv) {
        if (iv.comment && comments.indexOf(iv.comment) === -1) comments.push(iv.comment);
      });
      segments.push({
        start: segStart, end: segEnd, entries: entries,
        comment: comments.join(' · '),
        srcs: actives.map(function (iv) { return iv.src; }).filter(Boolean),
        rawIds: actives.map(function (iv) { return iv.rawId; }).filter(Boolean)
      });
    }
    // Refusion des segments voisins identiques.
    var merged = [];
    segments.forEach(function (seg) {
      var prev = merged[merged.length - 1];
      var key = JSON.stringify(seg.entries) + '|' + seg.comment;
      if (prev && prev.end === seg.start && prev._key === key) {
        prev.end = seg.end;
        seg.srcs.forEach(function (s) {
          if (prev.srcs.indexOf(s) === -1) prev.srcs.push(s);
        });
        seg.rawIds.forEach(function (s) {
          if (prev.rawIds.indexOf(s) === -1) prev.rawIds.push(s);
        });
      } else {
        seg._key = key;
        merged.push(seg);
      }
    });
    return merged.map(function (seg) {
      var single = seg.rawIds.length === 1 && seg.srcs.length === 1;
      return {
        id: single ? seg.rawIds[0] : uid('f'),
        start: seg.start, end: seg.end, comment: seg.comment,
        entries: seg.entries,
        _src: single ? seg.srcs[0]
          : format + ':front:' + seg.start + '_' + (seg.end || 'open') + '_' +
            seg.entries.map(function (e) {
              return e.memberId + ':' + e.presence;
            }).join(',')
      };
    });
  }

  /* ------------------------------------------------------- détection JSON */

  function looksIdentiss(root) {
    if (!isObj(root)) return false;
    if (normKey(root.app) === 'identiss' || normKey(root.format) === 'identiss') {
      return true;
    }
    var candidate = unwrapState(root);
    if (!isObj(candidate) || !candidate.members) return false;
    if (candidate.importantNotes || candidate.people || candidate.places ||
        candidate.thoughts) return true;
    if (isObj(candidate.settings) &&
        (candidate.settings.theme || candidate.settings.sharing ||
         candidate.settings.publicFields)) return true;
    var first = arrValues(candidate.members)[0];
    if (isObj(first) && (first.customInfos || first.privateNotes ||
        first.soothes !== undefined || first.avoid !== undefined)) return true;
    return false;
  }

  function detectJsonFormat(root, fileName) {
    var name = baseName(fileName).toLowerCase();
    if (looksIdentiss(root)) return 'identiss';
    if (name === 'openplural.json' ||
        normKey(root && root.format).indexOf('openplural') !== -1 ||
        normKey(root && root.$schema).indexOf('openplural') !== -1) {
      return 'openplural';
    }
    if (name === 'data.json') return 'pluralspace';
    if (!isObj(root)) return 'json';
    if (root.frontHistory || root.customFields || root.chatMessages ||
        root.friends) return 'simply';
    if (root.alters || root.headmates || root.innerWorld ||
        root.relationships || root.subsystems) return 'pluralspace';
    if (root.members || root.groups || root.fronts || root.polls) return 'json';
    return 'json';
  }

  var FORMAT_LABELS = {
    identiss: 'Export Identiss (JSON)',
    simply: 'Simply Plural (JSON)',
    pluralspace: 'PluralSpace (JSON)',
    'pluralspace-zip': 'PluralSpace (ZIP)',
    openplural: 'OpenPlural / PluralPort (JSON)',
    'openplural-zip': 'OpenPlural / PluralPort (ZIP)',
    json: 'JSON (format reconnu de façon tolérante)'
  };

  function identissNotImported(root) {
    var out = [];
    var known = { version: 1, systemName: 1, settings: 1, members: 1, groups: 1,
      links: 1, fronts: 1, thoughts: 1, journal: 1, notes: 1, chat: 1,
      polls: 1, places: 1, importantNotes: 1, people: 1, gallery: 1, app: 1, state: 1,
      data: 1, exportedAt: 1, format: 1 };
    Object.keys(isObj(root) ? root : {}).forEach(function (k) {
      if (!known[k]) out.push('Champ non repris : « ' + k + ' ».');
    });
    return out;
  }

  function parseJsonRoot(root, fileName, media, notImported, fallbackDate) {
    if (!isObj(root) && !Array.isArray(root)) {
      throw new Error('Ce fichier ne contient pas de données de système ' +
        'reconnaissables (objet JSON attendu).');
    }
    var format = detectJsonFormat(root, fileName);
    if (format === 'identiss') {
      var state = normalizeState(root, { fallbackDate: fallbackDate });
      // _src déterministe pour que réimporter le même export ne double rien.
      ['members', 'groups', 'links', 'fronts', 'thoughts', 'journal', 'notes',
       'chat', 'polls', 'places', 'importantNotes', 'people', 'gallery'].forEach(function (k) {
        state[k].forEach(function (item) {
          if (!item._src) item._src = 'identiss:' + item.id;
        });
      });
      return Promise.resolve({
        format: 'identiss', state: state,
        notImported: notImported.concat(identissNotImported(root))
      });
    }
    var rootObj = Array.isArray(root) ? { members: root } : root;
    var srcFormat = format === 'json' ? 'json' : format;
    return mapGeneric(rootObj, {
      format: srcFormat, media: media,
      notImported: notImported, fallbackDate: fallbackDate
    }).then(function (state) {
      return { format: format, state: state, notImported: notImported };
    });
  }

  /* ------------------------------------------------------------ parse file */

  function readFileBytes(file) {
    if (!file) {
      return Promise.reject(new Error('Aucun fichier à importer.'));
    }
    if (file instanceof Uint8Array) return Promise.resolve(file);
    if (file instanceof ArrayBuffer) return Promise.resolve(new Uint8Array(file));
    if (typeof file.arrayBuffer === 'function') {
      return file.arrayBuffer().then(function (buf) { return new Uint8Array(buf); });
    }
    if (typeof file.text === 'function') {
      return file.text().then(function (t) {
        return new TextEncoder().encode(t);
      });
    }
    return Promise.reject(new Error(
      'Impossible de lire ce fichier sur cet appareil.'));
  }

  function manifestSystemNames(manifest) {
    // manifest.json tolérant : { systems: [{ name, path|file|folder|id }] } ou objet.
    var byFolder = {};
    if (!isObj(manifest)) return byFolder;
    arrValues(manifest.systems).forEach(function (sys) {
      if (!isObj(sys)) return;
      var name = str(pick(sys, ['name', 'systemName', 'label']));
      var path = str(pick(sys, ['path', 'file', 'folder', 'directory', 'id', 'slug']));
      if (!name) return;
      if (path) {
        var parts = path.replace(/\\/g, '/').split('/').filter(Boolean);
        parts.forEach(function (p) { byFolder[p.toLowerCase()] = name; });
        byFolder[path.toLowerCase()] = name;
      }
    });
    return byFolder;
  }

  function parseZipFile(bytes, fileName, fallbackDate) {
    var zipNotes = [];
    var entries = parseZip(bytes, zipNotes);
    var jsonEntries = entries.filter(function (e) { return /\.json$/i.test(e.name); });
    var openPluralEntries = jsonEntries.filter(function (e) {
      return baseName(e.name).toLowerCase() === 'openplural.json';
    }).sort(function (a, b) { return a.name < b.name ? -1 : 1; });
    var dataEntry = jsonEntries.filter(function (e) {
      return baseName(e.name).toLowerCase() === 'data.json';
    }).sort(function (a, b) { return a.name.length - b.name.length; })[0];

    if (openPluralEntries.length) {
      var manifestEntry = jsonEntries.filter(function (e) {
        return baseName(e.name).toLowerCase() === 'manifest.json';
      })[0];
      var manifestPromise = manifestEntry
        ? entryText(manifestEntry).then(function (t) {
            try { return JSON.parse(t); } catch (e) {
              zipNotes.push('manifest.json illisible, ignoré.');
              return null;
            }
          })
        : Promise.resolve(null);
      return manifestPromise.then(function (manifest) {
        var names = manifestSystemNames(manifest);
        var folderOf = function (entry) {
          var parts = entry.name.split('/');
          return parts.length > 1 ? parts[parts.length - 2] : '';
        };
        var systemFolders = openPluralEntries.map(folderOf);
        var jobs = openPluralEntries.map(function (entry) {
          var folder = folderOf(entry);
          var prefix = entry.name.slice(0, entry.name.length -
            baseName(entry.name).length);
          // Médias du système + médias partagés hors des dossiers systèmes.
          var scoped = entries.filter(function (e) {
            if (prefix && e.name.indexOf(prefix) === 0) return true;
            return !systemFolders.some(function (f) {
              return f && e.name.indexOf('/' + f + '/') !== -1;
            });
          });
          var notes = zipNotes.slice();
          var media = makeMediaContext(scoped, notes);
          return entryText(entry).then(function (t) {
            var root = parseJsonText(t, entry.name);
            return mapGeneric(isObj(root) ? root : {}, {
              format: 'openplural', media: media,
              notImported: notes, fallbackDate: fallbackDate
            });
          }).then(function (state) {
            media.reportUnused();
            var name = names[folder.toLowerCase()] || state.systemName ||
              folder || 'Système sans nom';
            if (!state.systemName) state.systemName = name;
            return {
              name: name, systemName: name,
              format: 'openplural-zip',
              formatLabel: FORMAT_LABELS['openplural-zip'],
              state: state, counts: countsFor(state),
              notImported: dedupeStrings(notes)
            };
          });
        });
        return Promise.all(jobs).then(function (systems) {
          var first = systems[0];
          var topNotes = first.notImported.slice();
          if (systems.length > 1) {
            topNotes.unshift('Ce fichier contient ' + systems.length +
              ' systèmes : choisissez celui à importer (' +
              systems.map(function (s) { return s.name; }).join(', ') + ').');
          }
          return {
            format: 'openplural-zip',
            formatLabel: FORMAT_LABELS['openplural-zip'],
            systemName: first.name,
            systems: systems,
            state: first.state,
            counts: first.counts,
            notImported: dedupeStrings(topNotes)
          };
        });
      });
    }

    if (dataEntry) {
      var notes = zipNotes.slice();
      var media = makeMediaContext(entries, notes);
      return entryText(dataEntry).then(function (t) {
        var root = parseJsonText(t, dataEntry.name);
        return mapGeneric(isObj(root) ? root : {}, {
          format: 'pluralspace', media: media,
          notImported: notes, fallbackDate: fallbackDate
        });
      }).then(function (state) {
        media.reportUnused();
        return {
          format: 'pluralspace-zip',
          formatLabel: FORMAT_LABELS['pluralspace-zip'],
          systemName: state.systemName,
          state: state, counts: countsFor(state),
          notImported: dedupeStrings(notes)
        };
      });
    }

    if (jsonEntries.length === 1) {
      var singleNotes = zipNotes.slice();
      var singleMedia = makeMediaContext(entries, singleNotes);
      return entryText(jsonEntries[0]).then(function (t) {
        var root = parseJsonText(t, jsonEntries[0].name);
        return parseJsonRoot(root, jsonEntries[0].name, singleMedia,
          singleNotes, fallbackDate);
      }).then(function (parsed) {
        singleMedia.reportUnused();
        return {
          format: parsed.format,
          formatLabel: FORMAT_LABELS[parsed.format] || FORMAT_LABELS.json,
          systemName: parsed.state.systemName,
          state: parsed.state, counts: countsFor(parsed.state),
          notImported: dedupeStrings(parsed.notImported)
        };
      });
    }

    throw new Error('Aucun fichier de données reconnu dans ce ZIP : ' +
      'on attendait data.json (PluralSpace) ou systems/<nom>/openplural.json ' +
      '(OpenPlural / PluralPort).');
  }

  function parseImportFile(file) {
    var fileName = str(file && file.name);
    var size = file && typeof file.size === 'number' ? file.size : null;
    if (size != null && size > MAX_FILE_BYTES) {
      return Promise.reject(new Error('Ce fichier est trop gros (' +
        Math.round(size / 1024 / 1024) + ' Mio, limite ' +
        Math.round(MAX_FILE_BYTES / 1024 / 1024) + ' Mio).'));
    }
    var fallbackDate = file && file.lastModified
      ? parseDate(file.lastModified) : null;
    return readFileBytes(file).then(function (bytes) {
      if (!bytes.length) throw new Error('Ce fichier est vide.');
      if (bytes.length > MAX_FILE_BYTES) {
        throw new Error('Ce fichier est trop gros (limite ' +
          Math.round(MAX_FILE_BYTES / 1024 / 1024) + ' Mio).');
      }
      var isZip = bytes.length > 4 && bytes[0] === 0x50 && bytes[1] === 0x4b &&
        (bytes[2] === 0x03 || bytes[2] === 0x05 || bytes[2] === 0x07);
      if (isZip || /\.zip$/i.test(fileName)) {
        if (!isZip) {
          throw new Error('Ce fichier porte l’extension .zip mais n’est pas ' +
            'un ZIP lisible.');
        }
        return parseZipFile(bytes, fileName, fallbackDate);
      }
      var textValue = new TextDecoder('utf-8').decode(bytes).replace(/^﻿/, '');
      var root = parseJsonText(textValue, fileName || 'choisi');
      var notes = [];
      var media = makeMediaContext([], notes);
      return parseJsonRoot(root, fileName, media, notes, fallbackDate)
        .then(function (parsed) {
          return {
            format: parsed.format,
            formatLabel: FORMAT_LABELS[parsed.format] || FORMAT_LABELS.json,
            systemName: parsed.state.systemName,
            state: parsed.state,
            counts: countsFor(parsed.state),
            notImported: dedupeStrings(parsed.notImported)
          };
        });
    });
  }

  /* ----------------------------------------------------------------- merge */

  function contentKey(collection, item) {
    switch (collection) {
      case 'members':
        return ['m', normKey(item.name), normKey(item.pronouns), normKey(item.role),
          normKey(item.age), hash(normKey(item.about)), normKey(item.color),
          normKey(item.symbol)].join('|');
      case 'groups':
        return ['g', normKey(item.name), hash(normKey(item.description)),
          item.memberIds.slice().sort().join(',')].join('|');
      case 'links':
        return ['l', item.fromId, item.toId, normKey(item.type),
          hash(normKey(item.note))].join('|');
      case 'fronts':
        return ['f', item.start, item.end || 'open',
          item.entries.map(function (e) {
            return e.memberId + ':' + e.presence;
          }).sort().join(','),
          hash(normKey(item.comment))].join('|');
      case 'thoughts':
        return ['t', hash(normKey(item.text)), item.memberId || normKey(item.authorName),
          item.createdAt].join('|');
      case 'journal':
      case 'notes':
        return [collection, normKey(item.title), hash(normKey(item.text)),
          item.memberId || normKey(item.authorName), item.createdAt].join('|');
      case 'chat':
        return ['c', hash(normKey(item.text)),
          item.memberId || normKey(item.authorName), normKey(item.channel),
          item.createdAt].join('|');
      case 'polls':
        return ['p', normKey(item.question), item.createdAt,
          item.options.map(function (o) { return normKey(o.text); }).join(',')].join('|');
      case 'places':
        return ['pl', normKey(item.name), hash(normKey(item.description)),
          Math.round(item.x), Math.round(item.y)].join('|');
      case 'importantNotes':
        return ['in', normKey(item.title), hash(normKey(item.text)),
          normKey(item.category)].join('|');
      case 'people':
        return ['pe', normKey(item.name), normKey(item.relation)].join('|');
      case 'gallery':
        return ['ga', item.id].join('|');
      default:
        return hash(JSON.stringify(item));
    }
  }

  // Remplit les champs vides de l'existant avec ceux de l'importé (sans écraser).
  function fillEmpty(existing, incoming) {
    Object.keys(incoming).forEach(function (k) {
      if (k === 'id' || k === '_src') return;
      var cur = existing[k], inc = incoming[k];
      if ((cur === '' || cur == null) && inc !== '' && inc != null &&
          typeof inc !== 'object') {
        existing[k] = inc;
      }
    });
    if (!existing._src && incoming._src) existing._src = incoming._src;
  }
  function unionIds(existing, incoming, key) {
    (incoming[key] || []).forEach(function (id) {
      if (existing[key].indexOf(id) === -1) existing[key].push(id);
    });
  }
  function mergeDuplicate(collection, existing, incoming) {
    fillEmpty(existing, incoming);
    if (collection === 'members') {
      var seen = {};
      existing.customInfos.forEach(function (ci) {
        seen[normKey(ci.label) + '|' + normKey(ci.value)] = 1;
      });
      incoming.customInfos.forEach(function (ci) {
        var k = normKey(ci.label) + '|' + normKey(ci.value);
        if (!seen[k]) { seen[k] = 1; existing.customInfos.push(clone(ci)); }
      });
    } else if (collection === 'groups') {
      unionIds(existing, incoming, 'memberIds');
    } else if (collection === 'places') {
      unionIds(existing, incoming, 'residentIds');
    } else if (collection === 'people') {
      unionIds(existing, incoming, 'knownMemberIds');
    } else if (collection === 'fronts') {
      incoming.entries.forEach(function (e) {
        var found = existing.entries.some(function (x) {
          return x.memberId === e.memberId && x.presence === e.presence;
        });
        if (!found) existing.entries.push(clone(e));
      });
    } else if (collection === 'polls') {
      var optionMap = {};
      incoming.options.forEach(function (o) {
        var match = existing.options.filter(function (x) {
          return x.id === o.id || normKey(x.text) === normKey(o.text);
        })[0];
        if (match) optionMap[o.id] = match.id;
        else { existing.options.push(clone(o)); optionMap[o.id] = o.id; }
      });
      incoming.votes.forEach(function (v) {
        var existingVote = existing.votes.filter(function (x) {
          return x.memberId === v.memberId;
        })[0];
        var mapped = v.optionIds.map(function (oid) { return optionMap[oid] || oid; });
        if (existingVote) {
          mapped.forEach(function (oid) {
            if (existingVote.optionIds.indexOf(oid) === -1) {
              existingVote.optionIds.push(oid);
            }
          });
        } else {
          existing.votes.push({ memberId: v.memberId, optionIds: mapped });
        }
      });
    } else if (collection === 'importantNotes') {
      Object.keys(incoming.knowledge || {}).forEach(function (k) {
        if (!existing.knowledge[k]) existing.knowledge[k] = incoming.knowledge[k];
      });
    }
  }

  // report (optionnel) : rempli avec le compte rendu exact de l'import
  // { altersAjoutes, photosAjoutees, photosCompletees, bannieresAjoutees,
  //   bannieresCompletees } — « complétées » = fiche déjà présente sans
  //   image, à qui l'import a apporté la photo/bannière manquante.
  function mergeImport(currentRaw, incomingRaw, mode, report) {
    var current = normalizeState(currentRaw);
    var incoming = normalizeState(incomingRaw);
    var rep = report && typeof report === 'object' ? report : null;
    if (rep) {
      rep.altersAjoutes = 0; rep.photosAjoutees = 0; rep.photosCompletees = 0;
      rep.bannieresAjoutees = 0; rep.bannieresCompletees = 0;
    }

    if (mode === 'replace') {
      var replaced = clone(incoming);
      var rawSettings = isObj(currentRaw) && isObj(unwrapState(currentRaw).settings)
        ? unwrapState(currentRaw).settings : null;
      if (rawSettings) {
        if (rawSettings.theme != null) replaced.settings.theme = current.settings.theme;
        if (rawSettings.access != null) replaced.settings.access = current.settings.access;
        if (rawSettings.lockDelay != null) {
          replaced.settings.lockDelay = current.settings.lockDelay;
        }
        if (isObj(rawSettings.sharing)) {
          replaced.settings.sharing = clone(current.settings.sharing);
        }
        if (isObj(rawSettings.publicFields)) {
          replaced.settings.publicFields = clone(current.settings.publicFields);
        }
      }
      if (!replaced.systemName) replaced.systemName = current.systemName;
      if (rep) {
        rep.altersAjoutes = replaced.members.length;
        rep.photosAjoutees = replaced.members.filter(function (m) {
          return str(m.photo); }).length;
        rep.bannieresAjoutees = replaced.members.filter(function (m) {
          return str(m.banner); }).length;
      }
      return normalizeState(replaced);
    }

    // Fusion sans doublons évidents.
    var result = clone(current);
    if (!result.systemName && incoming.systemName) {
      result.systemName = incoming.systemName;
    }
    var memberMap = {};   // id entrant -> id final
    var peopleMap = {};
    var incomingMemberByName = {};
    incoming.members.forEach(function (m) {
      if (!incomingMemberByName[normKey(m.name)]) {
        incomingMemberByName[normKey(m.name)] = m;
      }
    });
    var currentMemberIds = {};
    result.members.forEach(function (m) { currentMemberIds[m.id] = 1; });

    function remapMemberId(ref) {
      if (ref == null || ref === '') return null;
      var key = String(ref);
      if (memberMap[key]) return memberMap[key];
      if (currentMemberIds[key]) return key;
      var byName = incomingMemberByName[normKey(key)];
      if (byName && memberMap[byName.id]) return memberMap[byName.id];
      var currentByName = result.members.filter(function (m) {
        return normKey(m.name) === normKey(key);
      })[0];
      return currentByName ? currentByName.id : null;
    }
    function remapMemberIds(list) {
      var out = [], seen = {};
      (list || []).forEach(function (ref) {
        var id = remapMemberId(ref);
        if (id && !seen[id]) { seen[id] = 1; out.push(id); }
      });
      return out;
    }
    function remapPersonId(ref) {
      if (ref == null || ref === '') return null;
      var key = String(ref);
      if (peopleMap[key]) return peopleMap[key];
      var exists = result.people.some(function (p) { return p.id === key; });
      return exists ? key : null;
    }

    // Transforme les références d'un élément entrant vers les IDs finaux.
    // Retourne null si l'élément devient inutilisable (lien/front orphelin).
    function transform(collection, item) {
      var it = clone(item);
      switch (collection) {
        case 'groups':
          it.memberIds = remapMemberIds(it.memberIds);
          break;
        case 'links':
          it.fromId = remapMemberId(it.fromId);
          it.toId = remapMemberId(it.toId);
          if (!it.fromId || !it.toId) return null;
          break;
        case 'fronts':
          it.entries = it.entries.map(function (e) {
            return { memberId: remapMemberId(e.memberId), presence: e.presence };
          }).filter(function (e) { return e.memberId; });
          if (!it.entries.length) return null;
          break;
        case 'thoughts':
        case 'journal':
        case 'notes':
        case 'chat': {
          var mapped = remapMemberId(it.memberId);
          if (!mapped && it.memberId && !it.authorName &&
              String(it.memberId).length <= 60 &&
              !/^[0-9a-f-]{16,}$/i.test(String(it.memberId))) {
            it.authorName = String(it.memberId);
          }
          it.memberId = mapped;
          break;
        }
        case 'polls':
          it.votes = it.votes.map(function (v) {
            return { memberId: remapMemberId(v.memberId), optionIds: v.optionIds };
          }).filter(function (v) { return v.memberId; });
          break;
        case 'places':
          it.residentIds = remapMemberIds(it.residentIds);
          break;
        case 'people':
          it.knownMemberIds = remapMemberIds(it.knownMemberIds);
          break;
        case 'gallery':
          it.authorId = remapMemberId(it.authorId);
          break;
        case 'importantNotes': {
          it.memberId = remapMemberId(it.memberId);
          it.personId = remapPersonId(it.personId);
          var knowledge = {};
          Object.keys(it.knowledge || {}).forEach(function (k) {
            var id = remapMemberId(k);
            if (id) knowledge[id] = it.knowledge[k];
          });
          it.knowledge = knowledge;
          break;
        }
      }
      return it;
    }

    var order = ['members', 'groups', 'links', 'fronts', 'thoughts', 'journal',
      'notes', 'chat', 'polls', 'places', 'people', 'importantNotes', 'gallery'];
    var prefixes = { members: 'm', groups: 'g', links: 'l', fronts: 'f',
      thoughts: 't', journal: 'j', notes: 'n', chat: 'c', polls: 'p',
      places: 'pl', people: 'pe', importantNotes: 'in', gallery: 'ga' };

    order.forEach(function (collection) {
      var target = result[collection];
      var bySrc = {}, byKey = {}, byId = {};
      // Pour les alters, une clé de contenu partagée par plusieurs fiches
      // (homonymes presque vides) ne doit fusionner personne à l'aveugle.
      var keyCounts = {}, incomingKeyCounts = {};
      if (collection === 'members') {
        target.forEach(function (item) {
          var k = contentKey(collection, item);
          keyCounts[k] = (keyCounts[k] || 0) + 1;
        });
        incoming[collection].forEach(function (rawItem) {
          var it = transform(collection, rawItem);
          if (!it) return;
          var k = contentKey(collection, it);
          incomingKeyCounts[k] = (incomingKeyCounts[k] || 0) + 1;
        });
      }
      target.forEach(function (item) {
        if (item._src) bySrc[item._src] = item;
        var k = contentKey(collection, item);
        if (collection !== 'members' ||
            (keyCounts[k] === 1 && incomingKeyCounts[k] === 1)) {
          byKey[k] = item;
        }
        byId[item.id] = item;
      });
      // Repli par nom : une fiche déjà présente (créée à la main, importée
      // du prototype, ou modifiée depuis l'import, donc clé de contenu
      // différente et parfois sans _src) doit recevoir ses photos
      // manquantes au lieu de créer un doublon. Uniquement si le nom est
      // unique des deux côtés, pour ne jamais fusionner deux homonymes.
      var nameFallback = {};
      if (collection === 'members' || collection === 'people' ||
          collection === 'places') {
        var currentNameCount = {}, incomingNameCount = {};
        target.forEach(function (item) {
          var k = normKey(item.name);
          currentNameCount[k] = (currentNameCount[k] || 0) + 1;
        });
        incoming[collection].forEach(function (item) {
          var k = normKey(item.name);
          incomingNameCount[k] = (incomingNameCount[k] || 0) + 1;
        });
        target.forEach(function (item) {
          var k = normKey(item.name);
          if (k && currentNameCount[k] === 1 && incomingNameCount[k] === 1) {
            nameFallback[k] = item;
          }
        });
      }
      incoming[collection].forEach(function (rawItem) {
        var item = transform(collection, rawItem);
        if (!item) return;
        var existing = (item._src && bySrc[item._src]) ||
          byKey[contentKey(collection, item)] ||
          nameFallback[normKey(item.name)] || null;
        if (existing) {
          var hadPhoto = collection === 'members' && !!str(existing.photo);
          var hadBanner = collection === 'members' && !!str(existing.banner);
          mergeDuplicate(collection, existing, item);
          if (rep && collection === 'members') {
            if (!hadPhoto && str(existing.photo)) rep.photosCompletees++;
            if (!hadBanner && str(existing.banner)) rep.bannieresCompletees++;
          }
          if (collection === 'members') memberMap[rawItem.id] = existing.id;
          if (collection === 'people') peopleMap[rawItem.id] = existing.id;
          return;
        }
        if (byId[item.id]) item.id = uid(prefixes[collection]); // collision d'ID
        target.push(item);
        if (rep && collection === 'members') {
          rep.altersAjoutes++;
          if (str(item.photo)) rep.photosAjoutees++;
          if (str(item.banner)) rep.bannieresAjoutees++;
        }
        byId[item.id] = item;
        if (item._src) bySrc[item._src] = item;
        if (collection !== 'members') byKey[contentKey(collection, item)] = item;
        if (collection === 'members') {
          memberMap[rawItem.id] = item.id;
          currentMemberIds[item.id] = 1;
        }
        if (collection === 'people') peopleMap[rawItem.id] = item.id;
      });
    });

    return normalizeState(result);
  }

  /* ------------------------------------------------------------------- API */

  var api = {
    parseImportFile: parseImportFile,
    mergeImport: mergeImport,
    emptyState: emptyState,
    normalizeState: normalizeState,
    countsFor: countsFor
  };
  var globalObj = typeof window !== 'undefined' ? window : globalThis;
  globalObj.IdentissImport = api;
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
})();
