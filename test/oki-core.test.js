const test = require('node:test'), assert = require('node:assert');
const C = require('../app/oki-core.js');
const near = (a, b, e = 0.01) => assert.ok(Math.abs(a - b) <= e, `${a} != ${b}`);
const st = (tx = [], prices = {}) => { const s = C.defaults(); s.tx = tx.map((t, i) => ({ id: 't' + i, ...t })); for (const k in prices) s.prices[k] = { price: prices[k], t: Date.UTC(2027, 5, 1) }; return s; };

test('gotówka, koszt i wynik; dywidenda nie jest wpłatą własną', () => {
    const s = st([
        { date: '2027-01-05', type: 'deposit', amount: 1000 },
        { date: '2027-01-06', type: 'buy', ticker: 'ABS', units: 10, amount: 800, fee: 2 },
        { date: '2027-03-01', type: 'dividend', ticker: 'ABS', units: 10, amount: 50, tax: 0 },
        { date: '2027-03-02', type: 'buy', ticker: 'GPW', units: 1, amount: 60, fee: 0, fromDiv: 40 },
        { date: '2027-03-03', type: 'withdraw', amount: 10, fromDiv: 10 },
        { date: '2027-04-01', type: 'sell', ticker: 'ABS', units: 5, amount: 450, fee: 1 }
    ], { ABS: 90, GPW: 60 });
    const v = C.valuation(s);
    near(v.L.cash, 1000 - 802 + 50 - 60 - 10 + 449); assert.equal(v.L.deposits, 1000);
    near(v.L.divPool, 0); near(v.L.reinvested, 40); near(v.L.withdrawnDiv, 10);
    near(v.rows.find(r => r.i.ticker === 'ABS').avg, 80.2); near(v.L.realized, 449 - 401);
    near(v.total, 627 + 450 + 60); near(v.profit, 1137 + 10 - 1000);
    assert.equal(v.L.errors.length, 0);
});
test('wykrywa sprzedaż ponad stan i ujemną gotówkę', () => {
    const e = C.ledger([{ id: 1, date: '2027-01-01', type: 'sell', ticker: 'ABS', units: 1, amount: 10 }, { id: 2, date: '2027-01-02', type: 'withdraw', amount: 50 }]).errors;
    assert.deepEqual(e.map(x => x.kind), ['units', 'cash']);
});
test('etapy portfela i wagi', () => {
    const s = st();
    assert.deepEqual([0, 4999, 5000, 15000, 29999, 30000].map(x => C.stageIndex(s, x)), [0, 0, 1, 2, 2, 3]);
    assert.equal(C.targetWeights(s, 100).ETFBDIVPL, 80); assert.equal(C.targetWeights(s, 40000).KTY, 5);
    s.settings.staged = false; assert.equal(C.targetWeights(s, 100).ETFBDIVPL, 60);
});
test('asystent czeka z gotówką, gdy nie stać na całą jednostkę', () => {
    const p = { ETFBDIVPL: 300, ABS: 85, GPW: 60, NWG: 100, DVL: 9, KTY: 900 };
    let a = C.assistant(st([], p), 250); assert.equal(a.steps.length, 0); assert.equal(a.left, 250); assert.equal(a.wait.ticker, 'ETFBDIVPL'); near(a.wait.need, 50);
    a = C.assistant(st([], p), 500); assert.equal(a.steps[0].ticker, 'ETFBDIVPL'); assert.equal(a.steps[0].units, 1);
    const spent = a.steps.reduce((s, x) => s + x.amount + x.fee, 0); near(spent + a.left, 500);
    const s = st([], p); s.settings.feeMin = 5; a = C.assistant(s, 302); assert.equal(a.steps.length, 0);
    const z = st([], p); z.instruments[0].paused = true; assert.ok(!C.assistant(z, 1000).steps.some(x => x.ticker === 'ETFBDIVPL'));
    const { ETFBDIVPL, ...noEtf } = p; a = C.assistant(st([], noEtf), 1000); assert.equal(a.steps.length, 0); assert.equal(a.skipped[0].why, 'brak ceny');
    const f = st([], p); f.instruments[0].fractional = true; near(C.assistant(f, 250).steps[0].amount, 200, 0.05);
});
test('limity: waloryzacja dopiero od 2030, w dół do 100 zł; oficjalny wpis wygrywa', () => {
    const L = C.defaults().limits;
    assert.equal(C.yearParams(L, 2029, 2.5).limit, 100000); assert.equal(C.yearParams(L, 2030, 2.5).limit, 102500);
    assert.equal(C.yearParams(L, 2031, 2.5).limit, 105000);   // 105 062,50 → 105 000
    L[2031] = { limit: 107000, sub: 26700, rate: 0.7 }; assert.equal(C.yearParams(L, 2031, 2.5).limit, 107000);
    assert.equal(C.rateFromNbp(4), 0.76); assert.equal(C.rateFromNbp(4.5), 0.85); assert.equal(C.rateFromNbp(0.1), 0.1);
});
test('podatek od nadwyżki i podlimit oszczędnościowy', () => {
    const p = { limit: 100000, sub: 25000, rate: 0.85 };
    assert.equal(C.assetTax({ invest: 150000 }, p).tax, 425); assert.equal(C.assetTax({ taxable: 40000 }, p).tax, 340);
    assert.equal(C.assetTax({ savings: 50000, invest: 80000 }, p).base, 30000); assert.equal(C.assetTax({ invest: 99000 }, p).tax, 0);
});
test('średnia ustawowa: dni posiadania, wpłata i wypłata tego samego dnia', () => {
    let s = st([{ date: '2027-01-01', type: 'deposit', amount: 1000 }, { date: '2027-01-11', type: 'deposit', amount: 1000 }]);
    let a = C.yearAverage(s, 2027, '2027-01-20'); assert.equal(a.days, 20); near(a.avg, 1500); assert.equal(a.estimated, 0);
    s = st([{ date: '2027-12-22', type: 'deposit', amount: 365 }]);
    a = C.yearAverage(s, 2027, '2028-02-01'); assert.equal(a.days, 10); near(a.avg, 365);
    s = st([{ date: '2027-01-01', type: 'deposit', amount: 100 }, { date: '2027-01-05', type: 'deposit', amount: 500 }, { date: '2027-01-05', type: 'withdraw', amount: 500 }]);
    near(C.yearAverage(s, 2027, '2027-01-10').avg, 150);
    // chwilowe przekroczenie nie tworzy podatku
    s = st([{ date: '2027-01-01', type: 'deposit', amount: 90000 }, { date: '2027-12-01', type: 'deposit', amount: 20000 }]);
    near(C.assetTax({ invest: C.yearAverage(s, 2027, '2027-12-31').avg }, s.limits[2027]).tax, 0);
    // następny rok zaczyna od stanu z poprzedniego
    near(C.yearAverage(s, 2028, '2028-01-31').avg, 110000);
});
test('średnia korzysta z historii cen, a bez niej jest szacunkiem', () => {
    const s = st([{ date: '2027-01-04', type: 'deposit', amount: 100 }, { date: '2027-01-04', type: 'buy', ticker: 'ABS', units: 1, amount: 100 }]);
    assert.equal(C.yearAverage(s, 2027, '2027-01-08').estimated, 5);
    s.priceHist.ABS = { '2027-01-04': 100, '2027-01-05': 110, '2027-01-06': 120, '2027-01-07': 130, '2027-01-08': 140 };
    const a = C.yearAverage(s, 2027, '2027-01-08'); assert.equal(a.estimated, 0); near(a.avg, 120);
});
test('symulacja: całkowity zwrot zawiera dywidendę', () => {
    const base = { limits: { 2027: { limit: 1e12, sub: 0, rate: 0 } }, skimAt: 0 };
    near(C.simulate({ ...base, start: 1000, monthly: 0, years: 1 }).value, 1075, 0.01);
    const x = C.simulate({ ...base, start: 1000, monthly: 0, years: 1, dividend: 0 }); near(x.value, 1075, 0.01);
    const o = C.simulate({ ...base, start: 1000, monthly: 0, years: 1, reinvest1: 0 }); near(o.value + o.totals.divOut, 1075, 2);
});
test('symulacja: próg, fazy i sumy', () => {
    const r = C.simulate({});
    assert.equal(r.rows.length, 30); assert.equal(r.rows.at(-1).year, 2056); assert.ok(r.reached > 2040);
    const y = r.rows.filter(q => q.year > r.reached); assert.ok(y.every(q => q.deposits === 0 && q.divRe === 0));
    assert.ok(r.rows.filter(q => q.year < r.reached).every(q => Math.abs(q.divOut) < 1e-6));
    near(r.totals.div, r.totals.divOut + r.totals.divRe); assert.ok(r.hitMonth * 250 === r.totals.deposits);
    assert.ok(C.simulate({ monthly: 300 }).reached < r.reached && r.reached < C.simulate({ monthly: 200 }).reached);
    const k = C.simulate({ total: 10, dividend: 3 }); assert.ok(k.totals.skim > 0);
});
test('progi ostrzeżeń', () => { const t = C.defaults().settings.alerts; assert.deepEqual([0, 79.9, 80, 90, 95, 100, 105].map(x => C.alertLevel(x, t).i), [0, 0, 1, 2, 3, 4, 5]); });
test('ryzyko: koncentracja i obniżka dywidendy', () => {
    const s = st([{ date: '2027-01-01', type: 'deposit', amount: 1000 }, { date: '2027-01-02', type: 'buy', ticker: 'ABS', units: 10, amount: 900 }], { ABS: 90 });
    s.divHist.ABS = { '2025-07-01': 5, '2026-07-01': 3 };
    const t = C.risks(s, '2027-06-01').map(x => x.t).join('\n'); assert.match(t, /przekracza 15%/); assert.match(t, /niższa niż rok wcześniej/); assert.match(t, /Sektor/);
});
