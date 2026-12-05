/*
 * Builds the marker popup DOM. Shared by the Leaflet renderer (side panel)
 * and the Google Maps renderer (sandboxed iframe). Uses textContent only, so
 * page-supplied text can never inject markup.
 */
(function (root) {
  'use strict';
  function buildPopup(group, actions) {
    const wrap = document.createElement('div');
    wrap.className = 'remap-popup';
    const head = document.createElement('div');
    head.className = 'remap-popup__head';
    head.textContent = group.label + (group.approximate ? ' (approximate)' : '');
    wrap.appendChild(head);
    const ul = document.createElement('ul');
    for (const l of group.listings) {
      const li = document.createElement('li');
      const title = document.createElement('a');
      title.href = '#';
      title.className = 'remap-popup__title';
      title.textContent = l.title;
      title.addEventListener('click', e => { e.preventDefault(); actions.show(l.id); });
      li.appendChild(title);
      const meta = document.createElement('div');
      meta.className = 'remap-popup__meta';
      if (l.price) {
        const p = document.createElement('span');
        p.className = 'remap-popup__price';
        p.textContent = l.price;
        meta.appendChild(p);
      }
      if (l.url) {
        const open = document.createElement('a');
        open.href = '#';
        open.textContent = 'Open ↗';
        open.addEventListener('click', e => { e.preventDefault(); actions.open(l.url); });
        meta.appendChild(open);
      }
      li.appendChild(meta);
      ul.appendChild(li);
    }
    wrap.appendChild(ul);
    return wrap;
  }
  root.ReMapPopup = { buildPopup };
})(globalThis);
