(() => {
  // Add words here. Each letter may repeat (e.g. "puuutaaa").
  const whole = ['puta','gago','gaga','tanga','bobo','ulol','kupal','pakyu','iyot','tite','puke','pekpek','burat','shit','cunt','ass','leche','lintik','bwisit','buwisit','shet','tae','inutil'];
  const anywhere = ['putangina','tangina','tarantado','punyeta','punyemas','hinayupak','siraulo','pakshet','kantot','hindot','fuck','bitch','asshole','nigger','nigga','faggot'];
  const rx = w => w.split('').map(c => c + '+').join('');
  const bad = [...whole.map(w => new RegExp('\\b' + rx(w) + '\\b')), ...anywhere.map(w => new RegExp(rx(w)))];
  const leet = { 0:'o', 1:'i', 3:'e', 4:'a', 5:'s', 7:'t', '@':'a', '$':'s', '!':'i' };

  window.checkContent = text => {
    const raw = text.normalize('NFKC').replace(/[\u200B-\u200D\uFEFF]/g, '').toLowerCase();
    if (/(https?:|www\.|\.(com|ph|net|org|me|ly|gl|io|co|xyz)\b|\bdot\s*(com|ph|me)\b)/.test(raw)) return 'Links are not allowed.';
    if (/(\+?63|0)9\d{9}/.test(raw.replace(/[\s().\-_]/g, ''))) return 'Phone and GCash numbers are not allowed.';
    const clean = raw.replace(/[013457@$!](?=[a-z])|(?<=[a-z])[013457@$!]/g, c => leet[c])
      // join spaced-out letters: "p u t a", "p.u.t.a"
      .replace(/\b(?:[a-z][\s.*_\-]+){2,}[a-z]\b/g, m => m.replace(/[^a-z]/g, ''));
    return bad.some(r => r.test(clean)) ? 'Please remove offensive words.' : '';
  };
})();
