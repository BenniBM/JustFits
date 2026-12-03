/*
 * Mini DOM builder: h('button', { class: 'btn', onclick: fn }, 'Text', child, …)
 * Sets text only via text nodes, so YouTube titles never end up in the DOM as HTML.
 */
(function (g) {
  'use strict';
  const JF = (g.JF = g.JF || {});

  JF.h = function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = v;
      else if (k === 'value') el.value = v;
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat(Infinity)) {
      if (kid == null || kid === false) continue;
      el.append(kid instanceof Node ? kid : String(kid));
    }
    return el;
  };
})(globalThis);
