/* OKI – czyste obliczenia, bez ekranu i bez zapisu danych. Testy: test/oki-core.test.js
   Podstawa prawna: ustawa z 3 lipca 2026 r. o osobistych kontach inwestycyjnych (Dz.U. 2026 poz. 1098). */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) module.exports = factory();
    else root.OKICore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
    const DAY = 86400000;
    const toMs = d => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10));
    const toDate = ms => new Date(ms).toISOString().slice(0, 10);
    const addDays = (d, n) => toDate(toMs(d) + n * DAY);
    const r2 = n => Math.round((n + Number.EPSILON) * 100) / 100;

    function defaults() {
        const ins = (ticker, name, kind, sector, target, inEtf) => ({
            ticker, name, kind, sector, target, inPlan: true, paused: false, fractional: false,
            yieldPct: null, growthPct: null, qualified: 'tak', inEtf, etfWeight: null, yahoo: ticker + '.WA'
        });
        return {
            v: 1,
            settings: {
                name: 'OKI HYBRID 2057', startYear: 2027, years: 30, openDate: '', birthYear: null,
                monthly: 250, monthlyMax: 300, totalReturn: 7.5, dividendYield: 4.5, inflation: 2.5,
                threshold: 95, mode: 1, mixReinvest: 50, staged: true,
                feePct: 0, feeMin: 0, minOrder: 0,
                otherInvest: 0, otherSavings: 0,
                alerts: [80, 90, 95, 100, 105], maxStock: 15, maxSector: 30, maxDrift: 10, staleDays: 5
            },
            limits: { 2027: { limit: 100000, sub: 25000, rate: 0.85 } },
            instruments: [
                ins('ETFBDIVPL', 'BETA ETF Dywidenda Plus', 'etf', 'ETF', 60, null),
                ins('ABS', 'Asseco Business Solutions', 'akcja', 'Informatyka', 10, true),
                ins('GPW', 'Giełda Papierów Wartościowych', 'akcja', 'Finanse', 10, true),
                ins('NWG', 'Newag', 'akcja', 'Przemysł', 10, null),
                ins('DVL', 'Develia', 'akcja', 'Nieruchomości', 5, true),
                ins('KTY', 'Grupa Kęty', 'akcja', 'Przemysł', 5, true)
            ],
            // ostatni etap = proporcje docelowe z listy instrumentów
            stages: [
                { upTo: 5000, w: { ETFBDIVPL: 80, ABS: 10, GPW: 10 } },
                { upTo: 15000, w: { ETFBDIVPL: 70, ABS: 10, GPW: 10, NWG: 10 } },
                { upTo: 30000, w: { ETFBDIVPL: 65, ABS: 10, GPW: 10, NWG: 10, DVL: 5 } }
            ],
            tx: [], announced: [], prices: {}, priceHist: {}, divHist: {}, accounts: {}, sim: null
        };
    }

    const ORDER = { deposit: 0, adjust: 1, dividend: 2, sell: 3, buy: 4, fee: 5, tax: 6, withdraw: 7 };
    const sortTx = tx => tx.slice().sort((a, b) => a.date.localeCompare(b.date) || ORDER[a.type] - ORDER[b.type] || String(a.id).localeCompare(String(b.id)));

    // wpływ transakcji na gotówkę; kwota zakupu/sprzedaży bez prowizji, prowizja osobno
    function cashDelta(t) {
        const a = +t.amount || 0, fee = +t.fee || 0;
        switch (t.type) {
            case 'deposit': return a;
            case 'withdraw': return -a;
            case 'buy': return -(a + fee);
            case 'sell': return a - fee;
            case 'dividend': return a - (+t.tax || 0);   // amount = brutto
            case 'fee': case 'tax': return -a;
            case 'adjust': return a;                     // może być ujemna
        }
        return 0;
    }

    // stan rachunku na koniec dnia `until` (domyślnie: wszystkie transakcje)
    function ledger(tx, until) {
        const s = { cash: 0, deposits: 0, withdrawals: 0, withdrawnDiv: 0, reinvested: 0, divGross: 0, divNet: 0, fees: 0, taxes: 0,
                    realized: 0, pos: {}, divBy: {}, errors: [], minCash: 0 };
        for (const t of sortTx(tx)) {
            if (until && t.date > until) break;
            s.cash += cashDelta(t);
            const p = t.ticker ? (s.pos[t.ticker] ||= { units: 0, cost: 0 }) : null;
            const a = +t.amount || 0, fee = +t.fee || 0, u = +t.units || 0;
            if (t.type === 'deposit') s.deposits += a;
            else if (t.type === 'withdraw') { s.withdrawals += a; s.withdrawnDiv += Math.min(+t.fromDiv || 0, a); }
            else if (t.type === 'buy') { p.units += u; p.cost += a + fee; s.fees += fee; s.reinvested += Math.min(+t.fromDiv || 0, a + fee); }
            else if (t.type === 'sell') {
                if (u > p.units + 1e-8) s.errors.push({ id: t.id, kind: 'units', msg: `${t.date}: sprzedaż ${u} ${t.ticker}, a na koncie było ${+p.units.toFixed(6)}` });
                const part = p.units > 0 ? Math.min(1, u / p.units) : 0, c = p.cost * part;
                s.realized += a - fee - c; p.cost -= c; p.units = Math.max(0, p.units - u); s.fees += fee;
                if (p.units < 1e-9) { p.units = 0; p.cost = 0; }
            }
            else if (t.type === 'dividend') { const net = a - (+t.tax || 0); s.divGross += a; s.divNet += net; s.taxes += +t.tax || 0; if (t.ticker) s.divBy[t.ticker] = (s.divBy[t.ticker] || 0) + net; }
            else if (t.type === 'fee') s.fees += a;
            else if (t.type === 'tax') s.taxes += a;
            if (s.cash < -0.005) s.errors.push({ id: t.id, kind: 'cash', msg: `${t.date}: gotówka spada do ${s.cash.toFixed(2)} zł` });
            s.minCash = Math.min(s.minCash, s.cash);
        }
        s.cash = r2(s.cash);
        s.divPool = r2(s.divNet - s.withdrawnDiv - s.reinvested);   // dywidendy pozostawione na OKI
        return s;
    }

    // wycena bieżąca; brak ceny => pozycja liczona po koszcie i oznaczona
    function valuation(state) {
        const L = ledger(state.tx), rows = [];
        let invested = 0, cost = 0, missing = [];
        const list = state.instruments.slice();
        for (const k in L.pos) if (!list.some(i => i.ticker === k)) list.push({ ticker: k, name: k, kind: 'akcja', sector: '', target: 0, inPlan: false, qualified: 'nieznane' });
        for (const i of list) {
            const p = L.pos[i.ticker] || { units: 0, cost: 0 };
            const q = state.prices[i.ticker] || null, price = q ? q.price : null;
            const value = p.units ? (price != null ? p.units * price : p.cost) : 0;
            if (p.units && price == null) missing.push(i.ticker);
            invested += value; cost += p.cost;
            rows.push({ i, units: p.units, cost: p.cost, avg: p.units ? p.cost / p.units : null, price, quote: q, value, noPrice: !!p.units && price == null,
                        pl: value - p.cost, plPct: p.cost ? (value / p.cost - 1) * 100 : null, div: L.divBy[i.ticker] || 0 });
        }
        const total = invested + L.cash;
        const w = targetWeights(state, total);
        for (const r of rows) { r.share = invested ? r.value / invested * 100 : 0; r.target = w[r.i.ticker] || 0; r.drift = r.share - r.target; }
        const profit = total + L.withdrawals - L.deposits;
        const qualified = rows.reduce((s, r) => s + (r.i.qualified === 'nie' ? 0 : r.value), 0) + Math.max(0, L.cash);
        return { L, rows, invested, cost, total, qualified, notQualified: total - qualified, profit, profitPct: L.deposits ? profit / L.deposits * 100 : null, missing };
    }

    function stageIndex(state, value) {
        if (!state.settings.staged) return state.stages.length;
        const i = state.stages.findIndex(s => value < s.upTo);
        return i < 0 ? state.stages.length : i;
    }
    // wagi w % dla bieżącego etapu, znormalizowane do 100 wśród instrumentów w planie
    function targetWeights(state, value) {
        const st = state.stages[stageIndex(state, value)], w = {};
        let sum = 0;
        for (const i of state.instruments) if (i.inPlan) { w[i.ticker] = Math.max(0, +(st ? st.w[i.ticker] : i.target) || 0); sum += w[i.ticker]; }
        for (const k in w) w[k] = sum ? w[k] / sum * 100 : 0;
        return w;
    }

    function orderFee(s, amount) { return amount > 0 ? r2(Math.max(amount * (s.feePct || 0) / 100, s.feeMin || 0)) : 0; }

    /* Asystent: kupuje kolejno najbardziej niedoważone (w zł). Gdy na najbardziej niedoważony nie starcza
       na całą jednostkę, gotówka czeka – nie jest rozpraszana na mniej potrzebne pozycje. */
    function assistant(state, budget) {
        const v = valuation(state), s = state.settings;
        const w = targetWeights(state, v.invested + budget), base = v.invested + budget;
        const val = {}, bought = {}, steps = [], skipped = [];
        v.rows.forEach(r => { val[r.i.ticker] = r.value; });
        let left = budget, wait = null;
        const cand = state.instruments.filter(i => i.inPlan && !i.paused && w[i.ticker] > 0);
        const done = new Set();
        while (left > 0.005) {
            const next = cand.filter(i => !done.has(i.ticker)).map(i => ({ i, gap: base * w[i.ticker] / 100 - (val[i.ticker] || 0) }))
                .filter(x => x.gap > 0.005).sort((a, b) => b.gap - a.gap)[0];
            if (!next) break;
            const { i, gap } = next, q = state.prices[i.ticker];
            done.add(i.ticker);
            if (!q || !(q.price > 0)) { skipped.push({ ticker: i.ticker, why: 'brak ceny' }); break; }   // nie wydawaj na mniej potrzebne, gdy nie znasz ceny tego
            const price = q.price;
            const afford = i.fractional
                ? Math.floor((left - orderFee(s, left)) / price * 10000) / 10000
                : (() => { let n = Math.floor(left / price); while (n > 0 && n * price + orderFee(s, n * price) > left + 1e-9) n--; return n; })();
            const want = i.fractional ? Math.floor(gap / price * 10000) / 10000 : Math.round(gap / price);
            if (want <= 0) { skipped.push({ ticker: i.ticker, why: 'brakuje mniej niż pół jednostki' }); continue; }
            const units = Math.min(want, afford), amount = r2(units * price);
            if (units <= 0) { wait = { ticker: i.ticker, price, need: r2(price + orderFee(s, price) - left) }; break; }
            if (amount < (s.minOrder || 0)) {
                if (want > afford) { wait = { ticker: i.ticker, price, need: r2(s.minOrder - left), minOrder: true }; break; }
                skipped.push({ ticker: i.ticker, why: 'poniżej minimalnego zlecenia' }); continue;
            }
            const fee = orderFee(s, amount);
            steps.push({ ticker: i.ticker, name: i.name, units, price, amount, fee, gap: r2(gap) });
            left = r2(left - amount - fee); val[i.ticker] = (val[i.ticker] || 0) + amount; bought[i.ticker] = units;
            if (want > afford && !i.fractional) { wait = { ticker: i.ticker, price, need: r2(price + orderFee(s, price) - left) }; break; }
        }
        const inv = Object.values(val).reduce((a, b) => a + b, 0);
        const after = v.rows.map(r => ({ ticker: r.i.ticker, before: r.share, after: inv ? (val[r.i.ticker] || 0) / inv * 100 : 0, target: w[r.i.ticker] || 0 })).filter(x => x.after || x.target || x.before);
        // najbardziej niedoważony niezależnie od budżetu
        const top = cand.map(i => ({ ticker: i.ticker, name: i.name, gap: base * w[i.ticker] / 100 - (v.rows.find(r => r.i.ticker === i.ticker)?.value || 0) })).sort((a, b) => b.gap - a.gap)[0] || null;
        return { steps, left: r2(left), wait, skipped, after, top };
    }

    /* Limit i stawka dla roku. Wpisane oficjalnie => official. Inaczej: ostatni znany wpis,
       a od 2030 r. waloryzacja zakładaną inflacją, w dół do pełnych 100 zł (art. 26 ust. 5, art. 44). */
    function yearParams(limits, year, indexation) {
        if (limits[year]) return { ...limits[year], official: true };
        const known = Object.keys(limits).map(Number).filter(y => y < year).sort((a, b) => b - a)[0] ?? Math.min(...Object.keys(limits).map(Number));
        let { limit, sub, rate } = limits[known];
        for (let y = Math.max(known + 1, 2030); y <= year; y++) {
            limit = Math.floor(limit * (1 + indexation / 100) / 100 + 1e-9) * 100;
            sub = Math.floor(sub * (1 + indexation / 100) / 100 + 1e-9) * 100;
        }
        return { limit, sub, rate, official: false };
    }
    // stawka od 2028: 19% stopy referencyjnej NBP z 31.10 poprzedniego roku, w dół do 2 miejsc, min. 0,1% (art. 25)
    const rateFromNbp = ref => Math.max(0.1, Math.floor(ref * 0.19 * 100 + 1e-9) / 100);

    // podatek: najpierw część oszczędnościowa (podlimit), potem inwestycyjna, razem do wspólnego limitu (art. 26 ust. 2)
    function assetTax({ savings = 0, invest = 0, taxable = 0 }, p) {
        const e1 = Math.min(savings, p.sub, p.limit), e2 = Math.min(invest, Math.max(0, p.limit - e1));
        const base = savings + invest + taxable - e1 - e2;
        return { exempt: r2(e1 + e2), base: r2(base), tax: r2(base * p.rate / 100) };
    }

    // cena obowiązująca danego dnia: ostatnia znana nie późniejsza niż ten dzień
    function priceIndex(state) {
        const idx = {};
        const put = (t, d, p, real) => { const m = (idx[t] ||= {}); if (real || !m[d] || !m[d].real) m[d] = { p, real }; };
        for (const t of state.tx) if ((t.type === 'buy' || t.type === 'sell') && +t.units > 0) put(t.ticker, t.date, t.amount / t.units, false);
        for (const k in state.priceHist) for (const d in state.priceHist[k]) put(k, d, state.priceHist[k][d], true);
        const out = {};
        for (const k in idx) out[k] = Object.keys(idx[k]).sort().map(d => ({ d, ...idx[k][d] }));
        return out;
    }

    /* Średnia ustawowa (art. 23): suma wycen na koniec każdego dnia + ta część wpłat, której tego samego dnia
       odpowiadały wypłaty (ust. 4), podzielona przez liczbę dni posiadania OKI w roku. */
    function yearAverage(state, year, today) {
        const first = sortTx(state.tx)[0]?.date;
        const open = state.settings.openDate || first;
        if (!open || open.slice(0, 4) > String(year)) return null;
        const from = open > `${year}-01-01` ? open : `${year}-01-01`;
        const yearEnd = `${year}-12-31`, to = today < yearEnd ? today : yearEnd;
        if (from > to) return null;
        const px = priceIndex(state), ptr = {}, last = {}, tx = sortTx(state.tx), nonQ = new Set(state.instruments.filter(i => i.qualified === 'nie').map(i => i.ticker));
        let ti = 0, cash = 0, units = {}, sumQ = 0, sumN = 0, addBack = 0, days = 0, estimated = 0, endQ = 0, endN = 0;
        const series = [];
        const step = d => {
            let dep = 0, wd = 0;
            while (ti < tx.length && tx[ti].date <= d) {
                const t = tx[ti++]; cash += cashDelta(t);
                if (t.type === 'buy') units[t.ticker] = (units[t.ticker] || 0) + +t.units;
                if (t.type === 'sell') units[t.ticker] = Math.max(0, (units[t.ticker] || 0) - +t.units);
                if (t.date === d) { if (t.type === 'deposit') dep += +t.amount; if (t.type === 'withdraw') wd += +t.amount; }
            }
            let q = Math.max(0, cash), n = 0, est = false;
            for (const k in units) if (units[k] > 0) {
                const L = px[k] || []; let j = ptr[k] ?? 0;
                while (j < L.length && L[j].d <= d) last[k] = L[j++];
                ptr[k] = j;
                const c = last[k];
                // notowanie sprzed ≤4 dni pokrywa weekend i święto; starsze = szacunek
                if (!c || !c.real || toMs(d) - toMs(c.d) > 4 * DAY) est = true;
                const v = units[k] * (c ? c.p : 0);
                if (nonQ.has(k)) n += v; else q += v;
            }
            return { q, n, est, pass: Math.min(dep, wd) };
        };
        // stan sprzed początku roku
        if (tx.length && tx[0].date < from) for (let d = tx[0].date; d < from; d = addDays(d, 1)) step(d);
        for (let d = from; d <= to; d = addDays(d, 1)) {
            const s = step(d);
            sumQ += s.q; sumN += s.n; addBack += s.pass; days++; if (s.est) estimated++;
            endQ = s.q; endN = s.n; series.push({ d, v: s.q + s.n });
        }
        const share = sumQ + sumN ? sumQ / (sumQ + sumN) : 1;
        const rest = Math.round((toMs(yearEnd) - toMs(to)) / DAY), all = days + rest;
        return {
            days, estimated, from, to,
            avg: (sumQ + sumN + addBack) / days, avgQ: (sumQ + addBack * share) / days, avgN: (sumN + addBack * (1 - share)) / days,
            // prognoza na koniec roku: bieżąca wartość przez pozostałe dni
            projQ: (sumQ + addBack * share + endQ * rest) / all, projN: (sumN + addBack * (1 - share) + endN * rest) / all,
            series
        };
    }

    // status wg progów
    const LEVELS = [
        { name: 'Zielony', icon: '🟢', color: 'var(--pos)', text: 'Kontynuuj inwestowanie' },
        { name: 'Żółty', icon: '🟡', color: 'var(--brass)', text: 'Zwiększ częstotliwość kontroli' },
        { name: 'Pomarańczowy', icon: '🟠', color: 'var(--amber)', text: 'Przygotuj się do wypłat' },
        { name: 'Niebieski', icon: '🔵', color: 'var(--blue)', text: 'Rozważ wstrzymanie wpłat i wypłacanie dywidend' },
        { name: 'Czerwony', icon: '🔴', color: 'var(--neg)', text: 'Sprawdź średnią roczną i potencjalny podatek' },
        { name: 'Czerwony', icon: '🔴', color: 'var(--neg)', text: 'Rozważ wypłatę nadwyżki' }
    ];
    function alertLevel(pct, th) { let i = 0; while (i < th.length && pct >= th[i]) i++; return { i, ...LEVELS[i] }; }

    /* Symulacja miesięczna. Całkowity zwrot zawiera dywidendę: wzrost kursu = zwrot − dywidenda.
       Faza 1: wpłaty, dywidendy reinwestowane w reinvest1 %. Po osiągnięciu progu faza 2: bez wpłat, reinvest2 %.
       Podatek od aktywów płaci właściciel spoza portfela, więc nie zmniejsza wartości konta. */
    function simulate(o) {
        const p = Object.assign({ start: 0, monthly: 250, years: 30, startYear: 2027, total: 7.5, dividend: 4.5, inflation: 2.5, indexation: 2.5,
            threshold: 95, reinvest1: 100, reinvest2: 0, skimAt: 105, feePct: 0, rate: null, limits: { 2027: { limit: 100000, sub: 25000, rate: 0.85 } }, startMonth: 1 }, o);
        const rt = Math.pow(1 + p.total / 100, 1 / 12) - 1, d = p.dividend / 100 / 12, g = rt - d, f = 1 - p.feePct / 100;
        let v = p.start, phase = 1, reached = null, hitMonth = null;
        const T = { deposits: p.start, div: 0, divOut: 0, divRe: 0, skim: 0, tax: 0, divOutReal: 0 }, rows = [];
        const months = Math.round(p.years * 12);
        let Y = null;
        for (let m = 0; m < months; m++) {
            const abs = p.startMonth - 1 + m, year = p.startYear + Math.floor(abs / 12), mon = abs % 12;
            const lp = yearParams(p.limits, year, p.indexation);
            if (p.rate != null && !lp.official) lp.rate = p.rate;
            if (!Y || Y.year !== year) Y = { year, limit: lp.limit, limitOfficial: lp.official, deposits: 0, div: 0, divOut: 0, divRe: 0, skim: 0, sum: 0, n: 0, tax: 0, phase };
            if (phase === 1 && v >= lp.limit * p.threshold / 100) { phase = 2; reached = year; hitMonth = m; }
            if (phase === 1) { v += p.monthly * f; Y.deposits += p.monthly; }
            const div = v * d, re = div * (phase === 1 ? p.reinvest1 : p.reinvest2) / 100;
            v = v * (1 + g) + re * f;
            Y.div += div; Y.divRe += re; Y.divOut += div - re;
            if (p.skimAt > 0 && v > lp.limit * p.skimAt / 100) { Y.skim += v - lp.limit; v = lp.limit; }
            if (phase === 1 && v >= lp.limit * p.threshold / 100) { phase = 2; reached = year; hitMonth = m + 1; }
            Y.sum += v; Y.n++;
            if (mon === 11 || m === months - 1) {
                Y.avg = Y.sum / Y.n; Y.tax = Math.max(0, Y.avg - lp.limit) * lp.rate / 100; Y.phase = phase;
                Y.value = v; Y.infl = Math.pow(1 + p.inflation / 100, (m + 1) / 12); Y.valueReal = v / Y.infl; Y.monthlyIncome = Y.divOut / Y.n;
                T.deposits += Y.deposits; T.div += Y.div; T.divOut += Y.divOut; T.divRe += Y.divRe; T.skim += Y.skim; T.tax += Y.tax; T.divOutReal += Y.divOut / Y.infl;
                Y.cumDeposits = T.deposits; Y.cumDivOut = T.divOut;
                rows.push(Y);
            }
        }
        const pay = rows.filter(r => r.phase === 2 && r.year > reached), last = rows[rows.length - 1];
        return { rows, totals: T, reached, hitMonth, value: v, valueReal: last ? last.valueReal : v,
                 avgIncome: pay.length ? pay.reduce((s, r) => s + r.divOut, 0) / pay.reduce((s, r) => s + r.n, 0) : 0,
                 avgIncomeReal: pay.length ? pay.reduce((s, r) => s + r.divOut / r.infl, 0) / pay.reduce((s, r) => s + r.n, 0) : 0,
                 lastIncome: last ? last.monthlyIncome : 0, lastIncomeReal: last ? last.monthlyIncome / last.infl : 0 };
    }

    const SCENARIOS = [
        { name: 'Pesymistyczny', total: 3, dividend: 2 }, { name: 'Ostrożny', total: 5, dividend: 3 },
        { name: 'Bazowy', total: 7.5, dividend: 4.5 }, { name: 'Optymistyczny', total: 10, dividend: 5.5 }
    ];

    // dywidenda na jednostkę z 12 miesięcy: z notowań, a gdy ich brak – z własnych wpływów
    function lastYearDps(state, ticker, today) {
        const from = addDays(today, -365), prevFrom = addDays(today, -730), h = state.divHist[ticker] || {};
        const sum = (a, b) => Object.keys(h).filter(d => d > a && d <= b).reduce((s, d) => s + h[d], 0);
        const dates = Object.keys(h).sort();
        if (dates.length) return { dps: sum(from, today), prev: sum(prevFrom, from), last: h[dates.at(-1)], lastDate: dates.at(-1), src: 'Yahoo' };
        const own = sortTx(state.tx).filter(t => t.type === 'dividend' && t.ticker === ticker && +t.units > 0);
        if (!own.length) return null;
        const l = own.at(-1);
        return { dps: own.filter(t => t.date > from).reduce((s, t) => s + t.amount / t.units, 0), prev: null, last: l.amount / l.units, lastDate: l.date, src: 'Twoje wpływy' };
    }
    function yieldOf(state, i, today) {
        if (i.yieldPct != null) return { pct: +i.yieldPct, src: 'Twoja prognoza' };
        const q = state.prices[i.ticker], d = lastYearDps(state, i.ticker, today);
        if (q && d && d.dps > 0) return { pct: d.dps / q.price * 100, src: 'ostatnie 12 mies.' };
        return { pct: +state.settings.dividendYield, src: 'założenie strategii' };
    }

    function risks(state, today) {
        const v = valuation(state), s = state.settings, out = [];
        const etf = v.rows.filter(r => r.i.kind === 'etf').reduce((a, r) => a + r.value, 0);
        const sect = {}; let incomplete = false;
        if (v.invested > 0) {
            for (const r of v.rows) {
                if (!(r.value > 0)) continue;
                if (r.i.kind === 'etf') continue;
                const indirect = etf && r.i.etfWeight != null ? etf * r.i.etfWeight / 100 : 0;
                if (etf && r.i.etfWeight == null && r.i.inEtf !== false) incomplete = true;
                const pct = (r.value + indirect) / v.invested * 100;
                if (pct > s.maxStock) out.push({ lvl: 'warn', t: `${r.i.ticker}: ekspozycja ${pct.toFixed(1).replace('.', ',')}% portfela przekracza ${s.maxStock}%${indirect ? ' (razem z udziałem w ETF-ie)' : ''}.` });
                sect[r.i.sector || 'brak sektora'] = (sect[r.i.sector || 'brak sektora'] || 0) + r.value;
            }
            for (const k in sect) { const pct = sect[k] / v.invested * 100; if (pct > s.maxSector) out.push({ lvl: 'warn', t: `Sektor ${k}: ${pct.toFixed(1).replace('.', ',')}% portfela, próg ${s.maxSector}%.` }); }
            for (const r of v.rows) if ((r.value || r.target) && Math.abs(r.drift) > s.maxDrift) out.push({ lvl: 'info', t: `${r.i.ticker}: udział ${r.share.toFixed(1).replace('.', ',')}% zamiast ${r.target.toFixed(1).replace('.', ',')}%.` });
            if (etf) {
                const dup = v.rows.filter(r => r.value > 0 && r.i.kind !== 'etf' && r.i.inEtf === true).map(r => r.i.ticker);
                if (dup.length) out.push({ lvl: 'info', t: `Te spółki są już w ETF-ie: ${dup.join(', ')}. Realna ekspozycja jest większa niż w tabeli.` });
            }
            if (incomplete) out.push({ lvl: 'info', t: 'Analiza koncentracji jest niepełna: brakuje wag spółek w ETF-ie. Możesz je wpisać w Ustawieniach.' });
        }
        for (const r of v.rows) {
            if (!r.units) continue;
            if (r.noPrice) out.push({ lvl: 'warn', t: `${r.i.ticker}: brak notowania, pozycja liczona po cenie zakupu.` });
            else if ((toMs(today) - toMs(toDate(r.quote.t))) / DAY > s.staleDays) out.push({ lvl: 'warn', t: `${r.i.ticker}: ostatnia cena z ${toDate(r.quote.t)}.` });
            const d = lastYearDps(state, r.i.ticker, today);
            if (d && d.src === 'Yahoo' && d.prev > 0) {
                if (d.dps === 0) out.push({ lvl: 'warn', t: `${r.i.ticker}: brak dywidendy w ostatnich 12 miesiącach, wcześniej była.` });
                else if (d.dps < d.prev * 0.95) out.push({ lvl: 'warn', t: `${r.i.ticker}: dywidenda z 12 miesięcy niższa niż rok wcześniej (${d.dps.toFixed(2).replace('.', ',')} zł wobec ${d.prev.toFixed(2).replace('.', ',')} zł).` });
            }
            if (r.i.qualified === 'nie') out.push({ lvl: 'warn', t: `${r.i.ticker}: bez zwolnienia OKI, cała wartość wchodzi do podstawy podatku.` });
            if (r.i.qualified === 'nieznane') out.push({ lvl: 'warn', t: `${r.i.ticker}: status zwolnienia OKI niepotwierdzony.` });
            if (r.i.fractional) out.push({ lvl: 'info', t: `${r.i.ticker}: masz włączone ułamki. Prawo ułamkowe to nie akcja, więc potwierdź u brokera, że korzysta ze zwolnienia OKI.` });
        }
        return out;
    }

    // prognoza wypłat: ubiegłoroczne daty z notowań + rok, kwota = ta sama na jednostkę
    function dividendForecast(state, today) {
        const L = ledger(state.tx), out = [], end = addDays(today, 365);
        for (const i of state.instruments) {
            const u = L.pos[i.ticker]?.units || 0; if (!u) continue;
            for (const d in state.divHist[i.ticker] || {}) {
                const nd = addDays(d, 365);
                if (nd <= today || nd > end) continue;
                if (state.announced.some(a => a.ticker === i.ticker && Math.abs(toMs(a.date) - toMs(nd)) < 75 * DAY)) continue;
                out.push({ ticker: i.ticker, date: nd, perUnit: state.divHist[i.ticker][d], units: u, amount: r2(u * state.divHist[i.ticker][d]) });
            }
        }
        return out.sort((a, b) => a.date.localeCompare(b.date));
    }

    return { defaults, ledger, valuation, targetWeights, stageIndex, assistant, orderFee, yearParams, rateFromNbp, assetTax, yearAverage, alertLevel,
             simulate, SCENARIOS, lastYearDps, yieldOf, risks, dividendForecast, sortTx, cashDelta, addDays, toDate, toMs, r2 };
});
