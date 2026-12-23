const SUPABASE_URL = 'YOUR_SUPABASE_URL';
const SUPABASE_ANON_KEY = 'YOUR_SUPABASE_ANON_KEY';

const UNLOCK = Date.parse('2027-01-01T00:00:00+08:00');
const CATS = { paalam:'🕯️ Goodbye 2026', hello:'🎆 Hello 2027', unsent:'💌 Unsent / Heartfelt', pasko:'🎄 Holiday Wishes', burn:'🔥 2026 Burn Book' };
const VOICE_BUCKET = 'voice-messages';
const MAX_VOICE_BYTES = 5 * 1024 * 1024;
const MAX_VOICE_SECONDS = 60;
const SONGS = ['Sana Ngayong Pasko','Christmas in Our Hearts','Through the Years','Huling El Bimbo','Auld Lang Syne','Bawat Piyesa','Umaasa'];
const EMOJI = { heart:'❤️', fire:'🔥', teary:'🥹', laugh:'😂' };
const $ = s => document.querySelector(s);
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const btn = (text, fn, parent) => { const b = el('button', '', text); b.type = 'button'; b.onclick = fn; parent.append(b); return b; };
const load = (k, d) => { try { return JSON.parse(localStorage.getItem('pw_' + k)) ?? d; } catch { return d; } };
const save = (k, v) => { try { localStorage.setItem('pw_' + k, JSON.stringify(v)); } catch {} };
const toast = m => { $('#toast').textContent = m; clearTimeout(toast.t); toast.t = setTimeout(() => $('#toast').textContent = '', 4000); };

const params = new URLSearchParams(location.search);
let linked = params.get('note'), forName = (params.get('for') || '').toLowerCase();
let notes = [], filter = 'all', offset = 0, openedAt = 0, channel;
let cursor = null, hasMore = false, pendingNew = 0, searchTimer;
let recorder, voiceChunks = [], voiceBlob = null, voiceUrl = '', voiceTimer, voiceSeconds = 0, voiceRequest = 0, messageMode = 'text';
const mine = load('mine', []), reacted = load('reacted', []), opened = load('opened', []), rand = {};
const client = load('client', null) || Math.random().toString(36).slice(2) + Date.now();
save('client', client);
const now = () => Date.now() + offset; // server-corrected clock
const db = SUPABASE_URL.startsWith('http') ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;

async function rpc(name, args) {
  if (!db) throw new Error('Add your Supabase URL and key in app.js.');
  const { data, error } = await db.rpc(name, args);
  if (error) throw new Error(error.message);
  return data;
}
async function refresh(append = false) {
  if (!db) {
    $('#errorBanner').hidden = false;
    $('#errorText').textContent = 'Connect this site to Supabase to load and publish notes.';
    $('#wall').replaceChildren(el('p', '', 'The message wall will appear here once Supabase is configured.'));
    return;
  }
  if (!append && notes.length === 0) $('#wall').replaceChildren(...Array.from({ length: 3 }, () => el('div', 'skeleton-card')));
  $('#retryLoad').disabled = true;
  try {
    if (!append) cursor = null;
    const [page, total] = await Promise.all([
      rpc('get_notes', {
        p_before: append ? cursor?.created_at : null,
        p_before_id: append ? cursor?.id : null,
        p_limit: 31,
        p_search: $('#search').value.trim() || null,
        p_recipient: forName || null,
        p_category: CATS[filter] ? filter : null
      }),
      rpc('note_count')
    ]);
    hasMore = page.length > 30;
    const batch = page.slice(0, 30);
    if (batch.length) cursor = { created_at: batch.at(-1).created_at, id: batch.at(-1).id };
    if (linked && !batch.some(n => n.id === linked) && /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(linked)) {
      batch.push(...await rpc('get_notes', { p_id: linked, p_limit: 1 }));
    }
    notes = append ? [...notes, ...batch.filter(n => !notes.some(old => old.id === n.id))] : batch;
    if (batch[0]) offset = Date.parse(batch[0].server_now) - Date.now();
    $('#total').textContent = total;
    $('#errorBanner').hidden = true;
    render();
  } catch (e) {
    $('#errorBanner').hidden = false;
    $('#errorText').textContent = navigator.onLine ? `Could not load messages: ${e.message}` : 'You appear to be offline. Check your connection and retry.';
    if (!notes.length) $('#wall').replaceChildren(el('p', '', 'Messages could not be loaded.'));
  } finally { $('#retryLoad').disabled = false; }
}

