// ===== AI 功能冒煙測試（不需要真的 Groq Key）=====
// 用 headless Chrome 打開網站，攔截所有對外的 API（Groq、天氣、匯率、GitHub、CDN），回傳假的資料，
// 然後一個一個按下每個 AI 功能的按鈕，檢查：有沒有 JS 錯誤、畫面有沒有出現結果、送給 AI 的內容對不對。
// 用法（在專案根目錄）：
//   1) npm i -D playwright   （第一次）  2) npx playwright install chromium（或用下面 CHROME 指定已安裝的 Chrome）
//   3) node tests/ai-smoke.cjs
// 想看瀏覽器畫面：HEADLESS=0 node tests/ai-smoke.cjs
const { chromium } = require('playwright');
const http = require('http'), fs = require('fs'), path = require('path');

const ROOT = path.resolve(__dirname, '..');
const CHROME = process.env.CHROME || (fs.existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);

// ---- 1. 本機靜態伺服器 ----
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
  const p = path.join(ROOT, decodeURIComponent(req.url.split('?')[0]) === '/' ? 'index.html' : decodeURIComponent(req.url.split('?')[0]));
  if (!p.startsWith(ROOT) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
  res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' }); fs.createReadStream(p).pipe(res);
});

// ---- 2. 假的 Groq：依 system prompt 判斷是哪個功能，回對應格式 ----
const calls = []; // 每一次送給 Groq 的內容（測試最後拿來檢查）
const reply = (content, extra = {}) => ({ choices: [{ message: { role: 'assistant', content, ...extra }, finish_reason: 'stop' }] });
function fakeGroq(body) {
  const sys = body.messages[0].content, last = body.messages[body.messages.length - 1], user = String(last.content || '');
  calls.push({ sys: sys.slice(0, 40), body });
  if (/扮演一個剛上大學/.test(sys)) return reply('喔喔！那如果封包掉了會怎樣？');
  if (/根據【資料片段】檢查/.test(sys)) return reply(JSON.stringify({ score: 4, summary: '大致正確。', good: ['步驟順序講對了'], wrong: [{ said: '兩次交握', fix: '是三次', ref: '[1]' }], missing: [{ point: 'UDP 不建立連線', ref: '[1]' }], next: '再講講為什麼要三次' }));
  if (/沒有」可以對照的文件/.test(sys)) return reply('評分如下：' + JSON.stringify({ score: 9, summary: '講得不錯。', good: ['舉例清楚'], wrong: [], missing: [{ point: '時間複雜度', ref: '[3]' }], next: '補充複雜度' }));
  if (/文件問答助理/.test(sys)) return reply('根據文件，TCP 使用三向交握建立連線 [1]。');
  if (/出題老師/.test(sys)) return reply(JSON.stringify({ questions: [0, 1, 2, 3, 4].map(i => ({ q: `第 ${i + 1} 題：TCP 建立連線要幾次交握？`, options: ['一次', '兩次', '三次', '四次'], answer: 2, explain: '三向交握 [1]' })) }));
  if (/課程資料整理助手/.test(sys)) { const map = {}; (user.match(/《[^》]+》/g) || []).forEach(n => { map[n.slice(1, -1)] = /net/.test(n) ? '計算機網路' : '作業系統'; }); return reply(JSON.stringify({ map })); }
  if (/學習教練/.test(sys)) return reply('```json\n' + JSON.stringify({ weak: [{ concept: '三向交握', why: '把次數記錯', teach: '建立連線時 SYN、SYN-ACK、ACK 三步。', items: ['W1'], variants: [{ q: '第二步送的是？', options: ['SYN', 'SYN-ACK', 'ACK', 'FIN'], answer: 1, explain: '第二步伺服器回 SYN-ACK' }] }] }) + '\n```');
  if (/音樂推薦/.test(sys)) return reply('好的！' + JSON.stringify({ say: '來點 lofi', songs: [{ title: 'lofi hip hop radio', artist: '' }, { title: 'Weightless', artist: 'Marconi Union' }] }));
  if (/做得好的地方/.test(sys)) return reply(JSON.stringify({ summary: '這週讀了不少，節奏穩定。', good: ['每天都有讀書'], watch: ['週末偏少'], goal: 999, reason: '照近幾週平均微調', tips: ['週六排兩個番茄鐘'] }));
  if (/學習週報教練/.test(sys)) return reply(JSON.stringify({ report: '樣本少，僅供參考。', goal: 999, reason: '測試：故意給超出範圍的數字', tips: ['週三偏弱'] }));
  if (/時間管理教練/.test(sys)) { // 從「空檔」挑格子排 T1，再故意塞一格不合法的
    const slots = [];
    (user.match(/(\d{4}-\d{2}-\d{2})（週.）：([\d、]+) 點/g) || []).forEach(l => { const [, k, hs] = l.match(/(\d{4}-\d{2}-\d{2})（週.）：([\d、]+)/); hs.split('、').slice(0, 2).forEach(h => slots.push([k, +h, 'T1', 1])); });
    slots.push(['1999-01-01', 3, 'T1', 1]);
    return reply(JSON.stringify({ summary: '先排快到期的', est: { T1: 2 }, slots, notes: ['保留緩衝'] }));
  }
  if (/數據分析師/.test(sys)) return reply('這段期間總專注不少，建議維持。');
  if (/3 點具體建議/.test(sys)) return reply('1. 先寫作業 2. 帶傘 3. 早點睡');
  if (/角落的小夥伴/.test(sys)) return reply('汪！做得好！');
  if (/\[工具查詢結果/.test(sys)) return reply('（程式代查結果）' + sys.split('[工具查詢結果')[1].slice(0, 200));
  if (/不呼叫工具/.test(user)) return reply('我不知道天氣。'); // 模擬「模型沒用工具」
  // 聊天：有 tools 且還沒查過 → 要求呼叫工具；查完 → 轉述
  if (body.tools) {
    const hasTool = body.messages.some(m => m.role === 'tool');
    const names = body.tools.map(t => t.function.name);
    if (!hasTool) {
      for (const [re, name, args] of TOOL_PLAN) if (re.test(user) && names.includes(name)) return reply('', { tool_calls: [{ id: 'c1', type: 'function', function: { name, arguments: JSON.stringify(args) } }] });
    } else return reply('（轉述工具結果）' + body.messages.filter(m => m.role === 'tool').map(m => m.content).join(' ').slice(0, 300));
  }
  return reply('你好，我是測試回覆。');
}
// 聊天訊息關鍵字 → 模型「應該」呼叫的工具（模擬模型的決定）
const pad2 = n => String(n).padStart(2, '0'), dkN = d => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const YDAY = dkN(new Date(Date.now() - 864e5)), TMRW = dkN(new Date(Date.now() + 864e5));
const TOOL_PLAN = [
  [/補登重疊/, 'add_study_session', { date: YDAY, start: '20:30', end: '21:00' }],
  [/補登未來/, 'add_study_session', { date: TMRW, start: '09:00', end: '10:00' }],
  [/補登/, 'add_study_session', { date: YDAY, start: '09:00', end: '10:30' }],
  [/亂填日期/, 'add_todo', { text: 'x', due: '下週五' }],
  [/天氣/, 'get_weather', { city: '台北' }],
  [/匯率/, 'get_exchange_rate', { from: 'USD', to: 'TWD', amount: 10 }],
  [/幫我加.*待辦/, 'add_todo', { text: '寫計網作業', due: '2026-12-20' }],
  [/還有哪些待辦/, 'list_todos', {}],
  [/讀了多久/, 'get_study_summary', { days: 7 }],
  [/記一筆/, 'add_expense', { amount: 120, cat: '餐飲', note: '午餐' }],
  [/標成完成/, 'complete_todo', { id: 1 }],
];

// ---- 3. 測試資料（在頁面載入前寫進 localStorage）----
function seed() {
  if (sessionStorage.getItem('seeded')) return; sessionStorage.setItem('seeded', '1'); // 重新整理時不要再蓋掉資料
  const pad = n => String(n).padStart(2, '0'), dk = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const days = {}, now = new Date();
  for (let i = 1; i <= 20; i++) { const d = new Date(now); d.setDate(d.getDate() - i); d.setHours(20, 0, 0, 0); days[dk(d)] = { focus: 60 + i * 5, notes: '還行', mood: 1 + i % 5, tags: [], sessions: [{ start: d.getTime(), min: 60 + i * 5 }] }; }
  const due = n => { const d = new Date(now); d.setDate(d.getDate() + n); return dk(d); };
  localStorage.setItem('studyhub.v1', JSON.stringify({
    days, settings: { focus: 25, rest: 5, city: '台北' },
    todos: [{ id: 1, text: '計網作業', done: false, doneAt: null, due: due(1), nudge: 0 }, { id: 2, text: '電子學報告', done: false, doneAt: null, due: due(5), nudge: 0 }, { id: 3, text: '讀 OS 第三章', done: false, doneAt: null, due: '', nudge: 0 }],
    expenses: [{ id: 1, date: dk(now), amount: 100, cat: '餐飲', note: '' }], workouts: [{ id: 1, date: dk(now), type: '跑步', min: 30, steps: 4000, note: '' }]
  }));
  localStorage.setItem('studyhub.ai', JSON.stringify({ key: 'gsk_test', model: 'openai/gpt-oss-120b', role: 'puppy', auto: true }));
}

(async () => {
  await new Promise(r => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/`;
  const browser = await chromium.launch({ executablePath: CHROME, headless: process.env.HEADLESS !== '0' });
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } });
  const errors = [], results = [];
  page.on('pageerror', e => errors.push('pageerror: ' + e.message));
  page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errors.push('console: ' + m.text()); });
  page.on('dialog', d => d.accept(d.type() === 'prompt' ? '測試科目' : undefined));

  // 攔截所有對外連線
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, async route => {
    const u = route.request().url();
    const json = o => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(o) });
    if (u.includes('api.groq.com')) return json(fakeGroq(JSON.parse(route.request().postData())));
    if (u.includes('geocoding-api.open-meteo')) return json({ results: [{ name: '臺北', admin1: '', latitude: 25, longitude: 121.5, country: '台灣' }] });
    if (u.includes('api.open-meteo')) return json({ current: { temperature_2m: 20, apparent_temperature: 19, relative_humidity_2m: 70, weather_code: 61, wind_speed_10m: 5 }, daily: { temperature_2m_max: [22], temperature_2m_min: [17], precipitation_probability_max: [80] } });
    if (u.includes('open.er-api.com')) return json({ result: 'success', rates: { TWD: 32.1, USD: 1, JPY: 150 }, time_last_update_utc: 'Sun, 06 Dec 2026 00:00' });
    if (u.includes('api.github.com')) return json([{ type: 'file', name: 'bear1.png' }, { type: 'file', name: 'bear2.png' }]);
    if (u.includes('chart.umd')) return route.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.Chart=class{constructor(){} destroy(){} update(){}}; Chart.defaults={font:{},plugins:{legend:{},tooltip:{}},scale:{grid:{}}};' });
    return route.fulfill({ status: 404, body: '' });
  });

  await page.addInitScript(seed);
  await page.goto(base);
  await page.evaluate(() => localStorage.length); // 等頁面跑完
  await page.waitForTimeout(800);
  const step = async (name, fn) => {
    const before = errors.length;
    try { const r = await fn(); results.push([errors.length > before ? '✘' : '✔', name, r || '']); }
    catch (e) { results.push(['✘', name, process.env.V ? e.message : e.message.split('\n')[0]]); }
  };
  const nav = v => page.click(`#nav [data-view="${v}"]`);
  const text = (sel, re, ms = 4000) => page.waitForFunction(([s, r]) => new RegExp(r).test(document.querySelector(s)?.textContent || ''), [sel, re.source], { timeout: ms }).then(() => page.textContent(sel));

  await step('缺檔自我檢查沒有出現', async () => { if (await page.$('.missing')) throw new Error(await page.textContent('.missing')); });
  await step('今日總覽：天氣與匯率（免 Key 來源）', async () => (await text('#hWeather', /20°C/)).slice(0, 30) + '｜' + (await text('#hFx', /TWD/)).slice(0, 30));
  await step('每週週報：開網站後自動產生上一週 + 小紅點', async () => {
    await page.waitForFunction(() => { const r = JSON.parse(localStorage.getItem('studyhub.v1')).reports || {}; return Object.values(r).some(x => x.ai); }, null, { timeout: 6000 });
    if (!await page.$('#nav button[data-view="report"].badge')) throw new Error('沒有小紅點');
    return 'ok';
  });
  await step('每週週報：頁面顯示、目標被拉回範圍、套用到本週、看過後小紅點消失', async () => {
    await nav('report'); const t = await text('#rpBody', /AI 週報/);
    const g = t.match(/建議本週目標：(\d+) 小時/); if (!g || +g[1] === 999) throw new Error('目標沒有被拉回：' + (g && g[0]));
    await page.click('#rpBody button.primary'); const goal = await page.evaluate(() => curWeek().w.goal);
    if (goal !== +g[1]) throw new Error(`套用失敗：${goal}`);
    if (await page.$('#nav button[data-view="report"].badge')) throw new Error('看過了小紅點還在');
    return `建議 ${g[1]} 小時，已套用`;
  });
  await step('每週週報：沒有 Key 時只產生數字、不會壞掉', async () => {
    await page.evaluate(() => { delete ai.key; }); await page.click('#rpGen');
    const t = await text('#rpBody', /只有數字/); await page.evaluate(() => { ai.key = 'gsk_test'; });
    await page.click('#rpBody button.primary'); await text('#rpBody', /做得好/); // 補上 AI 分析
    return '補上 AI 分析 OK';
  });
  await step('今日 AI 建議', async () => { await nav('home'); await page.click('#hAI'); return text('#hAIout', /帶傘/); });

  // 聊天
  await page.click('#fab');
  const chat = async (msg, re) => { const n = await page.$$eval('#msgs .msg-bot', a => a.length); await page.fill('#chatIn', msg); await page.press('#chatIn', 'Enter'); await page.waitForFunction(([n, r]) => { const b = document.querySelectorAll('#msgs .msg-bot'); return b.length > n && new RegExp(r).test(b[b.length - 1].textContent) && !/^…$/.test(b[b.length - 1].textContent); }, [n, re.source], { timeout: 5000 }); return page.$$eval('#msgs .msg-bot', a => a[a.length - 1].textContent.slice(0, 120)); };
  await step('聊天：一般對話', () => chat('你好', /測試回覆/));
  await step('聊天：模型自己呼叫天氣工具', () => chat('台北今天天氣如何', /get_weather|氣溫/));
  await page.waitForTimeout(10); await step('聊天：模型沒用工具 → 程式依關鍵字代查', () => chat('高雄天氣（不呼叫工具）', /程式代查結果/));
  await step('聊天：模型自己呼叫匯率工具', () => chat('10 美金匯率換台幣', /換算結果/));

  // 文件問答 + 出題 + 錯題
  await page.click('#chat .tabs [data-tab="qa"]');
  const doc1 = path.join(__dirname, 'net-notes.txt'), doc2 = path.join(__dirname, 'os-notes.txt');
  fs.writeFileSync(doc1, 'TCP 是可靠的傳輸協定。TCP 建立連線使用三向交握：先送 SYN，再回 SYN-ACK，最後送 ACK。\n\nUDP 不建立連線，沒有重傳機制，適合即時串流。\n\nHTTP 建立在 TCP 之上，常見的方法有 GET 與 POST。');
  fs.writeFileSync(doc2, '行程（process）是執行中的程式。作業系統用排程器決定哪個行程使用 CPU。\n\n常見的排程演算法有 FCFS、SJF、Round Robin。Round Robin 每個行程輪流使用固定的時間片段。');
  await step('上傳文件 + AI 自動分科目', async () => { await page.setInputFiles('#docIn', [doc1, doc2]); return text('#docList', /計算機網路.*作業系統|作業系統.*計算機網路/); });
  await step('文件問答（RAG）附出處', async () => { await page.fill('#qaIn', 'TCP 怎麼建立連線'); await page.press('#qaIn', 'Enter'); return text('#qaMsgs', /參考片段/); });
  await step('文件問答：問文件沒有的東西 → 不呼叫 AI', async () => { const n = calls.length; await page.fill('#qaIn', '光合作用葉綠體'); await page.press('#qaIn', 'Enter'); await text('#qaMsgs', /找不到相關段落/); if (calls.length !== n) throw new Error('不該呼叫 AI'); });
  await step('出題練習 + 故意答錯收進錯題本', async () => {
    await page.click('#quizBtn'); await page.waitForSelector('#qaMsgs .quiz .opt', { timeout: 4000 });
    const opts = await page.$$('#qaMsgs .quiz .qq:first-of-type .opt');
    for (const o of opts) { if (!/三次/.test(await o.textContent())) { await o.click(); break; } }
    return (await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).wrong || [])).map(w => `${w.sub}｜${w.q.slice(0, 12)}`).join('；') || (() => { throw new Error('錯題沒有被記錄'); })();
  });
  await page.click('#closeChat');

  await step('費曼學習（對照文件）：學弟追問用到文件、回饋附出處、存進紀錄', async () => {
    await nav('feynman');
    const opts = await page.$$eval('#fySub option', o => o.map(x => x.value)); if (!opts.includes('') || !opts.includes('__none')) throw new Error('對照範圍選單不對：' + opts);
    await page.fill('#fyTopic', 'TCP 三向交握'); await page.click('#fyStart');
    const mode = await page.textContent('#fyMode'); if (!/對照文件.*net-notes/.test(mode)) throw new Error('模式不對：' + mode);
    const n0 = calls.length; await page.fill('#fyIn', '短'); await page.press('#fyIn', 'Enter'); await page.waitForTimeout(200);
    if (calls.length !== n0) throw new Error('太短的解釋不該呼叫 AI');
    await page.fill('#fyIn', '就是建立連線要兩次交握，先送 SYN 再回 ACK'); await page.press('#fyIn', 'Enter');
    await text('#fyMsgs', /封包掉了/);
    if (!/【資料片段】（只給你參考/.test(calls[calls.length - 1].body.messages[0].content)) throw new Error('追問沒有帶文件段落');
    await page.click('#fyEnd'); const r = await text('#fyResult', /講錯的/);
    if (!/\[1\]/.test(r) || !/參考段落/.test(r)) throw new Error('回饋沒有出處：' + r.slice(0, 100));
    if (!/TCP 三向交握/.test(await page.textContent('#fyHist'))) throw new Error('沒有存進紀錄');
    return r.slice(0, 50);
  });
  await step('費曼學習（不對照文件）：清楚標示可能有誤、不送文件、不顯示出處、分數拉回 1~5', async () => {
    await page.selectOption('#fySub', '__none'); await page.fill('#fyTopic', '快速排序'); await page.click('#fyStart');
    if (!/不對照文件/.test(await page.textContent('#fyMode'))) throw new Error('模式標示不對');
    await page.fill('#fyIn', '選一個 pivot，比它小的放左邊，大的放右邊，再遞迴'); await page.press('#fyIn', 'Enter'); await text('#fyMsgs', /封包掉了/);
    if (/【資料片段】（只給你參考/.test(calls[calls.length - 1].body.messages[0].content)) throw new Error('不對照文件卻送了段落');
    await page.click('#fyEnd'); const r = await text('#fyResult', /可能有誤/);
    if (/\[3\]/.test(r)) throw new Error('不對照文件卻顯示出處');
    if (!/★★★★★/.test(r) || /☆/.test(r.split('助教回饋')[1].slice(0, 8))) throw new Error('分數沒有拉回 5：' + r.slice(0, 30));
    return 'ok';
  });

  await step('錯題本：AI 弱點複習（含 ```json 圍欄）', async () => { await nav('wrong'); await page.click('#nbReview'); return text('#nbOut', /三向交握/); });
  await step('錯題本：變化題答錯也收進來', async () => { const o = await page.$$('#nbOut .opt'); for (const b of o) { if (!/SYN-ACK/.test(await b.textContent())) { await b.click(); break; } } return text('#nbOut', /已收進錯題本/); });
  await step('錯題本：重做錯題', async () => { await page.click('#nbRedo'); await page.waitForSelector('#nbOut .opt'); return 'ok'; });
  await step('錯題本：AI 重新分類全部', async () => { await page.click('#nbReclass'); return text('#nbNote', /分好了/); });

  await step('音樂 AI（JSON 前面有多餘文字）', async () => { await nav('timer'); await page.fill('#mIn', 'lofi'); await page.click('#mGo'); return text('#mOut', /Weightless/); });
  await step('數據統計：AI 分析', async () => { await nav('stats'); await page.click('#sAI'); return text('#sOut', /建議維持/); });
  await step('每週挑戰：目標 AI（AI 給 999 要被拉回範圍）', async () => { await nav('game'); await page.click('#gAI'); const t = await text('#gAIout', /建議下週目標/); if (/999/.test(t.split('原因')[0])) throw new Error('沒有把超出範圍的目標拉回'); return t.match(/建議下週目標：\d+ 小時/)[0]; });
  await step('讀書計畫：AI 排程 + 程式丟掉不合法的格子', async () => { await nav('plan'); await page.click('#pPresets [data-p="eve"]'); await page.click('#pGo'); const t = await text('#pResult', /番茄鐘/, 5000); if (!/1 格不符規則/.test(t)) throw new Error('沒有偵測到不合法的格子：' + t.slice(0, 80)); return t.slice(0, 60); });
  await step('夥伴：點一下說話（AI）', async () => { await nav('timer'); await page.click('#mascotIcon'); return text('#bubble', /汪/); });
  await step('夥伴：待辦到期提醒有觸發', async () => calls.some(c => /待辦需要提醒/.test(JSON.stringify(c.body.messages))) ? 'ok' : (() => { throw new Error('沒有送出到期提醒'); })());

  // 新增的資料工具（第 4 項新功能；沒有的話會略過）
  const hasDataTools = await page.evaluate(() => typeof TOOLS !== 'undefined' && TOOLS.some(t => t.def.name === 'add_todo'));
  if (hasDataTools) {
    await page.click('#fab'); await page.click('#chat .tabs [data-tab="chat"]');
    await step('聊天工具：新增待辦', async () => { const r = await chat('幫我加一個待辦：寫計網作業', /轉述/); const t = await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).todos.map(t => t.text)); if (!t.includes('寫計網作業')) throw new Error('沒有新增'); return r.slice(0, 60); });
    await step('聊天工具：日期格式不對 → 回錯誤、不寫入', async () => { const n = await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).todos.length); const r = await chat('幫我加待辦 亂填日期', /格式不對/); const m = await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).todos.length); if (m !== n) throw new Error('不該寫入'); return r.slice(0, 50); });
    await step('聊天工具：標成完成', async () => { await chat('把計網作業標成完成', /已完成/); const t = await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).todos.find(t => t.id === 1)); if (!t.done) throw new Error('沒有完成'); return 'ok'; });
    await step('聊天工具：列出待辦', () => chat('我還有哪些待辦', /計網作業/));
    await step('聊天工具：讀書統計', () => chat('我這週讀了多久', /總專注|focus/));
    await step('聊天工具：補登讀書時段 → 總時長 + 時段圖表都有', async () => {
      const f0 = await page.evaluate(y => db.days[y].focus, YDAY);
      await chat('幫我補登昨天 9 點到 10 點半', /已補登分鐘/);
      const r = await page.evaluate(y => ({ f: db.days[y].focus, h: calc([y]).hours, m: db.days[y].sessions.filter(s => s.manual).length }), YDAY);
      if (r.f !== f0 + 90) throw new Error(`總時長沒加對：${f0} → ${r.f}`);
      if (Math.round(r.h[9]) !== 60 || Math.round(r.h[10]) !== 30) throw new Error(`時段圖表不對：9 點 ${r.h[9]}、10 點 ${r.h[10]}`);
      return `總時長 ${f0} → ${r.f} 分，9 點 60 分、10 點 30 分`;
    });
    await step('聊天工具：補登和已有時段重疊 → 拒絕', () => chat('補登重疊', /重疊/));
    await step('聊天工具：補登未來時間 → 拒絕', () => chat('補登未來', /還沒到/));
    await step('聊天工具：記帳', async () => { await chat('幫我記一筆午餐 120', /轉述/); const e = await page.evaluate(() => JSON.parse(localStorage.getItem('studyhub.v1')).expenses.map(e => e.amount)); if (!e.includes(120)) throw new Error('沒有記帳'); return 'ok'; });
  }

  // 側邊欄：自訂順序、隱藏
  if (await page.$('#navEdit')) {
    await step('側邊欄：拖曳排序 + 隱藏，重新整理後仍保留', async () => {
      if (await page.$('#chat:not([hidden])')) await page.click('#closeChat');
      await page.click('#navEdit');
      const views = () => page.$$eval('#nav button[data-view]', a => a.filter(b => !b.hidden).map(b => b.dataset.view));
      const before = await views();
      const g = await (await page.$('#nav button[data-view]:nth-of-type(1) .grip')).boundingBox();
      const t = await (await page.$('#nav button[data-view]:nth-of-type(3)')).boundingBox();
      await page.mouse.move(g.x + g.width / 2, g.y + g.height / 2); await page.mouse.down();
      await page.mouse.move(t.x + 40, t.y + t.height / 2, { steps: 10 }); await page.mouse.up();
      await page.click('#nav button[data-view="money"] .lbl'); // 隱藏「生活記帳」
      await page.click('#navEdit');
      const after = await views(); await page.reload(); await page.waitForTimeout(600);
      const reloaded = await views();
      if (after[2] !== before[0]) throw new Error(`拖曳沒有生效：${before.join(',')} → ${after.join(',')}`);
      if (reloaded.includes('money')) throw new Error('隱藏沒有生效：' + after.join() + ' ｜ ' + reloaded.join());
      if (reloaded.join() !== after.join()) throw new Error('重新整理後沒有保留');
      await page.click(`#nav button[data-view="${reloaded[0]}"]`);
      if (await page.$eval(`#view-${reloaded[0]}`, s => s.hidden)) throw new Error('點按鈕沒有切換頁面');
      return reloaded.join(' → ');
    });
  }

  await step('月曆：看到時段、手動補登、刪除補登的時段', async () => {
    if (await page.$('#chat:not([hidden])')) await page.click('#closeChat');
    await nav('calendar'); await page.click(`.cell[data-k="${YDAY}"]`);
    const list = await page.textContent('#dSess'); if (!/09:00–10:30.*補登/.test(list)) throw new Error('沒看到補登的時段：' + list);
    const f0 = +await page.inputValue('#dFocus');
    await page.fill('#dsStart', '06:00'); await page.fill('#dsEnd', '07:00'); await page.click('#dsAdd');
    await text('#dsNote', /已補登 60 分鐘/);
    if (+await page.inputValue('#dFocus') !== f0 + 60) throw new Error('對話框裡的時長沒更新');
    const rows = await page.$$('#dSess li'); await (await rows[0].$('button')).click(); // 最早的 06:00 那筆
    if (+await page.inputValue('#dFocus') !== f0) throw new Error('刪除後時長沒扣回');
    await page.fill('#dsStart', '23:30'); await page.fill('#dsEnd', '23:00'); await page.click('#dsAdd'); // 跨午夜 23.5 小時 → 超過上限
    await text('#dsNote', /最多補登 12 小時/);
    const cross = await page.evaluate(() => { const d = new Date(Date.now() - 3 * 864e5), k = dkey(d), r = addSession(k, '23:30', '00:45'); return r.error || r.parts.map(p => p.日期.slice(5) + ' ' + p.時段 + ' ' + p.分鐘).join('｜'); });
    if (!/23:30–00:00 30｜.*00:00–00:45 45/.test(cross)) throw new Error('跨午夜沒有切成兩天：' + cross);
    await page.click('#dClose');
    return `時長 ${f0} → +60 → 刪除後 ${f0}`;
  });

  await page.screenshot({ path: path.join(__dirname, 'last-run.png') });
  console.log('\n' + results.map(r => r.join('  ')).join('\n'));
  console.log(`\n送給 Groq 的請求：${calls.length} 次`);
  if (errors.length) console.log('\nJS 錯誤：\n' + [...new Set(errors)].join('\n'));
  fs.unlinkSync(doc1); fs.unlinkSync(doc2);
  await browser.close(); server.close();
  process.exit(results.some(r => r[0] === '✘') || errors.length ? 1 : 0);
})();
