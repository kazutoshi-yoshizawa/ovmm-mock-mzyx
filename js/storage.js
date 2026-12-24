/* 保存（localStorage）。公開先のドメインがパズル（ovp_save_v1）・ピンボール（ovpb_save_v1）と同じになるので、必ず別のキーを使い、2 作の分には触らない */
(function () {
  "use strict";
  var KEY = "ovmm_save_v1";

  function court() { return { plays: 0, best: 0, timeline: null, top: [] }; }   // timeline：自己ベストの進み方（1 秒ごとの得点 48 個）、top：[{ score, date }] 上位 10 回
  function defaults() {
    var reduce = false;
    try { reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches; } catch (e) { /* */ }
    return {
      v: 1,
      // soundSet：サウンドを自分で切り替えたことがある印。無い人は既定（ON）として扱う
      settings: { sound: true, soundSet: false, reduceMotion: reduce, slow: false },
      seenHowto: false,
      court: "rookie",      // 選んでいるコート
      courts: { rookie: court(), regular: court(), star: court() },
      stats: { plays: 0, maxPairs: 0, maxCombo: 0, clears: 0, buzzers: 0, maxThree: 0, quizCorrect: 0 },
      mvp: {},          // id -> MVP になった回数
      cards: {},        // id -> { met: true, exp: 0 }
      appear: {},       // id -> 出た回数（1 試合に 1 回）
      triviaSeen: {},   // id -> プチ情報を何回見せたか
      titles: []        // 達成した称号 id
    };
  }
  function kind(v) { return Array.isArray(v) ? "array" : v === null ? "null" : typeof v; }
  /** 保存データを初期値に重ねる。型がちがう（壊れている）項目は初期値のまま */
  function merge(base, saved) {
    Object.keys(saved || {}).forEach(function (k) {
      var b = kind(base[k]), s = kind(saved[k]);
      if (b === "object" && s === "object") merge(base[k], saved[k]);
      else if (b === "undefined" || b === "null" || b === s) base[k] = saved[k];
    });
    return base;
  }

  function isObj(v) { return kind(v) === "object"; }
  function isNum(v) { return typeof v === "number" && isFinite(v); }
  /** 人やコートごとの中身は、形がちがうと画面が止まるので、読み込むときに直す */
  function repair(d) {
    Object.keys(d.courts).forEach(function (k) {
      var c = d.courts[k]; if (!isObj(c)) return;
      c.top = Array.isArray(c.top) ? c.top.filter(function (t) { return isObj(t) && isNum(t.score); }) : [];
    });
    Object.keys(d.cards).forEach(function (id) {
      if (!isObj(d.cards[id])) d.cards[id] = { met: false, exp: 0 };
      else if (!isNum(d.cards[id].exp)) d.cards[id].exp = 0;
    });
    Object.keys(d.triviaSeen).forEach(function (id) {
      var n = d.triviaSeen[id]; if (!isNum(n) || n < 0 || Math.floor(n) !== n) d.triviaSeen[id] = 0;
    });
    return d;
  }

  var Store = {
    data: null,
    load: function () {
      var d = defaults();
      try {
        var raw = localStorage.getItem(KEY);
        if (raw) d = merge(d, JSON.parse(raw));
      } catch (e) { /* 壊れていたら初期値 */ }
      repair(d);
      if (!d.settings.soundSet) d.settings.sound = true;
      Store.data = d;
      return d;
    },
    /** サウンドの切り替え（本人が選んだ印も残す） */
    setSound: function (on) {
      Store.data.settings.sound = !!on; Store.data.settings.soundSet = true;
      Store.save();
    },
    save: function () {
      try { localStorage.setItem(KEY, JSON.stringify(Store.data)); } catch (e) { /* 容量不足などは無視 */ }
    },
    reset: function () {
      var keep = Store.data ? Store.data.settings : null;
      try { localStorage.removeItem(KEY); } catch (e) { /* */ }
      Store.data = defaults();
      if (keep) Store.data.settings = keep;   // 音などの設定は残す
      Store.save();
    },
    card: function (id) {
      var c = Store.data.cards[id];
      if (!c) { c = Store.data.cards[id] = { met: false, exp: 0 }; }
      return c;
    }
  };
  window.Store = Store;
})();