function card(n) {
  const c = el('article', 'card c' + n.color);
  c.dataset.id = n.id;
  c.style.setProperty('--tilt', ((parseInt(n.id.slice(0, 2), 16) % 25 - 12) / 10) + 'deg');
  const capsule = n.unlock_at && Date.parse(n.unlock_at);
  const locked = n.message == null;
  c.append(el('small', '', CATS[n.category]));
  if (n.recipient) c.append(el('p', '', 'To: ' + n.recipient));
  if (locked) {
    c.classList.add('sealed');
    const t = el('b', 'cd'); t.dataset.until = capsule;
    c.append(el('div', 'envelope', '✉️'), el('p', '', 'Sealed until 2027'), t);
  } else if (capsule && !opened.includes(n.id)) {
    btn('💌 Open time capsule', () => { opened.push(n.id); save('opened', opened); render(); burst(innerWidth / 2, innerHeight / 2, '🎊'); }, c);
  } else {
    if (n.message) c.append(el('p', 'msg', n.message));
    if (n.audio_path && db) {
      const audio = el('audio');
      audio.controls = true;
      audio.preload = 'none';
      audio.src = db.storage.from(VOICE_BUCKET).getPublicUrl(n.audio_path).data.publicUrl;
      audio.setAttribute('aria-label', 'Voice message from ' + n.username);
      c.append(audio);
    }
  }
  c.append(el('b', '', '— ' + n.username));
  if (n.song) {
    const a = el('a'); a.href = 'https://www.youtube.com/results?search_query=' + encodeURIComponent(n.song);
    a.target = '_blank'; a.rel = 'noopener';
    a.append(el('span', 'disc', '💿'), ' ' + n.song);
    c.append(el('br'), a);
  }
  if (n.expires_at) { const bar = el('div', 'ember'); bar.dataset.end = Date.parse(n.expires_at); c.append(bar); }
  const row = el('div');
  for (const [key, icon] of Object.entries(EMOJI)) {
    const id = n.id + key;
    btn(icon + ' ' + n[key], async e => {
      if (reacted.includes(id)) return;
      reacted.push(id); save('reacted', reacted);
      const b = e.currentTarget;
      try { await rpc('increment_reaction', { row_id: n.id, reaction_key: key }); b.textContent = icon + ' ' + (++n[key]); }
      catch (err) { reacted.splice(reacted.indexOf(id), 1); save('reacted', reacted); toast(err.message); }
    }, row);
  }
  btn('Copy Link', () => copy(location.origin + location.pathname + '?note=' + n.id), row);
  if (n.recipient) btn('Link for them', () => copy(location.origin + location.pathname + '?for=' + encodeURIComponent(n.recipient)), row);
  if (n.message && !locked && (!capsule || opened.includes(n.id))) btn('Share Card', () => share(n), row);
  btn('Report', async e => {
    const reportButton = e.currentTarget;
    reportButton.disabled = true;
    reportButton.textContent = 'Reported';
    try { await rpc('report_note', { row_id: n.id, client_id: client }); toast('Report received. Thank you.'); }
    catch (error) { reportButton.disabled = false; reportButton.textContent = 'Report'; toast(error.message); }
  }, row);
  c.append(row);
  return c;
}

