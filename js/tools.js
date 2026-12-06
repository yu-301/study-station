// ===== AI 工具：天氣（Open-Meteo）、匯率（open.er-api.com）、自己的待辦／統計／記帳 =====
// 兩個都不需要使用者另外申請 Key。同一批函式有兩種用法：
//   1) 「今日總覽」頁直接呼叫     2) 包成 TOOLS 讓聊天 AI 用 function calling 自己決定要不要呼叫
const WMO = {
    0: '晴朗', 1: '大致晴朗', 2: '局部多雲', 3: '陰天', 45: '霧', 48: '霧凇',
    51: '小毛毛雨', 53: '毛毛雨', 55: '大毛毛雨', 56: '凍毛毛雨', 57: '凍毛毛雨',
    61: '小雨', 63: '中雨', 65: '大雨', 66: '凍雨', 67: '凍雨', 71: '小雪', 73: '中雪', 75: '大雪', 77: '雪粒',
    80: '短暫陣雨', 81: '陣雨', 82: '強陣雨', 85: '陣雪', 86: '強陣雪', 95: '雷雨', 96: '雷雨夾冰雹', 99: '強雷雨夾冰雹'
};
const cache = new Map(); // 簡單的記憶體快取，避免短時間重複打 API
async function cached(key, ttlMs, fn) {
    const hit = cache.get(key);
    if (hit && Date.now() - hit.t < ttlMs) return hit.v;
    const v = await fn(); cache.set(key, { v, t: Date.now() }); return v;
}
async function getJSON(url) {
    const r = await fetch(url);
    if (!r.ok) throw Object.assign(new Error(`資料來源回應 ${r.status}`), { status: r.status });
    return r.json();
}
document.addEventListener('keys-changed', () => cache.clear()); // 換了 Key 就不要用舊的快取結果

// ---- 天氣 ----
// 有 OpenWeatherMap Key：用 OpenWeatherMap；沒有（或失敗）：用免 Key 的 Open-Meteo。
// 兩邊都先把地名轉成座標。OpenWeatherMap 的 q=城市 對中文地名不太友善，所以座標一律先查好再用 lat/lon 查天氣。
async function geocode(city) {
    const variants = [...new Set([city, city.replace(/台/g, '臺'), city.replace(/臺/g, '台')])];
    if (ai.owmKey) {
        for (const v of variants) {
            try {
                const g = await getJSON(`https://api.openweathermap.org/geo/1.0/direct?q=${encodeURIComponent(v)}&limit=1&appid=${encodeURIComponent(ai.owmKey)}`);
                if (Array.isArray(g) && g.length) return { name: g[0].local_names?.zh || g[0].local_names?.['zh-TW'] || g[0].name, lat: g[0].lat, lon: g[0].lon, country: g[0].country };
            } catch (e) { if (e.status === 401) break; }
        }
    }
    for (const v of variants) {
        const res = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(v)}&count=1&language=zh&format=json`);
        if (res.results?.length) { const g = res.results[0]; return { name: [g.name, g.admin1].filter(Boolean).join('，'), lat: g.latitude, lon: g.longitude, country: g.country }; }
    }
    throw new Error(`找不到「${city}」，試試英文名稱（例如 Taipei）`);
}
async function weatherOWM(g) {
    const w = await getJSON(`https://api.openweathermap.org/data/2.5/weather?lat=${g.lat}&lon=${g.lon}&appid=${encodeURIComponent(ai.owmKey)}&units=metric&lang=zh_tw`);
    return {
        地點: [w.name || g.name, w.sys?.country || g.country].filter(Boolean).join('，'),
        現在天氣: w.weather?.[0]?.description || '未知', 氣溫: Math.round(w.main.temp * 10) / 10 + '°C', 體感: Math.round(w.main.feels_like * 10) / 10 + '°C',
        濕度: w.main.humidity + '%', 風速: w.wind?.speed + ' m/s', 區域最低: w.main.temp_min + '°C', 區域最高: w.main.temp_max + '°C',
        ...(w.rain?.['1h'] ? { 近一小時降雨: w.rain['1h'] + ' mm' } : {}), 資料來源: 'OpenWeatherMap'
    };
}
async function weatherOpenMeteo(g) {
    const f = await getJSON(`https://api.open-meteo.com/v1/forecast?latitude=${g.lat}&longitude=${g.lon}`
        + '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m'
        + '&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max&timezone=auto&forecast_days=1');
    const c = f.current, d = f.daily;
    return {
        地點: [g.name, g.country].filter(Boolean).join('，'),
        現在天氣: WMO[c.weather_code] || '未知', 氣溫: c.temperature_2m + '°C', 體感: c.apparent_temperature + '°C',
        濕度: c.relative_humidity_2m + '%', 風速: c.wind_speed_10m + ' km/h',
        今日最高: d.temperature_2m_max[0] + '°C', 今日最低: d.temperature_2m_min[0] + '°C',
        降雨機率: (d.precipitation_probability_max[0] ?? '未知') + '%', 資料來源: 'Open-Meteo'
    };
}
function weather(city) {
    city = String(city || '').trim() || '台北';
    return cached('w:' + city + ':' + !!ai.owmKey, 10 * 60000, async () => {
        const g = await geocode(city); let note = '';
        if (ai.owmKey) {
            try { return await weatherOWM(g); }
            catch (e) { note = e.status === 401 ? 'OpenWeatherMap Key 無效或還沒啟用（新 Key 可能要等一段時間），已改用 Open-Meteo' : 'OpenWeatherMap 暫時失敗，已改用 Open-Meteo'; }
        }
        const r = await weatherOpenMeteo(g);
        return note ? { ...r, 備註: note } : r;
    });
}

