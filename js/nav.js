// ===== 側邊欄：切換頁面 + 自訂順序 + 隱藏不常用的功能 =====
// 設定存在 db.settings.nav = { order: ['home','timer',…], hidden: ['money',…] }，和其他資料一起存、一起備份。
// 平常：點按鈕 = 切換頁面。
// 按「✎ 自訂側邊欄」進入編輯模式：
//   - 按住右邊的 ⠿ 拖曳 = 調整順序（滑鼠、觸控都可以；用 pointer 事件，不用 HTML5 drag & drop，手機才拖得動）
//   - 點一下項目 = 隱藏／顯示（隱藏的項目在編輯模式會變淡，離開編輯模式就不見）
//   - 鍵盤：Tab 移到項目上，Alt + ↑／↓ 移動位置
// 新增頁面時：在 index.html 的 <nav> 裡加一顆 <button data-view="xxx">，這裡不用改；舊的設定裡沒有它，會自動排到最後。
// 需要 app.js 先載入（$、db、save）
const NAV = $('#nav');
const NAV_DEFAULT = [...NAV.querySelectorAll('button[data-view]')].map(b => b.dataset.view); // index.html 裡的順序 = 預設順序
let navEditing = false, navDrag = null;
const navBtns = () => [...NAV.querySelectorAll('button[data-view]')];
const navCfg = () => { const n = db.settings.nav = db.settings.nav || {}; n.order = n.order || []; n.hidden = n.hidden || []; return n; };

// ---- 切換頁面 ----
function showView(v) {
    navBtns().forEach(b => b.classList.toggle('on', b.dataset.view === v));
    document.querySelectorAll('.view').forEach(s => s.hidden = s.id !== 'view-' + v);
    document.dispatchEvent(new CustomEvent('viewchange', { detail: v })); // 統計、總覽等頁面用來重畫
}
window.showView = showView;

// ---- 套用設定：照順序排列、隱藏 ----
function navApply() {
    const c = navCfg(), rank = v => { const i = c.order.indexOf(v); return i < 0 ? 1000 + NAV_DEFAULT.indexOf(v) : i; };
    navBtns().sort((a, b) => rank(a.dataset.view) - rank(b.dataset.view)).forEach(b => NAV.append(b));
    navBtns().forEach(b => {
        const off = c.hidden.includes(b.dataset.view);
        b.hidden = off && !navEditing; b.classList.toggle('off', off);
        b.title = navEditing ? (off ? '已隱藏：點一下顯示' : '點一下隱藏') : '';
    });
    NAV.classList.toggle('editing', navEditing);
    $('#navEdit').textContent = navEditing ? '✓ 完成' : '✎ 自訂側邊欄';
    $('#navReset').hidden = !navEditing; $('#navHint').hidden = !navEditing;
}
function navSaveOrder() { navCfg().order = navBtns().map(b => b.dataset.view); save(); }

// ---- 點擊：平常切換頁面；編輯模式切換隱藏 ----
NAV.onclick = e => {
    const b = e.target.closest('button[data-view]'); if (!b) return;
    if (!navEditing) { showView(b.dataset.view); return; }
    if (e.target.closest('.grip')) return; // 剛拖完放開，不算點擊
    const c = navCfg(), v = b.dataset.view, i = c.hidden.indexOf(v);
    if (i >= 0) c.hidden.splice(i, 1);
    else if (navBtns().length - c.hidden.length <= 1) { b.animate([{ transform: 'translateX(-4px)' }, { transform: 'translateX(4px)' }, { transform: 'none' }], 200); return; } // 至少留一個
    else c.hidden.push(v);
    save(); navApply();
};

// ---- 拖曳排序（只在編輯模式、只從 ⠿ 開始拖）----
NAV.addEventListener('pointerdown', e => {
    const g = e.target.closest('.grip'); if (!navEditing || !g) return;
    e.preventDefault(); g.setPointerCapture(e.pointerId);
    navDrag = g.closest('button'); navDrag.classList.add('dragging');
});
NAV.addEventListener('pointermove', e => {
    if (!navDrag) return;
    const t = document.elementFromPoint(e.clientX, e.clientY)?.closest('#nav button[data-view]');
    if (!t || t === navDrag) return;
    // 拖的項目原本在目標前面 → 放到目標後面；反之放到前面（直的、橫的排列都適用）
    const before = navDrag.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING;
    t.insertAdjacentElement(before ? 'afterend' : 'beforebegin', navDrag);
});
const navDrop = () => { if (!navDrag) return; navDrag.classList.remove('dragging'); navDrag = null; navSaveOrder(); };
NAV.addEventListener('pointerup', navDrop);
NAV.addEventListener('pointercancel', navDrop);

// ---- 鍵盤：編輯模式下 Alt + ↑／↓（橫排時 ←／→ 也可以）----
NAV.addEventListener('keydown', e => {
    const b = e.target.closest('button[data-view]'); if (!navEditing || !b || !e.altKey) return;
    const up = e.key === 'ArrowUp' || e.key === 'ArrowLeft', down = e.key === 'ArrowDown' || e.key === 'ArrowRight';
    if (!up && !down) return;
    e.preventDefault();
    const sib = up ? b.previousElementSibling : b.nextElementSibling; if (!sib) return;
    sib.insertAdjacentElement(up ? 'beforebegin' : 'afterend', b); b.focus(); navSaveOrder();
});

$('#navEdit').onclick = () => { navEditing = !navEditing; navApply(); };
$('#navReset').onclick = () => { delete db.settings.nav; save(); navApply(); };

navApply();