function render() {
  const q = $('#search').value.trim().toLowerCase(), sort = $('#sort').value;
  let list = notes.filter(n => (!n.expires_at || Date.parse(n.expires_at) > now())
    && (filter === 'all' || (filter === 'mine' ? mine.includes(n.id) : n.category === filter))
    && (!forName || (n.recipient || '').toLowerCase().includes(forName))
    && [n.username, n.recipient, n.message].join(' ').toLowerCase().includes(q));
  const score = n => n.heart + n.fire + n.teary + n.laugh;
  if (sort === 'top') list.sort((a, b) => score(b) - score(a));
  if (sort === 'random') list = list.sort((a, b) => (rand[a.id] ??= Math.random()) - (rand[b.id] ??= Math.random())).slice(0, 1);
  const cards = list.map(card);
  const emptyMessage = forName ? 'No note for that name yet.' : q ? 'No notes match your search.' : filter !== 'all' && filter !== 'mine' ? 'No notes in this category yet.' : 'No notes here yet. Be the first to write one.';
  $('#wall').replaceChildren(...(cards.length ? cards : [el('p', '', emptyMessage)]));
  if (forName) { cards.forEach(c => c.classList.add('spot')); btn('Show all notes', () => { forName = ''; render.scrolled = false; refresh(); }, $('#wall')); }
  const hit = linked && cards.find(c => c.dataset.id === linked);
  if (hit) { hit.classList.add('spot'); if (!render.scrolled) { render.scrolled = true; hit.scrollIntoView({ behavior: 'smooth', block: 'center' }); } }
  $('#loadMore').hidden = !hasMore;
  tick();
}

function tick() {
  const fmt = ms => { const s = Math.max(0, Math.floor(ms / 1000)); return `${Math.floor(s / 86400)}d ${Math.floor(s / 3600) % 24}h ${Math.floor(s / 60) % 60}m ${s % 60}s`; };
  $('#countdown').textContent = now() >= UNLOCK ? 'Happy New Year 2027! 🎉' : fmt(UNLOCK - now());
  document.querySelectorAll('.cd').forEach(t => {
    t.textContent = fmt(t.dataset.until - now());
    if (now() >= t.dataset.until && Date.now() - (tick.last || 0) > 5000) { tick.last = Date.now(); refresh(); }
  });
  document.querySelectorAll('.ember').forEach(b => {
    const left = b.dataset.end - now(), c = b.parentElement;
    b.style.width = Math.max(0, Math.min(100, left / 600)) + '%';
    if (left <= 0 && !c.classList.contains('burn')) { c.classList.add('burn'); setTimeout(() => c.remove(), 1400); }
  });
  const wait = Math.ceil((load('last', 0) + 30000 - Date.now()) / 1000);
  $('#post').disabled = wait > 0 || tick.busy;
  $('#post').textContent = tick.busy ? 'Posting…' : wait > 0 ? `Wait ${wait}s` : 'Pin note';
  $('#capRow').hidden = now() >= UNLOCK || $('[name=category]').value === 'burn';
}

function burst(x, y, icon = '✨') {
  if (document.hidden) return;
  for (let i = 0; i < 18; i++) {
    const s = el('span', 'fx', icon);
    s.style.left = x + 'px'; s.style.top = y + 'px';
    s.style.setProperty('--x', (Math.random() * 300 - 150) + 'px');
    s.style.setProperty('--y', (Math.random() * 300 - 200) + 'px');
    document.body.append(s); setTimeout(() => s.remove(), 1600);
  }
}
const sky = icon => burst(Math.random() * innerWidth, innerHeight * (.2 + Math.random() * .6), icon);
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast('Link copied.'); } catch { prompt('Copy this link:', text); }
}