// ---- 匯率 ----
// 有 ExchangeRate-API Key：用 v6 API（/v6/KEY/latest/BASE）；沒有（或失敗）：open.er-api.com，再不行用 jsDelivr 上的開源匯率表
function ratesOf(base) {
    base = base.toUpperCase();
    return cached('fx:' + base + ':' + !!ai.fxKey, 10 * 60000, async () => {
        let note = '';
        if (ai.fxKey) {
            try {
                const j = await getJSON(`https://v6.exchangerate-api.com/v6/${encodeURIComponent(ai.fxKey)}/latest/${base}`);
                if (j.result === 'success') return { rates: j.conversion_rates, date: (j.time_last_update_utc || '').slice(0, 16), src: 'ExchangeRate-API' };
                note = 'ExchangeRate-API：' + (j['error-type'] || '失敗') + '，已改用免 Key 來源';
            } catch (e) { note = e.status === 403 || e.status === 401 ? 'ExchangeRate-API Key 無效，已改用免 Key 來源' : 'ExchangeRate-API 暫時失敗，已改用免 Key 來源'; }
        }
        try {
            const j = await getJSON('https://open.er-api.com/v6/latest/' + base);
            if (j.result !== 'success') throw new Error('匯率來源失敗');
            return { rates: j.rates, date: (j.time_last_update_utc || '').slice(0, 16), src: 'open.er-api.com', note };
        } catch {
            const j = await getJSON(`https://cdn.jsdelivr.net/npm/@fawazahmed0/currency-api@latest/v1/currencies/${base.toLowerCase()}.json`);
            const rates = {}; Object.entries(j[base.toLowerCase()] || {}).forEach(([k, v]) => rates[k.toUpperCase()] = v);
            return { rates, date: j.date || '', src: 'currency-api', note };
        }
    });
}
async function rate(from, to, amount = 1) {
    from = String(from || 'USD').toUpperCase(); to = String(to || 'TWD').toUpperCase();
    const { rates, date, src, note } = await ratesOf(from), r = rates[to];
    if (!r) throw new Error(`不支援的幣別：${from} → ${to}（請用 USD、TWD、JPY 這種 3 碼代碼）`);
    amount = +amount || 1;
    return { 從: from, 到: to, 金額: amount, 匯率: +r.toFixed(6), 換算結果: +(amount * r).toFixed(4), 資料日期: date, 資料來源: src, ...(note ? { 備註: note } : {}) };
}

