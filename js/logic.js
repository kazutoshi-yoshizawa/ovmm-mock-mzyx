/* 配る・判定・得点・MVP・お助け・出場メンバー・称号（DOM に頼らない）。ブラウザでは window.Logic、node では module.exports。
 * 乱数・カードのレベル・LED の数字・得点の進み方は、ピンボール「はじけ！」の logic.js から写したもの。 */
(function (root) {
  "use strict";
  var L = {};

  /* ---------- 数値（ここだけ直せば変わる。バランスは tests/sim.js で確かめる） ---------- */
  L.P = {
    PAIR: 1000,                         // 1 組そろえたとき（前半も後半も同じ）
    COMBO_STEP: 0.2, COMBO_MAX: 2,      // 連続ゴールの倍率
    CHEER_ADD: 1, CHEER_PAIRS: 3,       // CHEER TIME：そのあとの 3 組の倍率に +1.0
    THREE: 500, THREE_EVERY: 3, NICE: 300, BUZZER: 1000, CLEAR: 3000,   // 倍率をかけずに足すもの。3 POINT は連続ゴール 3 組ごと
    HELP_FLIPS: Infinity,               // バルトのお助け（相手のカードが光る）は、簡単すぎるので外した（2026-12-24）。数字（2 など）を入れると戻る
    EXP: 10
  };
  L.LEVEL_EXP = [0, 20, 60, 150, 300]; // レベル 1〜5 に必要な経験値
  L.HC_ID = "s1";
  L.BALTO_ID = "m1";
  L.COURTS = [
    { id: "rookie", name: "ルーキー", cols: 3, rows: 4, players: 4, need: null },
    { id: "regular", name: "レギュラー", cols: 4, rows: 4, players: 6, need: "rookie" },
    { id: "star", name: "スター", cols: 4, rows: 5, players: 8, need: "regular" }
  ];
  L.court = function (id) { return L.COURTS.filter(function (c) { return c.id === id; })[0] || L.COURTS[0]; };
  /** 選べるコートか。courts：保存データの { rookie: { plays }, … } */
  L.courtOpen = function (id, courts) { var n = L.court(id).need; return !n || !!(courts && courts[n] && courts[n].plays > 0); };

  /* ---------- 乱数 ---------- */
  L.rng = function (seed) {
    var s = (seed === undefined ? (Date.now() ^ (Math.random() * 1e9)) : seed) >>> 0;
    return function () {
      s = (s + 0x6D2B79F5) >>> 0;
      var t = s;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  };
  function ri(rng, n) { return Math.floor(rng() * n); }
  L.shuffleArray = function (arr, rng) {
    for (var i = arr.length - 1; i > 0; i--) {
      var j = ri(rng, i + 1); var t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return arr;
  };

  /* ---------- 出る人 ---------- */
  function leastFirst(list, counts, rng) {
    return list.map(function (m) { return { m: m, k: (counts[m.id] || 0) + rng() * 0.9 }; })
      .sort(function (a, b) { return a.k - b.k; })
      .map(function (x) { return x.m; });
  }
  L.FX_SCREEN_BUDGET = 220;   // 画面全体の紙ふぶきの上限
  /** ゲームに出す人だけ（inGame が false の人はどこにも出さない） */
  L.gameMembers = function (members) { return members.filter(function (m) { return m.inGame !== false; }); };
  L.isCrew = function (m) { return m.type === "crew"; };
  L.isCoach = function (m) { return !!m && m.id === L.HC_ID; };
  function ids(list) { return list.map(function (m) { return m.id; }); }
  /** 選手・SEIRENES の id の一覧（配り直しで選ぶ元になる） */
  L.pool = function (members) {
    var g = L.gameMembers(members);
    return { players: ids(g.filter(function (m) { return m.type === "player"; })), crew: ids(g.filter(L.isCrew)) };
  };
  /** id の一覧を、prefer が true の人を先に、その中では回数の少ない順（同数はランダム）に並べる */
  function order(list, counts, rng, prefer) {
    var s = ids(leastFirst(list.map(function (id) { return { id: id }; }), counts, rng));
    return s.filter(prefer).concat(s.filter(function (id) { return !prefer(id); }));
  }
  function any() { return true; }
  /** 試合の最初に出る人：出た回数の少ない人を優先。{ players: [id], crew: id, hc: id } */
  L.pickLineup = function (pool, counts, court, rng) {
    return { players: order(pool.players, counts, rng, any).slice(0, court.players), crew: order(pool.crew, counts, rng, any)[0], hc: L.HC_ID };
  };
  /** 配り直しと、後半の最初の場：まだこの試合に出ていない選手から（足りなければ出た人からも）。SEIRENES は別の 1 人。used：{ id: この試合で出た場の数 } */
  L.refill = function (pool, counts, used, cur, court, rng) {
    function fresh(id) { return !used[id]; }
    var sum = {}; pool.players.concat(pool.crew).forEach(function (id) { sum[id] = (counts[id] || 0) + (used[id] || 0); });
    return { players: order(pool.players, sum, rng, fresh).slice(0, court.players),
      crew: order(pool.crew.filter(function (id) { return id !== cur.crew; }), sum, rng, fresh)[0], hc: cur.hc };
  };

  /* ---------- 配る・判定 ---------- */
  /** 場のカード。1 人につき顔カード 2 枚（前半も後半も同じ）。
   * up：めくって表になっている、gone：そろって消えた、flips：めくった回数、seen：見たことがある（HC の作戦で見えた分も） */
  L.deal = function (lineup, rng) {
    var cards = [];
    lineup.players.concat([lineup.crew, lineup.hc]).forEach(function (id) {
      for (var n = 0; n < 2; n++) cards.push({ id: id, up: false, gone: false, flips: 0, seen: false });
    });
    return L.shuffleArray(cards, rng);
  };
  /** そろったか：同じ人の 2 枚 */
  L.isPair = function (a, b) { return a !== b && a.id === b.id; };
  /** 相手のカードの位置 */
  L.partner = function (cards, i) {
    for (var j = 0; j < cards.length; j++) if (j !== i && cards[j].id === cards[i].id) return j;
    return -1;
  };

  /* ---------- 得点 ---------- */
  L.newScore = function () {
    return { score: 0, half: 1, combo: 0, cheer: 0, pairs: 0, log: [], flips: {}, flipOrder: [], expGain: {},   // log：そろえた組 { id, half, flips }（そろえた順）
      counts: { maxCombo: 0, three: 0, nice: 0, buzzer: 0, clear: 0, help: 0, hc: 0, cheer: 0 } };
  };
  /** 連続ゴール n 組目の倍率：1.0 → 1.2 → … → 2.0 */
  L.comboMult = function (n) { return Math.min(L.P.COMBO_MAX, Math.round((1 + L.P.COMBO_STEP * Math.max(0, n - 1)) * 10) / 10); };
  function exp(s, id) { s.expGain[id] = (s.expGain[id] || 0) + L.P.EXP; }
  L.countFlip = function (s, id) { if (!s.flips[id]) s.flipOrder.push(id); s.flips[id] = (s.flips[id] || 0) + 1; };
  /** 1 組そろえた。o：{ id, crew, flips, nice, buzzer, help } */
  L.scorePair = function (s, o) {
    if (!o.help) s.combo++;                              // お助けのターンは、連続ゴールが増えも減りもしない
    var c = s.counts, cheer = s.cheer > 0, mult = L.comboMult(s.combo) + (cheer ? L.P.CHEER_ADD : 0);
    var pts = Math.round(L.P.PAIR * mult), bonus = 0;
    // 3 POINT：連続ゴールが 3 の倍数（3・6・9…組目）になった組に付く（2026-12-24 変更。前は「まだ見ていない 2 枚をそろえる」）
    var three = !o.help && s.combo > 0 && s.combo % L.P.THREE_EVERY === 0, nice = !!o.nice && !o.help;
    if (three) { bonus += L.P.THREE; c.three++; }
    if (nice) { bonus += L.P.NICE; c.nice++; }
    if (o.buzzer) { bonus += L.P.BUZZER; c.buzzer++; }
    if (cheer) s.cheer--;
    if (o.crew) { s.cheer = L.P.CHEER_PAIRS; c.cheer++; }   // 重ねても 3 に戻すだけ
    if (o.id === L.HC_ID) c.hc++;
    s.score += pts + bonus; s.pairs++; c.maxCombo = Math.max(c.maxCombo, s.combo);
    s.log.push({ id: o.id, half: s.half, flips: o.flips });
    exp(s, o.id);
    return { id: o.id, pts: pts + bonus, base: pts, mult: mult, combo: s.combo, cheered: cheer, three: three, nice: nice, buzzer: !!o.buzzer, help: !!o.help };
  };
  L.missPair = function (s) { s.combo = 0; };
  L.scoreClear = function (s) { s.score += L.P.CLEAR; s.counts.clear++; return L.P.CLEAR; };
  L.useHelp = function (s) { s.counts.help++; exp(s, L.BALTO_ID); };
  L.nextHalf = function (s) { s.half = 2; s.combo = 0; };      // CHEER TIME の残りはハーフをまたいで続く

  /* ---------- MVP ---------- */
  /** そろえた選手のうち、その組のカードをめくった回数がいちばん少ない人（同数なら先にそろえた人）。
   * 選手を 1 組もそろえていなければ、いちばん多くめくった選手を注目選手に。{ id, n, mvp: true/false } */
  L.pickMvp = function (s, players, first) {
    var best = null;
    s.log.forEach(function (x) { if (players.indexOf(x.id) >= 0 && (!best || x.flips < best.n)) best = { id: x.id, n: x.flips, mvp: true }; });
    if (best) return best;
    s.flipOrder.forEach(function (id) { if (players.indexOf(id) >= 0 && (!best || s.flips[id] > best.n)) best = { id: id, n: s.flips[id], mvp: false }; });
    return best || { id: first, n: 0, mvp: false };
  };
  /** ハーフタイムに紹介する選手：前半でいちばん早くそろえた選手。いなければ最初の場の 1 人目 */
  L.halftimeStar = function (s, players, first) {
    var hit = s.log.filter(function (x) { return x.half === 1 && players.indexOf(x.id) >= 0; })[0];
    return hit ? hit.id : first;
  };

  /* ---------- カード ---------- */
  L.levelFromExp = function (exp) {
    var lv = 1;
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp >= L.LEVEL_EXP[i]) lv = i + 1;
    return lv;
  };
  L.nextLevelExp = function (exp) {
    for (var i = 0; i < L.LEVEL_EXP.length; i++) if (exp < L.LEVEL_EXP[i]) return L.LEVEL_EXP[i];
    return null;
  };

  /* ---------- 役職の短い札 ---------- */
  L.shortRole = function (m) {
    if (m.type === "mascot") return "マスコット";
    if (m.type === "crew") return "クルー";
    var r = m.role || "";
    if (/ゼネラルマネージャー|GM/.test(r)) return "GM";
    if (/^ヘッドコーチ/.test(r)) return "HC";
    if (/アシスタントヘッドコーチ|アシスタントコーチ/.test(r)) return "AC";
    if (/ストレングス|コンディショニング/.test(r)) return "S&C";
    if (/通訳/.test(r)) return "通訳";
    if (/トレーナー/.test(r)) return "AT";
    if (/マネージャー/.test(r)) return "MG";
    if (/コーチ/.test(r)) return "コーチ";
    return r.slice(0, 4);
  };
  /** コマの札の文字 */
  L.tagText = function (m) { return m.type === "player" ? "#" + m.number : L.shortRole(m); };

  /* ---------- 時計と、得点の進み方 ----------
   * 「ゲーム内の時間」は前半 24 秒＋後半 24 秒。進み方（timeline）は、1 秒進むごとの得点 48 個。[23]＝前半終了、[47]＝試合終了の得点。
   */
  L.HALF_MS = 24000;
  L.TIMELINE_LEN = 48;
  /** 試合の始まりからのゲーム内の時間（ms） */
  L.elapsed = function (half, time) { return (half - 1) * L.HALF_MS + (L.HALF_MS - time); };
  /** 進み方に、いまの得点を書き足す（1 秒進んでいなければ何もしない） */
  L.recordTimeline = function (tl, elapsedMs, score) {
    var n = Math.min(L.TIMELINE_LEN, Math.floor(elapsedMs / 1000));
    while (tl.length < n) tl.push(score);
    return tl;
  };
  /** ハーフの終わり：ラストプレーの得点まで、その秒の値に含める */
  L.closeTimeline = function (tl, half, score) {
    L.recordTimeline(tl, half * L.HALF_MS, score);
    tl[half * L.HALF_MS / 1000 - 1] = score;
    return tl;
  };
  L.validTimeline = function (tl, best) {
    return Array.isArray(tl) && tl.length === L.TIMELINE_LEN && tl[tl.length - 1] === best &&
      tl.every(function (v) { return typeof v === "number" && isFinite(v) && v >= 0; });
  };
  /** 残り 3 秒からの数字（3〜1）。出さないときは 0 */
  L.COUNT_FROM = 3;
  L.countdown = function (time) {
    var n = Math.ceil(time / 1000);
    return n >= 1 && n <= L.COUNT_FROM ? n : 0;
  };

  /* ---------- LED の数字（7 セグメントを丸い粒で） ----------
   * a＝上、b＝右上、c＝右下、d＝下、e＝左下、f＝左上、g＝まん中
   */
  L.LED_SEGMENTS = { "0": "abcdef", "1": "bc", "2": "abdeg", "3": "abcdg", "4": "bcfg", "5": "acdfg", "6": "acdefg", "7": "abc", "8": "abcdefg", "9": "abcdfg", "-": "g", " ": "" };
  /**
   * 1 文字ぶんの粒。thick：セグメントの太さ（粒の列の数）、len：セグメントの長さ（粒の数）。
   * 返り値 { w, h, dots: [{ r, c, on }] }（横 len+2×thick、縦 2×len+3×thick。消えている粒も入る）。":" は粒の点 2 つ、"," は下の点としっぽ
   */
  L.ledGlyph = function (ch, thick, len) {
    var t = thick, h = 2 * len + 3 * t, dots = [];
    function block(r0, c0, rows, cols, on) {
      for (var r = 0; r < rows; r++) for (var c = 0; c < cols; c++) dots.push({ r: r0 + r, c: c0 + c, on: on });
    }
    if (ch === ":") {
      var y = t + Math.floor((len - t) / 2);
      block(y, 0, t, t, true); block(h - y - t, 0, t, t, true);
      return { w: t, h: h, dots: dots };
    }
    if (ch === ",") {
      block(h - t - 1, 1, t, t, true); block(h - 1, 0, 1, t, true);   // しっぽを左へずらし、小数点と見分けられるように
      return { w: t + 1, h: h, dots: dots };
    }
    var seg = L.LED_SEGMENTS[ch] || "", right = t + len, mid = t + len, low = mid + t;
    function on(s) { return seg.indexOf(s) >= 0; }
    block(0, t, t, len, on("a")); block(mid, t, t, len, on("g")); block(low + len, t, t, len, on("d"));
    block(t, 0, len, t, on("f")); block(t, right, len, t, on("b"));
    block(low, 0, len, t, on("e")); block(low, right, len, t, on("c"));
    return { w: len + 2 * t, h: h, dots: dots };
  };

  L.QUIZ_BONUS = 1000;       // ハーフタイムクイズの正解（1 組ぶん。倍率は掛けない）
  /* ---------- クイズ ---------- */
  /**
   * kind: "face2name"（写真→名前）/ "name2number"（名前→背番号）/ "role"（写真と名前→役職）
   * 返り値 { kind, member, question, choices:[文字], answer: index }
   */
  L.makeQuiz = function (member, members, rng, kind) {
    var pool, label, question;
    if (!kind) {
      kind = member.type === "player" && rng() < 0.5 ? "name2number" : "face2name";
    }
    members = L.gameMembers(members);
    if (kind === "name2number") {
      pool = members.filter(function (m) { return m.type === "player" && m.id !== member.id; });
      label = function (m) { return "#" + m.number; };
      question = "この選手の背番号は？";
    } else if (kind === "role") {
      pool = members.filter(function (m) { return m.type === "staff" && m.role !== member.role; });
      label = function (m) { return m.role; };
      question = "この人の役職は？";
    } else if (member.type === "player" || member.type === "crew") {
      // 選手はほかの選手、クルーはほかのクルーの名前から
      pool = members.filter(function (m) { return m.id !== member.id && m.type === member.type; });
      label = function (m) { return m.name; };
      question = "この人はだれ？";
    } else {
      // ヘッドコーチ・バルト：おたがいの名前を先に、足りない分は選手の名前から（クルーの英字名は混ぜない）
      var others = members.filter(function (m) { return m.id !== member.id && m.type !== "player" && m.type !== "crew"; });
      var players = L.shuffleArray(members.filter(function (m) { return m.type === "player"; }), rng);
      pool = others.concat(players);
      label = function (m) { return m.name; };
      question = "この人はだれ？";
      var ans = label(member), seen0 = {}, wrong0 = [];
      seen0[ans] = true;
      pool.forEach(function (m) { var t = label(m); if (wrong0.length < 2 && !seen0[t]) { seen0[t] = true; wrong0.push(t); } });
      var ch0 = L.shuffleArray([ans].concat(wrong0), rng);
      return { kind: kind, member: member, question: question, choices: ch0, answer: ch0.indexOf(ans) };
    }
    var answerText = label(member);
    var seen = {}; seen[answerText] = true;
    var wrong = [];
    L.shuffleArray(pool.slice(), rng).forEach(function (m) {
      var t = label(m);
      if (wrong.length < 2 && !seen[t]) { seen[t] = true; wrong.push(t); }
    });
    var choices = L.shuffleArray([answerText].concat(wrong), rng);
    return { kind: kind, member: member, question: question, choices: choices, answer: choices.indexOf(answerText) };
  };

  /* ---------- 称号 ---------- */
  L.TITLES = [
    { id: "clear1", name: "はじめてのコートクリア", desc: "時間内に場のカードを全部そろえる" },
    { id: "combo6", name: "連続ゴール 6", desc: "まちがえずに6組続けてそろえる" },
    { id: "buzzer1", name: "はじめてのブザービーター", desc: "ラストプレーでそろえる" },
    { id: "three3", name: "3P シューター", desc: "3 POINT を1試合で3回" },
    { id: "pairs15", name: "1試合15組", desc: "1試合で15組そろえる" },
    { id: "allmet", name: "全員集合", desc: "24人全員に出会う" },
    { id: "mvpall", name: "全員が主役", desc: "14選手全員を MVP に" },
    { id: "quiz5", name: "物知り", desc: "クイズに5回正解" }
  ];
  /** save と members から、達成している称号 id の一覧 */
  L.evalTitles = function (save, members) {
    members = L.gameMembers(members);
    var st = save.stats || {}, cards = save.cards || {}, mvp = save.mvp || {}, courts = save.courts || {}, got = [];
    function when(ok, id) { if (ok) got.push(id); }
    var players = members.filter(function (m) { return m.type === "player"; });
    when(st.clears >= 1, "clear1"); when(st.maxCombo >= 6, "combo6"); when(st.buzzers >= 1, "buzzer1"); when(st.maxThree >= 3, "three3"); when(st.maxPairs >= 15, "pairs15");
    when(members.length && members.every(function (m) { return cards[m.id] && cards[m.id].met; }), "allmet");
    when(players.length && players.every(function (m) { return mvp[m.id] > 0; }), "mvpall");
    when(st.quizCorrect >= 5, "quiz5");
    return got;
  };

  if (typeof module !== "undefined" && module.exports) module.exports = L;
  else root.Logic = L;
})(typeof window !== "undefined" ? window : this);