async function share(n) {
  toast('Making your card…');
  try {
    if (!window.html2canvas) await new Promise((ok, no) => {
      const s = el('script'); s.src = 'https://cdn.jsdelivr.net/npm/html2canvas@1.4.1/dist/html2canvas.min.js';
      s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Could not load the card maker.')); }; document.head.append(s);
    });
    const box = el('section', 'story');
    const note = el('div', 'c' + n.color, (n.recipient ? `To: ${n.recipient}\n\n` : '') + n.message + `\n\n— ${n.username}`);
    box.append(el('h2', '', 'Paalam 2026, Hello 2027'), note, el('p', '', n.song ? '💿 ' + n.song : '🎄✨🎆'), el('p', 'story-watermark', location.host));
    document.body.append(box);
    let canvas;
    try { await document.fonts.ready; canvas = await html2canvas(box, { scale: 1, width: 1080, height: 1920 }); } finally { box.remove(); }
    const blob = await new Promise(r => canvas.toBlob(r, 'image/png'));
    const dataUrl = canvas.toDataURL('image/png');
    const file = new File([blob], 'paalam2026.png', { type: 'image/png' });
    const inFB = /FBAN|FBAV|FB_IAB|Messenger/i.test(navigator.userAgent);
    if (navigator.canShare?.({ files: [file] })) {
      try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
    }
    $('#preview img').src = dataUrl; $('#preview a').href = dataUrl; $('#preview').hidden = false;
    if (!inFB) $('#preview a').click();
  } catch (e) { toast(e.message); }
}

