// node tests/storage.test.js ：保存データの読み込み（壊れた形を直す）
"use strict";
var H = require("./helper.js"), t = H.t, eq = H.eq, KEY = "ovmm_save_v1", box = {};
global.window = {};
global.localStorage = { getItem: function (k) { return k in box ? box[k] : null; }, setItem: function (k, v) { box[k] = String(v); }, removeItem: function (k) { delete box[k]; } };
require("../js/storage.js");
var S = global.window.Store;
function load(d) { box[KEY] = JSON.stringify(d); return S.load(); }

t("壊れた保存データ：courts.top・cards・triviaSeen を初期の形に直し、正しい分は残す", function () {
  var good = { score: 1200, date: "2026/12/24" };
  var d = load({ courts: { rookie: { plays: 2, best: 1200, top: [good, null, 5, "x", [], {}, { score: "900" }, { score: null }, { score: 0 }] }, regular: { top: "x" }, star: { top: { score: 1 } } },
    cards: { p1: null, p2: 7, p3: "x", p5: [], p8: { met: true, exp: "50" }, p11: { met: true }, p13: { met: true, exp: 30 } },
    triviaSeen: { p1: "a", p2: -1, p3: 1.5, p5: null, p8: {}, p11: 4, p13: 0 } });
  eq(d.courts.rookie.top, [good, { score: 0 }]); eq([d.courts.regular.top, d.courts.star.top], [[], []]); eq([d.courts.rookie.plays, d.courts.rookie.best], [2, 1200]);
  ["p1", "p2", "p3", "p5"].forEach(function (id) { eq(d.cards[id], { met: false, exp: 0 }, id); });
  eq([d.cards.p8, d.cards.p11, d.cards.p13], [{ met: true, exp: 0 }, { met: true, exp: 0 }, { met: true, exp: 30 }]);
  eq(d.triviaSeen, { p1: 0, p2: 0, p3: 0, p5: 0, p8: 0, p11: 4, p13: 0 });
  // 入れ物ごと壊れているとき・空のとき・JSON でないとき
  d = load({ courts: { rookie: 3, regular: null, star: [] }, cards: [], triviaSeen: "x" }); eq([d.courts.rookie.top, d.courts.regular.top, d.courts.star.top, d.cards, d.triviaSeen], [[], [], [], {}, {}]);
  box[KEY] = "{こわれた"; eq(S.load().courts.rookie.top, []);
});
H.done();
