/* 試合の画面：カードの表示・タップ・演出・電光スコアボード。進行と得点は match.js（画面に頼らない）が受け持ち、
 * ここは場の状態を写し、「起きたこと」の一覧を受け取って、見せる・鳴らすだけ。 */
(function () {
  "use strict";
  var L = window.Logic, M = window.Match;
  // ハーフの始め（時計はまだ動かさない・タップもまだ効かない）：合図の文字 → 全部のカードを表にして見せる → 裏に戻す → スタート
  var TITLE_MS = 700, SHOW_MS = 2000, CLOSE_MS = 350, INTRO_MS = TITLE_MS + SHOW_MS + CLOSE_MS;
  /** いま、始まりの「全部見せる」の最中か */
  function showing() { return G.intro > CLOSE_MS && G.intro <= CLOSE_MS + SHOW_MS; }
  var END_MS = 1700;            // 「ハーフタイム」「タイムアップ」を見せる長さ
  var BUZZER_MS = 1200;         // 「ブザービーター！」を見せてから「ハーフタイム」「タイムアップ」に替えるまで
  var CALL_MS = 950;            // 名前のコール（出てから薄れて消えるまで。その間も次をめくれる）

  var G = {
    m: null, members: {}, cells: [], clock: 0, timers: [], running: false, raf: 0, last: 0, intro: 0,
    paused: false, active: false, buzzer: false, reduce: false, best: 0, onHalfEnd: null, onMeet: null
  };
  function $(id) { return document.getElementById(id); }
  function esc(s) { return String(s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }
  G.esc = esc;

  /* ---------- 人の名前 ---------- */
  G.kanaOf = function (m) { return m.kana && m.kana !== m.name ? m.kana : ""; };
  /** 選手以外の、名前の前に付ける役職 */
  G.roleOf = function (m) { return m.type === "player" ? "" : m.type === "crew" ? (window.CREW_TEAM_NAME || "") : m.role || ""; };
  G.nameHtml = function (m) {
    if (m.type === "player") return "<span class='num'>#" + m.number + "</span> " + wrapName(m.name);
    if (m.type === "crew") return "<span class='team'>" + esc(G.roleOf(m)) + "</span>　" + esc(m.name);
    return wrapName(m.name);
  };
  /** 長い名前は「・」と空白のあとでだけ折り返す */
  function wrapName(s) { return esc(s).replace(/・/g, "・<wbr>").replace(/ /g, " <wbr>"); }
  /** カードのすぐ下に出す名前 */
  function labelHtml(m) {
    var role = G.roleOf(m), kana = G.kanaOf(m), top = (role ? "<em" + (L.isCoach(m) ? " class='gold'" : "") + ">" + esc(role) + "</em>" : "");
    return (top ? "<span class='l-top'>" + top + "</span>" : "") + (kana ? "<span class='l-kana'>" + wrapName(kana) + "</span>" : "") +
      "<b>" + (m.type === "player" ? "<span class='num'>#" + m.number + "</span> " : "") + wrapName(m.name) + "</b>";
  }

  /* ---------- カード ---------- */
  function kindOf(m) { return L.isCoach(m) ? "hc" : m.type === "crew" ? "crew" : "player"; }
  function tagOf(m) { return L.isCoach(m) ? "HC" : m.type === "crew" ? "CHEER" : "#" + m.number; }
  /** カードの表（顔写真と札） */
  G.front = function (m) {
    var el = document.createElement("div");
    el.className = "mc-face mc-front " + kindOf(m);
    el.appendChild(Faces.avatar(m, "var(--fs)"));
    el.insertAdjacentHTML("beforeend", "<span class='tag'>" + tagOf(m) + "</span>");
    return el;
  };
  G.back = function () { var el = document.createElement("div"); el.className = "mc-face mc-back"; return el; };

  /** 場を作り直す（ハーフの始め・配り直し） */
  function build() {
    var f = $("field"), m = G.m;
    f.innerHTML = ""; f.className = "field dealing";
    G.cells = m.cards.map(function (c, i) {
      var cell = document.createElement("div"), who = G.members[c.id]; cell.className = "cell";
      var b = document.createElement("button"); b.type = "button"; b.className = "mc"; b.setAttribute("data-i", i);
      b.style.animationDelay = (i * 0.65 / m.cards.length).toFixed(3) + "s";
      var inner = document.createElement("div"); inner.className = "mc-in"; inner.appendChild(G.back()); inner.appendChild(G.front(who)); b.appendChild(inner);
      var lbl = document.createElement("div"); lbl.className = "lbl"; lbl.innerHTML = labelHtml(who);
      cell.appendChild(b); cell.appendChild(lbl); f.appendChild(cell);
      return { el: cell, btn: b, inner: inner, lbl: lbl, key: "" };
    });
    G.layout(); sync();
  }
  /** カードの大きさ：横は画面幅いっぱい、縦は名前の場所（カードの下）を残して入るだけ */
  G.layout = function () {
    var box = $("court"), m = G.m;
    if (!m || !box.clientWidth) return;
    var W = box.clientWidth, H = box.clientHeight, cols = m.court.cols, rows = m.court.rows, gap = cols === 3 ? 10 : 7, pad = 8;
    var cw = Math.min(170, Math.floor((W - pad * 2 - gap * (cols - 1)) / cols)), f = $("field");
    // 名前の札がカード（あご）にかぶらないように、この場でいちばん背の高い札のぶんだけ、カードの下に場所を取る。
    // 札の幅はカードの幅で決まるので、先に幅を入れてから高さを測る。カードが小さくなりすぎるときだけ、はみ出しを許す
    f.style.setProperty("--cw", cw + "px"); f.style.setProperty("--lab", "0px");
    var need = 0; (G.cells || []).forEach(function (q) { need = Math.max(need, q.lbl.offsetHeight); });
    var rowH = Math.floor((H - 6) / rows), lab = Math.max(H / rows > 125 ? 30 : 27, need + 3);
    lab = Math.max(27, Math.min(lab, rowH - Math.round(cw * 0.78)));
    var ch = Math.min(rowH - lab, Math.round(cw * 1.42));
    f.style.gridTemplateColumns = "repeat(" + cols + "," + cw + "px)"; f.style.columnGap = gap + "px";
    f.style.setProperty("--cw", cw + "px"); f.style.setProperty("--ch", ch + "px"); f.style.setProperty("--lab", lab + "px"); f.style.setProperty("--fs", Math.max(cw, ch) + "px");
    layoutBoard(); countKey = -1;
  };

  /** match.js の状態を、そのまま画面に写す */
  function sync() {
    var m = G.m, peek = m.phase === "peek" || m.phase === "deal" || showing();   // HC の作戦・配り直し・ハーフの始まりは、全部表にして見せる
    G.cells.forEach(function (q, i) {
      var c = m.cards[i], open = !c.gone && (c.up || peek);
      var name = !c.gone && c.up;      // めくるたびに名前を出す（前半も後半も）
      var key = [open, c.gone, name, m.help === i].join();
      if (key === q.key) return;
      q.key = key;
      q.btn.classList.toggle("up", open); q.btn.classList.toggle("gone", c.gone); q.btn.classList.toggle("help", m.help === i); q.btn.disabled = c.gone;
      q.lbl.classList.toggle("on", !!name);
      var who = G.members[c.id];
      q.btn.setAttribute("aria-label", c.gone ? "そろったカード" : !open ? "カード " + (i + 1) : who.name + "の顔");
    });
    var s = m.score, all = m.cards.length / 2, done = all - m.left() / 2, dk = done + "/" + all;
    if (dk !== footKey.dots) {
      footKey.dots = dk; $("dots").classList.toggle("many", all > 6); var h = ""; for (var i = 0; i < all; i++) h += "<i" + (i < done ? " class='on'" : "") + "></i>";
      $("dots").innerHTML = h; $("dots").setAttribute("aria-label", all + "組のうち" + done + "組そろえた");
    }
    if (s.combo !== footKey.combo) {
      footKey.combo = s.combo; var cb = $("combo"); cb.children[0].textContent = s.combo; cb.children[1].textContent = s.combo > 1 ? "×" + L.comboMult(s.combo).toFixed(1) : ""; cb.classList.toggle("on", s.combo > 1);
    }
    if (s.cheer !== footKey.cheer) { footKey.cheer = s.cheer; $("cheer").classList.toggle("on", s.cheer > 0); if (s.cheer) $("cheer").querySelector("b").textContent = s.cheer; }
    $("help-bar").classList.toggle("on", m.help >= 0);
  }
  var footKey = {};

  /* ---------- 準備・開始・一時停止 ---------- */
  G.init = function () {
    var f = $("field");
    f.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      var b = e.target.closest(".mc"); if (!b) return;
      e.preventDefault(); Sound.unlock(); tap(+b.getAttribute("data-i"));
    });
    f.addEventListener("click", function (e) { var b = e.target.closest(".mc"); if (b && e.detail === 0) tap(+b.getAttribute("data-i")); });   // キーボードの Enter・Space
    window.addEventListener("resize", function () { if (G.running) G.layout(); });
  };
  /** o：{ court, pool, counts, lineup, members（id → 人）, balto, best, reduce, slow, seed } */
  G.start = function (o) {
    G.reduce = !!o.reduce; G.members = o.members; G.best = o.best || 0;
    G.m = M.create({ court: o.court, pool: o.pool, counts: o.counts, lineup: o.lineup, slow: o.slow, seed: o.seed });
    $("help-face").innerHTML = ""; $("help-face").appendChild(Faces.avatar(o.balto, "24px"));
    G.timers = []; footKey = {}; resetScore();
  };
  G.startHalf = function (half) {
    G.m.startHalf(half); G.active = true; G.paused = G.buzzer = false; G.intro = INTRO_MS; G.shown = false; G.timers = []; clearFx();
    build(); bigText(half === 1 ? "ティップオフ！" : "後半スタート！", "start", { sub: half === 1 ? "カードをおぼえよう" : "新しい顔ぶれ！おぼえよう", ms: TITLE_MS + 150, top: 46 });
    Sound.play("whistle"); hud(); loop.start();
  };
  G.score = function () { return G.m ? G.m.score.score : 0; };
  /** メンバーチェンジ：前半の終わりの顔ぶれ（out）と、後半の最初の顔ぶれ（in） */
  G.subs = function () { return { out: G.m.lineup, in: G.m.planHalf2() }; };
  /** ハーフタイムクイズのボーナス（倍率は掛けない。試合の時計が止まっているあいだに足す） */
  G.addScore = function (n) { if (G.m) G.m.score.score += n; };
  G.stop = function () { loop.stop(); G.active = false; G.timers = []; clearFx(); };
  G.pause = function () { if (!G.active || G.paused) return false; step(); if (!G.active) return false; G.paused = true; document.body.classList.add("paused"); return true; };
  G.resume = function () { G.paused = false; document.body.classList.remove("paused"); G.last = performance.now(); };

  function after(ms, fn) { G.timers.push({ at: G.clock + ms, fn: fn }); }
  var loop = {
    start: function () { document.body.classList.remove("paused"); G.last = performance.now(); if (!G.running) { G.running = true; G.raf = requestAnimationFrame(frame); } },
    stop: function () { G.running = false; cancelAnimationFrame(G.raf); document.body.classList.remove("paused"); }
  };
  function frame() {
    if (!G.running) return;
    try { step(); } catch (e) { if (!G.errLogged) { G.errLogged = true; console.error(e); } }   // 演出で例外が出ても試合は止めない
    if (G.running) G.raf = requestAnimationFrame(frame);
  }
  /** 前回からの経過時間だけ進める（フレームの数では数えない） */
  function step() {
    var now = performance.now(), dt = Math.max(0, now - G.last); G.last = now;
    if (G.paused || !G.m) return;
    G.clock += dt;
    var due = G.timers.filter(function (t) { return t.at <= G.clock; });
    if (due.length) { G.timers = G.timers.filter(function (t) { return t.at > G.clock; }); due.forEach(function (t) { t.fn(); }); }
    if (!G.running) return;
    var play = dt;
    if (G.intro > 0) { play = Math.max(0, dt - G.intro); G.intro -= dt; }
    var sh = showing();
    if (sh !== G.shown) { G.shown = sh; Sound.play("flip"); sync(); }   // 全部のカードを表に／裏に
    if (G.active && G.intro <= 0) handle(G.m.update(play));
    hud(dt);
  }
  function tap(i) {
    if (!G.active || G.paused) return;
    step();                                                    // ふれた瞬間まで時計を進めてから
    if (!G.active || G.intro > 0) return;
    G.m.tap(i); handle(G.m.take()); hud(0);
  }

  /* ---------- 起きたこと → 見せる・鳴らす ---------- */
  function handle(ev) {
    if (!ev.length) return;
    ev.forEach(function (e) { if (on[e.t]) on[e.t](e); });
    if (G.m) sync();
  }
  var on = {
    flip: function () { Sound.play("flip"); },
    miss: function () { Sound.play("nopair"); comboPop(0); },
    help: function () { Sound.play("balto"); if (G.onMeet) G.onMeet([L.BALTO_ID], false); },
    match: function (e) {
      Sound.play("pair", e.combo);
      if (e.three || e.nice) Sound.play("ovation", 0.6);
      comboPop(e.combo > 1 && !e.help ? e.combo : 0);
      var st = e.help ? 0 : stageOf(e.combo);
      cellBurst(e, st);
      if (st > stageOf(e.combo - 1)) Sound.play("streakup", st);                       // 段階が上がった合図（光 → 炎 → 虹）
      if (st === 4 && window.FX && !G.reduce) FX.rain(36, { spread: 400, life: 1700, fill: 0.3, colors: RAINBOW });
      else if (st === 3 && window.FX && !G.reduce) FX.rain(18, { spread: 300, life: 1300, fill: 0.25, colors: FIRE });
      if (e.hc && G.m.phase === "peek") hcBar(e); else call(e);    // HC の作戦の間は、見えたカードをかくさないよう上段に出す
      if (e.crew) { Sound.play("great", 1.3); bigText("CHEER TIME!", "cheer", { sub: "次の3組の得点アップ！", ms: 1300, top: 13, size: 34 }); rain(30); }
      if (e.buzzer) { G.buzzer = true; Sound.play("amazing", 1.3); bigText("ブザービーター！", "strong", { sub: "+" + num(L.P.BUZZER), ms: 1700, top: 17, size: 42 }); rain(80); }
    },
    peek: function () { Sound.play("hccall", 1); },
    peekend: function () { Sound.play("flip"); },
    dealend: function () { Sound.play("flip"); },
    clear: function (e) {
      Sound.play("allfive"); Sound.play("ovation", 1.4);
      bigText("コートクリア！", "strong", { sub: "+" + num(e.pts), ms: 800, top: 17, size: 44 }); rain(80);   // 新しいカードを隠さないよう、短く
    },
    deal: function (e) { if (G.onMeet) G.onMeet(e.ids, true); build(); },
    last: function () { Sound.play("whistle"); bigText("ラストプレー！", "cheer", { sub: "あと1枚めくれます", ms: 1900, top: 13, size: 32 }); },
    half: function (e) {
      G.active = false; hud();
      Sound.play(e.half === 1 ? "whistle" : "buzzer");
      var wait = G.buzzer ? BUZZER_MS : G.m.score.log.length && $("fx-layer").querySelector(".call") ? 500 : 0, end = END_MS + 300 + (G.buzzer ? BUZZER_MS - 500 : 0);
      after(wait, function () {                                // 最後の 1 組のコール（ブザービーター）を見せてから
        bigText(e.half === 1 ? "ハーフタイム" : "タイムアップ", "end", { ms: END_MS + 300, top: 46, size: 46 });
      });
      after(end, function () { loop.stop(); clearFx(); if (G.onHalfEnd) G.onHalfEnd(e.half); });
    }
  };
  /** 連続でそろえたときのコンボ表示（2 連続から。姉妹作と同じ、ふわっと出て消える札） */
  /** コンボの段階：0 なし／2 光（2 連続）／3 炎（3〜4 連続）／4 虹（5 連続から）。姉妹作と同じ並び */
  function stageOf(c) { return c >= 5 ? 4 : c >= 3 ? 3 : c >= 2 ? 2 : 0; }
  var RAINBOW = ["#FF453A", "#FF9F2E", "#F4F06A", "#3DDC6A", "#38A8FF", "#B56BFF"], FIRE = ["#FF6A1A", "#FF3D12", "#FFB38A", "#FF8A3C"];
  function flamesHtml(n) { var h = ""; for (var i = 0; i < n; i++) h += "<i style='left:" + (i / n * 100 - 4).toFixed(1) + "%;height:" + (62 + (i * 37) % 38) + "%;animation-delay:-" + ((i * 0.23) % 0.9).toFixed(2) + "s'></i>"; return "<div class='flames' aria-hidden='true'>" + h + "</div>"; }
  /** そろった 2 枚の場所から：光の輪（2）／炎の柱（3）／虹の輪（4）が 1 回だけ広がる。点滅はしない */
  function cellBurst(e, st) {
    if (G.reduce || st < 2) return;
    var layer = $("fx-layer"), b = layer.getBoundingClientRect();
    [e.a, e.b].forEach(function (i) {
      var q = G.cells[i]; if (!q) return;
      var r = q.btn.getBoundingClientRect(), el = document.createElement("div");
      el.className = "burst st" + st; el.style.cssText = "left:" + (r.left - b.left) + "px;top:" + (r.top - b.top) + "px;width:" + r.width + "px;height:" + r.height + "px;";
      el.innerHTML = st === 3 ? flamesHtml(5) : "<b></b>";
      layer.appendChild(el); after(st === 3 ? 900 : 700, function () { el.remove(); });
    });
  }
  var comboTimer = 0;
  function comboPop(c) {
    var el = $("combo-pop"); if (!el) return;
    clearTimeout(comboTimer); el.classList.remove("show");
    if (c < 2) return;
    el.className = "combo-pop st" + stageOf(c);
    el.innerHTML = "<b>" + c + "</b> コンボ <small>×" + L.comboMult(c).toFixed(1) + "</small>";
    el.style.left = $("combo").offsetLeft + "px";              // 下段の「連続ゴール」の上に重ねる（カードの名前の札を隠さない）
    void el.offsetWidth; el.classList.add("show");
    comboTimer = setTimeout(function () { el.classList.remove("show"); }, 1600);   // 「動きを減らす」でも、同じ長さで消える
  }
  function num(n) { return n.toLocaleString("en-US"); }
  function rain(n) { if (window.FX && !G.reduce) FX.rain(n, { spread: 500, life: 1900, fill: 0.3 }); }
  function clearFx() { $("fx-layer").innerHTML = ""; $("hc-bar").classList.remove("on"); comboPop(0); countKey = -1; showCount(0); }
  function bonusTags(e) {
    var h = "";
    if (e.three) h += "<span>3 POINT! +" + L.P.THREE + "</span>";
    if (e.nice) h += "<span>ナイスメモリー +" + L.P.NICE + "</span>";
    if (e.combo > 1 && !e.help) h += "<span class='tag-combo'>" + (e.combo >= 5 ? "🌈 " : e.combo >= 3 ? "🔥 " : "") + e.combo + " コンボ</span>";
    return h && "<div class='call-tags'>" + h + "</div>";
  }
  /** そろった 2 枚が中央に寄り、写真と名前が 1 枚になって大きくコール */
  function call(e) {
    var layer = $("fx-layer"), who = G.members[e.id];
    layer.querySelectorAll(".call, .fly").forEach(function (o) { o.remove(); });
    var st = e.help ? 0 : stageOf(e.combo);
    if (!G.reduce) [e.a, e.b].forEach(function (i, k) { fly(G.cells[i], layer, k, st); });
    var el = document.createElement("div"); el.className = "call " + kindOf(who) + (st ? " st" + st : "");
    if (st === 3) el.insertAdjacentHTML("beforeend", flamesHtml(7));
    var card = document.createElement("div"); card.className = "call-card";
    card.appendChild(Faces.avatar(who, "var(--av)"));
    var kana = G.kanaOf(who), role = G.roleOf(who);
    card.insertAdjacentHTML("beforeend", "<div class='call-text'>" + (role ? "<small>" + esc(role) + "</small>" : "<strong>#" + who.number + "</strong>") + (kana ? "<small>" + esc(kana) + "</small>" : "") + "<b>" + wrapName(who.name) + "</b></div>");
    el.appendChild(card);
    el.insertAdjacentHTML("beforeend", "<div class='call-pts'>+" + num(e.pts) + "</div>" + bonusTags(e));
    layer.appendChild(el);
    after(CALL_MS, function () { el.remove(); });
  }
  function fly(q, layer, k, st) {
    var b = layer.getBoundingClientRect(), r = q.btn.getBoundingClientRect(), el = document.createElement("div");
    if (!el.animate) return;
    el.className = "fly" + (st ? " st" + st : ""); el.style.cssText = "left:" + (r.left - b.left) + "px;top:" + (r.top - b.top) + "px;width:" + r.width + "px;height:" + r.height + "px;";
    ["--cw", "--ch", "--fs"].forEach(function (v) { el.style.setProperty(v, $("field").style.getPropertyValue(v)); });
    el.appendChild(q.inner.lastChild.cloneNode(true)); layer.appendChild(el);
    var dx = b.width / 2 - (r.left - b.left + r.width / 2) + (k ? 22 : -22), dy = b.height * 0.46 - (r.top - b.top + r.height / 2);
    el.animate([{ transform: "none", opacity: 1 }, { transform: "translate(" + dx + "px," + dy + "px) scale(1.2)", opacity: 1, offset: 0.7 }, { transform: "translate(" + dx + "px," + dy + "px) scale(1.25)", opacity: 0 }], { duration: 320, easing: "cubic-bezier(.3,.7,.3,1)", fill: "forwards" });
    after(320, function () { el.remove(); });
  }
  /** HC の作戦：上段（スコアボードの上）に金色の帯で大きくコール。時計が止まっているあいだだけ */
  function hcBar(e) {
    var bar = $("hc-bar"), who = G.members[e.id], av = Faces.avatar(who, "52px"); av.classList.add("ring-gold");
    bar.innerHTML = ""; bar.appendChild(av);
    bar.insertAdjacentHTML("beforeend", "<div class='hcb-text'><small>" + esc(G.roleOf(who)) + "</small><b>" + esc(who.name) + "</b><em>HC の作戦！ 全カードオープン</em></div><strong>+" + num(e.pts) + "</strong>");
    bar.classList.add("on");
    after(M.PEEK_MS, function () { bar.classList.remove("on"); });
  }
  /** 大きな文字（拡大とフェードのみで点滅なし）。同時に出るのは 1 つだけ */
  function bigText(text, kind, o) {
    var layer = $("fx-layer"); layer.querySelectorAll(".big-text").forEach(function (x) { x.remove(); });
    var el = document.createElement("div"); el.className = "big-text bt-" + kind;
    var wide = /^[\x20-\x7e]+$/.test(text) ? 0.68 : 1.03;
    el.style.fontSize = Math.round(Math.min(o.size || 42, layer.clientWidth * 0.92 / (text.length * wide))) + "px";
    el.style.top = o.top + "%"; el.style.animationDuration = o.ms + "ms";
    el.innerHTML = "<span class='bt-main'>" + esc(text) + "</span>" + (o.sub ? "<small class='bt-sub'>" + esc(o.sub) + "</small>" : "");
    layer.appendChild(el);
    after(o.ms, function () { el.remove(); });
  }

  /* ---------- 残り 3 秒からのカウントダウン（場の中央に半透明。タップは通りぬける） ---------- */
  var countKey = -1;
  function showCount(n) {
    if (n === countKey) return;
    var had = countKey; countKey = n;
    var cv = $("count"); cv.className = "count" + (n ? " on n" + n : "");
    $("hud-time").className = "hud-time" + (n ? " cd" + n : "");
    if (!n) return;
    LED.draw(cv, n, { pitch: Math.max(9, Math.min(14, $("court").clientHeight / 46)), thick: 2, len: 5, color: "red", glow: 0.3, glowR: 1.5, pad: 1.6 });
    if (had !== n) Sound.play("countdown", n);
  }

  /* ---------- 電光スコアボードの数字（スコア・自己ベスト・残り時間。ピンボールと同じ作り） ----------
   * スコアは、得点が入るとなめらかに数え上がる。LED は、見せる値が変わったときだけ描く。
   */
  var BIG = { thick: 2, len: 4 }, SMALL = { thick: 1, len: 3 }, SIX = "888,888";     // 6 桁が収まる大きさにそろえる
  var COUNT_STEP = 45, HEAT_MS = 1000;                                              // 数え上がりの描き直しの間隔・明るくなるまでの時間（ms）
  var sb = { val: 0, to: null, heat: 0, key: "", at: 0 }, timeKey = "", bestKey = "";
  function resetScore() { sb = { val: 0, to: null, heat: 0, key: "", at: 0 }; timeKey = bestKey = ""; $("sb").classList.remove("record"); }
  function ledFit(box, text, o) { return LED.fit(text.length > SIX.length ? text : SIX, box.clientWidth, box.clientHeight, o); }
  function layoutBoard() { LED.clear(); sb.key = timeKey = bestKey = ""; hud(); }
  function drawBest() {
    var text = G.best ? num(G.best) : "---", box = $("best-box");
    if (text === bestKey) return;
    bestKey = text; LED.board($("best-led"), text, ledFit(box, text, SMALL), SMALL);
    box.setAttribute("aria-label", "自己ベスト " + (G.best ? text : "なし"));
  }
  /** dt なし：数え上げずに、いまの得点をそのまま出す */
  function updateScore(dt) {
    var to = G.score(), box = $("score-box"), over = G.best > 0 && to > G.best;
    if (to !== sb.to) { sb.to = to; box.setAttribute("aria-label", "スコア " + num(to)); }
    if (dt === undefined || G.reduce) sb.val = to; else sb.val += (to - sb.val) * (1 - Math.exp(-dt / 110));
    if (Math.abs(to - sb.val) < 10) sb.val = to;
    if (over && !$("sb").classList.contains("record")) { $("sb").classList.add("record"); Sound.play("newrecord"); }
    if (over) sb.heat = Math.min(1, sb.heat + (dt || 0) / HEAT_MS);       // 自己ベストを超えた：約 1 秒かけて明るくなり、そのまま
    var shown = num(sb.val === to ? to : Math.round(sb.val / 10) * 10), key = shown + "|" + sb.heat;
    if (key === sb.key || (dt !== undefined && sb.key && G.clock - sb.at < COUNT_STEP)) return;
    sb.key = key; sb.at = G.clock;
    LED.board($("score-led"), shown, ledFit(box, shown, BIG), BIG, sb.heat);
  }
  function updateTime() {
    var sec = Math.ceil(G.m.time / 1000), key = String(sec), box = $("hud-time");
    if (key === timeKey) return;
    timeKey = key;
    LED.draw($("time-led"), (sec < 10 ? " " : "") + sec, { pitch: parseFloat(getComputedStyle(box).getPropertyValue("--pitch")), thick: 2, len: 4, color: sec <= L.COUNT_FROM ? "red" : "amber", off: true });
    box.setAttribute("aria-label", "残り" + sec + "秒");
  }
  function hud(dt) {
    var m = G.m; if (!m || !$("score-box").clientWidth) return;
    var half = m.half === 1 ? "前半" : "後半"; if ($("hud-half").textContent !== half) $("hud-half").textContent = half;
    $("hud-time").classList.toggle("stopped", m.phase === "peek" || m.phase === "deal");
    updateScore(dt); drawBest(); updateTime(); showCount(m.phase === "play" && G.intro <= 0 ? L.countdown(m.time) : 0);
    if (G.active) Sound.scene(m.time <= 10000 ? "last10" : "game");
  }

  /* ---------- 結果 ---------- */
  G.result = function () {
    var m = G.m, s = m.score;
    return { court: m.court.id, score: s.score, timeline: m.timeline.slice(), pairs: s.pairs, counts: s.counts, expGain: s.expGain,
      played: Object.keys(m.used), mvp: L.pickMvp(s, m.pool.players, m.first.players[0]) };
  };
  G.star = function () { var m = G.m; return L.halftimeStar(m.score, m.pool.players, m.first.players[0]); };

  window.Game = G;
})();
