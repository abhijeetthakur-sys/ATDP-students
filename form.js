/* =====================================================================
   ATDP student profile: the form every student fills in, new or existing.
   Answers go to Artium's Google account (Sheet + one Drive folder per
   student) through tools/atdp-form-backend.gs. Setup steps are in that file.

   Field ids match the dashboard's student record where one exists
   (name, age, gender, city, phone, email, parentName, parentPhone,
   streams, teachers, joined, source, songsSing), so responses can be
   imported into data.atdp.students later.
   ===================================================================== */
(function () {
  var ENDPOINT = 'https://script.google.com/macros/s/AKfycbzWjzGFjFlGLhFH36BzrtuE_EhynQLSY0BMwaITveYzetdEOApJnyRl76L3rbh1ti4/exec';            // paste the Apps Script Web app URL here (see tools/atdp-form-backend.gs)
  var STORE = 'atdp-join-v1';   // answers are kept on this device until sent
  var CHUNK = 4 * 1024 * 1024;  // video upload piece size (a multiple of 256 KB)
  var MAX_VIDEO = 700 * 1024 * 1024;

  /* ---------- helpers for conditions ---------- */
  function ageOf(d) {
    if (!d) return null;
    var b = new Date(d + 'T00:00:00'), n = new Date();
    if (isNaN(b)) return null;
    var a = n.getFullYear() - b.getFullYear();
    if (n.getMonth() < b.getMonth() || (n.getMonth() === b.getMonth() && n.getDate() < b.getDate())) a--;
    return a;
  }
  function isMinor() { var a = ageOf(A.dob); return a !== null && a < 18; }
  function has(id, v) { return [].concat(A[id] || []).indexOf(v) >= 0; }
  var NEW_JOINER = 'Just joined: no sessions yet, or only a few';
  function isNew() { return has('atdpSince', NEW_JOINER); }
  function txt(x) { return typeof x === 'function' ? x() : x; }   // hints can change with earlier answers
  var FULL_SENTENCES = 'Begin each answer as a full sentence, so every part can stand on its own in Artium’s videos and posts. Record a few takes and send the one you like best.';

  var STREAMS = [
    ['PFM Hindi', 'Popular film music: Hindi'], ['PFM Tamil', 'Popular film music: Tamil'], ['PFM Malayalam', 'Popular film music: Malayalam'],
    ['PFM Kannada', 'Popular film music: Kannada'], ['PFM Telugu', 'Popular film music: Telugu'], ['Western Vocals', 'Western vocals'],
    ['Hindustani Classical', 'Hindustani classical'], ['Carnatic Classical', 'Carnatic classical'], ['Guitar', 'Guitar'], ['Keyboard', 'Keyboard']
  ];

  /* ---------- the questions ----------
     t: text, email, tel, date, month, long, one (single choice), many (multiple), scale, photos, video, check
     req: true or a function. show: a function. other: adds an "Other" box. */
  var PAGES = [
    { id: 'you', title: 'You', lede: 'The basics, so we know who we’re welcoming.', qs: [
      { id: 'filler', t: 'one', q: 'Who is filling this in?', req: true, opts: ['I’m the student', 'I’m a parent or guardian, filling it in for the student'] },
      { id: 'name', t: 'text', q: 'Student’s full name', req: true, ac: 'name' },
      { id: 'callName', t: 'text', q: 'What should we call you?', hint: 'A short name or nickname is fine.' },
      { id: 'dob', t: 'date', q: 'Date of birth', req: true, hint: 'We never show this. It tells us whether we need a parent’s details and permission.' },
      { id: 'gender', t: 'one', q: 'Gender', req: true, opts: ['Female', 'Male', 'Non-binary', 'Prefer not to say'], other: true },
      { id: 'city', t: 'text', q: 'City', req: true, ac: 'address-level2' },
      { id: 'state', t: 'text', q: 'State, and country if not India', ac: 'address-level1' },
      { id: 'school', t: 'text', q: 'School or college, and class or year', hint: 'For example “Kendriya Vidyalaya, Class 9”, or “Working, not studying”.' },
      { id: 'languages', t: 'text', q: 'Languages you speak' }
    ] },
    { id: 'contact', title: 'Contact', lede: 'How we reach you about sessions. Only the ATDP team sees this.', qs: [
      { id: 'phone', t: 'tel', q: 'Student’s WhatsApp number', req: function () { return !isMinor(); }, hint: 'With country code, for example +91 98765 43210. Leave empty if the student doesn’t have one.', ac: 'tel' },
      { id: 'email', t: 'email', q: 'Student’s email', req: function () { return !isMinor(); }, ac: 'email' },
      { id: 'parentName', t: 'text', q: 'Parent or guardian’s full name', req: true, show: isMinor },
      { id: 'parentRelation', t: 'one', q: 'They are the student’s', req: true, show: isMinor, opts: ['Mother', 'Father', 'Guardian'], other: true },
      { id: 'parentPhone', t: 'tel', q: 'Parent’s WhatsApp number', req: true, show: isMinor, hint: 'With country code.' },
      { id: 'parentEmail', t: 'email', q: 'Parent’s email', req: true, show: isMinor },
      { id: 'contactWho', t: 'one', q: 'Who should we message about sessions?', req: true, opts: ['The student', 'The parent', 'Both'], show: isMinor },
      { id: 'bestTime', t: 'one', q: 'Best time to reach you', opts: ['Mornings', 'Afternoons', 'Evenings', 'Any time'] }
    ] },
    { id: 'music', title: 'Your music', lede: 'What you sing or play, and how you got here.', qs: [
      { id: 'streams', t: 'many', q: 'What do you learn at Artium?', req: true, opts: STREAMS, other: true },
      { id: 'teachers', t: 'text', q: 'Your Artium teacher’s name', req: true, hint: 'If you learn more than one course, write each one: “Hindustani: Priya, Guitar: Arjun”.' },
      { id: 'joined', t: 'month', q: 'When did you start at Artium?', req: true },
      { id: 'yearsMusic', t: 'one', q: 'How long have you been learning music in total?', req: true, opts: ['Under a year', '1 to 3 years', '3 to 5 years', '5 to 10 years', 'Over 10 years'] },
      { id: 'training', t: 'long', q: 'Any other training?', hint: 'Other teachers or gurus, music schools, exams passed (for example Gandharva Madhyama Pratham, Trinity Grade 5).' },
      { id: 'singLanguages', t: 'many', q: 'Languages you sing in', req: true, opts: ['Hindi', 'English', 'Tamil', 'Telugu', 'Kannada', 'Malayalam', 'Bengali', 'Marathi', 'Gujarati', 'Punjabi', 'Urdu', 'Sanskrit'], other: true },
      { id: 'songsSing', t: 'long', q: 'What do you sing or play best?', req: true, hint: 'Styles and songs that show you at your best. For example: “Ghazals, A.R. Rahman ballads, Carnatic kritis”.' },
      { id: 'instruments', t: 'text', q: 'Instruments you play, if any' },
      { id: 'inspirations', t: 'text', q: 'Three artists who inspire you' },
      { id: 'currentSongs', t: 'text', q: 'Songs you’re working on right now' },
      { id: 'writes', t: 'one', q: 'Do you write or compose your own songs?', req: true, opts: ['Yes, I’ve finished some', 'I’ve started trying', 'Not yet, but I’d like to', 'Not for me'] },
      { id: 'writesMore', t: 'long', q: 'Tell us about your songs', hint: 'Titles, language, what they’re about. Links if any.', show: function () { return has('writes', 'Yes, I’ve finished some') || has('writes', 'I’ve started trying'); } },
      { id: 'recording', t: 'one', q: 'What do you record with at home?', req: true, opts: ['Just my phone', 'A USB or studio mic', 'A full setup: mic, audio interface and software', 'Nothing yet'], other: true }
    ] },
    { id: 'stage', title: 'On stage', lede: 'Where you’ve performed, and how it feels.', qs: [
      { id: 'performances', t: 'long', q: 'Where have you performed so far?', hint: 'School events, competitions, concerts, shows, online. Small ones count too.' },
      { id: 'awards', t: 'long', q: 'Competitions, awards or titles' },
      { id: 'releases', t: 'long', q: 'Anything of yours already released or posted?', hint: 'Paste links: YouTube, Spotify, Instagram.' },
      { id: 'stageComfort', t: 'scale', q: 'How comfortable are you on stage?', req: true, lo: 'Very nervous', hi: 'Completely at home' },
      { id: 'cameraComfort', t: 'scale', q: 'How comfortable are you on camera?', req: true, lo: 'Very shy', hi: 'Love it' },
      { id: 'instagram', t: 'text', q: 'Instagram', hint: 'Your handle, if you have a music account.', ph: '@' },
      { id: 'youtube', t: 'text', q: 'YouTube channel link' },
      { id: 'spotify', t: 'text', q: 'Spotify artist link' }
    ] },
    { id: 'goals', title: 'Goals', lede: 'What you want from ATDP, and from music.', qs: [
      { id: 'source', t: 'one', q: 'How did you get into ATDP?', req: true, opts: ['An Artium expert tagged me', 'A showcase performance', 'Swarn Nidhi', 'Artium Superstars', 'I’m not sure'], other: true },
      { id: 'atdpSince', t: 'one', q: 'How long have you been in ATDP?', req: true, opts: [NEW_JOINER, 'A few months', 'A year or more'] },
      { id: 'wantFromAtdp', t: 'long', q: 'What do you most want from ATDP?', req: true },
      { id: 'future', t: 'many', q: 'In three years, what would you like music to be in your life?', req: true, opts: ['Performing professionally', 'Playback singing', 'Composing or songwriting', 'Teaching music', 'Making music content online', 'A passion alongside other work', 'Not sure yet'], other: true },
      { id: 'improve', t: 'many', q: 'What do you most want to get better at?', req: true, hint: 'Pick up to four.', max: 4, opts: ['Pitch', 'Breath control', 'Range', 'Expression', 'Stage presence', 'Music theory', 'Songwriting', 'Recording', 'Social media', 'Confidence'], other: true },
      { id: 'interested', t: 'many', q: 'Which of these would you like to be part of?', opts: ['Performing at unMute', 'Releasing an Artium Original', 'Being featured on Artium’s social pages', 'Collaborating with other ATDP students'], other: true },
      { id: 'dreamSong', t: 'text', q: 'One song you dream of singing or playing on a big stage' }
    ] },
    { id: 'practical', title: 'Practical', lede: 'So we can plan sessions that work for you.', qs: [
      { id: 'practiceHours', t: 'one', q: 'How many hours a week can you practise?', req: true, opts: ['Under 3', '3 to 6', '6 to 10', 'Over 10'] },
      { id: 'slots', t: 'many', q: 'When can you usually join live online sessions?', req: true, opts: ['Weekday mornings', 'Weekday afternoons', 'Weekday evenings', 'Saturdays', 'Sundays'] },
      { id: 'device', t: 'many', q: 'What do you join sessions on?', req: true, opts: ['Laptop or computer', 'Phone', 'Tablet'] },
      { id: 'internet', t: 'one', q: 'How is your internet?', req: true, opts: ['Steady', 'Mostly fine', 'Often drops'] },
      { id: 'busy', t: 'long', q: 'Busy periods we should plan around', hint: 'Board exams, travel, competitions, festivals.' },
      { id: 'support', t: 'long', q: 'Anything that would help us support you better?', hint: 'Health, learning needs, anything else. Optional, and seen only by the ATDP team.' }
    ] },
    { id: 'story', title: 'Your story', lede: 'In your own words. Parents: please ask your child and write down what they say.', qs: [
      { id: 'fellInLove', t: 'long', q: 'When did you fall in love with music?', req: true },
      { id: 'meaning', t: 'text', q: 'What does music mean to you, in one line?', req: true },
      { id: 'picked', t: 'long', q: 'How did it feel to be picked for ATDP?' },
      { id: 'feel', t: 'text', q: 'What do you want people to feel when they hear you?' }
    ] },
    { id: 'media', title: 'Photos and videos', lede: 'This is how Artium introduces ATDP students on its website and social pages. Send the ones that show you at your best.', qs: [
      { id: 'photos', t: 'photos', q: 'Photos of you', req: true, hint: 'One to five. These are the photos that appear with your name on Artium’s website. A clear, well-lit photo of your face, and if you have one, a photo of you singing or playing. Landscape is best. No filters or stickers.' },
      { id: 'filming', t: 'note', q: 'Filming your videos', hint: 'Keep it simple. A phone is all you need, and it should look like you, not like an ad.\n' +
          '•  Background: a plain wall, a bookshelf, a plant or your instrument. Real and uncluttered: no busy rooms, posters, unmade beds or people walking past.\n' +
          '•  Light: face a window in daylight. Don’t sit with a bright window behind you. No filters or beauty modes.\n' +
          '•  Sound: a quiet room. Fans, AC, TV and music off, and windows closed if there’s traffic outside.\n' +
          '•  Framing: phone sideways, at eye level, propped on something steady. Chest up, about an arm’s length away, looking into the lens.\n' +
          '•  You: wear what you normally would; plain colours film better than busy prints.' },
      { id: 'introVideo', t: 'video', q: 'Introduce yourself on camera', hint: 'Thirty to sixty seconds. Your name, your city, and what you sing or play. This is the clip that introduces you on Artium’s website.',
        validate: function () { return files.introVideo || (A.videoLinks || '').trim() ? '' : 'Add your intro video, or paste a link to it below.'; } },
      { id: 'testimonialVideo', t: 'video', q: 'ATDP in your words', hint: function () {
          return isNew()
            ? 'One to two minutes. You’re just starting out in ATDP, so talk about where you’re beginning from:\n' +
              '•  How did you find out you’d been picked for ATDP, and how did it feel?\n' +
              '•  Where are you as a musician today: what comes easily, and what you’re working on?\n' +
              '•  What do you want ATDP to help you become?\n' +
              '•  A year from now, what would you like to be able to say about yourself?\n' +
              FULL_SENTENCES + ' The ATDP team will ask for a second video once you’ve been in the programme a while.'
            : 'One to two minutes. Talk to the camera the way you would to a friend, and answer these:\n' +
              '•  What made you want to be part of ATDP?\n' +
              '•  How has it helped you so far: your voice or playing, your confidence, the way you think about music?\n' +
              '•  What is ATDP doing to make you a better artist? A mentor, a session or a moment that stayed with you.\n' +
              '•  What would you tell another musician about ATDP?\n' +
              FULL_SENTENCES + ' For example: “ATDP has helped me…”, not “It helped…”.';
        },
        validate: function () { return files.testimonialVideo || (A.videoLinks || '').trim() ? '' : 'Add your ATDP video, or paste a link to it below.'; } },
      { id: 'performVideo', t: 'video', q: 'A recent performance you’re proud of', hint: 'One to three minutes, filmed sideways, with no music or effects added. Strong performances are featured on Artium’s website and social pages.' },
      { id: 'videoLinks', t: 'long', q: 'Video too big to upload? Paste links here', hint: 'Google Drive (set to “anyone with the link”) or YouTube (unlisted is fine). Say which video each link is.' }
    ] },
    { id: 'permission', title: 'Permission', lede: 'Choose what Artium can feature. Anything you leave unticked stays in the student records.', qs: [
      { id: 'consentBy', t: 'one', q: 'Who is giving permission?', req: true, opts: ['I’m the student, and I’m 18 or older', 'I’m the student’s parent or guardian'],
        validate: function () { return isMinor() && has('consentBy', 'I’m the student, and I’m 18 or older') ? 'The student is under 18, so a parent or guardian needs to complete this step.' : ''; } },
      { id: 'consentName', t: 'text', q: 'Your full name', req: true, hint: 'This counts as your signature.' },
      { id: 'publicItems', t: 'many', q: 'What can Artium feature on its website and social pages?', req: true, hint: 'Videos may be trimmed or captioned for the web.', opts: ['Name', 'City', 'Photos', 'Intro video', 'ATDP video', 'Performance video','Answers from “Your story”', 'None of these'] },
      { id: 'agree', t: 'check', q: 'I confirm these answers are correct. Artium may keep them in its student records, seen only by the Artium team, and may show publicly only the items ticked above. We can ask for anything to be changed or removed at any time.', req: true }
    ] }
  ];

  /* ---------- state ---------- */
  var A = {}, files = { photos: [], introVideo: null, testimonialVideo: null, performVideo: null }, step = -1, seen = 0;
  try { var saved = JSON.parse(localStorage.getItem(STORE) || 'null'); if (saved) { A = saved.A || {}; seen = saved.seen || 0; } } catch (e) {}
  function save() { try { localStorage.setItem(STORE, JSON.stringify({ A: A, seen: seen })); markSaved(); } catch (e) {} }

  /* "Saved" note, so people can see their work is safe */
  var savedTimer;
  function markSaved() {
    var n = document.getElementById('saved'); if (!n) return;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(function () {
      n.textContent = 'Saved at ' + new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) + '. Safe to close and come back later.';
      n.classList.remove('pulse'); void n.offsetWidth; n.classList.add('pulse');
    }, 400);
  }

  /* photos and videos are kept too, in the browser's own storage (IndexedDB holds big files) */
  var db = null;
  function idb() {
    if (db) return db;
    db = new Promise(function (res, rej) {
      if (!window.indexedDB) return rej(new Error('no IndexedDB'));
      var r = indexedDB.open('atdp-join', 1);
      r.onupgradeneeded = function () { r.result.createObjectStore('files'); };
      r.onsuccess = function () { res(r.result); };
      r.onerror = function () { rej(r.error); };
    });
    return db;
  }
  function saveFiles() {
    return idb().then(function (d) { return new Promise(function (res) {
      var tx = d.transaction('files', 'readwrite');
      tx.objectStore('files').put({ photos: files.photos, introVideo: files.introVideo, testimonialVideo: files.testimonialVideo, performVideo: files.performVideo }, 'state');
      tx.oncomplete = function () { markSaved(); res(); }; tx.onerror = tx.onabort = function () { res(); };   // full storage: answers are still saved
    }); }).catch(function () {});
  }
  function loadFiles() {
    return idb().then(function (d) { return new Promise(function (res) {
      var g = d.transaction('files').objectStore('files').get('state');
      g.onsuccess = function () { var v = g.result; if (v) { files.photos = v.photos || []; files.introVideo = v.introVideo || null; files.testimonialVideo = v.testimonialVideo || null; files.performVideo = v.performVideo || null; } res(); };
      g.onerror = function () { res(); };
    }); }).catch(function () {});
  }
  function clearFiles() { return idb().then(function (d) { d.transaction('files', 'readwrite').objectStore('files').delete('state'); }).catch(function () {}); }

  var $ = function (s, r) { return (r || document).querySelector(s); };
  var $$ = function (s, r) { return [].slice.call((r || document).querySelectorAll(s)); };
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function val(o) { return Array.isArray(o) ? o[0] : o; }
  function lab(o) { return Array.isArray(o) ? o[1] : o; }
  function visible(q) { return !q.show || q.show(); }
  function required(q) { return typeof q.req === 'function' ? q.req() : !!q.req; }
  function empty(q) {
    if (q.t === 'photos') return !files.photos.length;
    if (q.t === 'video') return !files[q.id];
    var v = A[q.id];
    return v == null || (Array.isArray(v) ? !v.length : !String(v).trim());
  }

  /* ---------- rendering ---------- */
  var stage = $('#stage'), rail = $('#rail-steps'), bar = $('#progress i');

  function drawRail() {
    rail.innerHTML = PAGES.map(function (p, i) {
      var cls = i === step ? 'on' : i < seen ? 'done' : '';
      return '<li class="' + cls + '"><button type="button" data-go="' + i + '"' + (i > seen ? ' disabled' : '') + '><span class="n">' + (i + 1) + '</span>' + esc(p.title) + '</button></li>';
    }).join('') + '<li class="' + (step === PAGES.length ? 'on' : '') + '"><button type="button" data-go="' + PAGES.length + '"' + (seen < PAGES.length ? ' disabled' : '') + '><span class="n">✓</span>Check and send</button></li>';
    $$('[data-go]', rail).forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-go')); }; });
    var pct = step < 0 ? 0 : Math.min(1, (step + 1) / (PAGES.length + 1));
    bar.style.transform = 'scaleX(' + pct + ')';
    document.body.classList.toggle('started', step >= 0);
  }

  function control(q) {
    var id = 'q-' + q.id, v = A[q.id], d = q.hint ? ' aria-describedby="' + id + '-h"' : '';
    switch (q.t) {
      case 'text': case 'email': case 'tel':
        return '<input class="in" id="' + id + '" type="' + q.t + '" value="' + esc(v) + '"' + (q.ph ? ' placeholder="' + esc(q.ph) + '"' : '') +
          (q.ac ? ' autocomplete="' + q.ac + '"' : ' autocomplete="off"') + (q.t === 'tel' ? ' inputmode="tel"' : '') + d + '>';
      case 'date': return '<input class="in narrow" id="' + id + '" type="date" value="' + esc(v) + '" max="' + new Date().toISOString().slice(0, 10) + '"' + d + '>';
      case 'month': return '<input class="in narrow" id="' + id + '" type="month" value="' + esc(v) + '" max="' + new Date().toISOString().slice(0, 7) + '"' + d + '>';
      case 'long': return '<textarea class="in" id="' + id + '" rows="3"' + d + '>' + esc(v) + '</textarea>';
      case 'one': case 'many':
        var type = q.t === 'one' ? 'radio' : 'checkbox', cur = [].concat(v || []);
        var known = q.opts.map(val), otherVal = cur.filter(function (x) { return known.indexOf(x) < 0; })[0] || '';
        return '<div class="opts" role="' + (q.t === 'one' ? 'radiogroup' : 'group') + '" aria-labelledby="' + id + '-l"' + d + '>' +
          q.opts.map(function (o, i) {
            return '<label class="opt"><input type="' + type + '" name="' + id + '" value="' + esc(val(o)) + '"' + (cur.indexOf(val(o)) >= 0 ? ' checked' : '') + '><span>' + esc(lab(o)) + '</span></label>';
          }).join('') +
          (q.other ? '<label class="opt other"><input type="' + type + '" name="' + id + '" value="__other"' + (otherVal ? ' checked' : '') + '><span>Other</span></label>' +
            '<input class="in other-in" type="text" data-other="' + q.id + '" placeholder="Tell us" value="' + esc(otherVal) + '"' + (otherVal ? '' : ' hidden') + '>' : '') +
          '</div>';
      case 'scale':
        return '<div class="scale" role="radiogroup" aria-labelledby="' + id + '-l"><span class="lo">' + esc(q.lo) + '</span>' +
          [1, 2, 3, 4, 5].map(function (n) { return '<label><input type="radio" name="' + id + '" value="' + n + '"' + (String(v) === String(n) ? ' checked' : '') + '><span>' + n + '</span></label>'; }).join('') +
          '<span class="hi">' + esc(q.hi) + '</span></div>';
      case 'photos':
        return '<label class="drop" for="' + id + '"><b>Add photos</b><span>JPG, PNG or HEIC. Tap to choose, or drop them here.</span></label>' +
          '<input type="file" id="' + id + '" accept="image/*" multiple hidden' + d + '><div class="thumbs" id="thumbs"></div>';
      case 'video':
        return '<label class="drop" for="' + id + '"><b>' + (files[q.id] ? 'Choose a different video' : 'Add a video') + '</b><span>Up to 700 MB. Tap to choose, or drop it here.</span></label>' +
          '<input type="file" id="' + id + '" accept="video/*" hidden' + d + '><div class="vfile" data-v="' + q.id + '"></div>';
      case 'check':
        return '<label class="agree"><input type="checkbox" id="' + id + '"' + (v ? ' checked' : '') + '><span>' + esc(q.q) + '</span></label>';
    }
  }

  function render() {
    drawRail();
    if (step < 0) return intro();
    if (step >= PAGES.length) return review();
    var p = PAGES[step];
    var html = '<section class="page" aria-labelledby="pg-t">' +
      '<header class="ph"><p class="count">Step ' + (step + 1) + ' of ' + PAGES.length + '</p><h2 id="pg-t">' + esc(p.title) + '</h2><p class="lede">' + esc(p.lede) + '</p></header>';
    p.qs.forEach(function (q) {
      var id = 'q-' + q.id;
      if (q.t === 'note') { html += '<div class="q note" data-q="' + q.id + '"><h3>' + esc(q.q) + '</h3><p class="hint">' + esc(txt(q.hint)) + '</p></div>'; return; }
      html += '<div class="q" data-q="' + q.id + '"' + (visible(q) ? '' : ' hidden') + '>' +
        (q.t === 'check' ? '' : '<label class="ql" id="' + id + '-l" for="' + id + '">' + esc(q.q) + (required(q) || q.validate ? '' : ' <em>Optional</em>') + '</label>') +
        (q.hint ? '<p class="hint" id="' + id + '-h">' + esc(txt(q.hint)) + '</p>' : '') +
        control(q) + '<p class="err" role="alert"></p></div>';
    });
    html += '<nav class="pn"><button type="button" class="ghost" id="back">Back</button><button type="button" class="go" id="next">' +
      (step === PAGES.length - 1 ? 'Check your answers' : 'Continue') + '</button></nav></section>';
    swap(html);
    bind(p);
  }

  function swap(html) {
    stage.classList.remove('in');
    stage.innerHTML = html;
    stage.scrollTop = 0; window.scrollTo(0, 0);
    requestAnimationFrame(function () { requestAnimationFrame(function () { stage.classList.add('in'); }); });
    var h = $('h2', stage); if (h) { h.setAttribute('tabindex', '-1'); h.focus({ preventScroll: true }); }
  }

  function refreshVisibility(p) {
    p.qs.forEach(function (q) {
      var el = $('[data-q="' + q.id + '"]', stage); if (!el) return;
      el.hidden = !visible(q);
      var l = $('.ql', el); if (l) l.innerHTML = esc(q.q) + (required(q) || q.validate ? '' : ' <em>Optional</em>');
    });
  }

  function bind(p) {
    p.qs.forEach(function (q) {
      var el = $('[data-q="' + q.id + '"]', stage), id = 'q-' + q.id;
      if (['text', 'email', 'tel', 'date', 'month', 'long'].indexOf(q.t) >= 0) {
        $('#' + id).addEventListener('input', function (e) { A[q.id] = e.target.value; save(); clearErr(el); refreshVisibility(p); });
      } else if (q.t === 'one' || q.t === 'many') {
        var other = $('[data-other]', el);
        var collect = function () {
          var picked = $$('input[name="' + id + '"]:checked', el).map(function (i) { return i.value; }), ticked = picked.length;   // a ticked Other counts toward the limit before anything is typed
          var o = picked.indexOf('__other');
          if (other) { other.hidden = o < 0; if (o >= 0) { picked.splice(o, 1); if (other.value.trim()) picked.push(other.value.trim()); } }
          if (q.max && ticked > q.max) return false;
          A[q.id] = q.t === 'one' ? (picked[0] || '') : picked;
          if (q.id === 'publicItems' && picked.indexOf('None of these') >= 0 && picked.length > 1) {
            // "None" and anything else can't both be true: keep the latest choice
            A[q.id] = picked.indexOf('None of these') === picked.length - 1 ? ['None of these'] : picked.filter(function (x) { return x !== 'None of these'; });
            $$('input[name="' + id + '"]', el).forEach(function (i) { i.checked = A[q.id].indexOf(i.value) >= 0; });
          }
          save(); clearErr(el); refreshVisibility(p); return true;
        };
        $$('input[name="' + id + '"]', el).forEach(function (i) {
          i.addEventListener('change', function () {
            if (collect() === false) { i.checked = false; showErr(el, 'Pick up to ' + q.max + '.'); }
            if (i.value === '__other' && i.checked && other) other.focus();
          });
        });
        if (other) other.addEventListener('input', collect);
      } else if (q.t === 'scale') {
        $$('input', el).forEach(function (i) { i.addEventListener('change', function () { A[q.id] = +i.value; save(); clearErr(el); }); });
      } else if (q.t === 'check') {
        $('#' + id).addEventListener('change', function (e) { A[q.id] = e.target.checked; save(); clearErr(el); });
      } else if (q.t === 'photos') {
        var fi = $('#' + id), dz = $('.drop', el);
        fi.addEventListener('change', function () { addPhotos(fi.files, el); fi.value = ''; });
        dropzone(dz, function (fl) { addPhotos(fl, el); });
        drawThumbs();
      } else if (q.t === 'video') {
        var vi = $('#' + id), vz = $('.drop', el);
        vi.addEventListener('change', function () { setVideo(q, vi.files[0], el); vi.value = ''; });
        dropzone(vz, function (fl) { setVideo(q, fl[0], el); });
        drawVideo(q);
      }
    });
    $('#back').onclick = function () { go(step - 1); };
    $('#next').onclick = function () { if (check(p)) { seen = Math.max(seen, step + 1); save(); go(step + 1); } };
  }

  function dropzone(z, fn) {
    ['dragenter', 'dragover'].forEach(function (ev) { z.addEventListener(ev, function (e) { e.preventDefault(); z.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (ev) { z.addEventListener(ev, function (e) { e.preventDefault(); z.classList.remove('over'); }); });
    z.addEventListener('drop', function (e) { if (e.dataTransfer.files.length) fn(e.dataTransfer.files); });
  }

  function showErr(el, m) { el.classList.add('bad'); var e = $('.err', el); if (e) e.textContent = m; }
  function clearErr(el) { el.classList.remove('bad'); var e = $('.err', el); if (e) e.textContent = ''; }

  function check(p) {
    var first = null;
    p.qs.forEach(function (q) {
      var el = $('[data-q="' + q.id + '"]', stage);
      if (!el || el.hidden || q.t === 'note') return;   // notes have nothing to answer or check
      var m = '';
      if (required(q) && empty(q)) m = q.t === 'check' ? 'Please tick this to continue.' : q.t === 'photos' ? 'Please add at least one photo.' : 'Please answer this.';
      else if (q.t === 'email' && A[q.id] && !/^\S+@\S+\.\S+$/.test(A[q.id])) m = 'This doesn’t look like an email address.';
      else if (q.t === 'tel' && A[q.id] && String(A[q.id]).replace(/\D/g, '').length < 8) m = 'Please include the full number with country code.';
      else if (q.id === 'dob' && A.dob) { var a = ageOf(A.dob); if (a === null || a < 4 || a > 90) m = 'Please check the date of birth.'; }
      if (!m && q.validate) m = q.validate();
      if (m) { showErr(el, m); if (!first) first = el; } else clearErr(el);
    });
    if (first) { first.scrollIntoView({ behavior: 'smooth', block: 'center' }); var f = $('input,textarea', first); if (f && f.type !== 'file') f.focus({ preventScroll: true }); }
    return !first;
  }

  /* ---------- photos: shrunk on the device so uploads are quick ---------- */
  function addPhotos(list, el) {
    [].slice.call(list).filter(function (f) { return /^image\//.test(f.type) || /\.heic$/i.test(f.name); }).slice(0, 5 - files.photos.length).forEach(function (f) {
      var url = URL.createObjectURL(f), img = new Image();
      img.onload = function () {
        var s = Math.min(1, 2000 / Math.max(img.width, img.height)), c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        files.photos.push({ name: f.name.replace(/\.[^.]+$/, '') + '.jpg', data: c.toDataURL('image/jpeg', 0.88) }); saveFiles();
        URL.revokeObjectURL(url); drawThumbs(); clearErr(el);
      };
      img.onerror = function () { showErr(el, f.name + ' couldn’t be opened here. Try a JPG or PNG copy.'); };
      img.src = url;
    });
  }
  function drawThumbs() {
    var t = $('#thumbs'); if (!t) return;
    t.innerHTML = files.photos.map(function (p, i) { return '<figure><img src="' + p.data + '" alt="Photo ' + (i + 1) + '"><button type="button" data-i="' + i + '" aria-label="Remove photo ' + (i + 1) + '">×</button></figure>'; }).join('');
    $$('button', t).forEach(function (b) { b.onclick = function () { files.photos.splice(+b.getAttribute('data-i'), 1); drawThumbs(); saveFiles(); }; });
  }
  function mb(n) { return n > 1e9 ? (n / 1e9).toFixed(1) + ' GB' : Math.max(1, Math.round(n / 1e6)) + ' MB'; }
  function setVideo(q, f, el) {
    if (!f) return;
    if (!/^video\//.test(f.type) && !/\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name)) return showErr(el, 'That file isn’t a video.');
    if (f.size > MAX_VIDEO) return showErr(el, 'This video is ' + mb(f.size) + ', over the 700 MB limit. Paste a Google Drive link in the last box instead.');
    files[q.id] = f; A[q.id + 'Name'] = f.name; save(); saveFiles(); clearErr(el); drawVideo(q);
    $('.drop b', el).textContent = 'Choose a different video';
  }
  function drawVideo(q) {
    var box = $('[data-v="' + q.id + '"]'); if (!box) return;
    var f = files[q.id];
    if (!f) {
      box.innerHTML = A[q.id + 'Name'] ? '<p class="hint">You chose “' + esc(A[q.id + 'Name']) + '” earlier. This device couldn’t keep the video, so please add it again.</p>' : '';
      return;
    }
    var url = URL.createObjectURL(f);
    box.innerHTML = '<video src="' + url + '" muted playsinline preload="metadata"></video><div><b>' + esc(f.name) + '</b><span>' + mb(f.size) + '</span><button type="button">Remove</button></div>';
    $('button', box).onclick = function () { files[q.id] = null; delete A[q.id + 'Name']; save(); saveFiles(); URL.revokeObjectURL(url); drawVideo(q); };
  }

  /* ---------- welcome, review, sending ---------- */
  function intro() {
    var resume = Object.keys(A).length > 0;
    swap('<section class="welcome">' +
      '<img class="logo" src="atdp-logo.png" alt="Artium Talent Programme" width="900" height="670">' +
      '<h1>Welcome</h1>' +
      '<p class="big">This is your ATDP student profile. Every student fills one in, whether you joined last week or years ago, so your mentors know you as a musician and as a person.</p>' +
      '<p>Most of it stays in Artium’s student records, seen only by the Artium team, and shapes the sessions, performances and releases we plan around you. Your photos and videos are different: they’re how Artium presents you, and ATDP, on its website, social pages and promotions. You choose exactly what’s shown in the last step.</p>' +
      '<ul class="facts"><li><b>About 20 minutes</b>Nine short steps</li><li><b>Saved as you go</b>On this device, until you send it</li><li><b>Have ready</b>A good photo, and a quiet spot to record two short videos</li></ul>' +
      '<div class="pn"><button type="button" class="go" id="start">' + (resume ? 'Carry on where you left off' : 'Start') + '</button>' +
      (resume ? '<button type="button" class="ghost" id="fresh">Start again</button>' : '') + '</div>' +
      (ENDPOINT ? '' : '<p class="warn">Preview: this form isn’t connected to Artium’s records yet, so it can’t be sent.</p>') +
      '</section>');
    $('#start').onclick = function () { go(resume ? Math.min(seen, PAGES.length) : 0); };
    var fr = $('#fresh'); if (fr) fr.onclick = function () { A = {}; seen = 0; files = { photos: [], introVideo: null, testimonialVideo: null, performVideo: null }; save(); clearFiles(); intro(); };
  }

  function shown(q) {
    if (q.t === 'photos') return files.photos.length ? files.photos.length + ' photo' + (files.photos.length > 1 ? 's' : '') : '';
    if (q.t === 'video') return files[q.id] ? files[q.id].name + ' (' + mb(files[q.id].size) + ')' : '';
    if (q.t === 'check') return A[q.id] ? 'Yes' : '';
    var v = A[q.id];
    if (q.id === 'streams') v = [].concat(v || []).map(function (s) { var m = STREAMS.filter(function (o) { return o[0] === s; })[0]; return m ? m[1] : s; });
    if (q.t === 'scale' && v) return v + ' out of 5';
    if ((q.t === 'date' || q.t === 'month') && v) {
      var dt = new Date(v + (q.t === 'month' ? '-01' : '') + 'T00:00:00');
      if (!isNaN(dt)) return dt.toLocaleDateString('en-IN', q.t === 'month' ? { month: 'long', year: 'numeric' } : { day: 'numeric', month: 'long', year: 'numeric' });
    }
    return Array.isArray(v) ? v.join(', ') : (v || '');
  }

  function review() {
    var html = '<section class="page review"><header class="ph"><p class="count">Last step</p><h2>Check and send</h2><p class="lede">Have a quick look. You can change anything before you send it.</p></header>';
    PAGES.forEach(function (p, i) {
      html += '<div class="rv"><div class="rvh"><h3>' + esc(p.title) + '</h3><button type="button" class="ghost sm" data-edit="' + i + '">Change</button></div><dl>';
      p.qs.forEach(function (q) { if (!visible(q) || q.t === 'note') return; var a = shown(q); html += '<dt>' + esc(q.t === 'check' ? 'Permission confirmed' : q.q) + '</dt><dd' + (a ? '' : ' class="none"') + '>' + esc(a || 'Not answered') + '</dd>'; });
      html += '</dl></div>';
    });
    html += '<nav class="pn"><button type="button" class="ghost" id="back">Back</button><button type="button" class="go" id="send">Send my profile</button></nav></section>';
    swap(html);
    $$('[data-edit]').forEach(function (b) { b.onclick = function () { go(+b.getAttribute('data-edit')); }; });
    $('#back').onclick = function () { go(PAGES.length - 1); };
    $('#send').onclick = send;
  }

  function go(n) { step = Math.max(-1, Math.min(PAGES.length, n)); render(); }

  function readable() {
    return PAGES.map(function (p) {
      return { section: p.title, items: p.qs.filter(visible).filter(function (q) { return q.t !== 'photos' && q.t !== 'video' && q.t !== 'note'; })
        .map(function (q) { return { q: q.t === 'check' ? 'Permission confirmed' : q.q, a: shown(q) }; }) };
    });
  }
  function answers() {
    var out = {};
    PAGES.forEach(function (p) { p.qs.forEach(function (q) { if (q.t === 'photos' || q.t === 'video' || q.t === 'note') return; out[q.id] = visible(q) ? (A[q.id] == null ? '' : A[q.id]) : ''; }); });
    out.age = ageOf(A.dob); out.minor = isMinor();
    return out;
  }

  function post(o) {
    return fetch(ENDPOINT, { method: 'POST', body: JSON.stringify(o) })   // plain text body: no CORS preflight
      .then(function (r) { return r.json(); })
      .then(function (j) { if (!j.ok) throw new Error(j.error || 'The server said no.'); return j; });
  }
  /* one PUT straight to Drive's upload link, with progress. Resolves with the new file's id. */
  function direct(url, f, onProgress) {
    return new Promise(function (resolve, reject) {
      var x = new XMLHttpRequest();
      x.open('PUT', url);
      x.upload.onprogress = function (e) { if (e.lengthComputable) onProgress(e.loaded); };
      x.onload = function () {
        if (x.status === 200 || x.status === 201) { try { resolve(JSON.parse(x.responseText).id); } catch (e) { resolve(null); } }
        else reject(new Error('Direct upload failed (' + x.status + ')'));
      };
      x.onerror = function () { reject(new Error('Direct upload blocked')); };
      x.send(f);
    });
  }
  function retry(fn, n) { return fn().catch(function (e) { if (n > 1) return new Promise(function (r) { setTimeout(r, 1500); }).then(function () { return retry(fn, n - 1); }); throw e; }); }
  function b64(blob) { return new Promise(function (res, rej) { var r = new FileReader(); r.onload = function () { res(String(r.result).split(',')[1]); }; r.onerror = rej; r.readAsDataURL(blob); }); }

  function sending(msg, pct) {
    var o = $('#sending');
    o.hidden = false; $('#s-msg', o).textContent = msg;
    $('#s-bar i', o).style.transform = 'scaleX(' + (pct || 0) + ')';
    $('#s-pct', o).textContent = pct ? Math.round(pct * 100) + '%' : '';
  }

  function send() {
    if (!ENDPOINT) { alert('This preview isn’t connected yet. Once it is, this button sends the profile to Artium.'); return; }
    var btn = $('#send'); btn.disabled = true;
    var vids = [], folder;
    var jobs = [['introVideo', 'Intro video'], ['testimonialVideo', 'ATDP video'], ['performVideo', 'Performance video']].filter(function (j) { return files[j[0]]; });
    var total = jobs.reduce(function (s, j) { return s + files[j[0]].size; }, 0), doneBytes = 0;
    sending('Getting ready', 0.02);
    post({ action: 'begin', name: A.name })
      .then(function (r) {
        folder = r.folder;
        return jobs.reduce(function (chain, j) {
          return chain.then(function () {
            var f = files[j[0]], base = doneBytes, msg = 'Uploading your ' + j[1].toLowerCase() + '. Please keep this page open.';
            var meta = { action: 'vstart', folder: folder, name: j[1] + ', ' + f.name, size: f.size, mime: f.type || 'video/mp4' };
            sending(msg, base / Math.max(total, 1));
            // Fast way: the browser sends the video straight to Google Drive.
            // If that's blocked, fall back to sending it in pieces through the script (slower, but always works).
            return post(Object.assign({ origin: location.origin }, meta))
              .then(function (s) { return direct(s.url, f, function (sent) { sending(msg, (base + sent) / Math.max(total, 1)); }); })
              .catch(function () {
                doneBytes = base;
                return post(meta).then(function (s) {
                  var start = 0, id = null;
                  function next() {
                    if (start >= f.size) return id;
                    var piece = f.slice(start, Math.min(f.size, start + CHUNK));
                    return b64(piece).then(function (data) {
                      return retry(function () { return post({ action: 'vchunk', url: s.url, start: start, total: f.size, data: data }); }, 3);
                    }).then(function (res) {
                      start += piece.size; if (res.done) id = res.id;
                      sending(msg, (base + start) / Math.max(total, 1));
                      return next();
                    });
                  }
                  return next();
                });
              })
              .then(function (id) { doneBytes = base + f.size; vids.push({ label: j[1], id: id, name: f.name }); });
          });
        }, Promise.resolve());
      })
      .then(function () {
        sending('Saving your profile', 1);
        return retry(function () { return post({ action: 'submit', folder: folder, answers: answers(), readable: readable(), photos: files.photos, videos: vids }); }, 2);
      })
      .then(function () {
        var first = (A.callName || A.name || '').split(' ')[0];
        try { localStorage.removeItem(STORE); } catch (e) {} clearFiles();
        $('#sending').hidden = true;
        step = PAGES.length + 1; seen = 0; drawRail(); document.body.classList.add('sent');
        swap('<section class="welcome thanks"><img class="logo" src="atdp-logo.png" alt="Artium Talent Programme" width="900" height="670">' +
          '<h1>Thank you' + (first ? ', ' + esc(first) : '') + '.</h1>' +
          '<p class="big">Your profile is with the ATDP team. Your mentors will read it before your next session.</p>' +
          '<p>If you gave an email, a copy of your answers is on its way. To change anything later, message the ATDP team on WhatsApp.</p></section>');
      })
      .catch(function (e) {
        $('#sending').hidden = true; btn.disabled = false;
        var n = $('.send-err') || document.createElement('p'); n.className = 'send-err'; n.setAttribute('role', 'alert');
        n.textContent = 'Your profile didn’t send (' + e.message + '). Your answers are still here. Check your internet connection and press Send again.';
        $('.review .pn').before(n);
      });
  }

  // bring back saved photos and videos first (never wait more than a second)
  Promise.race([loadFiles(), new Promise(function (r) { setTimeout(r, 1000); })]).then(render);
})();
