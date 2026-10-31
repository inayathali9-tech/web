(() => {
  'use strict';

  /* ---------- helpers ---------- */
  const $ = (s, el = document) => el.querySelector(s);
  const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const money = n => '₹' + (Number.isInteger(+n) ? (+n).toLocaleString('en-IN') : (+n).toFixed(2));
  // Only allow normal web links, our own relative links, or UPI deep links.
  const safeLink = u => (typeof u === 'string' && (/^(https?:|upi:)/i.test(u) || (u.startsWith('/') && !u.startsWith('//')))) ? u : '';
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* private mode */ } },
    del(k) { try { localStorage.removeItem(k); } catch { /* ignore */ } },
  };

  /* ---------- colour themes: the hero changes colour per dish ---------- */
  const THEMES = [
    { bg: '#FFB35C' }, { bg: '#C8F03D' }, { bg: '#F7A8B8' },
    { bg: '#8FD1A0' }, { bg: '#FFD56B' }, { bg: '#9CC9FF' },
  ];
  const theme = i => THEMES[i % THEMES.length];

  /* ---------- original dish illustrations (SVG) ---------- */
  const ART = {
    cup: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="170" rx="74" ry="11" fill="#000" opacity=".13"/><ellipse cx="100" cy="152" rx="76" ry="16" fill="#efe4d6"/><ellipse cx="100" cy="148" rx="62" ry="11" fill="#fffaf3"/><path d="M150 92h7c15 0 15 30 0 30h-12" fill="none" stroke="#fffaf3" stroke-width="10" stroke-linecap="round"/><path d="M50 80h100v30c0 32-22 46-50 46s-50-14-50-46z" fill="#fffaf3"/><path d="M122 84h28v26c0 32-22 46-50 46 14-16 22-44 22-72z" fill="#000" opacity=".06"/><ellipse cx="100" cy="80" rx="50" ry="12.5" fill="#d8b690"/><ellipse cx="100" cy="80" rx="42" ry="9" fill="#8a5a3b"/><path d="M100 84c-11-4-15-10-8-13 4-2 8 0 8 3 0-3 4-5 8-3 7 3 3 9-8 13z" fill="#f6e5cf"/><path d="M80 56c-9-8 8-14 0-26M102 54c-9-8 8-14 0-28M124 56c-9-8 8-14 0-26" fill="none" stroke="#fff" stroke-opacity=".8" stroke-width="5" stroke-linecap="round"/></svg>`,
    iced: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="176" rx="56" ry="9" fill="#000" opacity=".13"/><path d="M58 52h84l-9 118c-.5 6-5 9-11 9H78c-6 0-10.5-3-11-9z" fill="#fff" fill-opacity=".45" stroke="#fff" stroke-opacity=".9" stroke-width="3"/><path d="M62 88h76l-6 80c-.4 5-4 8-9 8H77c-5 0-8.600-3-9-8z" fill="#8a5a3b"/><path d="M60 68h80l-2 22H62z" fill="#f1dcc0"/><ellipse cx="100" cy="52" rx="42" ry="9" fill="#fff3e0"/><rect x="72" y="62" width="26" height="26" rx="6" transform="rotate(-14 85 75)" fill="#fff" opacity=".6"/><rect x="104" y="80" width="24" height="24" rx="6" transform="rotate(12 116 92)" fill="#fff" opacity=".5"/><rect x="78" y="106" width="22" height="22" rx="6" transform="rotate(8 89 117)" fill="#fff" opacity=".4"/><path d="M120 12l-18 112" stroke="#e2342d" stroke-width="8" stroke-linecap="round"/><path d="M70 62c-3 40-2 80 2 108" stroke="#fff" stroke-opacity=".6" stroke-width="4" stroke-linecap="round" fill="none"/></svg>`,
    sandwich: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="172" rx="76" ry="10" fill="#000" opacity=".13"/><path d="M40 142h120c0 16-10 26-26 26H66c-16 0-26-10-26-26z" fill="#e0a257"/><rect x="34" y="124" width="132" height="16" rx="8" fill="#e5483d"/><path d="M30 112h140l-14 14-14-10-14 10-14-10-14 10-14-10-14 10-14-10z" fill="#ffd24a"/><path d="M32 112c8 14 18-6 28 2s18 8 28-2 18-8 28 0 18 10 28 0 14-4 16-2v-10H32z" fill="#6fbf4a"/><path d="M40 100c0-36 24-56 60-56s60 20 60 56z" fill="#efb869"/><path d="M44 100c4-30 26-48 56-48" stroke="#fff" stroke-opacity=".35" stroke-width="5" fill="none" stroke-linecap="round"/><g fill="#fff3cf"><ellipse cx="84" cy="66" rx="5" ry="2.800" transform="rotate(-20 84 66)"/><ellipse cx="108" cy="58" rx="5" ry="2.800" transform="rotate(15 108 58)"/><ellipse cx="128" cy="74" rx="5" ry="2.800" transform="rotate(35 128 74)"/><ellipse cx="96" cy="80" rx="5" ry="2.800"/><ellipse cx="66" cy="82" rx="5" ry="2.800" transform="rotate(-35 66 82)"/></g><path d="M152 28L136 100" stroke="#c98c3c" stroke-width="4" stroke-linecap="round"/><path d="M152 28l22 6-16 10z" fill="#e2342d"/></svg>`,
    wrap: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="174" rx="70" ry="9" fill="#000" opacity=".13"/><g transform="rotate(-30 100 98)"><rect x="36" y="66" width="128" height="64" rx="32" fill="#f0d29c"/><ellipse cx="156" cy="98" rx="13" ry="30" fill="#f7e6c0"/><circle cx="154" cy="86" r="8" fill="#e5483d"/><circle cx="158" cy="104" r="8" fill="#6fbf4a"/><circle cx="152" cy="98" r="6" fill="#ffd24a"/><path d="M36 98c0-18 14-32 32-32h36v64H68c-18 0-32-14-32-32z" fill="#dfe3e8"/><path d="M52 74v48M70 68v60M88 68v60" stroke="#b9c0c9" stroke-width="3" stroke-linecap="round"/><path d="M104 66v64" stroke="#fff" stroke-opacity=".7" stroke-width="3"/></g></svg>`,
    brownie: `<svg viewBox="0 0 200 200" xmlns="http://www.w3.org/2000/svg"><ellipse cx="100" cy="166" rx="84" ry="17" fill="#000" opacity=".12"/><ellipse cx="100" cy="152" rx="82" ry="17" fill="#f4ece2"/><ellipse cx="100" cy="148" rx="68" ry="12" fill="#fffaf3"/><path d="M42 98v32l58 24v-32z" fill="#3b1f14"/><path d="M158 98v32l-58 24v-32z" fill="#4c2a1c"/><path d="M42 98l58-26 58 26-58 24z" fill="#5a3123"/><path d="M54 98l46-20 46 20-46 18z" fill="#3a1d12"/><path d="M62 96l38-17" stroke="#fff" stroke-opacity=".25" stroke-width="4" stroke-linecap="round"/><g fill="#c8935a"><path d="M84 96l9-5 8 6-9 5z"/><path d="M110 90l9-4 7 5-9 4z"/><path d="M96 104l8-4 8 5-8 4z"/></g><g fill="#fff" opacity=".8"><circle cx="70" cy="100" r="1.800"/><circle cx="124" cy="96" r="1.800"/><circle cx="104" cy="112" r="1.800"/><circle cx="88" cy="86" r="1.800"/></g></svg>`,
  };
  const kindOf = name => {
    const n = String(name).toLowerCase();
    if (/cold|iced|frappe|shake|smoothie|juice|soda|lemonade/.test(n)) return 'iced';
    if (/wrap|roll|burrito|shawarma|kathi/.test(n)) return 'wrap';
    if (/sandwich|burger|toast|sub\b/.test(n)) return 'sandwich';
    if (/brownie|cake|cookie|pastry|dessert|donut|muffin|waffle|pancake/.test(n)) return 'brownie';
    return 'cup';
  };
  // If the owner sets an image_url on a menu item, that photo is used instead of the illustration.
  const artHTML = item => {
    const url = safeLink(item.image_url);
    return url ? `<img src="${esc(url)}" alt="" loading="lazy">` : ART[kindOf(item.name)];
  };

  /* ---------- state ---------- */
  let menu = [];
  let cart = store.get('cart', {});
  let idx = 0;
  let autoTimer = null;
  let pollTimer = null;
  let pollStarted = 0;
  let drawerOpen = false;

  /* ---------- elements ---------- */
  const nav = $('#nav'), hero = $('#home'), wordEl = $('#heroWord'), artEl = $('#heroArt');
  const infoEl = $('.hero-info'), descEl = $('#heroDesc'), priceEl = $('#heroPrice'), dotsEl = $('#dots');
  const grid = $('#grid'), cartBtn = $('#cartBtn'), cartCount = $('#cartCount');
  const drawer = $('#drawer'), scrim = $('#scrim'), linesEl = $('#lines'), emptyEl = $('#empty');
  const form = $('#checkout'), payBtn = $('#payBtn'), totalEl = $('#total'), formError = $('#formError');
  const orderSection = $('#order'), navTrack = $('#navTrack');

  /* ---------- cart ---------- */
  const qtyOf = id => cart[id] || 0;
  const cartLines = () => menu.filter(m => cart[m.id]).map(m => ({ ...m, qty: cart[m.id] }));
  const cartTotal = () => cartLines().reduce((s, l) => s + l.price * l.qty, 0);

  function setQty(id, q) {
    q = Math.max(0, Math.min(50, q));
    if (q) cart[id] = q; else delete cart[id];
    store.set('cart', cart);
    syncAll(true);
  }

  function qtyControl(id) {
    return `<div class="qty"><button data-act="dec" aria-label="Remove one">−</button><span>${qtyOf(id)}</span><button data-act="inc" aria-label="Add one">+</button></div>`;
  }

  function syncCards() {
    grid.querySelectorAll('.card').forEach(card => {
      const id = +card.dataset.id;
      $('.ctl', card).innerHTML = qtyOf(id)
        ? qtyControl(id)
        : '<button class="add" data-act="add">Add</button>';
    });
  }

  function renderCart() {
    const ls = cartLines();
    const idxOf = id => menu.findIndex(m => m.id === id);
    linesEl.innerHTML = ls.map(l => `
      <li class="line" data-id="${l.id}">
        <div class="thumb" style="--c:${theme(idxOf(l.id)).bg}">${artHTML(l)}</div>
        <div><b>${esc(l.name)}</b><small>${money(l.price)} each · ${money(l.price * l.qty)}</small></div>
        ${qtyControl(l.id)}
      </li>`).join('');
    emptyEl.hidden = ls.length > 0;
    form.hidden = ls.length === 0;
    totalEl.textContent = money(cartTotal());
    payBtn.disabled = ls.length === 0;
    payBtn.textContent = ls.length ? `Pay ${money(cartTotal())}` : 'Pay now';
  }

  function updateCount(bump) {
    const n = Object.values(cart).reduce((a, b) => a + b, 0);
    cartCount.textContent = n;
    cartCount.hidden = n === 0;
    if (bump) { cartCount.classList.add('bump'); setTimeout(() => cartCount.classList.remove('bump'), 200); }
  }

  function syncAll(bump) { updateCount(bump); syncCards(); renderCart(); }

  const onQtyClick = e => {
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const id = +b.closest('[data-id]').dataset.id;
    const act = b.dataset.act;
    if (act === 'add' || act === 'inc') setQty(id, qtyOf(id) + 1);
    else if (act === 'dec') setQty(id, qtyOf(id) - 1);
  };
  grid.addEventListener('click', onQtyClick);
  linesEl.addEventListener('click', onQtyClick);

  /* ---------- drawer ---------- */
  function openCart() {
    drawerOpen = true;
    drawer.classList.add('open');
    drawer.setAttribute('aria-hidden', 'false');
    scrim.hidden = false;
    requestAnimationFrame(() => scrim.classList.add('show'));
    document.body.classList.add('lock');
    stopAuto();
    setTimeout(() => $('#closeCart').focus(), 60);
  }
  function closeCart() {
    drawerOpen = false;
    drawer.classList.remove('open');
    drawer.setAttribute('aria-hidden', 'true');
    scrim.classList.remove('show');
    setTimeout(() => { if (!drawerOpen) scrim.hidden = true; }, 300);
    document.body.classList.remove('lock');
    startAuto();
  }
  cartBtn.addEventListener('click', openCart);
  $('#closeCart').addEventListener('click', closeCart);
  scrim.addEventListener('click', closeCart);
  document.addEventListener('keydown', e => {
    if (e.key === 'Escape' && drawerOpen) closeCart();
    if (!drawerOpen && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) {
      if (e.key === 'ArrowRight') showHero(idx + 1);
      if (e.key === 'ArrowLeft') showHero(idx - 1);
    }
  });

  /* ---------- hero carousel ---------- */
  function replay(el) { el.classList.remove('in'); void el.offsetWidth; el.classList.add('in'); }

  // Shrink the big background word if it would be wider than the screen
  // (depends on the font, so we measure instead of guessing).
  function fitWord() {
    wordEl.style.fontSize = '';
    const max = hero.clientWidth * 0.94;
    const w = wordEl.offsetWidth;
    if (w > max) wordEl.style.fontSize = (parseFloat(getComputedStyle(wordEl).fontSize) * max / w).toFixed(1) + 'px';
  }
  addEventListener('resize', fitWord);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(fitWord);

  function showHero(i) {
    if (!menu.length) return;
    idx = (i + menu.length) % menu.length;
    const it = menu[idx], t = theme(idx);
    hero.style.setProperty('--bg', t.bg);
    const meta = $('meta[name="theme-color"]'); if (meta) meta.content = t.bg;
    wordEl.textContent = it.name;
    wordEl.style.setProperty('--len', Math.max(4, it.name.length));
    fitWord();
    artEl.innerHTML = `<div class="float"><div class="swap">${artHTML(it)}</div></div>`;
    descEl.textContent = it.description || '';
    priceEl.textContent = money(it.price);
    $('#heroTitle').textContent = it.name;
    dotsEl.querySelectorAll('button').forEach((d, n) => d.setAttribute('aria-selected', n === idx ? 'true' : 'false'));
    replay(wordEl); replay(artEl); replay(infoEl);
    startAuto();
  }
  function startAuto() {
    stopAuto();
    if (menu.length > 1 && !drawerOpen && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      autoTimer = setTimeout(() => showHero(idx + 1), 6500);
    }
  }
  function stopAuto() { clearTimeout(autoTimer); autoTimer = null; }

  $('#nextBtn').addEventListener('click', () => showHero(idx + 1));
  $('#prevBtn').addEventListener('click', () => showHero(idx - 1));
  $('#orderNow').addEventListener('click', () => {
    if (!menu.length) return;
    setQty(menu[idx].id, qtyOf(menu[idx].id) + 1);
    openCart();
  });
  let touchX = null;
  hero.addEventListener('touchstart', e => { touchX = e.touches[0].clientX; }, { passive: true });
  hero.addEventListener('touchend', e => {
    if (touchX == null) return;
    const dx = e.changedTouches[0].clientX - touchX; touchX = null;
    if (Math.abs(dx) > 45) showHero(idx + (dx < 0 ? 1 : -1));
  }, { passive: true });
  document.addEventListener('visibilitychange', () => document.hidden ? stopAuto() : startAuto());

  addEventListener('scroll', () => nav.classList.toggle('solid', scrollY > 30), { passive: true });

  /* ---------- menu rendering ---------- */
  function renderMenu() {
    grid.innerHTML = menu.map((m, i) => `
      <article class="card" style="--c:${theme(i).bg}" data-id="${m.id}">
        <div class="card-art">${artHTML(m)}</div>
        <h3>${esc(m.name)}</h3>
        <p>${esc(m.description || '')}</p>
        <div class="card-foot"><span class="price">${money(m.price)}</span><div class="ctl"></div></div>
      </article>`).join('');
    dotsEl.innerHTML = menu.map((m, i) =>
      `<button role="tab" aria-label="${esc(m.name)}" aria-selected="false" data-i="${i}"></button>`).join('');
    dotsEl.querySelectorAll('button').forEach(b => b.addEventListener('click', () => showHero(+b.dataset.i)));
  }

  /* ---------- checkout ---------- */
  const profile = store.get('profile', {});
  if (profile.name) form.elements.name.value = profile.name;
  if (profile.phone) form.elements.phone.value = profile.phone;
  if (profile.address) form.elements.address.value = profile.address;

  const fail = (msg, field) => {
    formError.textContent = msg;
    form.querySelectorAll('.invalid').forEach(x => x.classList.remove('invalid'));
    if (field) { field.classList.add('invalid'); field.focus(); }
  };

  form.addEventListener('submit', async e => {
    e.preventDefault();
    fail('');
    const name = form.elements.name.value.trim();
    const phone = form.elements.phone.value.trim();
    const address = form.elements.address.value.trim();
    const digits = phone.replace(/\D/g, '');
    if (!cartLines().length) return fail('Your cart is empty.');
    if (!name) return fail('Please enter your name.', form.elements.name);
    if (digits.length < 10 || digits.length > 15) return fail('Please enter a valid phone number.', form.elements.phone);
    if (address.length < 8) return fail('Please enter your full delivery address.', form.elements.address);

    store.set('profile', { name, phone, address });
    const label = payBtn.textContent;
    payBtn.disabled = true; payBtn.textContent = 'Starting payment…';
    try {
      const res = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          customer_name: name, phone, address,
          items: cartLines().map(l => ({ id: l.id, qty: l.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error || 'Something went wrong. Please try again.');
      const url = safeLink(data.payment_url);
      if (!url) throw new Error('Payment link missing. Please try again.');
      store.set('orderId', data.id);
      cart = {}; store.set('cart', cart);
      location.href = url;
    } catch (err) {
      fail(err.message || 'Network problem. Please try again.');
      payBtn.disabled = false; payBtn.textContent = label;
    }
  });

  /* ---------- order status ---------- */
  function clearOrder() {
    store.del('orderId');
    clearTimeout(pollTimer);
    orderSection.hidden = true; navTrack.hidden = true;
  }

  function renderOrder(o) {
    const S = {
      PENDING_PAYMENT: { p: 1, h: 'Waiting for your payment', s: 'Finish paying to confirm your order.' },
      PAID: { p: 2, h: 'Payment received 🎉', s: "We're booking a Rapido rider for you." },
      DISPATCH_FAILED: { p: 2, h: 'Payment received 🎉', s: "We're arranging your rider. The cafe will call you if there's a delay." },
      DISPATCHED: { p: 3, h: 'Your rider is on the way 🛵', s: 'Tap Track Order to see your rider live in the Rapido app.' },
      DELIVERED: { p: 4, h: 'Delivered. Enjoy! 🎉', s: 'Thanks for ordering with us.' },
      PAYMENT_FAILED: { p: 1, h: "Payment didn't go through", s: "Your order wasn't confirmed. You can try again." },
    }[o.status] || { p: 1, h: 'Order received', s: '' };

    $('#orderId').textContent = '#' + o.id;
    $('#orderHeadline').textContent = S.h;
    const items = (o.items || []).map(i => `${i.qty} × ${esc(i.name)}`).join(', ');
    $('#orderSub').innerHTML = `${esc(S.s)}<br><small>${items} · ${money(o.total)}</small>`;
    document.querySelectorAll('#stepper li').forEach((li, n) => {
      li.className = '';
      if (o.status === 'PAYMENT_FAILED' && n === 1) li.classList.add('bad');
      else if (n < S.p) li.classList.add('done');
      else if (n === S.p && S.p < 4) li.classList.add('now');
    });

    const acts = $('#orderActions');
    acts.innerHTML = '';
    const link = (text, href, cls, blank) => {
      const a = document.createElement('a');
      a.className = 'btn ' + cls; a.textContent = text; a.href = href; a.style.textDecoration = 'none';
      if (blank) { a.target = '_blank'; a.rel = 'noopener'; }
      acts.appendChild(a);
    };
    const btn = (text, cls, fn) => {
      const b = document.createElement('button');
      b.className = 'btn ' + cls; b.textContent = text; b.addEventListener('click', fn); acts.appendChild(b);
    };
    const again = () => { clearOrder(); $('#menu').scrollIntoView(); };

    if (o.status === 'PENDING_PAYMENT') {
      const pay = safeLink(o.payment_url);
      if (pay) link('Pay now', pay, 'btn-dark');
      btn('Cancel order', 'btn-light', clearOrder);
    } else if (o.status === 'DISPATCHED') {
      const t = safeLink(o.tracking_url);
      if (t) link('Track Order', t, 'btn-dark', true);
    } else if (o.status === 'DELIVERED') {
      btn('Order again', 'btn-dark', again);
    } else if (o.status === 'PAYMENT_FAILED') {
      btn('Try again', 'btn-dark', again);
    }

    orderSection.hidden = false; navTrack.hidden = false;
  }

  async function loadOrder(scroll) {
    clearTimeout(pollTimer);
    const id = store.get('orderId', null);
    if (!id) return;
    try {
      const res = await fetch('/api/orders/' + encodeURIComponent(id));
      if (res.status === 404) return clearOrder();
      const o = await res.json();
      renderOrder(o);
      if (scroll) setTimeout(() => orderSection.scrollIntoView({ behavior: 'smooth', block: 'start' }), 150);
      // Poll only while we are waiting on payment / rider booking, then stop.
      // After that, live tracking happens inside Rapido's own page.
      const waiting = ['PENDING_PAYMENT', 'PAID', 'DISPATCH_FAILED'].includes(o.status);
      if (waiting && Date.now() - pollStarted < 10 * 60 * 1000) pollTimer = setTimeout(() => loadOrder(false), 4000);
    } catch {
      pollTimer = setTimeout(() => loadOrder(false), 8000);
    }
  }

  /* ---------- start ---------- */
  async function init() {
    // Coming back from the bank: /?order=<id>
    const qs = new URLSearchParams(location.search);
    const fromUrl = qs.get('order');
    if (fromUrl && /^[a-f0-9]{6,32}$/i.test(fromUrl)) {
      store.set('orderId', fromUrl);
      history.replaceState(null, '', location.pathname);
    }

    try {
      const [info, items] = await Promise.all([
        fetch('/api/health').then(r => r.json()),
        fetch('/api/menu').then(r => r.json()),
      ]);
      const name = info.cafe || 'Café';
      document.title = `${name} | Order online`;
      $('#brandName').textContent = name;
      $('#brandMark').textContent = Array.from(name)[0].toUpperCase();
      $('#footName').textContent = name;
      $('#footAddress').textContent = info.address || '';
      $('#footPhone').textContent = info.phone ? 'Call: ' + info.phone : '';
      $('#demoChip').hidden = !info.mock;
      menu = items.map(m => ({ ...m, price: Number(m.price) }));
    } catch {
      grid.innerHTML = '<p class="muted">We couldn’t load the menu. Please refresh the page.</p>';
      descEl.textContent = 'Menu unavailable right now. Please refresh.';
      return;
    }

    // forget cart lines for items that no longer exist
    Object.keys(cart).forEach(id => { if (!menu.some(m => m.id === +id)) delete cart[id]; });
    store.set('cart', cart);

    renderMenu();
    syncAll(false);
    showHero(0);
    pollStarted = Date.now();
    loadOrder(!!fromUrl);
  }

  init();
})();