// ---- 給 function calling 的工具清單 ----
const TOOLS = [
    {
        def: {
            name: 'get_weather', description: '查詢指定城市目前的天氣與今天的預報（氣溫、降雨機率等）。使用者問天氣、要不要帶傘、適不適合出門時使用。',
            parameters: { type: 'object', properties: { city: { type: 'string', description: '城市名稱，中文或英文皆可，例如「台北」或 Tokyo' } }, required: ['city'] }
        },
        run: a => weather(a.city || db.settings.city)
    },
    {
        def: {
            name: 'get_exchange_rate', description: '查詢兩種貨幣的即時匯率，並可換算金額。使用者問匯率、換算價格時使用。',
            parameters: {
                type: 'object', properties: {
                    from: { type: 'string', description: '來源幣別的 3 碼代碼，例如 USD、JPY、TWD' },
                    to: { type: 'string', description: '目標幣別的 3 碼代碼，例如 TWD' },
                    amount: { type: 'number', description: '要換算的金額，預設 1' }
                }, required: ['from', 'to']
            }
        },
        run: a => rate(a.from, a.to, a.amount)
    },
    ...DATA_TOOLS()
];

// ---- 操作自己資料的工具：讓聊天 AI 幫忙新增待辦、查進度、記帳 ----
// 原則：AI 只負責「聽懂要做什麼、填參數」；檢查格式、真的寫進資料、重畫畫面，全部由程式做。
// 參數不合法就回 { error }，模型會看到錯誤再跟使用者確認，不會亂寫進去。
function DATA_TOOLS() {
    const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
    const validDate = s => DATE_RE.test(s) && !isNaN(new Date(s + 'T00:00'));
    const refresh = () => { // 資料改了：重畫相關頁面
        renderTodos(); renderMoney(); renderCal();
        if (typeof renderHome === 'function') renderHome();
        if (typeof tkFillSel === 'function') tkFillSel();
    };
    const todoOut = t => ({ id: t.id, 內容: t.text, deadline: t.due || '無', 狀態: t.done ? '已完成' : (dueLabel(t) || '未完成'), ...(t.spent ? { 已花分鐘: Math.round(t.spent) } : {}) });
    return [
        {
            def: {
                name: 'add_todo', description: '幫使用者新增一件待辦。只有使用者明確要你新增、記下某件要做的事時才使用。',
                parameters: {
                    type: 'object', properties: {
                        text: { type: 'string', description: '待辦內容，簡短' },
                        due: { type: 'string', description: 'deadline，格式 YYYY-MM-DD；使用者沒說就不要填。「明天」「下週五」請依今天日期換算' }
                    }, required: ['text']
                }
            },
            run: a => {
                const text = String(a.text || '').trim().slice(0, 100), due = String(a.due || '').trim();
                if (!text) return { error: '待辦內容是空的' };
                if (due && !validDate(due)) return { error: `deadline 格式不對：${due}（要 YYYY-MM-DD）` };
                const t = { id: Date.now(), text, done: false, doneAt: null, due, nudge: 0 };
                db.todos.push(t); save(); refresh(); window.checkDeadlines && checkDeadlines();
                return { ok: true, 已新增: todoOut(t) };
            }
        },
        {
            def: {
                name: 'list_todos', description: '列出使用者的待辦（預設只列未完成的，依 deadline 排序）。使用者問還有什麼要做、某件事做了沒、要先做哪個時使用；要把待辦標成完成前也先用這個找 id。',
                parameters: { type: 'object', properties: { include_done: { type: 'boolean', description: '是否也列出最近完成的，預設 false' } } }
            },
            run: a => {
                const list = db.todos.filter(t => a.include_done || !t.done).sort((x, y) => (x.done - y.done) || (x.due || '9999').localeCompare(y.due || '9999'));
                return { 今天: dkey(new Date()), 數量: list.length, 待辦: list.slice(0, 30).map(todoOut) };
            }
        },
        {
            def: {
                name: 'complete_todo', description: '把一件待辦標成已完成。要先用 list_todos 找到正確的 id；找不到或有好幾個很像的，要先問使用者，不要猜。',
                parameters: { type: 'object', properties: { id: { type: 'number', description: 'list_todos 回傳的 id' } }, required: ['id'] }
            },
            run: a => {
                const t = db.todos.find(x => x.id === Number(a.id));
                if (!t) return { error: '找不到這個 id 的待辦，請先用 list_todos 查' };
                if (t.done) return { ok: true, 備註: '這件本來就是已完成', 待辦: todoOut(t) };
                t.done = true; t.doneAt = dkey(new Date()); save(); refresh();
                return { ok: true, 已完成: todoOut(t) };
            }
        },
        {
            def: {
                name: 'get_study_summary', description: '查詢使用者最近幾天的學習與生活統計：每日專注分鐘、總專注、完成的待辦、支出、運動、錯題本待複習數。使用者問自己讀了多久、最近表現、花了多少錢時使用。',
                parameters: { type: 'object', properties: { days: { type: 'number', description: '往回看幾天（含今天），1 到 90，預設 7' } } }
            },
            run: a => {
                const n = Math.min(Math.max(Math.round(+a.days || 7), 1), 90), daily = [];
                let focus = 0, spend = 0, work = 0, done = 0;
                for (let i = n - 1; i >= 0; i--) {
                    const d = new Date(); d.setDate(d.getDate() - i); const k = dkey(d), f = (db.days[k] || {}).focus || 0;
                    focus += f; spend += dayMoney(k); work += dayWork(k).reduce((s, w) => s + w.min, 0); done += dayTodos(k).length;
                    daily.push(`${k.slice(5)} ${f}分`);
                }
                const wrong = (db.wrong || []).filter(q => !q.mastered).length;
                return { 期間: `最近 ${n} 天`, 總專注分鐘: focus, 平均每天專注分鐘: Math.round(focus / n), 每日專注: daily.join('、'), 完成待辦: done, 總支出元: spend, 運動分鐘: work, 錯題本待複習: wrong, 說明: '數字由程式計算，請照實引用' };
            }
        },
        {
            def: {
                name: 'add_study_session', description: '補登一段讀書時間（使用者忘了按番茄鐘、網路斷線時）。會加到那天的總專注時長，也會出現在數據統計的「一天中的專注時段」圖表。只有使用者明確說了幾點到幾點讀書時才使用；只說「讀了 2 小時」沒說時間，要先問幾點開始。',
                parameters: {
                    type: 'object', properties: {
                        date: { type: 'string', description: '開始那天的日期 YYYY-MM-DD；沒說就是今天，「昨天」請依今天日期換算' },
                        start: { type: 'string', description: '開始時間 HH:MM（24 小時制），例如「晚上 8 點」是 20:00' },
                        end: { type: 'string', description: '結束時間 HH:MM（24 小時制）；比開始早代表跨過午夜' },
                        todo_id: { type: 'number', description: '選填：這段時間在做哪個待辦（用 list_todos 查到的 id）；使用者沒提就不要填' }
                    }, required: ['start', 'end']
                }
            },
            run: a => {
                const r = addSession(String(a.date || dkey(new Date())), String(a.start || '').trim(), String(a.end || '').trim(), a.todo_id);
                if (r.error) return r;
                refresh();
                return { ok: true, 已補登分鐘: r.min, 時段: r.parts, ...(r.待辦 ? { 記在待辦: r.待辦 } : {}), 今天總專注分鐘: r.todayTotal };
            }
        },
        {
            def: {
                name: 'add_expense', description: '幫使用者記一筆支出。只有使用者明確說花了多少錢、要記帳時才使用。',
                parameters: {
                    type: 'object', properties: {
                        amount: { type: 'number', description: '金額（新台幣，整數）' },
                        cat: { type: 'string', enum: ['餐飲', '交通', '學習', '娛樂', '其他'], description: '分類' },
                        note: { type: 'string', description: '備註，例如「午餐」' },
                        date: { type: 'string', description: '日期 YYYY-MM-DD，沒說就是今天' }
                    }, required: ['amount', 'cat']
                }
            },
            run: a => {
                const amount = Math.round(+a.amount), cats = [...$('#eCat').options].map(o => o.value);
                const date = a.date ? String(a.date) : dkey(new Date()), cat = cats.includes(a.cat) ? a.cat : '其他';
                if (!(amount > 0) || amount > 1e7) return { error: `金額不合理：${a.amount}` };
                if (!validDate(date)) return { error: `日期格式不對：${date}` };
                const e = { id: Date.now(), date, amount, cat, note: String(a.note || '').trim().slice(0, 50) };
                db.expenses.push(e); save(); refresh();
                return { ok: true, 已記帳: { 日期: date, 金額: amount, 分類: cat, 備註: e.note || '無' }, 本月支出合計: db.expenses.filter(x => x.date.startsWith(date.slice(0, 7))).reduce((s, x) => s + x.amount, 0) };
            }
        }
    ];
}