// Setup
for (const [key, label] of Object.entries({ all: 'All', ...CATS, mine: '📌 My Notes' })) {
  const b = btn(label, () => {
    filter = key;
    document.querySelectorAll('#filters button').forEach(x => x.classList.toggle('on', x === b));
    if (key === 'mine') render(); else refresh();
  }, $('#filters'));
  if (key === 'all') b.className = 'on';
}
const form = $('#form');
for (const [k, v] of Object.entries(CATS)) form.category.add(new Option(v, k));
form.songPick.add(new Option('No song', ''));
SONGS.forEach(s => form.songPick.add(new Option(s)));
form.category.onchange = () => { $('#burnRow').hidden = form.category.value !== 'burn'; tick(); };
form.message.oninput = () => {
  const length = form.message.value.length;
  $('#count').textContent = `${length} / 500`;
  $('#count').classList.toggle('near-limit', length >= 450);
};
function updateVoiceTime() {
  const mins = Math.floor(voiceSeconds / 60), secs = voiceSeconds % 60;
  $('#voiceTime').textContent = `${mins}:${String(secs).padStart(2, '0')} / 1:00`;
}
function clearVoiceRecording() {
  if (voiceUrl) URL.revokeObjectURL(voiceUrl);
  voiceUrl = '';
  voiceBlob = null;
  $('#voicePlayback').removeAttribute('src');
  $('#voicePlayback').hidden = true;
  $('#redoVoice').hidden = true;
  $('#voiceStatus').textContent = 'No recording yet.';
  $('#recordVoice').hidden = false;
  voiceSeconds = 0;
  updateVoiceTime();
}
function stopVoiceRecording() {
  voiceRequest++;
  clearInterval(voiceTimer);
  if (recorder?.state === 'recording') recorder.stop();
  $('#recordVoice').disabled = false;
  $('#recordVoice').classList.remove('recording');
  $('#recordVoice').textContent = '● Start recording';
  $('#stopVoice').disabled = true;
}
$('#textMode').onclick = () => setMessageMode('text');
$('#voiceMode').onclick = () => setMessageMode('voice');
function setMessageMode(mode) {
  if (mode === 'text' && recorder?.state === 'recording') stopVoiceRecording();
  messageMode = mode;
  $('#textMode').classList.toggle('on', mode === 'text');
  $('#voiceMode').classList.toggle('on', mode === 'voice');
  $('#textMode').setAttribute('aria-pressed', mode === 'text');
  $('#voiceMode').setAttribute('aria-pressed', mode === 'voice');
  $('#textComposer').hidden = mode !== 'text';
  $('#voiceComposer').hidden = mode !== 'voice';
  form.message.required = mode === 'text';
}
$('#recordVoice').onclick = async () => {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    return toast('Voice recording is not supported in this browser. Try a current version of Chrome, Edge, or Safari.');
  }
  let stream;
  const request = ++voiceRequest;
  try {
    stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (request !== voiceRequest) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find(type => MediaRecorder.isTypeSupported(type));
    recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    voiceChunks = [];
    voiceSeconds = 0;
    updateVoiceTime();
    recorder.ondataavailable = event => { if (event.data.size) voiceChunks.push(event.data); };
    recorder.onstop = () => {
      stream.getTracks().forEach(track => track.stop());
      voiceBlob = new Blob(voiceChunks, { type: recorder.mimeType || 'audio/webm' });
      if (voiceBlob.size > MAX_VOICE_BYTES) {
        clearVoiceRecording();
        toast('That recording is over 5 MB. Please record a shorter message.');
        return;
      }
      voiceUrl = URL.createObjectURL(voiceBlob);
      $('#voicePlayback').src = voiceUrl;
      $('#voicePlayback').hidden = false;
      $('#recordVoice').hidden = true;
      $('#redoVoice').hidden = false;
      $('#voiceStatus').textContent = 'Recording ready to post.';
    };
    recorder.start();
    $('#recordVoice').disabled = true;
    $('#recordVoice').classList.add('recording');
    $('#recordVoice').textContent = 'Recording…';
    $('#stopVoice').disabled = false;
    $('#voiceStatus').textContent = 'Recording. Select Stop when you are finished.';
    voiceTimer = setInterval(() => {
      voiceSeconds++;
      updateVoiceTime();
      if (voiceSeconds >= MAX_VOICE_SECONDS) stopVoiceRecording();
    }, 1000);
  } catch (error) {
    stream?.getTracks().forEach(track => track.stop());
    toast(error.name === 'NotAllowedError' ? 'Allow microphone access to record a voice message.' : 'Could not start recording. Check your microphone and try again.');
  }
};
$('#stopVoice').onclick = stopVoiceRecording;
$('#redoVoice').onclick = clearVoiceRecording;
$('#dice').onclick = () => {
  const a = ['Secret Santa', 'Midnight Sparkler', 'Noche Buena Kid', '2027 Plot Twist', 'Puto Bumbong Fan', 'Ninong on Leave'];
  form.username.value = `${a[Math.random() * a.length | 0]} #${100 + Math.random() * 900 | 0}`;
};
$('#fab').onclick = () => { openedAt = Date.now(); $('#modal').hidden = false; };
$('#promptWrite').onclick = () => $('#fab').click();
$('#promptVoice').onclick = () => { $('#fab').click(); setMessageMode('voice'); };
$('#exploreWall').onclick = () => $('#wall').scrollIntoView({ behavior: 'smooth', block: 'start' });
function closeOverlay(overlay) {
  if (overlay.id === 'modal') stopVoiceRecording();
  overlay.hidden = true;
}
document.querySelectorAll('.close').forEach(b => b.onclick = () => closeOverlay(b.closest('.overlay')));
document.querySelectorAll('.overlay').forEach(overlay => overlay.addEventListener('click', e => {
  if (e.target === overlay) closeOverlay(overlay);
}));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') document.querySelectorAll('.overlay:not([hidden])').forEach(closeOverlay);
});
form.onsubmit = async e => {
  e.preventDefault();
  if (tick.busy || Date.now() - load('last', 0) < 30000) return;
  if (form.website.value || Date.now() - openedAt < 2000) return toast('Please wait a moment, then try again.');
  const p = {
    username: form.username.value.trim(), recipient: form.recipient.value.trim(),
    message: messageMode === 'text' ? form.message.value.trim().replace(/\n{3,}/g, '\n\n') : '',
    song: form.songCustom.value.trim() || form.songPick.value,
    category: form.category.value, color: +form.color.value,
    capsule: form.capsule.checked, burn: form.burn.checked, audio_path: null, client_id: client
  };
  if (!p.username || (messageMode === 'text' && !p.message) || (messageMode === 'voice' && !voiceBlob)) return toast(messageMode === 'voice' ? 'Record a voice message before posting.' : 'Add your name and a message.');
  const problem = [p.username, p.recipient, p.message, p.song].map(checkContent).find(Boolean);
  if (problem) return toast(problem);
  tick.busy = true; tick();
  let uploadedPath = '';
  try {
    if (messageMode === 'voice') {
      if (!db) throw new Error('Voice messages need Supabase. Add your project URL and key in app.js, then set up the voice storage bucket.');
      const extension = voiceBlob.type.includes('mp4') ? 'm4a' : 'webm';
      uploadedPath = `voice/${crypto.randomUUID()}.${extension}`;
        const { error } = await db.storage.from(VOICE_BUCKET).upload(uploadedPath, voiceBlob, {
          contentType: voiceBlob.type.split(';')[0],
        cacheControl: '3600',
        upsert: false
      });
      if (error) throw new Error(error.message);
      p.audio_path = uploadedPath;
    }
    const id = await rpc('post_note', { p });
    mine.push(id); save('mine', mine); save('last', Date.now());
    form.reset(); clearVoiceRecording(); setMessageMode('text'); form.category.onchange(); form.message.oninput();
    $('#modal').hidden = true; toast('Note pinned.'); await refresh();
  } catch (err) { toast(err.message); }
  tick.busy = false; tick();
};
$('#search').oninput = () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => { linked = null; render.scrolled = false; refresh(); }, 300);
};
$('#retryLoad').onclick = () => refresh();
$('#loadMore').onclick = () => refresh(true);
$('#newNotes').onclick = async () => {
  pendingNew = 0;
  $('#newNotes').hidden = true;
  render.scrolled = false;
  await refresh();
  $('#wall').scrollIntoView({ behavior: 'smooth', block: 'start' });
};
$('#sort').onchange = () => { for (const k in rand) delete rand[k]; render(); };
$('#forBtn').onclick = () => {
  const name = prompt('What name or nickname should we look for?')?.trim();
  if (name) { forName = name.toLowerCase(); filter = 'all'; $('#search').value = ''; render.scrolled = false; refresh().then(() => $('#wall').scrollIntoView()); }
};
let fireworks = now() >= Date.parse('2026-12-31T00:00+08:00') && now() < Date.parse('2027-01-02T00:00+08:00');
const fwState = () => $('#fw').setAttribute('aria-pressed', fireworks);
$('#fw').onclick = () => { fireworks = !fireworks; fwState(); if (fireworks) sky('🎇'); };
fwState();
for (let i = 0; i < 25; i++) {
  const f = el('i'); f.style.left = Math.random() * 100 + 'vw';
  f.style.animationDuration = 7 + Math.random() * 8 + 's'; f.style.animationDelay = -Math.random() * 15 + 's';
  $('#snow').append(f);
}
$('#spark').onclick = () => {
  if (Date.now() - (sky.last || 0) < 3000) return;
  sky.last = Date.now(); sky(); channel?.send({ type: 'broadcast', event: 'spark', payload: {} });
};
if (db) {
  let timer;
  channel = db.channel('wall', { config: { presence: { key: client } } });
  channel.on('presence', { event: 'sync' }, () => $('#online').textContent = Object.keys(channel.presenceState()).length)
    .on('broadcast', { event: 'spark' }, () => sky())
    .on('broadcast', { event: 'changed' }, ({ payload }) => {
      if (payload?.client === client) return;
      pendingNew++;
      $('#newNotes').textContent = `New notes available (${pendingNew}) — Tap to view`;
      $('#newNotes').hidden = false;
      clearTimeout(timer);
      timer = setTimeout(() => { $('#total').textContent = String(Number($('#total').textContent || 0) + pendingNew); }, 1000);
    })
    .subscribe(s => { if (s === 'SUBSCRIBED') channel.track({ at: Date.now() }); });
}
window.addEventListener('offline', () => {
  $('#errorBanner').hidden = false;
  $('#errorText').textContent = 'You appear to be offline. Check your connection.';
});
window.addEventListener('online', () => refresh());
document.addEventListener('visibilitychange', () => { document.body.classList.toggle('paused', document.hidden); if (!document.hidden) refresh(); });
setInterval(() => { if (!document.hidden) { tick(); if (fireworks && Math.random() < .5) sky('🎇'); } }, 1000);
refresh();
