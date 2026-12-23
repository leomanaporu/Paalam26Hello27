const configured = SUPABASE_URL.startsWith('http') && SUPABASE_ANON_KEY !== 'YOUR_SUPABASE_ANON_KEY';
const client = configured ? supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY) : null;
const $ = selector => document.querySelector(selector);
const demoNotes = [
  { id: 'demo-1', username: 'Sample visitor', message: 'A sample note with two reports, ready for review.', category: 'hello', reports: 2, is_hidden: false, created_at: new Date(Date.now() - 1500000).toISOString() },
  { id: 'demo-2', username: 'Demo alias', recipient: 'A friend', message: 'Please review the full context before deciding whether a note breaks the wall rules.', category: 'unsent', reports: 0, is_hidden: false, created_at: new Date(Date.now() - 5400000).toISOString() },
  { id: 'demo-3', username: 'Test account', message: 'This sample represents a note already removed from the wall.', category: 'paalam', reports: 5, is_hidden: true, created_at: new Date(Date.now() - 9000000).toISOString() }
];
let secret = '';
let notes = [];
let demoMode = false;

if (!client) {
  $('#admin-secret').value = '';
  $('#login-status').textContent = 'Set the Supabase project URL and public anon key in supabase_config.js before signing in.';
  $('#demo-access').hidden = false;
}

function openDemo() {
  demoMode = true;
  secret = '';
  notes = demoNotes.map(note => ({ ...note }));
  $('#queue-search').value = '';
  $('#queue-filter').value = 'all';
  $('#login-view').hidden = true;
  $('#panel-view').hidden = false;
  $('#demo-banner').hidden = false;
  $('#panel-status').textContent = '';
  renderQueue();
}

async function loadQueue() {
  if (!client) {
    $('#login-status').textContent = 'Configure the Supabase URL and public anon key in supabase_config.js first.';
    return;
  }
  $('#panel-status').textContent = 'Loading moderation queue…';
  $('#refresh-queue').disabled = true;
  try {
    const { data, error } = await client.rpc('admin_list', { p_secret: secret });
    if (error) throw error;
    if (!data?.authorized) throw new Error('The moderation key was not accepted.');
    demoMode = false;
    notes = data.notes || [];
    $('#login-view').hidden = true;
    $('#panel-view').hidden = false;
    $('#demo-banner').hidden = true;
    renderQueue();
    $('#panel-status').textContent = '';
  } catch (error) {
    const message = error.message || 'Could not load the moderation queue.';
    if ($('#panel-view').hidden) {
      secret = '';
      $('#admin-secret').value = '';
      $('#login-status').textContent = message;
    } else {
      $('#panel-status').textContent = message;
    }
  } finally {
    $('#refresh-queue').disabled = false;
  }
}

function renderQueue() {
  const reportedOnly = $('#queue-filter').value === 'reported';
  const query = $('#queue-search').value.trim().toLowerCase();
  const visible = notes.filter(note => (!reportedOnly || note.reports > 0)
    && (!query || [note.message, note.username, note.recipient, note.recipient_name, note.category]
      .some(value => (value || '').toLowerCase().includes(query))));
  $('#queue-count').textContent = `${visible.length} shown · ${visible.filter(note => note.reports > 0).length} reported`;
  const list = $('#moderation-list');
  list.replaceChildren();
  if (!visible.length) {
    const empty = document.createElement('p');
    empty.className = 'admin-empty';
    empty.textContent = query ? `No notes match "${query}".` : reportedOnly ? 'No reported notes in the recent queue.' : 'No notes in the recent queue.';
    list.append(empty);
    return;
  }

  for (const note of visible) {
    const item = document.createElement('article');
    item.className = 'moderation-item';
    const details = document.createElement('div');
    details.className = 'moderation-meta';
    const author = document.createElement('strong');
    author.textContent = note.username || 'Unknown author';
    const date = document.createElement('time');
    date.dateTime = note.created_at;
    date.textContent = new Date(note.created_at).toLocaleString();
    const flags = document.createElement('span');
    flags.className = note.reports ? 'report-count flagged' : 'report-count';
    flags.textContent = `${note.reports || 0} ${note.reports === 1 ? 'report' : 'reports'}`;
    details.append(author, date, flags);

    const content = document.createElement('p');
    content.className = 'moderation-content';
    content.textContent = note.message || (note.audio_path ? '[Voice message]' : '[Empty message]');
    item.append(details);
    if (note.recipient_name || note.recipient) {
      const recipient = document.createElement('p');
      recipient.className = 'admin-muted';
      recipient.textContent = `To: ${note.recipient_name || note.recipient}`;
      item.append(recipient);
    }
    item.append(content);

    if (note.audio_path && client) {
      const audio = document.createElement('audio');
      audio.controls = true;
      audio.preload = 'none';
      audio.src = client.storage.from('voice-messages').getPublicUrl(note.audio_path).data.publicUrl;
      audio.setAttribute('aria-label', `Voice message from ${note.username || 'unknown author'}`);
      item.append(audio);
    }

    const actions = document.createElement('div');
    actions.className = 'moderation-actions';
    const state = document.createElement('span');
    state.textContent = note.is_hidden ? 'Already removed' : (note.category || 'Uncategorized');
    actions.append(state);
    if (!note.is_hidden) {
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'remove-note';
      remove.textContent = demoMode ? 'Remove sample' : 'Remove from wall';
      remove.onclick = () => hideNote(note, remove);
      actions.append(remove);
    }
    item.append(actions);
    list.append(item);
  }
}

async function hideNote(note, button) {
  const prompt = demoMode
    ? 'Remove this sample note from the preview? No real data will change.'
    : 'Remove this note from the public wall? This cannot be undone here.';
  if (!confirm(prompt)) return;
  button.disabled = true;
  if (demoMode) {
    note.is_hidden = true;
    renderQueue();
    $('#panel-status').textContent = 'Sample note removed from this preview only.';
    return;
  }
  try {
    const { data, error } = await client.rpc('admin_hide', { row_id: note.id, secret });
    if (error) throw error;
    if (data !== true) throw new Error('The moderation key was not accepted.');
    note.is_hidden = true;
    renderQueue();
    $('#panel-status').textContent = 'Note removed from the public wall.';
  } catch (error) {
    button.disabled = false;
    $('#panel-status').textContent = error.message || 'Could not remove this note.';
  }
}

$('#login-form').addEventListener('submit', event => {
  event.preventDefault();
  secret = $('#admin-secret').value;
  $('#login-status').textContent = '';
  loadQueue();
});
$('#demo-preview').addEventListener('click', openDemo);
$('#refresh-queue').addEventListener('click', () => demoMode ? openDemo() : loadQueue());
$('#queue-filter').addEventListener('change', renderQueue);
$('#queue-search').addEventListener('input', renderQueue);
$('#lock-panel').addEventListener('click', () => {
  secret = '';
  notes = [];
  demoMode = false;
  $('#admin-secret').value = '';
  $('#panel-view').hidden = true;
  $('#demo-banner').hidden = true;
  $('#login-view').hidden = false;
  $('#login-status').textContent = 'Panel locked.';
});