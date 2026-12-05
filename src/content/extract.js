/*
 * Content script: finds listing cards on the current results page, extracts
 * title / price / link / location text, and answers messages from the side panel.
 */
(function () {
  'use strict';
  const ReMap = globalThis.ReMap;
  if (!ReMap || ReMap.__extractLoaded) return;
  ReMap.__extractLoaded = true;

  const ID_ATTR = 'data-remap-id';
  const PROPERTY_RE = /\b(\d\s*BHK|\d\s*RK|flat|apartment|villa|house|plot|land|penthouse|studio|builder\s*floor|independent|office|shop|bungalow|row\s*house)\b/i;
  const PRICE_RE = /(₹|\bRs\.?|\bLac\b|\bLakh|\bCr\b|\bCrore)/i;
  let nextId = 1;

  const text = el => (el ? (el.innerText || el.textContent || '').replace(/\s+/g, ' ').trim() : '');

  function currentSite() {
    const host = location.hostname;
    return Object.values(ReMap.sites || {}).find(s => s.match(host)) || null;
  }

  function first(card, selectors) {
    for (const sel of selectors || []) {
      let el;
      try { el = card.querySelector(sel); } catch (e) { continue; }
      if (el && text(el)) return el;
    }
    return null;
  }

  /** Remove containers that wrap several candidates, then keep outermost ones. */
  function normalizeCards(els) {
    let list = [...new Set(els)].filter(el => text(el).length > 20);
    list = list.filter(el => list.filter(o => o !== el && el.contains(o)).length < 2);
    return list.filter(el => !list.some(o => o !== el && o.contains(el)));
  }

  function findCardsBySelectors(site) {
    for (const sel of site.cards) {
      let els;
      try { els = [...document.querySelectorAll(sel)]; } catch (e) { continue; }
      const cards = normalizeCards(els);
      if (cards.length) return cards;
    }
    return [];
  }

  /** Fallback: headings that look like property titles, grown out to a card containing a price. */
  function findCardsHeuristically() {
    const heads = [...document.querySelectorAll('h2, h3, a[title], [class*="title" i], [class*="heading" i]')]
      .filter(el => {
        const t = text(el);
        return t.length < 160 && PROPERTY_RE.test(t) && /\bin\b/i.test(t);
      });
    const cards = [];
    for (const h of heads) {
      let el = h;
      for (let i = 0; i < 8 && el.parentElement; i++) {
        el = el.parentElement;
        if (PRICE_RE.test(text(el))) break;
      }
      if (text(el).length < 2000) cards.push(el);
    }
    return normalizeCards(cards);
  }

  function linkOf(card, site) {
    for (const attr of site.linkAttributes || []) {
      const host = card.closest(`[${attr}]`) || card.querySelector(`[${attr}]`);
      if (host && host.getAttribute(attr)) return absolute(host.getAttribute(attr));
    }
    const a = first(card, site.fields.link) || (card.tagName === 'A' ? card : card.closest('a[href]'));
    return a && a.getAttribute('href') ? absolute(a.getAttribute('href')) : null;
  }

  function absolute(href) {
    try {
      const u = new URL(href, location.href);
      return /^https?:$/.test(u.protocol) ? u.href : null;
    } catch (e) { return null; }
  }

  /** schema.org data embedded in the page (some result pages include geo/address). */
  function readJsonLd() {
    const out = [];
    const visit = (node) => {
      if (!node || typeof node !== 'object') return;
      if (Array.isArray(node)) return node.forEach(visit);
      const addr = node.address && typeof node.address === 'object' ? node.address : null;
      const geo = node.geo && typeof node.geo === 'object' ? node.geo : null;
      if (addr || geo) {
        const lat = geo && parseFloat(geo.latitude), lng = geo && parseFloat(geo.longitude);
        out.push({
          name: node.name || null,
          url: node.url ? absolute(node.url) : null,
          locality: addr && (addr.addressLocality || addr.streetAddress) || null,
          city: addr && (addr.addressRegion || addr.addressCity) || null,
          geo: Number.isFinite(lat) && Number.isFinite(lng) && lat !== 0 ? { lat, lng } : null
        });
      }
      for (const k of Object.keys(node)) if (k !== 'address' && k !== 'geo') visit(node[k]);
    };
    for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
      try { visit(JSON.parse(s.textContent)); } catch (e) { /* ignore malformed blocks */ }
    }
    return out;
  }

  function scan() {
    const site = currentSite();
    if (!site) return { site: null, listings: [] };
    const cityHint = ReMap.cityFromUrl(location.href) || ReMap.findCityInText(document.title);
    const ld = readJsonLd();
    const ldByUrl = new Map(ld.filter(x => x.url).map(x => [x.url.split('?')[0], x]));

    let cards = findCardsBySelectors(site);
    if (!cards.length) cards = findCardsHeuristically();

    const listings = [];
    const seen = new Set();
    for (const card of cards) {
      const titleEl = first(card, site.fields.title);
      const locEl = first(card, site.fields.location);
      const title = text(titleEl) || text(card).slice(0, 120);
      const locText = text(locEl);
      const price = text(first(card, site.fields.price)).slice(0, 60);
      const description = text(first(card, site.fields.description)).slice(0, 400);
      const url = linkOf(card, site);
      const key = url || title + price;
      if (seen.has(key)) continue;
      seen.add(key);

      let id = card.getAttribute(ID_ATTR);
      if (!id) { id = 'r' + nextId++; card.setAttribute(ID_ATTR, id); }

      const match = url && ldByUrl.get(url.split('?')[0]);
      const sources = [title, locText, match && [match.locality, match.city].filter(Boolean).join(', '), description];
      const loc = ReMap.extractLocation(sources, { cityHint });
      listings.push({
        id, title, price, url, description,
        location: loc,
        queries: ReMap.buildQueries(loc),
        geo: match && match.geo || null
      });
    }

    // Page without recognizable cards but with structured data: use that alone.
    if (!listings.length) {
      for (const x of ld) {
        const loc = ReMap.extractLocation([[x.locality, x.city].filter(Boolean).join(', ')], { cityHint });
        listings.push({
          id: 'ld' + nextId++, title: x.name || 'Listing', price: '', url: x.url, description: '',
          location: loc, queries: ReMap.buildQueries(loc), geo: x.geo, noElement: true
        });
      }
    }
    return { site: site.name, cityHint, listings };
  }

  // ---- Highlighting --------------------------------------------------------
  const style = document.createElement('style');
  style.textContent = `[${ID_ATTR}].remap-highlight{outline:3px solid #e8590c!important;outline-offset:2px;transition:outline-color .3s;}`;
  (document.head || document.documentElement).appendChild(style);

  function highlight(id) {
    const el = document.querySelector(`[${ID_ATTR}="${CSS.escape(id)}"]`);
    if (!el) return false;
    document.querySelectorAll('.remap-highlight').forEach(e => e.classList.remove('remap-highlight'));
    el.classList.add('remap-highlight');
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setTimeout(() => el.classList.remove('remap-highlight'), 4000);
    return true;
  }

  // ---- Messaging -----------------------------------------------------------
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg && msg.type === 'REMAP_SCAN') sendResponse(scan());
    else if (msg && msg.type === 'REMAP_HIGHLIGHT') sendResponse({ ok: highlight(msg.id) });
  });

  // Notify the panel when infinite scroll / filters add or replace results.
  let lastCount = -1, timer = null;
  const observer = new MutationObserver(() => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const site = currentSite();
      if (!site) return;
      const n = findCardsBySelectors(site).length;
      if (n !== lastCount) {
        lastCount = n;
        try {
          chrome.runtime.sendMessage({ type: 'REMAP_PAGE_CHANGED' }).catch(() => {});
        } catch (e) {
          observer.disconnect(); // extension was reloaded; this script is orphaned
        }
      }
    }, 1200);
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  ReMap.scan = scan;
})();
