{
  const M = window.MENU,
    $ = (s) => document.querySelector(s),
    app = $("#app"),
    main = $("#main");
  const T = {
    en: {
      offers: "Offers",
      choose: "Choose one:",
      or: " or ",
      sep: ", ",
      side: "Comes with one side. Choose yours:",
      swap: "Comes with:",
      opt: "Choose your option:",
      more: "Extras for this dish are under Sauces & add‑ons.",
      lang: "العربية",
      sauces: "Sauces",
      addons: "Add‑ons",
      per: "Calories for each 25 grams",
      for: "For sandwiches and burgers",
      go: "View the menu",
      al: "Contains",
      ask: "Allergens: please ask our team",
    },
    ar: {
      offers: "العروض",
      choose: "اختر واحدًا:",
      or: " أو ",
      sep: "، ",
      side: "يأتي مع طبق جانبي واحد، اختر طبقك:",
      swap: "يأتي مع:",
      opt: "اختر الإضافة:",
      more: "للإضافات، راجع قسم الصوص والإضافات.",
      lang: "English",
      sauces: "الصوص",
      addons: "الإضافات",
      per: "السعرات لكل 25 غرام",
      for: "للسندويتشات والبرجر",
      go: "شاهد القائمة",
      al: "يحتوي على",
      ask: "مسببات الحساسية: اسأل فريقنا",
    },
  };
  const IDLE = 90000; // back to the offers after 90 seconds without a touch
  const SLIDE = 8000; // each offer stays for 8 seconds
  let L = new URLSearchParams(location.search).get("lang") === "ar" ? "ar" : "en",
    B = null,
    S = null,
    Ks = {},
    Sd = {},
    HZ = {},
    FX = {},
    idle,
    auto;
  const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
  const O = () => (L === "en" ? "ar" : "en");
  const price = (n) => `<span class="price" aria-label="${n} SAR"><svg aria-hidden="true"><use href="#sar"/></svg>${n}</span>`;
  const cal = (n) => (n == null ? "" : n.toLocaleString("en") + " kcal");
  const shp = (n) => ` style="--r:${M.shape[n] || 1.18}${M.size?.[n] ? `;--z:${M.size[n]}` : ""}"`;
  const img = (n, a = "") => `<img src="${esc(M.imageUrls?.[n] || "img/"+n+".webp")}" alt="${esc(a)}">`;
  const secs = () => M.sections.filter((s) => !s.branches || s.branches.includes(B));
  const today = () => {
    const d = new Date();
    return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((n) => String(n).padStart(2, "0")).join("-");
  };
  const offers = () =>
    M.offers.filter((o) => (!o.branches || o.branches.includes(B)) && (!o.from || o.from <= today()) && (!o.to || o.to >= today()));
  const keep = (k, v) => {
    try {
      if (v === undefined) return localStorage.getItem(k);
      localStorage.setItem(k, v);
    } catch {
      return null;
    }
  };
  const show = (id) => {
    for (const s of ["cover", "offers", "menu"]) $("#" + s).hidden = s !== id;
  };

  /* branch */
  function cover() {
    show("cover");
    app.dir = "ltr";
    $("#branches").innerHTML = Object.entries(M.branches)
      .map(
        ([k, b]) =>
          `<button type="button" data-b="${k}"><b><span class="en" style="font-size:inherit">${b.en}</span><span lang="ar" style="font-size:inherit">${b.ar}</span></b>${b.hours.map((h) => `<span>${h[0]}: ${h[2]}</span>`).join("")}</button>`,
      )
      .join("");
    placeBull();
  }
  function placeBull() {
    // approved crop: head and lettering in view, body running off the right edge
    const w = innerWidth,
      h = innerHeight,
      p = h > w,
      W = p ? Math.min(w * 1.12, h * 0.8) : w * 0.86,
      H = (W * 543.88) / 1004.89,
      s = $(".bull").style;
    s.width = W + "px";
    s.height = H + "px";
    s.left = (p ? w * 0.08 : w * 0.5) + "px";
    s.top = (p ? h * 0.045 : (h - H) / 2) + "px";
  }
  function branch(b) {
    B = b;
    S = null;
    Ks = {};
    Sd = {};
    keep("rg-branch", b);
    if (location.hash !== "#" + b) history.replaceState(null, "", "#" + b);
    offersUp();
  }

  /* offers */
  const rays = () =>
    `<svg class="rays" viewBox="-1000 -1000 2000 2000">${Array.from({ length: 24 }, (_, i) => `<rect x="-26" y="-960" width="52" height="620" rx="26" transform="rotate(${i * 15})"/>`).join("")}</svg>`;
  const ART = {
    tagline: () => '<svg class="tg"><use href="#tag"/></svg>',
    sun: (o) => `${rays()}<div class="disc"></div><div class="w" data-w="1108" data-t="772">${esc(o.word)}</div>`,
    words: (o) =>
      `<div class="w w1" data-w="1108" data-t="772">${esc(o.words[0])}</div><div class="w w2" data-w="1108" data-t="772">${esc(o.words[1])}</div>`,
  };
  function offersUp() {
    if (!offers().length) { menu(L); return; }
    app.dir = "ltr";
    document.documentElement.lang = "en";
    show("offers");
    const o = offers();
    $("#slides").innerHTML = o
      .map(
        (
          s,
        ) => `<article class="slide ${s.bg}"><div class="art"><div class="scene a-${s.art}"><svg class="lg" role="img" aria-label="Rustic Grill"><use href="#${s.bg === "red" || s.bg === "oud" ? "logow" : "logo"}"/></svg>${ART[s.art](s)}${s.imgs.map((n, i) => `<img class="f${i}" src="img/offer-${n}.webp" alt="">`).join("")}<div class="pr">${price(s.price)}</div></div></div>
   <div class="go"><button type="button" data-start="en"><b>${esc(s.en)}</b><span>${esc(s.sen)}</span><em>${T.en.go}</em></button><button type="button" data-start="ar" lang="ar" dir="rtl"><b>${esc(s.ar)}</b><span>${esc(s.sar)}</span><em>${T.ar.go}</em></button></div></article>`,
      )
      .join("");
    $("#dots").innerHTML =
      o.length > 1 ? o.map((_, i) => `<button type="button" data-dot="${i}" aria-label="Offer ${i + 1}"><i></i></button>`).join("") : "";
    fitScenes();
    $("#slides").scrollLeft = 0;
    requestAnimationFrame(() => requestAnimationFrame(mark));
    play();
  }
  function play() {
    clearInterval(auto);
    auto = setInterval(() => {
      const n = $("#slides").children.length;
      if (n > 1 && !$("#offers").hidden) go((slideNo() + 1) % n);
    }, SLIDE);
  }
  const slideNo = () => {
    const s = $("#slides");
    return Math.round(s.scrollLeft / (s.clientWidth || 1));
  };
  const go = (i) => {
    const s = $("#slides");
    s.scrollTo({ left: i * s.clientWidth, behavior: "smooth" });
  };
  function mark() {
    const n = slideNo();
    for (const q of ["#slides", "#dots"]) [...$(q).children].forEach((e, i) => e.classList.toggle("on", i === n));
  }
  function fitScenes() {
    const tall = innerHeight > innerWidth;
    $("#offers").classList.toggle("tall", tall);
    for (const a of document.querySelectorAll(".art")) {
      const c = a.firstElementChild,
        w = tall ? 820 : 1180,
        h = tall ? 900 : 640;
      for (const e of c.querySelectorAll(".w")) {
        e.style.fontSize = "100px";
        e.style.fontSize = (100 * (tall ? e.dataset.t : e.dataset.w)) / e.offsetWidth + "px";
      }
      c.style.transform = `scale(${Math.min(a.clientWidth / w, a.clientHeight / h)})`;
    }
  }

  /* menu */
  function menu(lang) {
    L = lang;
    app.dir = L === "ar" ? "rtl" : "ltr";
    document.documentElement.lang = L;
    show("menu");
    clearInterval(auto);
    const l = $("#lang");
    l.textContent = T[L].lang;
    l.lang = O();
    $("#tabs").innerHTML =
      `<button type="button" data-home>${T[L].offers}</button>` +
      secs()
        .map((s) => `<button type="button" data-tab="${s.id}">${esc(s[L])}</button>`)
        .join("");
    build();
    if (!secs().length) { main.textContent = L === "ar" ? "القائمة غير متاحة حالياً" : "The menu is currently unavailable."; return; }
    open(S && secs().includes(S) ? S : secs()[0]);
  }
  const el = (s) => document.getElementById("s-" + s.id);
  function build() {
    // every category is one full page of the same scroll
    const A = secs(),
      down = '<svg class="ic" viewBox="0 0 64 64" aria-hidden="true"><path d="M12 22L32 44L52 22"/></svg>';
    main.innerHTML = A.map(
      (s, n) =>
        `<section class="sec${s.list ? " plain" : ""}" id="s-${s.id}">${s.list ? (s.list === "drinks" ? drinks(s) : extras()) : `<div class="stage"></div><div class="strip">${s.items.map((it, i) => `<button type="button" data-i="${i}">${img("th-" + it.img)}<span>${esc(it[L])}</span>${price(it.price)}</button>`).join("")}</div>`}${A[n + 1] ? `<button class="next" type="button" data-tab="${A[n + 1].id}">${esc(A[n + 1][L])}${down}</button>` : ""}</section>`,
    ).join("");
    for (const s of A) if (!s.list) dish(s, Ks[s.id] || 0, 0);
    level();
  }
  const lines = () => {
    if (!$("#menu").hidden) level();
  };
  function level() {
    // Maan's layout: every dish of a category has its name on one line and its price, lines, options and allergens at the same height
    main.style.removeProperty("--sh");
    const q = [...main.querySelectorAll(".strip button:not(.on)")];
    for (const b of q) b.classList.add("on");
    const h = Math.max(0, ...[...main.querySelectorAll(".strip")].map((e) => e.offsetHeight));
    for (const b of q) b.classList.remove("on");
    if (h) main.style.setProperty("--sh", h + "px");
    const wide = innerHeight <= innerWidth,
      phone = !wide && innerWidth <= 640,
      A = secs().filter((x) => !x.list),
      keepS = Sd,
      px = (e, n, v) => e.style.setProperty(n, Math.round(v) + "px");
    if (!A.length) return;
    const vars = (it) =>
      it.opts ? it.opts.map((o) => o.img) : it.side === "salad" ? ["salad"] : it.side ? ["mashed", "sweet-potato"] : [0];
    const each = (x, f) => {
      const y = el(x).querySelector(".stage");
      x.items.forEach((it, i) => {
        for (const v of vars(it)) {
          Sd = v ? { [it.img]: v } : {};
          dish(x, i, null);
          f(it, y.querySelector(".tx"));
        }
      });
    };
    const pad = (e) => {
        const c = getComputedStyle(e);
        return parseFloat(c.paddingTop) + parseFloat(c.paddingBottom);
      },
      wid = (e) => {
        const r = document.createRange();
        r.selectNodeContents(e);
        return r.getBoundingClientRect().width;
      };
    HZ = {};
    FX = {};
    let T = 0,
      top = 47;
    if (wide) px(main, "--tt", top);
    for (const x of A) {
      const b = el(x),
        y = b.querySelector(".stage"),
        Z = L === "ar" ? [1, 0.96, 0.92] : [1, 0.96, 0.92, 0.88],
        N = Z.map(() => 0),
        room = y.clientWidth * (wide ? 0.68 : 1);
      let fs = 0,
        lh = 0,
        ol = 0;
      for (const n of ["--ph", "--pp", "--sp", "--k"]) b.style.removeProperty(n);
      each(x, (it, t) => {
        const e = t.querySelector("h1"),
          w = wid(e),
          p = t.querySelector("p"),
          o = t.querySelector(".o>div");
        if (w > room) HZ[it.img] = [(parseFloat(getComputedStyle(e).fontSize) * room) / w - 0.3, e.offsetHeight];
        if (o) ol = Math.max(ol, o.offsetHeight);
        if (p) {
          const c = getComputedStyle(p);
          fs = parseFloat(c.fontSize);
          lh = parseFloat(c.lineHeight) / fs;
          Z.forEach((z, i) => {
            if (i && !wide) return;
            p.style.fontSize = fs * z + "px";
            N[i] = Math.max(N[i], Math.round(p.offsetHeight / (fs * z * lh)));
          });
        }
      });
      let i = wide ? N.findIndex((n) => n <= 2) : 0;
      if (i < 0) i = 0; // two lines of text where they fit
      const lines = wide && N[i] ? Math.max(2, N[i]) : N[i];
      FX[x.id] = { pf: fs * Z[i], pl: lines * fs * Z[i] * lh, ol };
      const tall = () => {
        let a = 0,
          c = 0;
        each(x, (it, t) => {
          b.style.setProperty("--sp", 1);
          a = Math.max(a, t.offsetHeight);
          b.style.setProperty("--sp", 0.3);
          c = Math.max(c, t.offsetHeight);
        });
        return [a, c];
      };
      const H = wide ? y.clientHeight - 15 : phone ? 1e5 : y.clientHeight * 0.5 - 43;
      let [a, c] = tall(),
        k = 1;
      if (wide && c > H) {
        for (k = 0.97; k > 0.74 && c * k > H; k -= 0.03);
        b.style.setProperty("--k", k.toFixed(2));
        a *= k;
        c *= k;
      }
      const sp = a <= H ? 1 : Math.max(0.3, Math.min(1, 0.3 + (0.7 * (H - c)) / (a - c)));
      b.style.setProperty("--sp", sp.toFixed(2));
      const t = a <= H ? a : Math.max(c, H);
      T = Math.max(T, t);
      if (phone) {
        const W = y.clientWidth,
          r = main.clientHeight - pad(b) - b.querySelector(".strip").offsetHeight - 12 - t - 24,
          big = W * 0.72,
          p = Math.max(W * 0.53, r > big ? big + (r - big) / 2 : r);
        px(b, "--ph", p);
        px(b, "--pp", p);
      }
    }
    Sd = keepS;
    for (const x of A) dish(x, Ks[x.id] || 0, 0);
    const g = el(A[0]).querySelector(".stage"),
      W = g.clientWidth,
      H = g.clientHeight;
    if (wide) {
      px(main, "--pp", H);
      px(main, "--pw", g.querySelector(".pic").clientWidth);
    } else {
      px(main, "--pw", W);
      if (!phone) {
        const p = Math.max(110, Math.min(innerHeight * 0.4, H - T - 43));
        px(main, "--ph", p);
        px(main, "--pp", p);
      }
    }
  }
  addEventListener("resize", lines);
  if (window.ResizeObserver) {
    let last = "";
    new ResizeObserver(() => {
      const n = main.clientWidth + "x" + main.clientHeight;
      if (n !== last) {
        last = n;
        requestAnimationFrame(lines);
      }
    }).observe(main);
  }
  document.fonts?.addEventListener("loadingdone", lines);
  function open(s, smooth) {
    const far = Math.abs(el(s).offsetTop - main.scrollTop) > main.clientHeight * 1.5;
    main.scrollTo({ top: el(s).offsetTop, behavior: smooth && !far ? "smooth" : "instant" });
    if (!smooth || far) spy();
  }
  function spy() {
    // the sidebar follows the scroll
    const y = main.scrollTop + main.clientHeight / 2,
      A = secs();
    S = A.filter((s) => el(s).offsetTop <= y).at(-1) || A[0];
    for (const b of $("#tabs").children) {
      const on = b.dataset.tab === S.id;
      if (on && !b.classList.contains("on")) centre($("#tabs"), b);
      b.classList.toggle("on", on);
    }
  }
  const centre = (box, e) => {
    if (box.scrollWidth > box.clientWidth + 4) {
      const r = e.getBoundingClientRect(),
        q = box.getBoundingClientRect();
      box.scrollBy({ left: r.left + r.width / 2 - q.left - q.width / 2, behavior: "smooth" });
    }
  };
  const names = (a, t) => {
    a = a.map((x, i) => (i && /^[A-Z][a-z]/.test(x) ? x[0].toLowerCase() + x.slice(1) : x));
    return a.length < 2 ? a.join("") : a.slice(0, -1).join(t.sep) + t.or + a.at(-1);
  };
  const pho = (it, v) => (it.opts ? it.img + (it.opts.find((o) => o.img === v)?.pic || "") : it.img + "-" + v); // the plate photo for a side or an option
  const sidesOf = (it) => (it.opts ? it.opts : it.side === "salad" ? [M.salad] : M.sections.find((x) => x.id === "sides").items); // the 3 lamb chops come with the green salad only
  const words = (it, sd, n) => {
    if (it.opts) return it.opts.find((o) => o.img === sd).d[n];
    const d = (it.plain ? it.plain[n] : it["d" + L]).replace(/\.$/, "");
    if (!sd) return it["d" + L];
    const w = M.served[sd][n];
    if (n) return d + (/تُقدم مع/.test(d) ? " و" : /ستيك/.test(d) ? "، يُقدم مع " : "، تُقدم مع ") + w;
    return d + (/served with/.test(d) ? " and " : ", served with ") + w + ".";
  };
  const picker = (it, sd) => {
    const a = sidesOf(it);
    if (a.length < 2) return "";
    return `<div class="sides" style="--n:${a.length}"><b>${it.opts ? T[L].opt : it.plain ? T[L].swap : T[L].side}</b><div>${a.map((x) => `<button type="button" data-side="${x.img}" aria-pressed="${x.img === sd}">${img("side-" + x.img)}<span>${esc(M.sideNames[x.img]?.[L === "en" ? 0 : 1] || x[L])}</span></button>`).join("")}</div></div>`;
  };
  const alg = (it, sd) => {
    if (!it.al) return `<div class="al ask">${T[L].ask}</div>`;
    const s = sd ? M.sections.find((x) => x.id === "sides")?.items?.find((x) => x.img === sd) : null,
      a = [...new Set([...it.al, ...(s?.al || [])])];
    return `<div class="al"${a.length ? "" : " hidden"}><b>${T[L].al}</b>${a
      .map((k) => {
        const m = M.allergens[k];
        return `<span><svg class="ic" viewBox="0 0 64 64" aria-hidden="true"><use href="#i${m[0]}"/></svg>${m[L === "en" ? 1 : 2]}</span>`;
      })
      .join("")}</div>`;
  };
  async function side(b) {
    // each side has its own full photo of the plate, all in the same frame
    const s = secs().find((s) => "s-" + s.id === b.closest(".sec").id),
      it = s.items[Ks[s.id] || 0],
      g = el(s).querySelector(".stage"),
      v = b.dataset.side;
    if ((Sd[it.img] || it.side) === v) return;
    Sd[it.img] = v;
    for (const x of g.querySelectorAll(".sides button")) x.setAttribute("aria-pressed", x === b);
    g.querySelector(".al").outerHTML = alg(it, v);
    g.querySelector(".tx p").textContent = words(it, v, L === "en" ? 0 : 1);
    if (it.plain) {
      const k = g.querySelector(".k");
      if (k) k.hidden = v !== it.side;
    }
    const p = new Image();
    p.className = "sd new";
    if (M.size?.[it.img]) p.style.setProperty("--z", M.size[it.img]);
    p.style.setProperty("--r", M.shape[it.img] || 1.18);
    p.alt = "";
    p.src = M.imageUrls?.[pho(it,v)] || `img/${pho(it, v)}.webp`;
    try {
      await p.decode();
    } catch {}
    if (!g.contains(b) || Sd[it.img] !== v) return; // another dish or side was tapped meanwhile
    for (const x of g.querySelectorAll(".sd")) setTimeout(() => x.remove(), 340);
    g.querySelector(".pic").append(p); // the new photo fades in over the old one; plate and meat are in the same place in both
  }
  function dish(s, k, dir = 1) {
    const it = s.items[k],
      t = T[L],
      n = L === "en" ? 0 : 1,
      box = el(s),
      g = box.querySelector(".stage"),
      row = box.querySelector(".strip");
    if (dir !== null) Ks[s.id] = k;
    const f = FX[s.id];
    const o = it.choose
        ? `<b>${t.choose}</b> ${esc(
            names(
              it.choose.map((c) => c[n]),
              t,
            ),
          )}`
        : it.note
          ? esc(it.note[n])
          : s.addons
            ? t.more
            : "",
      sd = it.side && (Sd[it.img] || it.side);
    g.classList.remove("in");
    void g.offsetWidth;
    g.style.setProperty("--dx", (dir > 0 === (L === "en") ? 60 : -60) + "px");
    g.innerHTML = `<div class="tx${it.opts ? " op" : sd ? " ws" : ""}"><h1${HZ[it.img] ? ` style="font-size:${HZ[it.img][0].toFixed(1)}px;line-height:${HZ[it.img][1]}px"` : ""}>${esc(it[L])}</h1>${it["d" + L] ? `<p${f ? ` style="font-size:${f.pf}px;min-height:${Math.floor(f.pl)}px"` : ""}>${esc(words(it, sd, n))}</p>` : ""}<div class="m">${price(it.price)}${it.kcal == null ? "" : `<span class="k" dir="ltr"${it.plain && sd !== it.side ? " hidden" : ""}>${cal(it.kcal)}</span>`}</div>${o ? `<div class="o"${f ? ` style="--ol:${f.ol}px"` : ""}><div>${o}</div></div>` : ""}${sd ? picker(it, sd) : ""}${alg(it, sd)}</div><div class="pic">${dir === null ? "" : sd ? `<img class="sd"${shp(it.img)} src="${esc(M.imageUrls?.[pho(it, sd)] || "img/"+pho(it,sd)+".webp")}" alt="${esc(it[L])}">` : `<img${shp(it.img)} src="${esc(M.imageUrls?.[it.img] || "img/"+it.img+".webp")}" alt="${esc(it[L])}">`}</div>`;
    if (dir === null) return;
    if (sd) for (const x of sidesOf(it)) new Image().src = `img/${pho(it, x.img)}.webp`;
    if (dir) g.classList.add("in");
    [...row.children].forEach((b, i) => {
      b.classList.toggle("on", i === k);
      if (i === k) centre(row, b);
    });
  }
  const row = (r) => `<div class="row" role="button" tabindex="0" data-store-id="${esc(r[4]||'')}" style="cursor:pointer"><div>${esc(r[L === "en" ? 0 : 1])}</div><em>${cal(r[3])}</em>${price(r[2])}</div>`;
  const drinks = (s) => `<div class="cols dr"><div><h1>${esc(s[L])}</h1>${s.rows.map(row).join("")}</div>${img("drinks")}</div>`;
  const extras = () => {
    const t = T[L];
    return `<div class="cols"><div><h2>${t.sauces}</h2><p>${t.per}</p>${M.sauces.map(row).join("")}</div><div><h2>${t.addons}</h2><p>${t.for}</p>${M.addons.map(row).join("")}</div></div>`;
  };

  /* touch: the page never zooms or slides sideways */
  for (const t of ["gesturestart", "gesturechange"]) document.addEventListener(t, (e) => e.preventDefault(), { passive: false });
  addEventListener("orientationchange", () =>
    setTimeout(() => {
      scrollTo(0, 0);
      lines();
    }, 350),
  );
  const step = (d) => {
    if (!S || S.list || $("#menu").hidden) return;
    const n = S.items.length;
    dish(S, ((Ks[S.id] || 0) + d + n) % n, d);
  };
  addEventListener("click", (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    const d = b.dataset;
    if (d.b) branch(d.b);
    else if (d.start) menu(d.start);
    else if ("home" in d) offersUp();
    else if (d.tab)
      open(
        secs().find((s) => s.id === d.tab),
        true,
      );
    else if (d.dot) {
      go(+d.dot);
      play();
    } else if (d.side) side(b);
    else if (d.i) {
      const s = secs().find((s) => "s-" + s.id === b.closest(".sec").id);
      dish(s, +d.i, +d.i >= (Ks[s.id] || 0) ? 1 : -1);
      if (innerWidth <= 640 && innerHeight > innerWidth && main.scrollTop > el(s).offsetTop + 70)
        main.scrollTo({ top: el(s).offsetTop, behavior: "smooth" });
    } else if (b.id === "lang") menu(O());
  });
  let sx = 0,
    sy = 0,
    hold;
  main.addEventListener(
    "touchstart",
    (e) => {
      sx = e.touches[0].clientX;
      sy = e.touches[0].clientY;
    },
    { passive: true },
  );
  main.addEventListener(
    "touchend",
    (e) => {
      if (!e.target.closest(".stage")) return;
      const x = e.changedTouches[0].clientX - sx,
        y = e.changedTouches[0].clientY - sy;
      if (Math.abs(x) > 50 && Math.abs(x) > Math.abs(y) * 1.4) step(x < 0 === (L === "en") ? 1 : -1);
    },
    { passive: true },
  );
  $(".home").addEventListener("pointerdown", () => {
    hold = setTimeout(cover, 3000);
  });
  for (const n of ["pointerup", "pointerleave", "pointercancel"]) $(".home").addEventListener(n, () => clearTimeout(hold)); // staff: hold the logo 3 seconds to change branch
  addEventListener("keydown", (e) => {
    if (e.key === "ArrowRight") step(L === "en" ? 1 : -1);
    if (e.key === "ArrowLeft") step(L === "en" ? -1 : 1);
  });
  main.addEventListener(
    "scroll",
    () =>
      requestAnimationFrame(() => {
        if (!$("#menu").hidden) spy();
      }),
    { passive: true },
  );
  $("#slides").addEventListener("scroll", () => requestAnimationFrame(mark), { passive: true });
  const rest = () => {
    if (window.parent !== window) return;
    clearTimeout(idle);
    idle = setTimeout(() => {
      if (B && !$("#menu").hidden) {
        S = null;
        Ks = {};
        Sd = {};
        offersUp();
      }
    }, IDLE);
  };
  for (const n of ["pointerdown", "touchmove", "wheel", "keydown"]) addEventListener(n, rest, { passive: true });
  addEventListener("resize", () => {
    if (!$("#offers").hidden) {
      const s = $("#slides"),
        n = [...s.children].findIndex((e) => e.classList.contains("on"));
      fitScenes();
      s.scrollLeft = Math.max(n, 0) * s.clientWidth;
    }
    if (!$("#menu").hidden && S) open(S);
    placeBull();
  });
  addEventListener("hashchange", () => {
    const h = location.hash.slice(1);
    if (M.branches[h] && h !== B) branch(h);
  });
  const h = location.hash.slice(1),
    b = new URLSearchParams(location.search).has("choose") ? null : M.branches[h] ? h : keep("rg-branch");
  M.branches[b] ? branch(b) : cover();
  rest();
  document.fonts?.ready.then(() => {
    if (!$("#offers").hidden) fitScenes();
  });

  // Same-origin integration with the customer cart. Original menu rendering is preserved.
  addEventListener('message',event=>{
    if(event.origin!==location.origin||event.source!==parent||event.data?.type!=='rustic:catalog')return;
    const next=event.data.menu;if(!next||!Array.isArray(next.sections))return;
    const active=S?.id;const selections={};for(const section of M.sections)if(section.items)selections[section.id]=section.items[Ks[section.id]||0]?.id;
    Object.assign(M,next);
    for(const section of M.sections)if(section.items){const index=section.items.findIndex(item=>item.id===selections[section.id]);Ks[section.id]=Math.max(0,index);}
    S=secs().find(section=>section.id===active)||null;
    if(!$('#menu').hidden)menu(L);else offersUp();
    setTimeout(notifyStore,80);
  });
  let chosenRow = null;
  const notifyStore = () => {
    const item = S && !S.list ? S.items[Ks[S.id] || 0] : null;
    const offerIndex = Math.round($('#slides').scrollLeft / ($('#slides').clientWidth || 1));
    const offer = !$('#offers').hidden ? offers()[offerIndex] : null;
    parent.postMessage({type:'rustic:menu',city:B,language:L,item_id:offer?.id||item?.id||chosenRow||null,side:item?(Sd[item.img]||item.side||null):null,category:S?.id||null},location.origin);
  };
  addEventListener('click',event=>{const row=event.target.closest('[data-store-id]');chosenRow=row?.dataset.storeId||null;setTimeout(notifyStore,60);});
  addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)&&event.target.matches('[data-store-id]')){event.preventDefault();event.target.click();}});
  $('#slides').addEventListener('scroll',()=>setTimeout(notifyStore,100),{passive:true});
  main.addEventListener('scroll',()=>{clearTimeout(window.rusticBridgeTimer);window.rusticBridgeTimer=setTimeout(notifyStore,150);},{passive:true});
  addEventListener('hashchange',()=>setTimeout(notifyStore,60));
  setTimeout(notifyStore,100);

}
