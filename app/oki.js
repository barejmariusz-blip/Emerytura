/* OKI HYBRID 2057 – ekran modułu. Obliczenia są w oki-core.js, dane w osobnym kluczu localStorage. */
const OKI = (() => {
    const C = OKICore, KEY = 'eMERYTURA_OKI_v1', BACKUP = 'eMERYTURA_KOPIA_przed_OKI', LIVE = 'eMERYTURA_OSTATNIE_WARTOSCI_v1';
    const $ = id => document.getElementById(id);
    const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const today = () => new Date().toLocaleDateString('sv');
    const num = v => { const n = parseFloat(String(v ?? '').replace(/[\s\u00a0]/g, '').replace(',', '.')); return isNaN(n) ? null : n; };
    const pln = (n, d = 2) => n == null || !isFinite(n) ? '–' : nf(Math.abs(n) < 0.005 ? 0 : n, d) + ' zł';
    const pct = (n, d = 1) => n == null || !isFinite(n) ? '–' : nf(n, d) + '%';
    const sgn = n => n >= 0 ? 'positive' : 'negative', plus = n => n > 0 ? '+' : '';
    const un = n => Number(n).toLocaleString('pl-PL', { maximumFractionDigits: 6 });
    const dpl = d => d ? d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4) : '–';
    const PAL = ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300'], GRAY = '#7f8da8';
    const TYPES = { deposit: 'Wpłata na OKI', withdraw: 'Wypłata z OKI', buy: 'Zakup', sell: 'Sprzedaż', dividend: 'Dywidenda', fee: 'Prowizja maklerska', tax: 'Podatek', adjust: 'Korekta salda' };
    const MODES = { 1: 'Budowanie kapitału', 2: 'Dochód pasywny', 3: 'Mieszany' };
    const VIEWS = { pulpit: 'Pulpit', portfel: 'Portfel', zakupy: 'Asystent zakupów', transakcje: 'Transakcje', dywidendy: 'Dywidendy', limit: 'Limit OKI', symulator: 'Symulator', ustawienia: 'Ustawienia' };

    // ===== dane =====
    let S, view = 'pulpit', form = null, busy = false, quoteErr = [], budget = null, divYear = null, loadFailed = false;
    function dump() { const o = {}; for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k !== BACKUP) o[k] = localStorage.getItem(k); } return o; }
    function merge(raw) {
        const d = C.defaults(), s = Object.assign({}, d, raw);
        s.settings = Object.assign({}, d.settings, raw.settings);
        s.limits = Object.assign({}, d.limits, raw.limits);
        return s;
    }
    function load() {
        const raw = localStorage.getItem(KEY);
        if (raw) {
            try { S = merge(JSON.parse(raw)); return; }
            catch (e) { console.error('OKI: uszkodzony zapis', e); loadFailed = true; localStorage.setItem(KEY + '_USZKODZONE', raw); }
        }
        // pierwsze uruchomienie: kopia dotychczasowych danych, zanim cokolwiek dopiszemy
        if (!localStorage.getItem(BACKUP)) { try { localStorage.setItem(BACKUP, JSON.stringify({ date: new Date().toISOString(), data: dump() })); } catch (e) { console.error(e); } }
        S = C.defaults(); save();
    }
    function save() { try { localStorage.setItem(KEY, JSON.stringify(S)); return true; } catch (e) { console.error(e); alert('Nie udało się zapisać danych OKI: ' + e.message); return false; } }
    const commit = msg => { const ok = save(); render(); renderOverview(); if (ok && msg) showToast(msg); };
    const color = t => { const i = S.instruments.findIndex(x => x.ticker === t); return i >= 0 && i < PAL.length ? PAL[i] : GRAY; };

    // ===== wspólne wyliczenia =====
    function limitInfo() {
        const v = C.valuation(S), t = today(), y = +t.slice(0, 4), s = S.settings;
        const p = C.yearParams(S.limits, Math.max(y, s.startYear), s.inflation), a = C.yearAverage(S, y, t);
        const now = v.total + s.otherInvest + s.otherSavings;
        const calc = (q, n) => C.assetTax({ invest: q + s.otherInvest, savings: s.otherSavings, taxable: n }, p);
        const avgAll = a ? a.avg + s.otherInvest + s.otherSavings : null;
        return { v, y, p, a, now, usage: now / p.limit * 100, avgAll, avgUsage: avgAll == null ? null : avgAll / p.limit * 100,
                 tax: a ? calc(a.avgQ, a.avgN) : null, proj: a ? calc(a.projQ, a.projN) : null, lvl: C.alertLevel(now / p.limit * 100, s.alerts) };
    }
    function simBase() {
        const s = S.settings;
        return { start: 0, monthly: s.monthly, years: s.years, startYear: s.startYear, total: s.totalReturn, dividend: s.dividendYield, inflation: s.inflation, indexation: s.inflation,
                 threshold: s.threshold, reinvest1: 100, reinvest2: 0, skimAt: 105, feePct: s.feePct, rate: S.limits[Math.max(...Object.keys(S.limits))].rate };
    }
    const simParams = () => Object.assign(simBase(), S.sim || {}, { limits: S.limits });
    // prognoza dla prawdziwego portfela: od jego dzisiejszej wartości
    function realForecast() {
        const v = C.valuation(S), t = today(), y = +t.slice(0, 4), started = y >= S.settings.startYear;
        const sy = started ? y : S.settings.startYear, sm = started ? +t.slice(5, 7) : 1, end = S.settings.startYear + S.settings.years;
        const years = Math.max(1 / 12, end - sy - (sm - 1) / 12);
        const others = S.settings.otherInvest + S.settings.otherSavings, lim = {};
        for (const k in S.limits) lim[k] = { ...S.limits[k], limit: Math.max(1000, S.limits[k].limit - others) };
        const r = C.simulate({ ...simBase(), limits: lim, start: v.total, startYear: sy, startMonth: sm, years, monthly: S.settings.mode === 2 ? 0 : S.settings.monthly });
        let when = null;
        if (r.hitMonth != null) { const m = sm - 1 + r.hitMonth; when = ['styczeń','luty','marzec','kwiecień','maj','czerwiec','lipiec','sierpień','wrzesień','październik','listopad','grudzień'][m % 12] + ' ' + (sy + Math.floor(m / 12)); }
        return { r, when };
    }
    function expectedDiv(v) { return v.rows.reduce((s, r) => s + r.value * C.yieldOf(S, r.i, today()).pct / 100, 0); }

    // ===== notowania =====
    async function refresh(silent) {
        if (busy) return; busy = true; quoteErr = [];
        const b = $('okiRefresh'); if (b) { b.disabled = true; b.textContent = '⏳ Pobieram…'; }
        try {
            if (!window.quotes) { quoteErr.push('notowania działają tylko w programie na Windows'); return; }
            const L = C.ledger(S.tx), list = S.instruments.filter(i => i.yahoo && (i.inPlan || L.pos[i.ticker]?.units)), first = C.sortTx(S.tx)[0]?.date, histKey = today() + '|' + (first || '');   // nowa najwcześniejsza transakcja = dociągnij historię
            await Promise.all(list.map(async i => {
                try {
                    const q = await window.quotes.get(i.yahoo);
                    if (!(q.price > 0)) throw new Error('brak ceny');
                    const fx = q.currency && q.currency !== 'PLN' ? await liveFx(q.currency, 'PLN') : 1, price = q.price * fx;
                    S.prices[i.ticker] = { price, t: q.time || Date.now(), src: 'Yahoo', chg: q.prevClose ? (q.price / q.prevClose - 1) * 100 : null };
                    (S.priceHist[i.ticker] ||= {})[C.toDate(q.time || Date.now())] = price;
                } catch (e) { quoteErr.push(i.ticker); console.error('OKI', i.ticker, e); }
                // historia zamknięć i dywidend raz dziennie
                if (window.quotes.history && S.histDay?.[i.ticker] !== histKey) try {
                    const h = await window.quotes.history(i.yahoo);
                    if (h.currency === 'PLN') {
                        if (first) for (const d in h.closes) if (d >= C.addDays(first, -7) && d < today()) (S.priceHist[i.ticker] ||= {})[d] = h.closes[d];
                        S.divHist[i.ticker] = Object.assign({}, S.divHist[i.ticker], h.dividends);
                        (S.histDay ||= {})[i.ticker] = histKey;
                    }
                } catch (e) { console.error('OKI historia', i.ticker, e); }
            }));
            save();
            if (!silent) showToast(quoteErr.length ? 'Bez notowania: ' + quoteErr.join(', ') : 'Notowania OKI zaktualizowane ✅');
        } finally { busy = false; if (!silent || (['pulpit', 'portfel', 'zakupy'].includes(view) && !editing())) render(); renderOverview(); }
    }
    const editing = () => { const a = document.activeElement; return a && $('okiContent')?.contains(a) && /INPUT|SELECT/.test(a.tagName); };

    // ===== elementy =====
    const tile = (l, val, sub = '', cls = '') => `<div class="summary-card"><h3>${l}</h3><div class="value ${cls}">${val}</div>${sub ? `<small>${sub}</small>` : ''}</div>`;
    const row = (l, v, cls = '') => `<div class="calc-row ${cls}"><span>${l}</span><span>${v}</span></div>`;
    const table = (h, rows, cls = '') => `<div class="oki-scroll"><table class="live-table ${cls}"><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.join('') || `<tr><td colspan="${h.length}" style="color:var(--muted)">Brak danych.</td></tr>`}</tbody></table></div>`;
    const fld = (label, html, hint = '') => `<label class="oki-f"><span>${label}${hint ? `<br><small>${hint}</small>` : ''}</span>${html}</label>`;
    const inp = (path, val, a = '') => `<input type="number" step="any" value="${val ?? ''}" ${a} onchange="OKI.set('${path}',this.value)">`;
    const box = (title, html, extra = '') => `<div class="calculation"><div class="oki-head"><h2>${title}</h2>${extra}</div>${html}</div>`;
    const legend = items => `<div class="oki-legend">${items.map(i => `<span><i style="background:${i.color}${i.dash ? ';height:0;border-top:2px dashed ' + i.color + ';background:none' : ''}"></i>${esc(i.name)}</span>`).join('')}</div>`;
    const short = n => Math.abs(n) >= 1e6 ? nf(n / 1e6, 1) + ' mln' : Math.abs(n) >= 1000 ? nf(n / 1000, Math.abs(n) < 10000 && n % 1000 ? 1 : 0) + ' tys.' : nf(n, 0);
    function ticks(max) { if (!(max > 0)) return [0, 1]; const p = Math.pow(10, Math.floor(Math.log10(max / 4))), s = [1, 2, 2.5, 5, 10].map(m => m * p).find(m => max / m <= 5); const o = []; for (let v = 0; v < max + s * .999; v += s) o.push(v); return o; }
    let cid = 0; const charts = {};
    // wspólny rysunek: linie albo słupki, jedna oś, podpowiedź przy kursorze
    function chart(title, labels, series, o = {}) {
        const id = 'okc' + (++cid % 200), W = 640, H = 260, L = 62, R = 14, T = 12, B = 28, n = labels.length;
        const max = Math.max(0, ...series.flatMap(s => s.v.filter(x => x != null))), tk = ticks(max), top = tk.at(-1);
        const bw = (W - L - R) / Math.max(1, n), x = i => o.bars ? L + bw * (i + .5) : n < 2 ? (L + W - R) / 2 : L + (W - L - R) * i / (n - 1), y = v => H - B - (H - T - B) * v / top;
        const every = Math.max(1, Math.ceil(n / 8));
        let g = tk.map(v => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" stroke="var(--line)"/><text x="${L - 8}" y="${y(v) + 4}" text-anchor="end">${short(v)}</text>`).join('');
        g += labels.map((l, i) => i % every ? '' : `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(l)}</text>`).join('');
        for (const s of series) {
            if (o.bars) s.v.forEach((v, i) => { if (v > 0) { const w = Math.min(24, bw - 2), h = H - B - y(v), r = Math.min(4, h, w / 2); g += `<path fill="${s.color}" d="M${x(i) - w / 2} ${H - B}v${-(h - r)}q0 ${-r} ${r} ${-r}h${w - 2 * r}q${r} 0 ${r} ${r}v${h - r}z"/>`; } });
            else { let d = '', pen = false; s.v.forEach((v, i) => { if (v == null) { pen = false; return; } d += (pen ? 'L' : 'M') + x(i).toFixed(1) + ' ' + y(v).toFixed(1); pen = true; }); g += `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" ${s.dash ? 'stroke-dasharray="6 5"' : ''}/>`; if (n < 3) g += s.v.map((v, i) => v == null ? '' : `<circle cx="${x(i)}" cy="${y(v)}" r="4" fill="${s.color}"/>`).join(''); }
        }
        charts[id] = { labels, series, x, L, R, W, n, H, T, B };
        return `<figure class="oki-chart"><figcaption>${title}</figcaption>${series.length > 1 ? legend(series) : ''}<div style="position:relative"><svg id="${id}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(title)}" onmousemove="OKI.hover(event,'${id}')" onmouseleave="OKI.hover(null,'${id}')">${g}<line class="cross" y1="${T}" y2="${H - B}" stroke="var(--muted)" visibility="hidden"/></svg><div class="oki-tip" id="${id}t"></div></div></figure>`;
    }
    function hover(e, id) {
        const c = charts[id], svg = $(id), tip = $(id + 't'), cr = svg?.querySelector('.cross'); if (!c || !svg) return;
        if (!e || !c.n) { tip.style.display = 'none'; cr.setAttribute('visibility', 'hidden'); return; }
        const b = svg.getBoundingClientRect(), mx = (e.clientX - b.left) / b.width * c.W;
        let i = 0; for (let k = 1; k < c.n; k++) if (Math.abs(c.x(k) - mx) < Math.abs(c.x(i) - mx)) i = k;
        cr.setAttribute('x1', c.x(i)); cr.setAttribute('x2', c.x(i)); cr.setAttribute('visibility', 'visible');
        tip.innerHTML = `<strong>${esc(c.labels[i])}</strong>` + c.series.map(s => `<div><i style="background:${s.color}"></i>${esc(s.name)}: <b>${pln(s.v[i], 0)}</b></div>`).join('');
        tip.style.display = 'block'; const px = c.x(i) / c.W * b.width;
        tip.style.left = (px > b.width / 2 ? px - tip.offsetWidth - 12 : px + 12) + 'px';
    }
    function donut(title, parts) {
        const sum = parts.reduce((s, p) => s + p.v, 0); let a = -Math.PI / 2, g = '';
        if (!sum) return `<figure class="oki-chart"><figcaption>${title}</figcaption><p class="oki-note">Pojawi się po pierwszym zakupie.</p></figure>`;
        for (const p of parts) if (p.v > 0) {
            const f = p.v / sum;
            if (f > .9999) g += `<circle cx="90" cy="90" r="62" fill="none" stroke="${p.color}" stroke-width="28"><title>${esc(p.name)} 100%</title></circle>`;
            else { const b = a + f * 2 * Math.PI, P = (r, t) => `${90 + r * Math.cos(t)} ${90 + r * Math.sin(t)}`, l = f > .5 ? 1 : 0; g += `<path d="M${P(76, a)}A76 76 0 ${l} 1 ${P(76, b)}L${P(48, b)}A48 48 0 ${l} 0 ${P(48, a)}Z" fill="${p.color}" stroke="var(--panel)" stroke-width="2"><title>${esc(p.name)} ${pct(f * 100)}</title></path>`; a = b; }
        }
        return `<figure class="oki-chart oki-donut"><figcaption>${title}</figcaption><div><svg viewBox="0 0 180 180" role="img" aria-label="${title}">${g}</svg><div class="oki-legend col">${parts.filter(p => p.v > 0).map(p => `<span><i style="background:${p.color}"></i>${esc(p.name)} <b>${pct(p.v / sum * 100)}</b></span>`).join('')}</div></div></figure>`;
    }
    const gauge = (val, lvl, th) => `<div class="oki-gauge" role="img" aria-label="Wykorzystanie limitu ${pct(val)}"><div style="width:${Math.min(100, val / 1.2)}%;background:${lvl.color}"></div>${th.map(t => `<i style="left:${t / 1.2}%" title="${t}%"></i>`).join('')}</div>`;

    // ===== widoki =====
    const V = {
        pulpit() {
            const I = limitInfo(), { v, p } = I, s = S.settings, y = String(I.y), f = realForecast(), exp = expectedDiv(v), L = v.L;
            const divY = S.tx.filter(t => t.type === 'dividend' && t.date.startsWith(y)).reduce((a, t) => a + t.amount - (t.tax || 0), 0);
            const st = C.stageIndex(S, v.total), left = Math.max(0, p.limit * s.threshold / 100 - I.now), est = v.missing.length ? 'część pozycji po cenie zakupu' : '';
            const reached = I.now >= p.limit * s.threshold / 100;
            let h = '';
            if (!S.tx.length) h += `<div class="info-box"><strong>Zacznij od wpłaty.</strong> Dodaj pierwszą w zakładce Transakcje, a potem asystent podpowie zakup. <button class="btn save" onclick="OKI.newTx('deposit')">Dodaj wpłatę</button></div>`;
            if (reached && s.mode === 1) h += `<div class="info-box"><strong>Portfel osiągnął ${pct(s.threshold, 0)} limitu.</strong> Możesz przejść w tryb dochodu pasywnego: bez nowych wpłat, dywidendy do wypłaty. <button class="btn save" onclick="OKI.confirmMode2()">Przejdź w tryb 2</button></div>`;
            h += `<div class="summary">${tile('Wartość portfela OKI', pln(v.total), est)}${tile('Zysk / strata', plus(v.profit) + pln(v.profit), pct(v.profitPct) + ' własnych wpłat', sgn(v.profit))}${tile('Własne wpłaty', pln(L.deposits), L.withdrawals ? 'wypłacono łącznie ' + pln(L.withdrawals) : '')}${tile('Dostępna gotówka', pln(L.cash))}</div>`;
            h += `<div class="calculation"><div class="oki-head"><h2>Limit OKI</h2><strong>${I.lvl.icon} ${I.lvl.name}: ${I.lvl.text.toLowerCase()}</strong></div>${gauge(I.usage, I.lvl, s.alerts)}
                ${row('Limit zwolnienia ' + Math.max(I.y, s.startYear) + (p.official ? '' : ' (prognoza)'), pln(p.limit, 0))}${row('Wykorzystanie limitu dziś', pct(I.usage))}${row('Średnia wartość aktywów w ' + I.y + ' r.' + (I.a?.estimated ? ' (szacunek)' : ''), I.a ? pln(I.avgAll) : '–')}
                ${row(`Do progu ${pct(s.threshold, 0)} limitu brakuje`, pln(left))}${row('Szacowany start wypłat dywidend', reached ? 'próg osiągnięty' : f.when || `nie w ciągu ${s.years} lat przy tych założeniach`)}</div>`;
            h += `<div class="oki-2">${box('Dywidendy', row('Otrzymane łącznie', pln(L.divNet)) + row('Otrzymane w ' + y + ' r.', pln(divY)) + row('Przeznaczone na zakupy', pln(L.reinvested)) + row('Wypłacone poza OKI', pln(L.withdrawnDiv)) + row('Pozostawione na OKI', pln(L.divPool)) + row('Prognoza na 12 miesięcy', '~' + pln(exp)) + row('Prognoza średnio na miesiąc', '~' + pln(exp / 12)))}
                ${box('Strategia', row('Etap portfela', s.staged ? `${st + 1} z ${S.stages.length + 1} (${S.stages[st] ? 'do ' + pln(S.stages[st].upTo, 0) : 'docelowy'})` : 'od razu proporcje docelowe') + row('Tryb', `${s.mode}. ${MODES[s.mode]}`) + `<div class="oki-btns" style="margin-top:14px">${[1, 2, 3].map(m => `<button class="btn ${s.mode === m ? 'save' : ''}" aria-pressed="${s.mode === m}" onclick="OKI.mode(${m})">${m}. ${MODES[m]}</button>`).join('')}</div>`
                    + (s.mode === 3 ? fld(`Reinwestuj ${s.mixReinvest}% dywidend, wypłać ${100 - s.mixReinvest}%`, `<input type="range" min="0" max="100" step="5" value="${s.mixReinvest}" onchange="OKI.set('settings.mixReinvest',this.value)">`) : '')
                    + `<p class="oki-note">${s.mode === 1 ? 'Wpłacasz regularnie, a dywidendy przeznaczasz na kolejne zakupy.' : s.mode === 2 ? 'Planowane wpłaty są wstrzymane. Do wypłaty z dywidend: ' + pln(L.divPool) + '.' : 'Do wypłaty z dywidend: ' + pln(Math.max(0, L.divPool) * (100 - s.mixReinvest) / 100) + '. Wpłaty możesz wznowić po waloryzacji limitu.'}</p>`)}</div>`;
            const R = C.risks(S, today());
            if (L.errors.length) h += box('Do poprawy w transakcjach', L.errors.map(e => row(esc(e.msg), `<button class="btn" onclick="OKI.editTx('${e.id}')">Popraw</button>`)).join(''));
            h += box('Kontrola ryzyka', R.length ? R.map(x => `<div class="oki-risk">${x.lvl === 'warn' ? '⚠️' : 'ℹ️'} ${esc(x.t)}</div>`).join('') : `<p class="oki-note">${v.invested ? 'Brak ostrzeżeń.' : 'Ostrzeżenia pojawią się po pierwszych zakupach.'}</p>`);
            const a = I.a;
            if (a && a.series.length > 1) { const st2 = Math.max(1, Math.ceil(a.series.length / 120)), pts = a.series.filter((_, i) => i % st2 === 0 || i === a.series.length - 1); h += box('Portfel w ' + I.y + ' r.', chart('Wartość portfela na koniec dnia', pts.map(q => dpl(q.d).slice(0, 5)), [{ name: 'Wartość', color: PAL[0], v: pts.map(q => q.v) }, { name: 'Własne wpłaty', color: PAL[2], v: pts.map(q => C.ledger(S.tx, q.d).deposits) }])); }
            return h;
        },

        portfel() {
            const v = C.valuation(S), t = today();
            const rows = v.rows.filter(r => r.units || r.i.inPlan || r.div).map(r => {
                const d = C.lastYearDps(S, r.i.ticker, t), y = C.yieldOf(S, r.i, t), q = r.quote;
                return `<tr><td><strong><i class="oki-dot" style="background:${color(r.i.ticker)}"></i>${esc(r.i.ticker)}</strong><br><small>${esc(r.i.name)}${r.i.inPlan ? r.i.paused ? ' · zakupy wstrzymane' : '' : ' · poza planem'}</small></td>
                    <td>${un(r.units)}</td><td>${pln(r.avg)}</td>
                    <td><input class="oki-price" type="text" value="${r.price != null ? nf(r.price) : ''}" placeholder="wpisz" title="Cena w zł. Wpisz ręcznie, gdy brakuje notowania." onchange="OKI.price('${esc(r.i.ticker)}',this.value)"><br><small>${q ? esc(q.src) + ' ' + dpl(C.toDate(q.t)) : 'brak notowania'}${q?.chg != null ? ` <span class="${sgn(q.chg)}">${plus(q.chg)}${pct(q.chg)}</span>` : ''}</small></td>
                    <td>${pln(r.cost)}</td><td>${pln(r.value)}${r.noPrice ? '<br><small class="negative">po cenie zakupu</small>' : ''}</td><td class="${r.units ? sgn(r.pl) : ''}">${r.units ? plus(r.pl) + pln(r.pl) + '<br><small>' + plus(r.plPct) + pct(r.plPct) + '</small>' : '–'}</td>
                    <td>${pct(r.share)}</td><td>${pct(r.target)}</td><td>${v.invested ? plus(r.drift) + nf(r.drift, 1) + ' p.p.' : '–'}</td>
                    <td>${d ? pln(d.last) + `<br><small>${dpl(d.lastDate)}</small>` : '–'}</td><td>${pln(r.div)}</td><td>${pct(y.pct)}<br><small>${y.src}</small></td><td>${r.units ? '~' + pln(r.value * y.pct / 100) : '–'}</td>
                    <td>${{ tak: '✅ tak', nie: '⛔ nie', nieznane: '❔ sprawdź' }[r.i.qualified]}</td></tr>`;
            });
            const w = v.rows.map(r => ({ name: r.i.ticker, color: color(r.i.ticker), v: r.value })), g = v.rows.map(r => ({ name: r.i.ticker, color: color(r.i.ticker), v: r.i.inPlan ? r.i.target : 0 }));
            return box('Posiadane instrumenty', table(['Instrument', 'Jednostki', 'Śr. cena zakupu', 'Cena', 'Koszt', 'Wartość', 'Zysk / strata', 'Udział', 'Cel etapu', 'Odchylenie', 'Ostatnia dywidenda / szt.', 'Otrzymane dywidendy', 'Stopa dywidendy', 'Dywidenda / rok', 'Zwolnienie OKI'], rows, 'oki-wide')
                + `<p class="oki-note">Gotówka: ${pln(v.L.cash)}. Udziały liczone są od wartości instrumentów, bez gotówki.</p>`) + box('Struktura portfela', `<div class="oki-2">${donut('Teraz', w)}${donut('Docelowo', g)}</div>`);
        },

        zakupy() {
            const v = C.valuation(S), s = S.settings, dep = s.mode === 2 ? 0 : s.monthly;
            const b = budget ?? (v.L.cash >= 1 ? v.L.cash : dep), a = C.assistant(S, Math.max(0, b)), noPrice = a.skipped.filter(x => x.why === 'brak ceny');
            let h = `<div class="oki-form">${fld('Budżet zakupów (zł)', `<input type="number" min="0" step="any" value="${C.r2(b)}" onchange="OKI.budget(this.value)">`, v.L.cash >= 1 ? `na koncie: ${pln(v.L.cash)}` : 'planowana wpłata miesięczna')}<div class="oki-btns"><button class="btn" onclick="OKI.budget(${v.L.cash})">Gotówka</button><button class="btn" onclick="OKI.budget(${C.r2(v.L.cash + dep)})">Gotówka + wpłata ${pln(dep, 0)}</button></div></div>`;
            if (a.top) h += row('Najbardziej niedoważony', `<strong>${esc(a.top.ticker)}</strong> (do celu brakuje ${pln(Math.max(0, a.top.gap))})`);
            h += table(['Kupno', 'Jednostki', 'Cena', 'Kwota', 'Prowizja', ''], a.steps.map(x => `<tr><td><strong>${esc(x.ticker)}</strong><br><small>${esc(x.name)}</small></td><td>${un(x.units)}</td><td>${pln(x.price)}</td><td>${pln(x.amount)}</td><td>${pln(x.fee)}</td><td><button class="btn" onclick="OKI.newTx('buy',{ticker:'${esc(x.ticker)}',units:${x.units},price:${x.price},fee:${x.fee}})">Wpisz jako zakup</button></td></tr>`));
            h += row('Zostaje gotówki', pln(a.left), 'subtotal');
            if (a.wait) h += `<div class="info-box"><strong>${esc(a.wait.ticker)}: poczekaj z gotówką.</strong> ${a.wait.minOrder ? 'Do minimalnej wartości zlecenia' : `Jedna sztuka kosztuje ${pln(a.wait.price)}, do ${a.steps.some(x => x.ticker === a.wait.ticker) ? 'kolejnej' : 'zakupu'}`} brakuje ${pln(a.wait.need)}${dep ? `, czyli ${Math.max(1, Math.ceil(a.wait.need / dep))} mies. przy wpłacie ${pln(dep, 0)}` : ''}.</div>`;
            if (noPrice.length) h += `<div class="info-box"><strong>Brak ceny: ${noPrice.map(x => esc(x.ticker)).join(', ')}.</strong> Odśwież notowania albo wpisz cenę w zakładce Portfel.</div>`;
            if (a.after.some(x => x.after)) h += '<h3>Proporcje po zakupie</h3>' + table(['Instrument', 'Teraz', 'Po zakupie', 'Cel etapu'], a.after.map(x => `<tr><td>${esc(x.ticker)}</td><td>${pct(x.before)}</td><td><strong>${pct(x.after)}</strong></td><td>${pct(x.target)}</td></tr>`));
            return box('Asystent zakupów', h + '<p class="oki-note">To podpowiedź wynikająca z Twoich proporcji. Program nie składa zleceń i nie proponuje sprzedaży przy zmianie etapu.</p>');
        },

        transakcje() {
            const L = C.ledger(S.tx), bad = new Set(L.errors.map(e => e.id));
            const rows = C.sortTx(S.tx).reverse().map(t => { const d = C.cashDelta(t); return `<tr ${bad.has(t.id) ? 'style="background:rgba(236,106,97,.12)"' : ''}><td>${dpl(t.date)}</td><td>${TYPES[t.type]}</td><td>${esc(t.ticker || '')}</td><td>${t.units ? un(t.units) : ''}</td><td>${t.units ? pln(t.amount / t.units) : ''}</td><td class="${sgn(d)}">${plus(d)}${pln(d)}${t.fee ? `<br><small>w tym prowizja ${pln(t.fee)}</small>` : ''}${t.fromDiv ? `<br><small>z dywidend ${pln(t.fromDiv)}</small>` : ''}</td><td>${esc(t.note)}</td><td class="oki-btns"><button class="btn" onclick="OKI.editTx('${t.id}')">Edytuj</button><button class="btn clear" onclick="OKI.delTx('${t.id}')">Usuń</button></td></tr>`; });
            return (form ? txForm() : `<div class="oki-btns" style="margin-bottom:14px">${Object.keys(TYPES).map(k => `<button class="btn" onclick="OKI.newTx('${k}')">+ ${TYPES[k]}</button>`).join('')}</div>`)
                + (L.errors.length ? `<div class="info-box"><strong>Sprawdź wpisy:</strong> ${L.errors.map(e => esc(e.msg)).join('; ')}.</div>` : '')
                + box('Rejestr transakcji', row('Gotówka na koncie', pln(L.cash), 'subtotal') + table(['Data', 'Operacja', 'Ticker', 'Jednostki', 'Cena', 'Gotówka', 'Opis', ''], rows));
        },

        dywidendy() {
            const L = C.ledger(S.tx), D = C.sortTx(S.tx).filter(t => t.type === 'dividend'), net = t => t.amount - (t.tax || 0), years = [...new Set(D.map(t => t.date.slice(0, 4)))].sort();
            const y = divYear && years.includes(divYear) ? divYear : years.at(-1) || today().slice(0, 4), m = Array(12).fill(0); D.filter(t => t.date.startsWith(y)).forEach(t => m[+t.date.slice(5, 7) - 1] += net(t));
            const q = [0, 1, 2, 3].map(i => m[i * 3] + m[i * 3 + 1] + m[i * 3 + 2]), F = C.dividendForecast(S, today());
            let h = `<div class="summary">${tile('Od początku', pln(L.divNet), 'netto, na konto')}${tile('Na zakupy', pln(L.reinvested))}${tile('Wypłacone poza OKI', pln(L.withdrawnDiv))}${tile('Zostają na OKI', pln(L.divPool))}</div>`;
            h += `<div class="oki-btns" style="margin-bottom:14px"><button class="btn save" onclick="OKI.newTx('dividend')">+ Otrzymana dywidenda</button><button class="btn" onclick="OKI.newTx('withdraw')">Wypłać poza OKI</button><button class="btn" onclick="OKI.go('zakupy')">Przeznacz na zakupy</button></div>`;
            const cal = [...S.announced.map(a => ({ ...a, k: 1, units: C.ledger(S.tx).pos[a.ticker]?.units || 0 })), ...F.map(f => ({ ...f, k: 2 }))].sort((a, b) => a.date.localeCompare(b.date));
            h += box('Kalendarz dywidend', table(['Data', 'Instrument', 'Na jednostkę', 'Kwota', 'Status', ''], cal.map(c => `<tr><td>${c.k === 2 ? '~' : ''}${dpl(c.date)}</td><td>${esc(c.ticker)}</td><td>${pln(c.perUnit)}</td><td>${pln(c.units * c.perUnit)}</td><td>${c.k === 1 ? '✅ potwierdzona' : '🔮 prognoza'}</td><td class="oki-btns">${c.k === 1 ? `<button class="btn" onclick="OKI.bookDiv('${c.id}')">Zaksięguj</button><button class="btn clear" onclick="OKI.delAnn('${c.id}')">Usuń</button>` : ''}</td></tr>`))
                + `<h3 style="margin-top:12px">Dodaj ogłoszoną dywidendę</h3><div class="oki-form">${fld('Instrument', insSelect('annT'))}${fld('Data wypłaty', '<input type="date" id="annD">')}${fld('Na jednostkę (zł)', '<input type="number" step="any" min="0" id="annP">')}<button class="btn save" onclick="OKI.addAnn()">Dodaj</button></div>
                <p class="oki-note">Prognoza powtarza wypłaty z ostatniego roku (dane Yahoo, zwykle z datą odcięcia prawa) przy obecnej liczbie jednostek. Spółka może zapłacić inaczej albo wcale.</p>`);
            h += box('Podsumowania', `<div class="oki-btns">${years.map(k => `<button class="btn ${k === y ? 'save' : ''}" onclick="OKI.divYear('${k}')">${k}</button>`).join('')}</div>`
                + `<div class="oki-2">${chart('Miesiące ' + y, months, [{ name: 'Dywidendy', color: PAL[0], v: m }], { bars: true })}${chart('Lata', years.length ? years : [y], [{ name: 'Dywidendy', color: PAL[0], v: (years.length ? years : [y]).map(k => D.filter(t => t.date.startsWith(k)).reduce((s, t) => s + net(t), 0)) }], { bars: true })}</div>`
                + table(['Kwartał ' + y, 'I', 'II', 'III', 'IV', 'Rok'], [`<tr><td>Dywidendy</td>${q.map(x => `<td>${pln(x)}</td>`).join('')}<td><strong>${pln(q.reduce((a, b) => a + b, 0))}</strong></td></tr>`])
                + table(['Instrument', 'Łącznie netto'], Object.entries(L.divBy).sort((a, b) => b[1] - a[1]).map(([k, x]) => `<tr><td>${esc(k)}</td><td>${pln(x)}</td></tr>`)));
            h += box('Otrzymane dywidendy', table(['Data', 'Instrument', 'Jednostki', 'Na jednostkę', 'Brutto', 'Podatek', 'Netto', ''], D.slice().reverse().map(t => `<tr><td>${dpl(t.date)}</td><td>${esc(t.ticker)}</td><td>${un(t.units || 0)}</td><td>${t.units ? pln(t.amount / t.units) : '–'}</td><td>${pln(t.amount)}</td><td>${pln(t.tax || 0)}</td><td>${pln(net(t))}</td><td><button class="btn" onclick="OKI.editTx('${t.id}')">Edytuj</button></td></tr>`)));
            return h;
        },

        limit() {
            const I = limitInfo(), { v, p, a, tax, proj } = I, s = S.settings, ys = Object.keys(S.limits).sort();
            let h = box('Wykorzystanie limitu ' + Math.max(I.y, s.startYear), `<p><strong>${I.lvl.icon} ${I.lvl.name}.</strong> ${I.lvl.text}.</p>${gauge(I.usage, I.lvl, s.alerts)}`
                + row('Limit zwolnienia' + (p.official ? '' : ' (prognoza)'), pln(p.limit, 0)) + row('Kwalifikowane instrumenty', pln(v.qualified - Math.max(0, v.L.cash))) + row('Gotówka wliczana do limitu', pln(Math.max(0, v.L.cash))) + row('Aktywa bez zwolnienia', pln(v.notQualified)) + row('Inne Twoje OKI', pln(s.otherInvest + s.otherSavings))
                + row('Wykorzystanie dziś', pct(I.usage)) + row('Pozostało do limitu', pln(Math.max(0, p.limit - I.now)), 'subtotal'));
            h += box('Podatek od aktywów za ' + I.y + ' r.', (a ? row('Średnia wartość od ' + dpl(a.from), pln(I.avgAll)) + row('Średnie wykorzystanie limitu', pct(I.avgUsage)) + row('Dni w średniej', `${a.days}${a.estimated ? `, w tym ${a.estimated} bez pełnych notowań` : ''}`) + row('Podstawa na dziś', pln(tax.base)) + row(`Podatek na dziś (${nf(p.rate)}%)`, pln(tax.tax)) + row('Prognoza podatku za cały rok', '~' + pln(proj.tax), 'subtotal')
                + (a.estimated ? `<div class="info-box"><strong>Wynik szacunkowy.</strong> Dla ${a.estimated} dni brakuje notowań, użyta została ostatnia znana cena.</div>` : '') : '<p class="oki-note">Średnia pojawi się po pierwszej wpłacie.</p>')
                + `<p class="oki-note">Liczy się średnia z całego roku, więc chwilowe przekroczenie limitu nie oznacza podatku. Zeznanie składasz przez e-Urząd Skarbowy od 15 marca do 31 maja następnego roku. Wiążąca jest informacja od instytucji prowadzącej OKI.</p>`);
            h += box('Limity i stawki', table(['Rok', 'Limit (zł)', 'Podlimit oszczędnościowy (zł)', 'Stawka (%)', ''], ys.map(y => `<tr><td><strong>${y}</strong></td><td>${inp(`limits.${y}.limit`, S.limits[y].limit)}</td><td>${inp(`limits.${y}.sub`, S.limits[y].sub)}</td><td>${inp(`limits.${y}.rate`, S.limits[y].rate)}</td><td>${ys.length > 1 ? `<button class="btn clear" onclick="OKI.delYear(${y})">Usuń</button>` : ''}</td></tr>`))
                + `<div class="oki-form">${fld('Rok', `<input type="number" id="limY" value="${+ys.at(-1) + 1}">`)}${fld('Stopa referencyjna NBP z 31.10 poprzedniego roku (%)', '<input type="number" step="any" id="limR">', 'stawka = 19% stopy, min. 0,1%')}<button class="btn save" onclick="OKI.addYear()">Dodaj rok</button></div>
                <p class="oki-note">Rok 2027: 100 000 zł i 0,85% z ustawy (Dz.U. 2026 poz. 1098). Od 2030 r. limit jest waloryzowany inflacją. Lata bez wpisu liczone są jako prognoza, a urzędowe kwoty Minister Finansów ogłasza do 30 listopada.</p>`);
            h += box('Inne rachunki OKI', `<div class="oki-form">${fld('Średnia wartość inwestycji (zł)', inp('settings.otherInvest', s.otherInvest))}${fld('Średnia wartość oszczędności (zł)', inp('settings.otherSavings', s.otherSavings), 'konta bankowe, obligacje oszczędnościowe')}</div><p class="oki-note">Limit jest wspólny dla wszystkich Twoich OKI.</p>`);
            const th = [0, ...s.alerts];
            h += box('Progi ostrzeżeń', table(['Wykorzystanie', 'Status', 'Sugestia'], th.map((t, i) => { const l = C.alertLevel(t, s.alerts); return `<tr><td>${i ? `od ${inp(`settings.alerts.${i - 1}`, t, 'style="width:90px;display:inline-block"')} %` : 'od 0%'}</td><td>${l.icon} ${l.name}</td><td>${l.text}</td></tr>`; })));
            return h;
        },

        symulator() {
            const p = simParams(), r = C.simulate(p), s = S.settings, k = (a, l, h = '') => fld(l, `<input type="number" step="any" value="${p[a]}" onchange="OKI.sim('${a}',this.value)">`, h);
            const yrs = r.rows.map(q => q.year), age = r.reached && s.birthYear ? r.reached - s.birthYear : null, T = r.totals, both = (n, x) => `${pln(n, 0)}<br><small>${pln(x, 0)} w dzisiejszych zł</small>`;
            let h = box('Założenia symulacji', `<div class="oki-btns" style="margin-bottom:14px">${C.SCENARIOS.map(c => `<button class="btn ${p.total === c.total && p.dividend === c.dividend ? 'save' : ''}" onclick="OKI.scen('${c.name}')">${c.name}</button>`).join('')}<button class="btn" onclick="OKI.simReset()">Przywróć założenia</button></div>
                <div class="oki-form">${k('start', 'Kapitał początkowy (zł)')}${k('monthly', 'Wpłata miesięczna (zł)')}${k('years', 'Okres (lata)')}${k('total', 'Całkowity zwrot (%)', 'zawiera dywidendę')}${k('dividend', 'Stopa dywidendy (%)')}${k('inflation', 'Inflacja (%)')}${k('indexation', 'Waloryzacja limitu (%)', 'od 2030 r.')}${k('threshold', 'Próg wypłat (% limitu)')}${k('reinvest1', 'Reinwestowane przed progiem (%)')}${k('reinvest2', 'Reinwestowane po progu (%)')}${k('skimAt', 'Wypłata nadwyżki od (% limitu)', '0 = nigdy')}${k('feePct', 'Prowizja (%)')}${k('rate', 'Stawka podatku (%)', 'dla lat bez wpisu')}</div>
                ${p.dividend > p.total ? '<div class="info-box"><strong>Dywidenda wyższa niż całkowity zwrot</strong> oznacza, że kursy spadają.</div>' : ''}`);
            h += `<div class="summary">${tile(`Rok osiągnięcia ${pct(p.threshold, 0)} limitu`, r.reached || 'nie osiąga', r.reached ? age != null ? `w wieku ${age} lat` : 'wiek: podaj rok urodzenia w Ustawieniach' : `w ciągu ${p.years} lat`)}${tile('Wartość na koniec', pln(r.value, 0), pln(r.valueReal, 0) + ' w dzisiejszych zł')}${tile('Dochód miesięczny po progu', pln(r.avgIncome, 0), pln(r.avgIncomeReal, 0) + ' w dzisiejszych zł')}${tile('Własne wpłaty', pln(T.deposits, 0))}</div>`;
            h += box('Wyniki', row('Otrzymane dywidendy', pln(T.div, 0)) + row('Reinwestowane dywidendy', pln(T.divRe, 0)) + row('Wypłacone dywidendy', `${pln(T.divOut, 0)} (${pln(T.divOutReal, 0)} w dzisiejszych zł)`) + row('Wypłacone nadwyżki kapitału', pln(T.skim, 0)) + row('Szacowany podatek od aktywów', pln(T.tax, 0))
                + '<p class="oki-note">To symulacja, nie prognoza gwarantowana. Zakłada równy zwrot co miesiąc, a podatek płacony spoza OKI.</p>');
            const cmp = [200, 250, 300].map((m, i) => ({ m, r: C.simulate({ ...p, monthly: m }), color: PAL[i] })), sc = C.SCENARIOS.map((c, i) => ({ c, r: C.simulate({ ...p, total: c.total, dividend: c.dividend }), color: PAL[i] }));
            h += box('Wykresy', `<div class="oki-2">${chart('Portfel, wpłaty i limit', yrs, [{ name: 'Wartość portfela', color: PAL[0], v: r.rows.map(q => q.value) }, { name: 'Własne wpłaty', color: PAL[2], v: r.rows.map(q => q.cumDeposits) }, { name: 'Limit OKI', color: PAL[1], v: r.rows.map(q => q.limit) }, { name: `Próg ${nf(p.threshold, 0)}%`, color: PAL[3], dash: true, v: r.rows.map(q => q.limit * p.threshold / 100) }])}
                ${chart('Dywidendy w kolejnych latach', yrs, [{ name: 'Dywidendy', color: PAL[0], v: r.rows.map(q => q.div) }], { bars: true })}${chart('Wypłacone dywidendy narastająco', yrs, [{ name: 'Wypłacone łącznie', color: PAL[0], v: r.rows.map(q => q.cumDivOut) }])}
                ${chart('Wpłaty 200, 250 i 300 zł', yrs, cmp.map(x => ({ name: x.m + ' zł', color: x.color, v: x.r.rows.map(q => q.value) })))}${chart('Scenariusze', yrs, sc.map(x => ({ name: x.c.name, color: x.color, v: x.r.rows.map(q => q.value) })))}</div>`);
            const line = (n, x) => `<tr><td><strong>${n}</strong></td><td>${x.reached || 'nie osiąga'}</td><td>${pln(x.totals.deposits, 0)}</td><td>${both(x.value, x.valueReal)}</td><td>${pln(x.totals.divOut, 0)}</td><td>${both(x.avgIncome, x.avgIncomeReal)}</td></tr>`, hd = [`Rok ${pct(p.threshold, 0)} limitu`, 'Wpłaty', 'Wartość na koniec', 'Wypłacone dywidendy', 'Dochód / mies. po progu'];
            h += box('Porównanie', table(['Wpłata', ...hd], cmp.map(x => line(x.m + ' zł', x.r))) + table(['Scenariusz', ...hd], sc.map(x => line(`${x.c.name}<br><small>${pct(x.c.total)}, dywidenda ${pct(x.c.dividend)}</small>`, x.r))));
            const yr = q => `<tr><td>${q.year}</td><td>${q.phase === 1 ? 'budowanie' : 'wypłaty'}</td><td>${pln(q.deposits, 0)}</td><td>${pln(q.value, 0)}</td><td>${pln(q.valueReal, 0)}</td><td>${pln(q.limit, 0)}</td><td>${pln(q.div, 0)}</td><td>${pln(q.divRe, 0)}</td><td>${pln(q.divOut, 0)}</td><td>${pln(q.skim, 0)}</td><td>${pln(q.tax, 0)}</td></tr>`;
            const H = ['Rok', 'Faza', 'Wpłaty', 'Wartość', 'W dzisiejszych zł', 'Limit', 'Dywidendy', 'Reinwestowane', 'Wypłacone', 'Nadwyżka', 'Podatek'], five = [];
            for (let i = 0; i < r.rows.length; i += 5) { const c = r.rows.slice(i, i + 5), z = c.at(-1), t = f => c.reduce((a, q) => a + q[f], 0); five.push(yr({ ...z, year: c.length > 1 ? `${c[0].year}–${z.year}` : z.year, deposits: t('deposits'), div: t('div'), divRe: t('divRe'), divOut: t('divOut'), skim: t('skim'), tax: t('tax') })); }
            return h + box('Co 5 lat', table(H, five, 'oki-wide')) + `<details class="calculation"><summary><strong>Tabela rok po roku</strong></summary>${table(H, r.rows.map(yr), 'oki-wide')}</details>`;
        },

        ustawienia() {
            const s = S.settings, n = (k, l, h) => fld(l, inp('settings.' + k, s[k]), h), chk = (path, on, l) => `<label class="oki-chk"><input type="checkbox" data-oki ${on ? 'checked' : ''} onchange="OKI.set('${path}',this.checked)"> ${l}</label>`;
            const sum = S.instruments.filter(i => i.inPlan).reduce((a, i) => a + (+i.target || 0), 0);
            let h = box('Strategia ' + esc(s.name), `<div class="oki-form">${n('monthly', 'Wpłata miesięczna (zł)')}${n('monthlyMax', 'Maksymalna wpłata (zł)')}${n('startYear', 'Rok rozpoczęcia')}${n('years', 'Horyzont (lata)')}${n('totalReturn', 'Całkowity zwrot (%)')}${n('dividendYield', 'Stopa dywidendy (%)')}${n('inflation', 'Inflacja (%)')}${n('threshold', 'Próg wypłat (% limitu)')}${n('birthYear', 'Rok urodzenia', 'do wieku w symulatorze')}${fld('Data otwarcia OKI', `<input type="date" value="${s.openDate}" onchange="OKI.set('settings.openDate',this.value)">`, 'puste = pierwsza transakcja')}${n('feePct', 'Prowizja (%)')}${n('feeMin', 'Prowizja minimalna (zł)')}${n('minOrder', 'Minimalne zlecenie (zł)')}${n('maxStock', 'Maks. jedna spółka (%)')}${n('maxSector', 'Maks. jeden sektor (%)')}${n('maxDrift', 'Maks. odchylenie (p.p.)')}</div>
                ${s.monthly > s.monthlyMax ? `<div class="info-box"><strong>Wpłata przekracza Twoje maksimum</strong> ${pln(s.monthlyMax, 0)}.</div>` : ''}<p class="oki-note">Wzrost kursów wynikający z założeń: około ${pct(s.totalReturn - s.dividendYield)} rocznie.</p>`);
            h += box('Instrumenty', table(['Ticker', 'Cel (%)', `Przy ${pln(s.monthly, 0)}`, 'Zakupy', 'Dywidenda (%)', 'Wzrost kursu (%)', 'Waga w ETF-ie (%)', 'Ułamki', 'Zwolnienie OKI', 'Sektor', 'Symbol Yahoo', ''], S.instruments.map((i, x) => `<tr style="${i.inPlan ? '' : 'opacity:.6'}"><td><strong>${esc(i.ticker)}</strong><br><small>${esc(i.name)}</small></td><td>${inp(`instruments.${x}.target`, i.target)}</td><td>${i.inPlan ? pln(s.monthly * i.target / 100) : '–'}</td>
                <td>${chk(`instruments.${x}.paused`, i.paused, 'wstrzymaj')}</td><td>${inp(`instruments.${x}.yieldPct`, i.yieldPct, 'placeholder="auto"')}</td><td>${inp(`instruments.${x}.growthPct`, i.growthPct, 'placeholder="auto"')}</td><td>${i.kind === 'etf' ? '–' : inp(`instruments.${x}.etfWeight`, i.etfWeight, 'placeholder="nieznana"')}</td><td>${chk(`instruments.${x}.fractional`, i.fractional, '')}</td>
                <td><select onchange="OKI.set('instruments.${x}.qualified',this.value)">${['tak', 'nie', 'nieznane'].map(q => `<option ${q === i.qualified ? 'selected' : ''}>${q}</option>`).join('')}</select></td><td><input type="text" value="${esc(i.sector)}" onchange="OKI.set('instruments.${x}.sector',this.value)"></td><td><input type="text" value="${esc(i.yahoo)}" onchange="OKI.set('instruments.${x}.yahoo',this.value)"></td>
                <td><button class="btn ${i.inPlan ? 'clear' : ''}" onclick="OKI.plan(${x})">${i.inPlan ? 'Usuń z planu' : 'Przywróć'}</button></td></tr>`), 'oki-wide')
                + (Math.abs(sum - 100) > .01 ? `<div class="info-box"><strong>Cele sumują się do ${pct(sum)}.</strong> Program przelicza je proporcjonalnie do 100%.</div>` : '') + planForecast()
                + `<h3 style="margin-top:14px">Dodaj instrument</h3><div class="oki-form">${fld('Ticker', '<input type="text" id="niT">')}${fld('Nazwa', '<input type="text" id="niN">')}${fld('Rodzaj', '<select id="niK"><option value="akcja">akcja</option><option value="etf">ETF</option></select>')}${fld('Sektor', '<input type="text" id="niS">')}${fld('Cel (%)', '<input type="number" step="any" id="niW" value="0">')}<button class="btn save" onclick="OKI.addIns()">Dodaj</button></div><p class="oki-note">Usunięcie z planu nie kasuje transakcji ani posiadanych jednostek.</p>`);
            const cols = S.instruments.filter(i => i.inPlan);
            h += box('Etapy budowy portfela', chk('settings.staged', s.staged, 'Buduj portfel etapami') + table(['Wartość portfela do (zł)', ...cols.map(i => esc(i.ticker)), 'Suma'], S.stages.map((st, x) => `<tr><td>${inp(`stages.${x}.upTo`, st.upTo)}</td>${cols.map(i => `<td>${inp(`stages.${x}.w.${i.ticker}`, st.w[i.ticker] || 0)}</td>`).join('')}<td>${pct(cols.reduce((a, i) => a + (+st.w[i.ticker] || 0), 0), 0)}</td></tr>`).concat(`<tr><td>powyżej</td>${cols.map(i => `<td>${pct(i.target, 0)}</td>`).join('')}<td>${pct(sum, 0)}</td></tr>`)));
            const bk = (() => { try { return JSON.parse(localStorage.getItem(BACKUP))?.date; } catch (e) { return null; } })();
            h += box('Kopia danych', `<div class="oki-btns"><button class="btn save" onclick="OKI.exportAll()">Pobierz kopię całej aplikacji</button><button class="btn" onclick="document.getElementById('okiFile').click()">Wczytaj kopię</button><input type="file" id="okiFile" accept=".json" style="display:none" onchange="OKI.importAll(this)">${bk ? '<button class="btn" onclick="OKI.exportBackup()">Pobierz kopię sprzed OKI</button>' : ''}<button class="btn clear" onclick="OKI.reset()">Wyczyść dane OKI</button></div><p class="oki-note">${bk ? `Kopia danych sprzed dodania OKI: ${new Date(bk).toLocaleString('pl-PL')}. ` : ''}Dane OKI są zapisane osobno i czyszczenie pozostałych zakładek ich nie rusza.</p>`);
            return h;
        }
    };
    // średnie ważone z indywidualnych prognoz
    function planForecast() {
        const w = C.targetWeights({ ...S, settings: { ...S.settings, staged: false } }, 0), s = S.settings; let y = 0, g = 0;
        for (const i of S.instruments) if (w[i.ticker]) { const d = i.yieldPct ?? s.dividendYield; y += w[i.ticker] / 100 * d; g += w[i.ticker] / 100 * (i.growthPct ?? s.totalReturn - s.dividendYield); }
        const same = Math.abs(y - s.dividendYield) < .005 && Math.abs(y + g - s.totalReturn) < .005;
        return `<p class="oki-note">Z prognoz instrumentów wychodzi: dywidenda ${pct(y, 2)}, całkowity zwrot ${pct(y + g, 2)}. ${same ? '' : `<button class="btn" onclick="OKI.useForecast(${C.r2(y)},${C.r2(y + g)})">Użyj w strategii</button>`}</p>`;
    }
    const insSelect = (id, val, on = '') => `<select id="${id}" ${on}>${S.instruments.map(i => `<option ${i.ticker === val ? 'selected' : ''}>${esc(i.ticker)}</option>`).join('')}</select>`;

    // ===== formularz transakcji =====
    function txForm() {
        const f = form, t = f.type, F = (k, l, a = '', h = '') => fld(l, `<input type="number" step="any" id="tx_${k}" value="${f[k] ?? ''}" ${a} oninput="OKI.calc()">`, h);
        let x = fld('Data', `<input type="date" id="tx_date" value="${f.date}" onchange="OKI.calc(true)">`);
        if (['buy', 'sell', 'dividend'].includes(t)) x += fld('Instrument', insSelect('tx_ticker', f.ticker, 'onchange="OKI.calc(true)"'));
        if (t === 'buy' || t === 'sell') x += F('units', 'Liczba jednostek', 'min="0"') + F('price', 'Cena (zł)', 'min="0"') + F('fee', 'Prowizja (zł)', 'min="0"');
        else if (t === 'dividend') x += F('units', 'Uprawnione jednostki', 'min="0"') + F('price', 'Dywidenda na jednostkę (zł)', 'min="0"') + F('tax', 'Podatek (zł)', 'min="0"', 'na OKI od polskich spółek zwykle 0');
        else x += F('amount', t === 'adjust' ? 'Kwota (zł), może być ujemna' : 'Kwota (zł)');
        if (t === 'buy' || t === 'withdraw') x += F('fromDiv', 'W tym z dywidend (zł)', 'min="0" placeholder="automatycznie"');
        x += fld('Opis', `<input type="text" id="tx_note" value="${esc(f.note)}">`);
        return box((f.id ? 'Edycja: ' : '') + TYPES[t], `<div class="oki-form">${x}</div><p id="tx_sum" class="oki-note">${txSum(f)}</p><div class="oki-btns"><button class="btn save" onclick="OKI.saveTx()">Zapisz</button><button class="btn" onclick="OKI.cancelTx()">Anuluj</button></div>`);
    }
    function txSum(f) {
        const g = (+f.units || 0) * (+f.price || 0);
        if (f.type === 'buy') return `Z konta zejdzie ${pln(g + (+f.fee || 0))}.`; if (f.type === 'sell') return `Na konto wpłynie ${pln(g - (+f.fee || 0))}.`;
        if (f.type === 'dividend') return `Brutto ${pln(g)}, na konto ${pln(g - (+f.tax || 0))}.`; return '';
    }
    function readForm() { for (const k of ['date', 'ticker', 'note']) if ($('tx_' + k)) form[k] = $('tx_' + k).value; for (const k of ['units', 'price', 'fee', 'tax', 'amount', 'fromDiv']) if ($('tx_' + k)) form[k] = num($('tx_' + k).value); }
    const unitsAt = (tk, d, skip) => C.ledger(S.tx.filter(t => t.id !== skip), d).pos[tk]?.units || 0;
    function calc(changed) {
        const pt = form.ticker, pd = form.date; readForm();
        if (changed && form.type === 'dividend' && (pt !== form.ticker || pd !== form.date)) { form.units = unitsAt(form.ticker, form.date, form.id) || null; render(); return; }
        if (changed && form.type === 'buy' && pt !== form.ticker) { form.price = S.prices[form.ticker]?.price != null ? C.r2(S.prices[form.ticker].price) : null; render(); return; }
        $('tx_sum').textContent = txSum(form);
    }
    function newTx(type, o = {}) {
        const tk = o.ticker || S.instruments[0]?.ticker;
        form = { type, date: today(), ticker: tk, note: '', fee: type === 'buy' || type === 'sell' ? 0 : null, ...o };
        if (type === 'deposit') form.amount = S.settings.monthly;
        if (type === 'dividend' && form.units == null) form.units = unitsAt(tk, form.date) || null;
        if ((type === 'buy' || type === 'sell') && form.price == null && S.prices[tk]) form.price = C.r2(S.prices[tk].price);
        go('transakcje', true);
    }
    function saveTx() {
        readForm(); const f = form, trade = f.type === 'buy' || f.type === 'sell';
        if (!f.date) return alert('Podaj datę.');
        if (f.date > today() && !confirm('Ta data jest w przyszłości. Zapisać mimo to?')) return;
        const t = { id: f.id || 'o' + Date.now() + Math.floor(Math.random() * 1000), date: f.date, type: f.type, note: f.note || '' };
        if (trade || f.type === 'dividend') {
            if (!(f.units > 0) || !(f.price > 0)) return alert('Podaj liczbę jednostek i cenę większe od zera.');
            t.ticker = f.ticker; t.units = f.units; t.amount = C.r2(f.units * f.price);
            if (trade) t.fee = Math.max(0, f.fee || 0); else t.tax = Math.max(0, f.tax || 0);
        } else {
            if (!f.amount || (f.type !== 'adjust' && f.amount < 0)) return alert('Podaj kwotę.');
            t.amount = f.amount;
        }
        const rest = S.tx.filter(x => x.id !== t.id);
        if (f.type === 'buy' || f.type === 'withdraw') {
            const pool = Math.max(0, C.ledger(rest, t.date).divPool), tot = t.amount + (t.fee || 0), m = S.settings.mode;
            const auto = f.type === 'withdraw' ? pool : pool * (m === 1 ? 1 : m === 2 ? 0 : S.settings.mixReinvest / 100);
            t.fromDiv = C.r2(Math.min(f.fromDiv ?? auto, tot, pool));
        }
        const before = C.ledger(S.tx).errors, L = C.ledger([...rest, t]), hard = L.errors.filter(e => e.kind === 'units').length > before.filter(e => e.kind === 'units').length;
        if (hard) return alert('Nie masz tylu jednostek w tym dniu.\n' + L.errors.find(e => e.kind === 'units').msg);
        const c = L.errors.filter(e => e.kind === 'cash'); if (c.length > before.filter(e => e.kind === 'cash').length && !confirm('Po tym wpisie zabraknie gotówki (' + c[0].msg + ').\nZapisać mimo to?')) return;
        S.tx = [...rest, t]; if (f.ann) S.announced = S.announced.filter(a => a.id !== f.ann);
        form = null; budget = null; commit('Zapisano: ' + TYPES[t.type]); refresh(true);
    }
    function go(v, keep) { view = v; if (!keep) form = null; render(); $('oki')?.scrollIntoView({ block: 'start' }); }
    function set(path, val) {
        const k = path.split('.'); let o = S; for (const p of k.slice(0, -1)) o = o[p]; const key = k.at(-1);
        const text = ['openDate', 'qualified', 'sector', 'yahoo'].includes(key), nullable = ['yieldPct', 'growthPct', 'etfWeight', 'birthYear'].includes(key);
        if (typeof val !== 'boolean' && !text) { const n = num(val); if (n == null && !nullable || n != null && n < 0) { alert('Wpisz liczbę większą lub równą zero.'); render(); return; } val = n; }
        if (path === 'settings.years' && !(val >= 1 && val <= 60)) { alert('Horyzont: od 1 do 60 lat.'); render(); return; }
        if (/^limits\..*\.limit$/.test(path) && !(val > 0)) { alert('Limit musi być większy od zera.'); render(); return; }
        if (path.startsWith('settings.alerts')) { const a = S.settings.alerts.slice(); a[+key] = val; if (a.some((x, i) => i && x <= a[i - 1])) { alert('Progi muszą rosnąć.'); render(); return; } }
        o[key] = val; if (path.startsWith('stages') && key === 'upTo') S.stages.sort((a, b) => a.upTo - b.upTo);
        commit('Zapisano');
    }
    function mode(m) { S.settings.mode = m; commit(`Tryb: ${MODES[m]}`); }
    function saveFile(name, obj) { const u = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 1)], { type: 'application/json' })), a = document.createElement('a'); a.href = u; a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(u), 1000); }
    async function importAll(input) {
        const file = input.files[0]; input.value = ''; if (!file) return;
        let d; try { d = JSON.parse(await file.text()); if (!d.data || typeof d.data !== 'object') throw 0; } catch (e) { return alert('To nie jest kopia eMERYTURY.'); }
        if (!confirm(`Kopia z ${new Date(d.date).toLocaleString('pl-PL')}.\nZastąpić nią wszystkie obecne dane aplikacji? Obecne dane zostaną najpierw pobrane jako plik.`)) return;
        saveFile(`eMERYTURA_przed_wczytaniem_${today()}.json`, { date: new Date().toISOString(), data: dump() });
        for (const k of Object.keys(dump())) localStorage.removeItem(k);
        for (const k in d.data) localStorage.setItem(k, d.data[k]);
        setTimeout(() => location.reload(), 800);
    }

    function render() {
        const el = $('okiContent'); if (!el) return;
        const ts = Object.values(S.prices).map(p => p.t), last = ts.length ? Math.max(...ts) : 0;
        el.innerHTML = `<div class="tabs oki-sub">${Object.entries(VIEWS).map(([k, l]) => `<button class="tab ${k === view ? 'active' : ''}" onclick="OKI.go('${k}')">${l}</button>`).join('')}</div>
            <div class="controls"><small style="color:var(--muted);margin-right:auto">${last ? 'Ostatnie notowanie: ' + new Date(last).toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : 'Notowania jeszcze niepobrane'}${quoteErr.length ? ` · <span class="negative">bez danych: ${esc(quoteErr.join(', '))}</span>` : ''}</small><button id="okiRefresh" class="btn" onclick="OKI.refresh()">🔄 Odśwież notowania</button></div>
            ${loadFailed ? '<div class="info-box"><strong>Nie udało się odczytać zapisu OKI.</strong> Uszkodzony zapis został zachowany, a moduł wystartował od nowa. Wczytaj kopię w Ustawieniach.</div>' : ''}${V[view]()}`;
    }

    // ===== łączny majątek w zakładce Podsumowanie =====
    const NAMES = { obligacje: 'Obligacje (EDO + TOS)', uran: 'ETF Uran', cameco: 'Cameco', sp500: 'ETF S&P 500', goldty: 'Złoto', ppk: 'PPK', zonasp: 'ŻONA S&P 500', zonagold: 'ŻONA Złoto', btc: 'Bitcoin' };
    const ACC = ['IKE', 'IKZE', 'PPK', 'Zwykły rachunek', 'Konto żony'], ACC0 = { ppk: 'PPK', zonasp: 'Konto żony', zonagold: 'Konto żony', btc: 'Zwykły rachunek' };
    const PLAN_67 = 2049400;   // „RAZEM RODZINA” z symulacji w tej zakładce
    let live = {}; try { live = JSON.parse(localStorage.getItem(LIVE)) || {}; } catch (e) {}
    function noteLive(type, value, cost, fake) { if (fake) return; live[type] = { value, cost, t: Date.now() }; try { localStorage.setItem(LIVE, JSON.stringify(live)); } catch (e) {} }
    function renderOverview() {
        const el = $('okiOverview'); if (!el) return;
        const spent = {}; for (const k in purchases) spent[purchases[k].type] = (spent[purchases[k].type] || 0) + purchases[k].amount;
        const bonds = document.querySelectorAll('#obligacjeContent input[type=checkbox]:checked').length * getBaseMonthly('obligacje');
        const M = S.accounts.manual ||= {}, items = [];
        for (const t of Object.keys(NAMES)) {
            let cost = spent[t] || 0, value = cost, src = 'wpłaty, bez wyceny';
            if (t === 'obligacje') { cost = value = bonds; src = 'zaznaczone wpłaty bazowe'; }
            if (t === 'ppk') { cost = 16607; value = 22861; src = 'stan z października 2025'; }
            // wycena z Live ROI pasuje tylko do zakupów, z których powstała
            else if (live[t] && spent[t]) { value = live[t].value; cost = live[t].cost; src = 'Live ROI ' + dpl(C.toDate(live[t].t)); }
            if (M[t]) { value = M[t].value ?? value; cost = M[t].cost ?? cost; src = 'wpisane ręcznie'; }
            if (cost || value) items.push({ t, value, cost, src, acc: S.accounts[t] || ACC0[t] || '' });
        }
        const o = C.valuation(S), sums = {}; items.forEach(i => { const k = i.acc || 'Nieprzypisane'; (sums[k] ||= { v: 0, c: 0 }).v += i.value; sums[k].c += i.cost; });
        const open = el.querySelector('details')?.open, cost = items.reduce((a, i) => a + i.cost, 0) + o.L.deposits, profit = items.reduce((a, i) => a + i.value - i.cost, 0) + o.profit, total = items.reduce((a, i) => a + i.value, 0) + o.total, f = realForecast().r;
        const job = { IKE: 'kapitał emerytalny', IKZE: 'kapitał i ulga podatkowa', OKI: 'dostępny wcześniej dochód pasywny' };
        const line = k => row(`${k}${job[k] ? ` <small style="color:var(--muted)">${job[k]}</small>` : ''}`, pln(sums[k]?.v || 0));
        el.innerHTML = `<h2>Majątek razem</h2><div class="summary">${tile('Wszystkie portfele', pln(total, 0))}${tile('Wpłaty', pln(cost, 0), items.some(i => i.t === 'ppk') ? 'w tym dopłaty do PPK' : '')}${tile('Wynik', plus(profit) + pln(profit, 0), cost ? pct(profit / cost * 100) : '', sgn(profit))}${tile('Dochód z OKI po progu', f.avgIncome ? '~' + pln(f.avgIncome, 0) + '/mies.' : '–', f.avgIncome ? pln(f.avgIncomeReal, 0) + ' w dzisiejszych zł' : '')}</div>
            ${line('IKE')}${line('IKZE')}${row('OKI <small style="color:var(--muted)">' + job.OKI + '</small>', pln(o.total))}${Object.keys(sums).filter(k => k !== 'IKE' && k !== 'IKZE').map(line).join('')}
            ${row('Prognozowany kapitał w wieku 67 lat', `~${pln(PLAN_67 + f.value, 0)}<br><small style="color:var(--muted)">plan ${pln(PLAN_67, 0)} + OKI ${pln(f.value, 0)}</small>`, 'subtotal')}
            <details ${open ? 'open' : ''} style="margin:14px 0 26px"><summary>Przypisz pozycje do kont i popraw wartości</summary>${table(['Pozycja', 'Konto', 'Wartość (zł)', 'Wpłaty (zł)', 'Źródło'], items.map(i => `<tr><td>${esc(NAMES[i.t])}</td><td><select onchange="OKI.acc('${i.t}',this.value)"><option value="">nieprzypisane</option>${ACC.map(a => `<option ${a === i.acc ? 'selected' : ''}>${a}</option>`).join('')}</select></td><td><input type="number" step="any" value="${C.r2(i.value)}" onchange="OKI.man('${i.t}','value',this.value)"></td><td><input type="number" step="any" value="${C.r2(i.cost)}" onchange="OKI.man('${i.t}','cost',this.value)"></td><td>${i.src}${M[i.t] ? ` <button class="btn" onclick="OKI.man('${i.t}')">Cofnij</button>` : ''}</td></tr>`))}<p class="oki-note">Wyczyść pole lub kliknij Cofnij, aby wrócić do wartości wyliczanej.</p></details>`;
    }

    load();
    return {
        render, renderOverview, noteLive, refresh, hover, go, set, mode, newTx, saveTx, calc,
        state: () => S,
        restore: s => { S = merge(s); commit('Wczytano dane OKI'); },
        cancelTx: () => { form = null; render(); },
        editTx: id => { const t = S.tx.find(x => x.id === id); if (!t) return; form = { ...t, price: t.units ? +(t.amount / t.units).toFixed(6) : null }; go('transakcje', true); },
        delTx: id => { if (!confirm('Usunąć tę transakcję?')) return; const n = S.tx.filter(t => t.id !== id), e = C.ledger(n).errors; if (e.length > C.ledger(S.tx).errors.length && !confirm('Bez niej pozostałe wpisy przestaną się zgadzać:\n' + e[0].msg + '\nUsunąć mimo to?')) return; S.tx = n; commit('Usunięto'); },
        budget: v => { budget = Math.max(0, num(v) || 0); render(); },
        price: (t, v) => { const n = num(v); if (!(n > 0)) { render(); return; } S.prices[t] = { price: n, t: Date.now(), src: 'ręcznie' }; (S.priceHist[t] ||= {})[today()] = n; commit('Cena zapisana'); },
        divYear: y => { divYear = y; render(); },
        addAnn: () => { const p = num($('annP').value), d = $('annD').value; if (!d || !(p > 0)) return alert('Podaj datę i kwotę na jednostkę.'); S.announced.push({ id: 'a' + Date.now(), ticker: $('annT').value, date: d, perUnit: p }); commit('Dodano do kalendarza'); },
        delAnn: id => { S.announced = S.announced.filter(a => a.id !== id); commit('Usunięto'); },
        bookDiv: id => { const a = S.announced.find(x => x.id === id); newTx('dividend', { ticker: a.ticker, date: a.date, price: a.perUnit, units: unitsAt(a.ticker, a.date) || null, ann: id }); },
        addYear: () => { const y = num($('limY').value), n = num($('limR').value); if (!(y >= 2027 && y <= 2100)) return alert('Podaj rok od 2027.'); if (S.limits[y]) return alert('Ten rok już jest w tabeli.'); const p = C.yearParams(S.limits, y, S.settings.inflation); S.limits[y] = { limit: p.limit, sub: p.sub, rate: n != null ? C.rateFromNbp(n) : p.rate }; commit('Dodano rok. Sprawdź kwoty z obwieszczeniem.'); },
        delYear: y => { delete S.limits[y]; if (!Object.keys(S.limits).length) S.limits = C.defaults().limits; commit('Usunięto'); },
        sim: (k, v) => { const n = num(v); if (n == null || n < 0 || (k === 'years' && !(n >= 1 && n <= 60)) || (/reinvest|feePct/.test(k) && n > 100)) { alert('Nieprawidłowa wartość.'); render(); return; } S.sim = { ...(S.sim || {}), [k]: n }; save(); render(); },
        scen: n => { const c = C.SCENARIOS.find(x => x.name === n); S.sim = { ...(S.sim || {}), total: c.total, dividend: c.dividend }; save(); render(); },
        simReset: () => { S.sim = null; save(); render(); },
        useForecast: (d, t) => { S.settings.dividendYield = d; S.settings.totalReturn = t; commit('Zapisano w strategii'); },
        plan: x => { S.instruments[x].inPlan = !S.instruments[x].inPlan; commit(S.instruments[x].inPlan ? 'Przywrócono do planu' : 'Usunięto z planu'); },
        addIns: () => { const t = $('niT').value.trim().toUpperCase(); if (!/^[A-Z0-9]{1,12}$/.test(t)) return alert('Podaj ticker: litery i cyfry.'); if (S.instruments.some(i => i.ticker === t)) return alert('Ten instrument już jest na liście.'); S.instruments.push({ ticker: t, name: $('niN').value.trim() || t, kind: $('niK').value, sector: $('niS').value.trim(), target: Math.max(0, num($('niW').value) || 0), inPlan: true, paused: false, fractional: false, yieldPct: null, growthPct: null, qualified: 'nieznane', inEtf: null, etfWeight: null, yahoo: t + '.WA' }); commit('Dodano ' + t); refresh(true); },
        confirmMode2: () => { if (confirm('Przejść w tryb dochodu pasywnego? Planowane wpłaty zostaną wstrzymane. Program niczego nie sprzeda.')) mode(2); },
        exportAll: () => saveFile(`eMERYTURA_kopia_${today()}.json`, { date: new Date().toISOString(), data: dump() }),
        exportBackup: () => saveFile('eMERYTURA_kopia_sprzed_OKI.json', JSON.parse(localStorage.getItem(BACKUP))),
        importAll,
        reset: () => { if (!confirm('Usunąć wszystkie dane OKI: transakcje, ustawienia i historię? Najpierw zostanie pobrana kopia.')) return; saveFile(`eMERYTURA_kopia_${today()}.json`, { date: new Date().toISOString(), data: dump() }); S = C.defaults(); form = null; commit('Dane OKI wyczyszczone'); },
        acc: (t, v) => { S.accounts[t] = v; commit('Zapisano'); },
        man: (t, k, v) => { const M = S.accounts.manual ||= {}; if (!k) delete M[t]; else { const n = num(v); M[t] = { ...M[t] }; if (n == null) delete M[t][k]; else M[t][k] = n; if (!Object.keys(M[t]).length) delete M[t]; } commit('Zapisano'); }
    };
})();
window.OKI = OKI;
OKI.render(); OKI.renderOverview();
document.querySelector('.tab[data-tab="oki"]').addEventListener('click', () => { OKI.render(); if (window.quotes) OKI.refresh(true); });
document.querySelector('.tab[data-tab="summary"]').addEventListener('click', () => OKI.renderOverview());
if (window.quotes) {
    OKI.refresh(true);
    setInterval(() => { if (document.getElementById('oki').classList.contains('active')) OKI.refresh(true); }, 60000);
}
