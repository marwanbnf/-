(() => {
'use strict';

/* =========================================================
   ثوابت اللعبة
   ========================================================= */
const SNAKES  = { 16:6, 46:25, 49:11, 62:19, 74:53, 83:64, 89:68, 98:27 };
const LADDERS = { 2:38, 7:14, 8:31, 15:26, 21:42, 28:84, 36:61, 51:67, 71:91, 82:99, 87:94 };
const CHALLENGES = new Set([5,11,17,23,29,35,41,47,53,59,65,77,95]);
const CHEST_TOTAL = 50;
const PALETTE = ['#ff5b7a','#4cb8f5','#34d29b','#b98cff','#ffc94d','#ff9a3c','#2ec4b6','#f15bb5'];
const DEFAULT_NAMES = ['الأحمر','الأزرق','الأخضر','البنفسجي','الأصفر','البرتقالي','الفيروزي','الوردي'];
const STORE_KEY = 'snl-game-v2';

const SPECIALS = [
  { key:'snakeBack',  icon:'🐍', label:'ارجع لأقرب ثعبان خلفك', desc:'يرجع الفريق لأقرب ثعبان خلفه وينزل فيه', def:3 },
  { key:'ladderAhead',icon:'🪜', label:'اذهب لأقرب سلّم قدامك', desc:'يمشي الفريق لأقرب سلّم أمامه ويطلعه', def:3 },
  { key:'moveOther',  icon:'🎯', label:'حرّك فريق ثاني', desc:'تختار فريقًا وعدد خطواته (1 إلى 6)', def:2 },
  { key:'chooseSelf', icon:'✋', label:'اختر خطواتك', desc:'الفريق يختار عدد خطواته من 1 إلى 6', def:2 },
  { key:'doubleSpin', icon:'🎲', label:'رمية مضاعفة', desc:'رقمين عشوائيين يُجمعان ويتحرك بمجموعهما', def:0 },
];
const SPECIAL_BY_KEY = Object.fromEntries(SPECIALS.map(s => [s.key, s]));

/* =========================================================
   أدوات
   ========================================================= */
const $ = (s, r = document) => r.querySelector(s);
const wait = ms => new Promise(r => setTimeout(r, ms));
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));
const rnd = n => 1 + Math.floor(Math.random() * n);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--){ const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const arNum = n => String(n);
const teamsWord = n => n === 2 ? 'فريقان' : (n <= 10 ? `${arNum(n)} فرق` : `${arNum(n)} فريقًا`);
const stepsWord = n => n === 1 ? 'خطوة' : n === 2 ? 'خطوتين' : (n <= 10 ? `${n} خطوات` : `${n} خطوة`);

/* =========================================================
   الصوت (مولّد، بدون ملفات)
   ========================================================= */
const sfx = {
  ctx:null, gain:null,
  ensure(){
    if (!state.settings.sound) return false;
    try{
      if (!this.ctx){
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return false;
        this.ctx = new AC(); this.gain = this.ctx.createGain(); this.gain.connect(this.ctx.destination);
      }
      this.gain.gain.value = state.settings.volume;
      if (this.ctx.state === 'suspended') this.ctx.resume();
      return true;
    }catch{ return false; }
  },
  tone(f, d = .08, type = 'sine', g = .3, f2 = null, delay = 0){
    if (!this.ensure()) return;
    const t = this.ctx.currentTime + delay, o = this.ctx.createOscillator(), v = this.ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f, t);
    if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + d);
    v.gain.setValueAtTime(.0001, t); v.gain.exponentialRampToValueAtTime(g, t + .012); v.gain.exponentialRampToValueAtTime(.0001, t + d);
    o.connect(v); v.connect(this.gain); o.start(t); o.stop(t + d + .03);
  },
  tick(){ this.tone(1300, .03, 'square', .12); },
  step(){ this.tone(210, .07, 'triangle', .25); },
  ladder(){ this.tone(330, .5, 'sine', .25, 990); },
  snake(){ this.tone(700, .55, 'sawtooth', .16, 140); },
  error(){ this.tone(170, .2, 'sine', .3); },
  good(){ [523, 659, 784].forEach((f, i) => this.tone(f, .14, 'sine', .25, null, i * .09)); },
  bad(){ this.tone(300, .18, 'square', .14, 200); this.tone(200, .3, 'square', .12, 120, .16); },
  open(){ this.tone(440, .12, 'triangle', .2, 880); this.tone(1320, .2, 'sine', .15, null, .1); },
  win(){ [523, 659, 784, 1047, 784, 1047].forEach((f, i) => this.tone(f, .2, 'triangle', .25, null, i * .13)); },
  result(){ this.tone(880, .12, 'sine', .25); this.tone(1320, .2, 'sine', .2, null, .08); },
};

/* =========================================================
   الحالة
   ========================================================= */
const defaultSettings = () => ({
  exact:true, bounce:false, challenge:false, auto:false, gate:false,
  sound:true, volume:.6, fill:Object.fromEntries(SPECIALS.map(s => [s.key, s.def])),
});
const makeTeam = i => ({ id:i, name:DEFAULT_NAMES[i], color:PALETTE[i], pos:1, stars:0, rolls:0, skip:false, lastSnake:null });

let state = {
  settings: defaultSettings(),
  teams: [0,1,2,3].map(makeTeam),
  current: 0,
  pending: null,          // {teamId, steps, label}
  gateOpen: true,
  chests: [],             // {type:'question'|special, used, q}
  log: [],
  rotation: 0,
};
let busy = false;
let history = [];

function buildDeck(){
  const fill = state.settings.fill;
  const deck = [];
  SPECIALS.forEach(s => { for (let i = 0; i < (fill[s.key] || 0); i++) deck.push({ type:s.key, used:false, q:'' }); });
  while (deck.length < CHEST_TOTAL) deck.push({ type:'question', used:false, q:'' });
  // نحافظ على نصوص الأسئلة المكتوبة سابقًا
  const oldQs = state.chests.filter(c => c.type === 'question' && c.q).map(c => c.q);
  shuffle(deck);
  deck.filter(c => c.type === 'question').forEach((c, i) => { if (oldQs[i]) c.q = oldQs[i]; });
  state.chests = deck.slice(0, CHEST_TOTAL);
}

function save(){
  try{ localStorage.setItem(STORE_KEY, JSON.stringify(state)); }catch{}
}
function load(){
  try{
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw);
    if (!s || !Array.isArray(s.teams) || s.teams.length < 2) return null;
    s.settings = { ...defaultSettings(), ...s.settings, fill:{ ...defaultSettings().fill, ...(s.settings && s.settings.fill) } };
    return s;
  }catch{ return null; }
}
const snapshot = () => JSON.stringify({ teams:state.teams, current:state.current, pending:state.pending, gateOpen:state.gateOpen, chests:state.chests });
function remember(){ history.push(snapshot()); if (history.length > 30) history.shift(); updateUndo(); }
function undo(){
  if (busy || !history.length) return;
  closeAllModals();
  const s = JSON.parse(history.pop());
  Object.assign(state, s);
  addLog('تراجع عن آخر خطوة');
  toast('تم التراجع');
  renderAll(); save();
}

/* =========================================================
   هندسة اللوحة
   ========================================================= */
function cellXY(n){
  const r = Math.floor((n - 1) / 10), c = (n - 1) % 10;
  const x = r % 2 === 0 ? c : 9 - c;
  return { x:x * 100 + 50, y:(9 - r) * 100 + 50 };
}

/* =========================================================
   رسم اللوحة
   ========================================================= */
const boardEl = $('#board'), artEl = $('#art'), piecesEl = $('#pieces'), frameEl = $('#boardFrame');
const cells = new Map();

function buildBoard(){
  boardEl.innerHTML = '';
  for (let row = 9; row >= 0; row--){
    for (let col = 0; col < 10; col++){
      const n = row % 2 === 0 ? row * 10 + col + 1 : row * 10 + (9 - col) + 1;
      const d = document.createElement('div');
      d.className = 'cell' + ((row + col) % 2 ? ' alt' : '') + (n === 100 ? ' finish' : '') + (n === 1 ? ' home' : '');
      d.dataset.n = n;
      d.innerHTML = `<span class="n">${n}</span>`;
      boardEl.appendChild(d);
      cells.set(n, d);
    }
  }
  drawArt();
}
function markChallenges(){
  cells.forEach((el, n) => el.classList.toggle('challenge', state.settings.challenge && CHALLENGES.has(n)));
}

const snakePaths = {};
const SNAKE_COLORS = [['#2f9e57','#7ee08f'],['#d6452f','#ffb15c'],['#7a4fd6','#c7a6ff'],['#1f7fb8','#8fd3ff'],['#c8961a','#ffe17a'],['#c23a7a','#ff9ccc'],['#2a8a7e','#8ff0dd'],['#5b6b1e','#c9df6b']];

function smoothPath(pts){
  let d = `M${pts[0].x.toFixed(1)},${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++){
    const p0 = pts[i - 1] || pts[i], p1 = pts[i], p2 = pts[i + 1], p3 = pts[i + 2] || p2;
    const c1 = { x:p1.x + (p2.x - p0.x) / 6, y:p1.y + (p2.y - p0.y) / 6 };
    const c2 = { x:p2.x - (p3.x - p1.x) / 6, y:p2.y - (p3.y - p1.y) / 6 };
    d += ` C${c1.x.toFixed(1)},${c1.y.toFixed(1)} ${c2.x.toFixed(1)},${c2.y.toFixed(1)} ${p2.x.toFixed(1)},${p2.y.toFixed(1)}`;
  }
  return d;
}

function drawArt(){
  const NS = 'http://www.w3.org/2000/svg';
  let out = '';
  // السلالم
  Object.entries(LADDERS).forEach(([a, b]) => {
    const A = cellXY(+a), B = cellXY(+b);
    const dx = B.x - A.x, dy = B.y - A.y, len = Math.hypot(dx, dy), ux = dx / len, uy = dy / len, nx = -uy, ny = ux;
    const cut = len > 150 ? 18 : -14;   // السلالم القصيرة تمتد قليلًا خارج المربع عشان ما تطلع مثل حرف H
    const s = { x:A.x + ux * cut, y:A.y + uy * cut }, e = { x:B.x - ux * cut, y:B.y - uy * cut };
    const w = len > 150 ? 17 : 15;
    const rail = (k) => `M${s.x + nx * w * k},${s.y + ny * w * k} L${e.x + nx * w * k},${e.y + ny * w * k}`;
    let rungs = '';
    const L = Math.hypot(e.x - s.x, e.y - s.y), cnt = Math.max(4, Math.floor(L / 38));
    for (let i = 1; i < cnt; i++){
      const t = i / cnt, px = s.x + (e.x - s.x) * t, py = s.y + (e.y - s.y) * t;
      rungs += `M${px + nx * w},${py + ny * w} L${px - nx * w},${py - ny * w} `;
    }
    out += `<g class="ladder">
      <path d="${rungs}" stroke="#3b2412" stroke-width="12" stroke-linecap="round"/>
      <path d="${rungs}" stroke="#e3a35d" stroke-width="6.5" stroke-linecap="round"/>
      <path d="${rail(1)} ${rail(-1)}" stroke="#3b2412" stroke-width="14" stroke-linecap="round"/>
      <path d="${rail(1)} ${rail(-1)}" stroke="#b86e2c" stroke-width="8" stroke-linecap="round"/>
      <path d="${rail(1)} ${rail(-1)}" stroke="#f0c48a" stroke-width="2.5" stroke-linecap="round" opacity=".7" transform="translate(${-nx * 1.5},${-ny * 1.5})"/>
    </g>`;
  });
  // الثعابين
  Object.entries(SNAKES).forEach(([h, t], idx) => {
    const H = cellXY(+h), T = cellXY(+t);
    const dx = T.x - H.x, dy = T.y - H.y, len = Math.hypot(dx, dy), nx = -dy / len, ny = dx / len;
    const waves = Math.max(1.5, Math.round(len / 210) + .5), amp = clamp(14 + len * .06, 22, 46) * (idx % 2 ? 1 : -1);
    const pts = [];
    const N = Math.max(8, Math.round(len / 45));
    for (let i = 0; i <= N; i++){
      const k = i / N, off = Math.sin(k * Math.PI * waves) * amp * (i === 0 || i === N ? 0 : 1);
      pts.push({ x:H.x + dx * k + nx * off, y:H.y + dy * k + ny * off });
    }
    const d = smoothPath(pts);
    snakePaths[h] = d;
    const [dark, light] = SNAKE_COLORS[idx % SNAKE_COLORS.length];
    const ang = Math.atan2(H.y - pts[1].y, H.x - pts[1].x) * 180 / Math.PI;
    out += `<g class="snake">
      <path d="${d}" stroke="#10241a" stroke-width="30" stroke-linecap="round" fill="none"/>
      <path d="${d}" stroke="${dark}" stroke-width="23" stroke-linecap="round" fill="none"/>
      <path d="${d}" stroke="${light}" stroke-width="9" stroke-linecap="round" stroke-dasharray="1 22" fill="none"/>
      <g transform="translate(${H.x},${H.y}) rotate(${ang})">
        <path d="M30,0 l14,-5 M30,0 l14,5" stroke="#e23b3b" stroke-width="3.5" stroke-linecap="round"/>
        <path d="M30,0 h8" stroke="#e23b3b" stroke-width="3.5" stroke-linecap="round"/>
        <ellipse cx="8" cy="0" rx="27" ry="21" fill="#10241a"/>
        <ellipse cx="8" cy="0" rx="23" ry="17.5" fill="${dark}"/>
        <ellipse cx="2" cy="0" rx="12" ry="9" fill="${light}" opacity=".45"/>
        <circle cx="16" cy="-8.5" r="6" fill="#fff"/><circle cx="16" cy="8.5" r="6" fill="#fff"/>
        <circle cx="18" cy="-8" r="3" fill="#111"/><circle cx="18" cy="9" r="3" fill="#111"/>
      </g>
    </g>`;
  });
  artEl.innerHTML = out;
  artEl.setAttribute('fill', 'none');
  void NS;
}

/* =========================================================
   القطع
   ========================================================= */
const pawnSVG = `<svg viewBox="0 0 40 52"><ellipse cx="20" cy="47" rx="16" ry="4.5" fill="rgba(0,0,0,.25)"/>
  <path d="M8 46c0-5 3-8 7-10-1-4-3-6-5-7 1-2 4-3 6-3a8 8 0 1 1 8 0c2 0 5 1 6 3-2 1-4 3-5 7 4 2 7 5 7 10z" fill="currentColor" stroke="rgba(0,0,0,.45)" stroke-width="1.6" stroke-linejoin="round"/>
  <circle cx="17" cy="12" r="3" fill="#fff" opacity=".55"/><path d="M13 44c0-4 2-7 4-8" stroke="#fff" stroke-width="2" opacity=".35" stroke-linecap="round" fill="none"/></svg>`;
const pieceEls = new Map();

function buildPieces(){
  piecesEl.innerHTML = '';
  pieceEls.clear();
  state.teams.forEach(t => {
    const el = document.createElement('div');
    el.className = 'piece';
    el.innerHTML = pawnSVG;
    piecesEl.appendChild(el);
    pieceEls.set(t.id, el);
  });
  placePieces();
}
function placePieces(){
  const groups = new Map();
  state.teams.forEach(t => { if (!groups.has(t.pos)) groups.set(t.pos, []); groups.get(t.pos).push(t); });
  const cur = currentTeam();
  groups.forEach((list, pos) => {
    const { x, y } = cellXY(pos);
    const k = list.length;
    list.forEach((t, i) => {
      const el = pieceEls.get(t.id);
      if (!el || el.classList.contains('flying')) return;
      let ox = 0, oy = 0;
      if (k > 1){
        const a = (i / k) * Math.PI * 2 - Math.PI / 2, r = k > 4 ? 26 : 20;
        ox = Math.cos(a) * r; oy = Math.sin(a) * r * .7;
      }
      el.style.setProperty('--c', t.color);
      el.style.left = ((x + ox) / 10) + '%';
      el.style.top = ((y + oy + 24) / 10) + '%';
      el.classList.toggle('active', cur && t.id === cur.id);
    });
  });
}
function hop(team){
  const el = pieceEls.get(team.id);
  if (!el) return;
  el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
}
function flash(n){
  const c = cells.get(n); if (!c) return;
  c.classList.remove('flash'); void c.offsetWidth; c.classList.add('flash');
}
function shake(hard){
  frameEl.classList.remove('shake', 'shake-hard'); void frameEl.offsetWidth;
  frameEl.classList.add(hard ? 'shake-hard' : 'shake');
}

/* =========================================================
   الحركة
   ========================================================= */
const currentTeam = () => state.teams[state.current];
const teamById = id => state.teams.find(t => t.id === id);

async function stepTo(team, pos, delay){
  team.pos = pos;
  if (SNAKES[pos]) team.lastSnake = pos;
  placePieces(); hop(team); flash(pos); sfx.step();
  await wait(delay);
}

// يمشي خطوة بخطوة (للأمام أو الخلف)
async function walk(team, target, opts = {}){
  target = clamp(target, 1, 100);
  const dir = target > team.pos ? 1 : -1;
  const total = Math.abs(target - team.pos);
  const base = opts.delay ?? clamp(430 - total * 6, 230, 380);
  for (let i = 0; i < total; i++){
    const next = team.pos + dir;
    let d = base;
    const left = total - i - 1;
    if (dir > 0 && next >= 95 && left <= 2) d = base * 1.9;         // إبطاء قرب النهاية
    if (left > 0 && SNAKES[next] && !opts.quietSnakes){              // مرّ فوق رأس ثعبان
      await stepTo(team, next, 60);
      shake(false); await wait(380);
      continue;
    }
    await stepTo(team, next, d);
  }
}

// ينزلق على مسار الثعبان أو السلم
async function slide(team, from, to, kind){
  const el = pieceEls.get(team.id);
  const dur = kind === 'ladder' ? 1500 : 1900;
  let pointAt;
  if (kind === 'snake' && snakePaths[from]){
    const p = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    p.setAttribute('d', snakePaths[from]);
    const L = p.getTotalLength();
    pointAt = k => p.getPointAtLength(L * k);
  } else {
    const A = cellXY(from), B = cellXY(to);
    pointAt = k => ({ x:A.x + (B.x - A.x) * k, y:A.y + (B.y - A.y) * k });
  }
  if (kind === 'ladder') sfx.ladder(); else sfx.snake();
  el.classList.add('flying');
  const ease = k => kind === 'ladder' ? 1 - Math.pow(1 - k, 3) : (k < .5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2);
  await new Promise(res => {
    const t0 = performance.now();
    const frame = now => {
      const k = clamp((now - t0) / dur, 0, 1), pt = pointAt(ease(k));
      el.style.left = (pt.x / 10) + '%';
      el.style.top = ((pt.y + 24) / 10) + '%';
      if (k < 1) requestAnimationFrame(frame); else res();
    };
    requestAnimationFrame(frame);
  });
  el.classList.remove('flying');
  team.pos = to;
  placePieces(); flash(to);
  await wait(250);
}

async function eatenBySnake(team, head){
  addLog(`🐍 ${team.name}: ثعبان من ${head} إلى ${SNAKES[head]}`);
  toast(`🐍 ثعبان! ${team.name} نزل إلى ${SNAKES[head]}`);
  shake(true); sfx.snake();
  await wait(1100);
  await slide(team, head, SNAKES[head], 'snake');
}
async function climbLadder(team, foot){
  addLog(`🪜 ${team.name}: سلّم من ${foot} إلى ${LADDERS[foot]}`);
  toast(`🪜 سلّم! ${team.name} طلع إلى ${LADDERS[foot]}`);
  await wait(250);
  await slide(team, foot, LADDERS[foot], 'ladder');
}
async function resolveSquare(team, { ladderOnly = false } = {}){
  for (let i = 0; i < 4; i++){
    if (LADDERS[team.pos]){ await climbLadder(team, team.pos); continue; }
    if (!ladderOnly && SNAKES[team.pos]){ await eatenBySnake(team, team.pos); continue; }
    break;
  }
}

async function moveBy(team, steps){
  if (!steps) return;
  let target = team.pos + steps;
  if (steps > 0 && target > 100){
    if (state.settings.bounce){
      await walk(team, 100);
      target = 100 - (target - 100);
      toast('ارتداد!');
      await wait(250);
    } else {
      target = 100;
    }
  }
  await walk(team, clamp(target, 1, 100));
}

// بعد أي حركة: سلالم، ثعابين، تحدي، فوز
async function afterMove(team, { ladderOnly = false, allowChallenge = true } = {}){
  await resolveSquare(team, { ladderOnly });
  if (allowChallenge && state.settings.challenge && CHALLENGES.has(team.pos) && team.pos !== 100){
    const delta = await challengeModal(team);
    if (delta){
      addLog(`❓ تحدي ${team.name}: ${delta > 0 ? 'نجح +2' : 'فشل -2'}`);
      await moveBy(team, delta);
      await resolveSquare(team);
    } else {
      addLog(`❓ تحدي ${team.name}: تم تجاهله`);
    }
  }
  if (team.pos === 100) await win(team);
}

/* =========================================================
   الأدوار
   ========================================================= */
function setBusy(v){ busy = v; updateControls(); }

function nextTurn(){
  state.pending = null;
  const n = state.teams.length;
  for (let i = 0; i < n; i++){
    state.current = (state.current + 1) % n;
    const t = currentTeam();
    if (t.skip){ t.skip = false; addLog(`⏭️ تم تجاوز دور ${t.name} (محدد مسبقًا)`); continue; }
    break;
  }
  state.gateOpen = !state.settings.gate;
  renderAll(); save();
}

async function doSpin(){
  if (busy || state.pending) return;
  if (!state.gateOpen){ toast('قيّم إجابة سؤال الدور أول'); sfx.error(); return; }
  remember();
  setBusy(true);
  const team = currentTeam();
  const result = await spinWheel(team);
  state.pending = { teamId:team.id, steps:result, label:String(result) };
  addLog(`🎡 ${team.name}: العجلة = ${result}`);
  setBusy(false);
  renderAll(); save();
  if (state.settings.auto){ await wait(300); doExecute(); }
}

async function doExecute(){
  if (busy || !state.pending) return;
  const pm = state.pending;
  const team = teamById(pm.teamId);
  if (!team){ state.pending = null; renderAll(); return; }
  setBusy(true);
  state.pending = null;
  updateControls();
  const steps = pm.steps;
  team.rolls++;
  if (steps > 0 && team.pos + steps > 100 && state.settings.exact && !state.settings.bounce){
    const need = 100 - team.pos;
    addLog(`⛔ ${team.name} يحتاج ${need} بالضبط للفوز، الدور انتقل`);
    toast(`⛔ ${team.name} يحتاج ${arNum(need)} بالضبط للوصول إلى 100`);
    sfx.error();
    await wait(900);
  } else {
    await moveBy(team, steps);
    await afterMove(team);
  }
  setBusy(false);
  nextTurn();
}

function doSkip(){
  if (busy) return;
  remember();
  addLog(`⏭️ تجاوز دور ${currentTeam().name}`);
  nextTurn();
}

function gateAnswer(right){
  if (busy) return;
  if (right){
    state.gateOpen = true; sfx.good(); addLog(`✅ ${currentTeam().name}: إجابة صحيحة، يلف العجلة`);
    renderAll(); save();
  } else {
    remember();
    sfx.bad(); addLog(`❌ ${currentTeam().name}: إجابة خاطئة، الدور انتقل`);
    toast('إجابة خاطئة، الدور للفريق التالي');
    nextTurn();
  }
}

/* =========================================================
   العجلة
   ========================================================= */
const WHEEL_COLORS = ['#ff5b7a','#ffc94d','#34d29b','#4cb8f5','#b98cff','#ff9a3c'];
function wheelSVG(){
  let s = '<svg viewBox="-110 -110 220 220"><circle r="106" fill="#0a1a22" stroke="rgba(255,255,255,.25)" stroke-width="3"/><g class="wheel-rot">';
  for (let i = 0; i < 6; i++){
    const a0 = (i * 60 - 90) * Math.PI / 180, a1 = ((i + 1) * 60 - 90) * Math.PI / 180;
    s += `<path d="M0,0 L${100 * Math.cos(a0)},${100 * Math.sin(a0)} A100,100 0 0 1 ${100 * Math.cos(a1)},${100 * Math.sin(a1)} Z" fill="${WHEEL_COLORS[i]}" stroke="#0a1a22" stroke-width="2"/>`;
    const am = (i * 60 + 30 - 90) * Math.PI / 180;
    s += `<text x="${66 * Math.cos(am)}" y="${66 * Math.sin(am)}" transform="rotate(${i * 60 + 30} ${66 * Math.cos(am)} ${66 * Math.sin(am)})" text-anchor="middle" dominant-baseline="central" font-family="Lalezar, sans-serif" font-size="40" fill="#0a1a22">${i + 1}</text>`;
  }
  for (let i = 0; i < 12; i++){ const a = i * 30 * Math.PI / 180; s += `<circle cx="${103 * Math.cos(a)}" cy="${103 * Math.sin(a)}" r="2.6" fill="#fff" opacity=".85"/>`; }
  s += '</g><circle r="18" fill="#0a1a22" stroke="#fff" stroke-width="3"/><circle r="6" fill="#ffc94d"/></svg>';
  return s;
}
function spinWheel(team){
  return new Promise(resolve => {
    const result = rnd(6);
    const ov = openOverlay(`<div class="wheel-stage">
      <div class="wheel-box">${wheelSVG()}<div class="wheel-pointer"></div></div>
      <div class="wheel-caption">${esc(team.name)} يلف العجلة…</div></div>`, { bare:true, locked:true });
    const rot = $('.wheel-rot', ov), cap = $('.wheel-caption', ov);
    const startA = state.rotation % 360;
    const center = (result - 1) * 60 + 30;
    const jitter = (Math.random() - .5) * 36;
    const finalA = startA + 360 * (5 + rnd(3)) + ((360 - center - startA) % 360 + 360) % 360 + jitter;
    const dur = 4300, t0 = performance.now();
    let lastSeg = Math.floor(startA / 30);
    rot.setAttribute('transform', `rotate(${startA})`);
    const frame = now => {
      const k = clamp((now - t0) / dur, 0, 1), e = 1 - Math.pow(1 - k, 4);
      const a = startA + (finalA - startA) * e;
      rot.setAttribute('transform', `rotate(${a})`);
      const seg = Math.floor(a / 30);
      if (seg !== lastSeg){ lastSeg = seg; sfx.tick(); }
      if (k < 1) return requestAnimationFrame(frame);
      state.rotation = finalA % 360;
      sfx.result();
      cap.innerHTML = `النتيجة: <b>${result}</b>`;
      setTimeout(() => { closeOverlay(ov); resolve(result); }, 1100);
    };
    requestAnimationFrame(frame);
  });
}

/* =========================================================
   الخزائن
   ========================================================= */
async function openChest(i){
  const chest = state.chests[i];
  if (!chest || chest.used) return;
  if (busy){ toast('انتظر تنتهي الحركة'); return; }
  if (state.pending){ toast('نفّذ الحركة المعلقة أول'); sfx.error(); return; }
  remember();
  chest.used = true;
  renderChests(); save();
  const team = currentTeam();
  const sp = SPECIAL_BY_KEY[chest.type];
  addLog(`🧰 ${team.name} فتح الخزنة ${i + 1}: ${sp ? sp.label : 'سؤال'}`);
  sfx.open();

  const ov = openOverlay(`<div class="card center chest-card">
      <img class="reveal-chest shaking" src="assets/chest.webp" alt="">
      <div class="reveal-slot"></div>
    </div>`, { locked:true });
  await wait(750);
  $('.reveal-chest', ov).className = 'reveal-chest opened';
  await wait(250);
  const slot = $('.reveal-slot', ov);

  if (chest.type === 'question'){
    slot.innerHTML = `<div class="reveal-body">
      <div class="reveal-kind">🧠 سؤال الخزنة ${i + 1}</div>
      <div class="reveal-text">${chest.q ? esc(chest.q) : 'سؤال!'}</div>
      <div class="reveal-note">${chest.q ? 'قيّم إجابة الفريق' : 'اطرح السؤال على الفريق ثم قيّم إجابته'}</div>
      <div class="card-actions"><button class="btn btn-mint btn-lg" data-a="right"><svg class="ic"><use href="#i-check"/></svg>صحيحة</button>
      <button class="btn btn-coral btn-lg" data-a="wrong"><svg class="ic"><use href="#i-x"/></svg>خاطئة</button></div></div>`;
    const a = await clickOf(slot, '[data-a]');
    const right = a.dataset.a === 'right';
    slot.innerHTML = `<div class="verdict ${right ? 'good' : 'bad'}">${right ? 'إجابة صحيحة!' : 'إجابة خاطئة'}</div>`;
    right ? (sfx.good(), confetti(80)) : sfx.bad();
    addLog(`${right ? '✅' : '❌'} ${team.name}: ${right ? 'صحيحة' : 'خاطئة'}`);
    await wait(1300);
    closeOverlay(ov);
    return;
  }

  const head = `<div class="reveal-kind">${sp.icon} أمر الخزنة ${i + 1}</div><div class="reveal-text">${esc(sp.label)}</div>`;

  if (chest.type === 'doubleSpin'){
    slot.innerHTML = `<div class="reveal-body">${head}
      <div class="dice-pair"><div class="die rolling">?</div>+<div class="die rolling">?</div></div>
      <div class="reveal-note" style="margin-top:10px">&nbsp;</div></div>`;
    const dice = slot.querySelectorAll('.die');
    const t0 = performance.now();
    while (performance.now() - t0 < 1200){ dice.forEach(d => d.textContent = rnd(6)); sfx.tick(); await wait(80); }
    const a = rnd(6), b = rnd(6);
    dice[0].textContent = a; dice[1].textContent = b; dice.forEach(d => d.classList.remove('rolling'));
    sfx.result();
    $('.reveal-note', slot).textContent = `المجموع ${a + b}`;
    slot.insertAdjacentHTML('beforeend', `<div class="card-actions"><button class="btn btn-gold btn-lg" data-a="go"><svg class="ic"><use href="#i-play"/></svg>تحرك ${stepsWord(a + b)}</button></div>`);
    await clickOf(slot, '[data-a]');
    closeOverlay(ov);
    state.pending = { teamId:team.id, steps:a + b, label:`${a}+${b}`, fromChest:true };
    await doExecute();
    return;
  }

  if (chest.type === 'chooseSelf' || chest.type === 'moveOther'){
    const other = chest.type === 'moveOther';
    const others = state.teams.filter(t => t.id !== team.id);
    let who = other ? null : team.id, steps = null;
    slot.innerHTML = `<div class="reveal-body">${head}
      ${other ? `<div class="label">اختر الفريق</div><div class="team-picks">${others.map(t => `<button class="team-pick" style="--c:${t.color}" data-t="${t.id}"><i></i>${esc(t.name)}</button>`).join('')}</div>` : ''}
      <div class="label">عدد الخطوات</div>
      <div class="pick-grid">${[1,2,3,4,5,6].map(n => `<button class="pick" data-s="${n}">${n}</button>`).join('')}</div>
      <div class="card-actions"><button class="btn btn-gold btn-lg" data-a="go" disabled><svg class="ic"><use href="#i-play"/></svg>نفّذ</button></div></div>`;
    ov.classList.add('see-board');
    const go = $('[data-a="go"]', slot);
    await new Promise(res => {
      slot.addEventListener('click', e => {
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.t){ who = +b.dataset.t; slot.querySelectorAll('.team-pick').forEach(x => x.classList.toggle('on', x === b)); sfx.tick(); }
        if (b.dataset.s){ steps = +b.dataset.s; slot.querySelectorAll('.pick').forEach(x => x.classList.toggle('on', x === b)); sfx.tick(); }
        go.disabled = who === null || steps === null;
        if (b === go && !go.disabled) res();
      });
    });
    closeOverlay(ov);
    const target = teamById(who);
    addLog(other ? `🎯 ${team.name} حرّك ${target.name} ${stepsWord(steps)}` : `✋ ${team.name} اختار ${stepsWord(steps)}`);
    if (other){
      setBusy(true);
      if (target.pos + steps > 100 && state.settings.exact && !state.settings.bounce){
        toast(`⛔ ${target.name} ما يقدر يتحرك ${stepsWord(steps)}`); await wait(800);
      } else {
        await moveBy(target, steps);
        await afterMove(target);
      }
      setBusy(false);
      nextTurn();
    } else {
      state.pending = { teamId:team.id, steps, label:String(steps), fromChest:true };
      await doExecute();
    }
    return;
  }

  if (chest.type === 'snakeBack'){
    let h = team.lastSnake && SNAKES[team.lastSnake] && team.lastSnake < team.pos ? team.lastSnake : null;
    if (!h) h = Object.keys(SNAKES).map(Number).filter(x => x < team.pos).sort((a, b) => b - a)[0];
    slot.innerHTML = `<div class="reveal-body">${head}
      <div class="reveal-note">${h ? `يرجع إلى رأس الثعبان ${h} وينزل إلى ${SNAKES[h]}` : 'ما فيه ثعبان خلف الفريق. نجا هالمرة!'}</div>
      <div class="card-actions"><button class="btn ${h ? 'btn-coral' : 'btn-mint'} btn-lg" data-a="go">${h ? 'نفّذ' : 'تمام'}</button></div></div>`;
    await clickOf(slot, '[data-a]');
    closeOverlay(ov);
    if (!h){ addLog(`🍀 ${team.name}: ما فيه ثعبان خلفه`); return; }
    setBusy(true);
    await walk(team, h, { delay:200, quietSnakes:true });
    await eatenBySnake(team, h);
    await afterMove(team, { allowChallenge:false });
    setBusy(false);
    nextTurn();
    return;
  }

  if (chest.type === 'ladderAhead'){
    const foot = LADDERS[team.pos] ? team.pos : Object.keys(LADDERS).map(Number).filter(x => x > team.pos).sort((a, b) => a - b)[0];
    slot.innerHTML = `<div class="reveal-body">${head}
      <div class="reveal-note">${foot ? `يمشي إلى السلّم ${foot} ويطلع إلى ${LADDERS[foot]}` : 'ما فيه سلّم قدام الفريق.'}</div>
      <div class="card-actions"><button class="btn btn-mint btn-lg" data-a="go">${foot ? 'نفّذ' : 'تمام'}</button></div></div>`;
    await clickOf(slot, '[data-a]');
    closeOverlay(ov);
    if (!foot){ addLog(`${team.name}: ما فيه سلّم قدامه`); return; }
    setBusy(true);
    await walk(team, foot, { delay:200, quietSnakes:true });
    await climbLadder(team, foot);
    await afterMove(team, { ladderOnly:true, allowChallenge:false });
    setBusy(false);
    nextTurn();
  }
}

function clickOf(root, sel){
  return new Promise(res => {
    const h = e => { const b = e.target.closest(sel); if (!b || b.disabled) return; root.removeEventListener('click', h); res(b); };
    root.addEventListener('click', h);
  });
}

/* =========================================================
   التحدي
   ========================================================= */
async function challengeModal(team){
  sfx.open();
  const ov = openOverlay(`<div class="card center">
    <div class="reveal-kind">❓ مربع ${team.pos}</div>
    <h2>تحدي لفريق ${esc(team.name)}</h2>
    <p class="sub">اطرح التحدي. النجاح يقدّم الفريق خطوتين، والفشل يرجعه خطوتين.</p>
    <div class="card-actions">
      <button class="btn btn-mint btn-lg" data-a="2">نجح +2</button>
      <button class="btn btn-coral btn-lg" data-a="-2">فشل -2</button>
      <button class="btn btn-ghost" data-a="0">تجاهل</button>
    </div></div>`, { locked:true });
  const b = await clickOf(ov, '[data-a]');
  const d = +b.dataset.a;
  d > 0 ? sfx.good() : d < 0 ? sfx.bad() : null;
  closeOverlay(ov);
  await wait(200);
  return d;
}

/* =========================================================
   الفوز والنتائج
   ========================================================= */
async function win(team){
  team.stars++;
  addLog(`🏆 فوز ذهبي: ${team.name} (⭐ ${team.stars})`);
  sfx.win(); confetti(260);
  const ov = openOverlay(`<div class="card center winner">
    <div class="trophy">🏆</div>
    <div class="kicker">فوز ذهبي</div>
    <div class="who" style="color:${team.color}">${esc(team.name)}</div>
    <p class="sub">وصل إلى 100! أخذ نجمة ⭐ ويرجع للبداية عشان يكمل.<br>مجموع نجومه: ${'⭐'.repeat(Math.min(team.stars, 10))}</p>
    <div class="card-actions"><button class="btn btn-gold btn-xl" data-a="ok">استمرار</button></div></div>`, { locked:true });
  await clickOf(ov, '[data-a]');
  closeOverlay(ov);
  team.pos = 1;
  placePieces(); flash(1);
  await wait(300);
}

function ranking(){
  return state.teams.slice().sort((a, b) => (b.stars - a.stars) || (b.pos - a.pos) || (a.rolls - b.rolls) || (a.id - b.id));
}
async function endGame(){
  if (busy) return;
  const ok = await confirmModal('إنهاء اللعبة؟', 'بنعرض ترتيب الفرق من الأخير إلى البطل.', 'اعرض النتائج');
  if (!ok) return;
  const best = ranking();
  const ov = openOverlay(`<div class="card wide">
    <button class="btn btn-ghost card-close" data-close aria-label="إغلاق"><svg class="ic"><use href="#i-x"/></svg></button>
    <h2>النتائج</h2><p class="sub">الترتيب حسب النجوم، ثم الأقرب إلى 100.</p>
    <div class="podium"></div>
    <div class="card-actions" hidden><button class="btn btn-gold" data-a="again"><svg class="ic"><use href="#i-refresh"/></svg>لعبة جديدة بنفس الفرق</button></div></div>`);
  const podium = $('.podium', ov);
  const medal = p => p === 1 ? '🏆' : p === 2 ? '🥈' : p === 3 ? '🥉' : arNum(p);
  for (let i = best.length - 1; i >= 0; i--){
    if (!ov.isConnected) return;
    const t = best[i], place = i + 1;
    if (place === 1){ await wait(900); sfx.win(); confetti(300); } else sfx.result();
    podium.insertAdjacentHTML('afterbegin', `<div class="rank${place === 1 ? ' first' : ''}" style="--c:${t.color}">
      <div class="place">${medal(place)}</div>
      <div class="nm"><i></i>${esc(t.name)}</div>
      <div class="info">${t.stars ? `${'⭐'.repeat(Math.min(t.stars, 5))}${t.stars > 5 ? ` ×${t.stars}` : ''}<br>` : ''}المربع ${t.pos}</div></div>`);
    await wait(place === 1 ? 0 : 900);
  }
  const actions = $('.card-actions', ov);
  actions.hidden = false;
  $('[data-a="again"]', ov).onclick = () => { closeOverlay(ov); newRound(); };
}
function newRound(){
  state.teams.forEach(t => Object.assign(t, { pos:1, stars:0, rolls:0, skip:false, lastSnake:null }));
  state.current = 0; state.pending = null; state.gateOpen = !state.settings.gate; state.log = [];
  history = [];
  buildDeck();
  addLog('بدأت لعبة جديدة');
  buildPieces(); renderAll(); save();
}

/* =========================================================
   النوافذ
   ========================================================= */
const modalRoot = $('#modalRoot');
function openOverlay(html, { bare = false, locked = false } = {}){
  const ov = document.createElement('div');
  ov.className = 'overlay';
  ov.innerHTML = html;
  if (!locked){
    ov.addEventListener('click', e => { if (e.target === ov || e.target.closest('[data-close]')) closeOverlay(ov); });
    ov.dataset.dismiss = '1';
  }
  modalRoot.appendChild(ov);
  const f = ov.querySelector('button:not([data-close]), input, select, textarea');
  if (f && !bare) setTimeout(() => f.focus({ preventScroll:true }), 60);
  return ov;
}
function closeOverlay(ov){
  if (!ov || !ov.isConnected) return;
  ov.classList.add('closing');
  setTimeout(() => ov.remove(), 180);
  if (ov._onClose) ov._onClose();
}
function closeAllModals(){ modalRoot.querySelectorAll('.overlay').forEach(o => o.remove()); }
function confirmModal(title, text, okLabel = 'تأكيد', danger = false){
  return new Promise(res => {
    const ov = openOverlay(`<div class="card"><h2>${esc(title)}</h2><p class="sub">${esc(text)}</p>
      <div class="card-actions"><button class="btn ${danger ? 'btn-coral' : 'btn-gold'}" data-a="1">${esc(okLabel)}</button><button class="btn btn-ghost" data-a="0">إلغاء</button></div></div>`);
    ov._onClose = () => res(false);
    clickOf(ov, '[data-a]').then(b => { ov._onClose = null; closeOverlay(ov); res(b.dataset.a === '1'); });
  });
}

/* ---------- الإعدادات ---------- */
function openSettings(){
  if (busy) return;
  const s = state.settings;
  const ov = openOverlay(`<div class="card wide settings">
    <button class="btn btn-ghost card-close" data-close aria-label="إغلاق"><svg class="ic"><use href="#i-x"/></svg></button>
    <h2>الإعدادات</h2><p class="sub">التغييرات تنحفظ تلقائيًا.</p>
    <div class="stepper"><span>عدد الفرق</span>
      <button class="btn btn-ghost btn-sm" data-a="minus" aria-label="أقل">−</button>
      <span class="val" id="sCount">${state.teams.length}</span>
      <button class="btn btn-ghost btn-sm" data-a="plus" aria-label="أكثر">+</button></div>
    <div id="sTeams" style="margin-top:12px"></div>
    <div class="section"><h3>القواعد</h3><div class="grid2">
      ${tg('exact', 'الوصول إلى 100 بالضبط', 'لو الرقم أكبر من المطلوب، الدور ينتقل')}
      ${tg('bounce', 'الارتداد بعد 100', 'يكمل الخطوات الزايدة للخلف')}
      ${tg('challenge', 'مربعات التحدي', 'المربعات اللي عليها ؟ فيها تحدي ±2')}
      ${tg('gate', 'سؤال قبل كل لفّة', 'المقدم يقيّم الإجابة قبل اللف')}
      ${tg('auto', 'تنفيذ تلقائي بعد اللف', 'بدون ضغط "نفّذ الحركة"')}
      ${tg('sound', 'الأصوات', '')}
    </div>
    <label class="field" style="margin-top:8px"><span>مستوى الصوت</span><input type="range" min="0" max="1" step=".05" value="${s.volume}" id="sVol"></label></div>
    <div class="section"><h3>اللعبة</h3><div class="card-actions" style="margin-top:0">
      <button class="btn" data-a="fill"><svg class="ic"><use href="#i-gift"/></svg>تعبئة الخزائن</button>
      <button class="btn btn-coral" data-a="reset"><svg class="ic"><use href="#i-refresh"/></svg>إعادة اللعبة من البداية</button>
    </div></div></div>`);
  function tg(k, t, d){ return `<label class="toggle"><input type="checkbox" data-k="${k}" ${s[k] ? 'checked' : ''}><span>${t}${d ? `<small>${d}</small>` : ''}</span></label>`; }
  const teamsBox = $('#sTeams', ov);
  const drawTeams = () => {
    $('#sCount', ov).textContent = state.teams.length;
    teamsBox.innerHTML = state.teams.map(t => `<div class="team-edit">
      <input class="input" data-name="${t.id}" value="${esc(t.name)}" maxlength="24" aria-label="اسم الفريق">
      <div class="swatches">${PALETTE.map(c => `<button class="swatch${c === t.color ? ' on' : ''}" style="background:${c}" data-col="${t.id}" data-c="${c}" aria-label="لون"></button>`).join('')}</div></div>`).join('');
  };
  drawTeams();
  ov.addEventListener('input', e => {
    const el = e.target;
    if (el.dataset.name !== undefined){ const t = teamById(+el.dataset.name); t.name = el.value.trim() || DEFAULT_NAMES[t.id % 8]; renderAll(); save(); }
    if (el.id === 'sVol'){ s.volume = +el.value; sfx.ensure(); sfx.tick(); save(); }
  });
  ov.addEventListener('change', e => {
    const k = e.target.dataset.k; if (!k) return;
    s[k] = e.target.checked;
    if (k === 'bounce' && s.bounce){ s.exact = true; $('[data-k="exact"]', ov).checked = true; }
    if (k === 'exact' && !s.exact){ s.bounce = false; $('[data-k="bounce"]', ov).checked = false; }
    if (k === 'gate') state.gateOpen = !s.gate;
    markChallenges(); renderAll(); save();
  });
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.col !== undefined){ teamById(+b.dataset.col).color = b.dataset.c; drawTeams(); placePieces(); renderAll(); save(); return; }
    const a = b.dataset.a;
    if (a === 'plus' && state.teams.length < 8){
      const used = new Set(state.teams.map(t => t.id)); let id = 0; while (used.has(id)) id++;
      const t = makeTeam(id); const usedC = new Set(state.teams.map(x => x.color)); t.color = PALETTE.find(c => !usedC.has(c)) || t.color;
      state.teams.push(t); buildPieces(); drawTeams(); renderAll(); save();
    }
    if (a === 'minus' && state.teams.length > 2){
      state.teams.pop(); state.current = Math.min(state.current, state.teams.length - 1);
      if (state.pending && !teamById(state.pending.teamId)) state.pending = null;
      buildPieces(); drawTeams(); renderAll(); save();
    }
    if (a === 'fill'){ closeOverlay(ov); openFill(); }
    if (a === 'reset'){
      closeOverlay(ov);
      if (await confirmModal('إعادة اللعبة؟', 'كل الفرق ترجع للمربع 1، النجوم تنمسح، والخزائن تتعبأ من جديد. الأسماء والإعدادات تبقى.', 'إعادة', true)) newRound();
    }
  });
}

/* ---------- تعبئة الخزائن ---------- */
function openFill(){
  if (busy) return;
  const fill = { ...state.settings.fill };
  const qs = state.chests.filter(c => c.type === 'question' && c.q).map(c => c.q);
  const ov = openOverlay(`<div class="card wide">
    <button class="btn btn-ghost card-close" data-close aria-label="إغلاق"><svg class="ic"><use href="#i-x"/></svg></button>
    <h2>تعبئة الخزائن</h2><p class="sub">حدد عدد كل أمر. الباقي من الخمسين يصير أسئلة، والتوزيع عشوائي. التعبئة تقفل كل الخزائن من جديد.</p>
    <div id="fRows"></div>
    <div class="fill-sum"><span>أوامر: <b id="fSp"></b></span><span>أسئلة: <b id="fQ"></b></span><span class="warn" id="fWarn" hidden>المجموع أكثر من ${CHEST_TOTAL}</span></div>
    <div class="section"><h3>نصوص الأسئلة (اختياري)</h3>
      <label class="field"><span>سطر لكل سؤال. لو تركتها فاضية، الخزنة تعرض "سؤال!" والمقدم يطرح سؤاله.</span>
      <textarea class="input" id="fQs" rows="6" placeholder="ما عاصمة اليابان؟&#10;كم عدد أيام السنة الكبيسة؟">${esc(qs.join('\n'))}</textarea></label></div>
    <div class="card-actions"><button class="btn btn-gold" data-a="apply"><svg class="ic"><use href="#i-check"/></svg>عبّئ الخزائن</button>
      <button class="btn btn-ghost" data-a="def">القيم الافتراضية</button></div></div>`);
  const rows = $('#fRows', ov);
  const draw = () => {
    rows.innerHTML = SPECIALS.map(s => `<div class="fill-row"><div class="fill-ico">${s.icon}</div>
      <div><div class="t">${s.label}</div><div class="d">${s.desc}</div></div>
      <div class="stepper"><button class="btn btn-ghost btn-sm" data-m="${s.key}" aria-label="أقل">−</button><span class="val">${fill[s.key]}</span><button class="btn btn-ghost btn-sm" data-p="${s.key}" aria-label="أكثر">+</button></div></div>`).join('');
    const sp = Object.values(fill).reduce((a, b) => a + b, 0);
    $('#fSp', ov).textContent = sp; $('#fQ', ov).textContent = Math.max(0, CHEST_TOTAL - sp);
    $('#fWarn', ov).hidden = sp <= CHEST_TOTAL;
    $('[data-a="apply"]', ov).disabled = sp > CHEST_TOTAL;
  };
  draw();
  ov.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.m) { fill[b.dataset.m] = Math.max(0, fill[b.dataset.m] - 1); draw(); }
    if (b.dataset.p) { fill[b.dataset.p] = Math.min(CHEST_TOTAL, fill[b.dataset.p] + 1); draw(); }
    if (b.dataset.a === 'def'){ SPECIALS.forEach(s => fill[s.key] = s.def); draw(); }
    if (b.dataset.a === 'apply'){
      remember();
      state.settings.fill = fill;
      const lines = $('#fQs', ov).value.split('\n').map(x => x.trim()).filter(Boolean);
      state.chests = [];
      buildDeck();
      const qChests = state.chests.filter(c => c.type === 'question');
      shuffle(lines.slice()).forEach((q, i) => { if (qChests[i]) qChests[i].q = q; });
      addLog('🎁 تمت تعبئة الخزائن');
      toast('تمت تعبئة الخزائن');
      closeOverlay(ov); renderAll(); save();
    }
  });
}

/* ---------- تحكم سريع ---------- */
function openQuick(){
  if (busy) return;
  let mode = 'delta';
  const ov = openOverlay(`<div class="card">
    <button class="btn btn-ghost card-close" data-close aria-label="إغلاق"><svg class="ic"><use href="#i-x"/></svg></button>
    <h2>تحكم سريع</h2><p class="sub">صحّح موقع أي فريق أو حدّد من عليه الدور.</p>
    <label class="field"><span>الفريق</span><select class="input" id="qT">${state.teams.map(t => `<option value="${t.id}"${t.id === currentTeam().id ? ' selected' : ''}>${esc(t.name)} (المربع ${t.pos})</option>`).join('')}</select></label>
    <div style="display:flex; gap:12px; align-items:end; margin-top:12px; flex-wrap:wrap">
      <div class="field"><span>الطريقة</span><div class="seg"><button class="on" data-mode="delta">تحريك ±</button><button data-mode="set">إلى مربع</button></div></div>
      <label class="field" style="flex:1; min-width:120px"><span id="qLbl">عدد الخطوات (سالب للخلف)</span><input class="input" type="number" id="qV" value="1" inputmode="numeric"></label>
    </div>
    <label class="toggle"><input type="checkbox" id="qFx" checked><span>طبّق السلالم والثعابين بعد الحركة</span></label>
    <div class="card-actions">
      <button class="btn btn-gold" data-a="move"><svg class="ic"><use href="#i-play"/></svg>حرّك</button>
      <button class="btn" data-a="turn">اجعل الدور له</button>
      <button class="btn" data-a="skip">يتجاوز دوره القادم</button>
    </div></div>`);
  ov.addEventListener('click', async e => {
    const b = e.target.closest('button'); if (!b) return;
    if (b.dataset.mode){
      mode = b.dataset.mode;
      ov.querySelectorAll('[data-mode]').forEach(x => x.classList.toggle('on', x === b));
      $('#qLbl', ov).textContent = mode === 'delta' ? 'عدد الخطوات (سالب للخلف)' : 'رقم المربع (1 إلى 100)';
      return;
    }
    const team = teamById(+$('#qT', ov).value);
    const v = Math.trunc(+$('#qV', ov).value || 0);
    if (b.dataset.a === 'turn'){
      remember(); state.current = state.teams.indexOf(team); state.pending = null; state.gateOpen = !state.settings.gate;
      addLog(`🎛️ الدور صار على ${team.name}`); closeOverlay(ov); renderAll(); save();
    }
    if (b.dataset.a === 'skip'){
      remember(); team.skip = !team.skip; addLog(`🎛️ ${team.name}: ${team.skip ? 'يتجاوز دوره القادم' : 'إلغاء التجاوز'}`);
      closeOverlay(ov); renderAll(); save();
    }
    if (b.dataset.a === 'move'){
      const target = mode === 'delta' ? clamp(team.pos + v, 1, 100) : clamp(v, 1, 100);
      if (target === team.pos){ toast('ما فيه تغيير'); return; }
      const fx = $('#qFx', ov).checked;
      closeOverlay(ov);
      remember(); setBusy(true);
      addLog(`🎛️ تحريك ${team.name} من ${team.pos} إلى ${target}`);
      if (mode === 'set' && Math.abs(target - team.pos) > 12){ team.pos = target; placePieces(); flash(target); await wait(300); }
      else await walk(team, target, { delay:200, quietSnakes:true });
      if (fx){ await resolveSquare(team); if (team.pos === 100) await win(team); }
      setBusy(false); renderAll(); save();
    }
  });
}

/* =========================================================
   العرض
   ========================================================= */
const el = {
  turnCard:$('#turnCard'), turnName:$('#turnName'), turnMeta:$('#turnMeta'), gate:$('#gate'),
  roll:$('#rollResult'), spin:$('#btnSpin'), exec:$('#btnExec'), skip:$('#btnSkip'), undo:$('#btnUndo'),
  teams:$('#teams'), log:$('#log'), chests:$('#chests'), chestSub:$('#chestSub'), brandSub:$('#brandSub'),
};

function renderAll(){
  const t = currentTeam();
  el.turnCard.style.setProperty('--c', t.color);
  el.turnName.textContent = t.name;
  el.turnMeta.textContent = `في المربع ${t.pos}${t.stars ? ` · ${'⭐'.repeat(Math.min(t.stars, 5))}` : ''}`;
  el.gate.hidden = !(state.settings.gate && !state.gateOpen);
  const r = state.pending ? state.pending.label : '—';
  if (el.roll.dataset.v !== r){
    el.roll.dataset.v = r;
    el.roll.innerHTML = `<span>${esc(r)}</span>`;
    if (state.pending){ el.roll.classList.remove('pop'); void el.roll.offsetWidth; el.roll.classList.add('pop'); }
  }
  el.teams.innerHTML = state.teams.map(x => `<button class="team${x.id === t.id ? ' current' : ''}" style="--c:${x.color}" data-team="${x.id}" title="اضغط لجعل الدور له">
      <svg class="team-dot" viewBox="0 0 40 52"><use href="#pawn"/></svg>
      <span style="min-width:0"><span class="team-name">${esc(x.name)}</span>
      <span class="team-sub">${x.stars ? `<span class="stars">${'⭐'.repeat(Math.min(x.stars, 5))}${x.stars > 5 ? `×${x.stars}` : ''}</span> ` : ''}${x.skip ? '<span class="skip-tag">يتجاوز دوره القادم</span>' : ''}</span></span>
      <span class="team-pos">${x.pos}</span></button>`).join('');
  el.brandSub.textContent = `${teamsWord(state.teams.length)} · ${state.settings.exact ? (state.settings.bounce ? 'ارتداد بعد 100' : 'الوصول إلى 100 بالضبط') : 'الوصول إلى 100'}`;
  renderChests();
  renderLog();
  markChallenges();
  placePieces();
  updateControls();
}
function renderChests(){
  el.chests.innerHTML = state.chests.map((c, i) => `<button class="chest${c.used ? ' used' : ''}" data-chest="${i}" ${c.used ? 'disabled' : ''} aria-label="الخزنة ${i + 1}${c.used ? ' (مفتوحة)' : ''}">
    <img src="assets/chest.webp" alt="" width="102" height="74"><span class="num">${i + 1}</span></button>`).join('');
  const left = state.chests.filter(c => !c.used).length;
  el.chestSub.textContent = `${left} من ${CHEST_TOTAL} مقفلة`;
}
function addLog(msg){
  const d = new Date();
  state.log.unshift({ t:`${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`, m:msg });
  state.log.length = Math.min(state.log.length, 120);
  renderLog();
  save();
}
function renderLog(){
  el.log.innerHTML = state.log.map(x => `<li><time>${x.t}</time><span>${esc(x.m)}</span></li>`).join('');
}
function updateControls(){
  const gated = state.settings.gate && !state.gateOpen;
  el.spin.disabled = busy || !!state.pending || gated;
  el.exec.disabled = busy || !state.pending;
  el.skip.disabled = busy;
  updateUndo();
  el.chests.classList.toggle('locked', busy);
}
function updateUndo(){ el.undo.disabled = busy || !history.length; }

/* ---------- تنبيهات وقصاصات ---------- */
function toast(msg){
  const box = $('#toasts');
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg;
  box.appendChild(t);
  while (box.children.length > 3) box.firstChild.remove();
  setTimeout(() => { t.classList.add('out'); setTimeout(() => t.remove(), 260); }, 2600);
}
const cv = $('#confetti'), cx = cv.getContext('2d');
let bits = [], raf = 0;
function confetti(n){
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  cv.width = innerWidth * devicePixelRatio; cv.height = innerHeight * devicePixelRatio;
  const cols = ['#ffc94d','#34d29b','#4cb8f5','#ff5b7a','#b98cff','#fff'];
  for (let i = 0; i < n; i++) bits.push({
    x:innerWidth * (.2 + Math.random() * .6), y:innerHeight * .35, vx:(Math.random() - .5) * 16, vy:-6 - Math.random() * 12,
    r:4 + Math.random() * 6, a:Math.random() * 6, va:(Math.random() - .5) * .4, c:cols[i % cols.length], life:0,
  });
  if (!raf) raf = requestAnimationFrame(drawBits);
}
function drawBits(){
  cx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
  cx.clearRect(0, 0, innerWidth, innerHeight);
  bits.forEach(b => {
    b.vy += .35; b.vx *= .99; b.x += b.vx; b.y += b.vy; b.a += b.va; b.life++;
    cx.save(); cx.translate(b.x, b.y); cx.rotate(b.a); cx.fillStyle = b.c; cx.fillRect(-b.r, -b.r / 2, b.r * 2, b.r); cx.restore();
  });
  bits = bits.filter(b => b.y < innerHeight + 40 && b.life < 400);
  raf = bits.length ? requestAnimationFrame(drawBits) : (cx.clearRect(0, 0, innerWidth, innerHeight), 0);
}

/* =========================================================
   الربط
   ========================================================= */
function bind(){
  el.spin.onclick = doSpin;
  el.exec.onclick = doExecute;
  el.skip.onclick = doSkip;
  el.undo.onclick = undo;
  $('#gateRight').onclick = () => gateAnswer(true);
  $('#gateWrong').onclick = () => gateAnswer(false);
  $('#btnSettings').onclick = openSettings;
  $('#btnQuick').onclick = openQuick;
  $('#btnFill').onclick = openFill;
  $('#btnEnd').onclick = endGame;
  $('#btnFull').onclick = toggleFull;
  el.chests.addEventListener('click', e => { const b = e.target.closest('[data-chest]'); if (b) openChest(+b.dataset.chest); });
  el.teams.addEventListener('click', e => {
    const b = e.target.closest('[data-team]'); if (!b || busy) return;
    const t = teamById(+b.dataset.team);
    if (t.id === currentTeam().id) return;
    confirmModal(`الدور على ${t.name}؟`, 'ينتقل الدور لهذا الفريق مباشرة.', 'انقل الدور').then(ok => {
      if (!ok) return;
      remember(); state.current = state.teams.indexOf(t); state.pending = null; state.gateOpen = !state.settings.gate;
      addLog(`🎛️ الدور صار على ${t.name}`); renderAll(); save();
    });
  });
  document.addEventListener('keydown', e => {
    if (e.target.closest('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
    if (modalRoot.querySelector('.overlay')) { if (e.key === 'Escape'){ const o = [...modalRoot.querySelectorAll('.overlay[data-dismiss]')].pop(); if (o) closeOverlay(o); } return; }
    if ($('#app').hidden) return;
    if (e.code === 'Space'){ e.preventDefault(); doSpin(); }
    else if (e.key === 'Enter'){ if (!e.target.closest('button')) { e.preventDefault(); doExecute(); } }
    else if (e.key === 'z' || e.key === 'Z' || e.key === 'ز'){ undo(); }
    else if (e.key === 'f' || e.key === 'F' || e.key === 'ب'){ toggleFull(); }
  });
}
function toggleFull(){
  try{
    if (!document.fullscreenElement) document.documentElement.requestFullscreen();
    else document.exitFullscreen();
  }catch{ toast('ملء الشاشة غير مدعوم هنا'); }
}

function startApp(){
  $('#start').hidden = true;
  $('#app').hidden = false;
  sfx.ensure();
  buildBoard(); buildPieces(); renderAll();
}

function init(){
  // رمز القطعة للقائمة الجانبية
  const sym = document.createElementNS('http://www.w3.org/2000/svg', 'symbol');
  sym.id = 'pawn'; sym.setAttribute('viewBox', '0 0 40 52');
  sym.innerHTML = pawnSVG.replace(/^<svg[^>]*>|<\/svg>$/g, '');
  $('svg defs').appendChild(sym);

  const saved = load();
  if (saved){
    $('#btnContinue').hidden = false; $('#startHint').hidden = false;
    $('#btnNew').classList.remove('btn-gold');
  } else {
    $('#btnNew').classList.add('btn-gold');
  }
  $('#btnContinue').onclick = () => { state = saved; if (!state.chests.length) buildDeck(); startApp(); };
  $('#btnNew').onclick = () => {
    const keep = saved ? { settings:saved.settings, teams:saved.teams.map(t => ({ ...t, pos:1, stars:0, rolls:0, skip:false, lastSnake:null })) } : {};
    state = { ...state, ...keep, current:0, pending:null, chests:[], log:[], rotation:0 };
    state.gateOpen = !state.settings.gate;
    buildDeck(); addLog('بدأت لعبة جديدة'); save();
    startApp();
  };
  bind();
}
init();
})();
