/**
 * ATDP student profile form: where answers go.
 *
 * When a student sends the form at <site>/atdp/join/, this script:
 *   1. makes a Drive folder for them:  ATDP student profiles / <name>, <date>
 *   2. saves their photos and videos there (videos arrive in 4 MB pieces, so large phone videos work),
 *      plus a Google Doc and a PDF of their answers, and a .json copy,
 *   3. adds a row to the "ATDP students" Google Sheet (one column per question),
 *   4. emails the PDF to the team, and a copy to the student or parent.
 *
 * Set up once (about 5 minutes), signed in to the Artium Google account:
 *   1. Open https://script.google.com, click "New project", paste this whole file, click Save.
 *   2. Put the team's email in TEAM_EMAIL below.
 *   3. Choose "setup" in the function menu at the top and click Run. Allow the permissions it asks for
 *      (Drive, Sheets, Docs, Gmail, and "connect to an external service", which is Drive's upload address).
 *      It creates the sheet and the folder and prints their links in the Execution log.
 *   4. Click Deploy > New deployment > the gear > Web app.
 *        Execute as: Me.   Who has access: Anyone.   Click Deploy and copy the Web app URL.
 *   5. Paste that URL into ENDPOINT at the top of atdp/join/form.js, and publish the site.
 *
 * If you change this script later: Deploy > Manage deployments > edit (pencil) > Version: New version > Deploy.
 * The URL stays the same.
 *
 * Privacy: the sheet and folders hold minors' details. Share them only with the ATDP team, never publicly,
 * and never copy them into a GitHub repo.
 */
var TEAM_EMAIL = '';           // who gets every new profile, e.g. 'atdp@artiumacademy.com'. Several: separate with commas.
var SEND_COPY = true;          // email the student (or parent, for under-18s) a PDF of their answers

function setup() {
  var p = PropertiesService.getScriptProperties();
  if (!p.getProperty('FOLDER')) p.setProperty('FOLDER', DriveApp.createFolder('ATDP student profiles').getId());
  if (!p.getProperty('SHEET')) {
    var ss = SpreadsheetApp.create('ATDP students');
    ss.getSheets()[0].setName('Profiles');
    DriveApp.getFileById(ss.getId()).moveTo(DriveApp.getFolderById(p.getProperty('FOLDER')));
    p.setProperty('SHEET', ss.getId());
  }
  Logger.log('Profiles sheet: ' + SpreadsheetApp.openById(p.getProperty('SHEET')).getUrl());
  Logger.log('Drive folder: ' + DriveApp.getFolderById(p.getProperty('FOLDER')).getUrl());
}

function doPost(e) {
  try {
    var d = JSON.parse(e.postData.contents);
    if (d.action === 'begin') return out(begin(d));
    if (d.action === 'vstart') return out(videoStart(d));
    if (d.action === 'vchunk') return out(videoChunk(d));
    if (d.action === 'submit') return out(submit(d));
    return out({ ok: false, error: 'Unknown action' });
  } catch (err) {
    return out({ ok: false, error: String(err && err.message || err) });
  }
}

/* a folder for this student: ATDP student profiles / Ananya Rao, 2026-12-02 1530 */
function begin(d) {
  var root = DriveApp.getFolderById(prop('FOLDER'));
  var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HHmm');
  var f = root.createFolder((clean(d.name) || 'Unnamed') + ', ' + stamp);
  return { ok: true, folder: f.getId() };
}

/* only folders made by begin() may receive files */
function ownFolder(id) {
  var f = DriveApp.getFolderById(id), parents = f.getParents();
  if (!parents.hasNext() || parents.next().getId() !== prop('FOLDER')) throw new Error('Unknown folder');
  return f;
}

/* videos: open a resumable Drive upload, then receive it piece by piece */
function videoStart(d) {
  ownFolder(d.folder);
  var size = Number(d.size);
  if (!(size > 0) || size > 750 * 1024 * 1024) throw new Error('Video too large');
  var res = UrlFetchApp.fetch('https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable', {
    method: 'post', contentType: 'application/json; charset=UTF-8', muteHttpExceptions: true,
    payload: JSON.stringify({ name: clean(d.name) || 'video', parents: [d.folder] }),
    headers: { Authorization: 'Bearer ' + ScriptApp.getOAuthToken(), 'X-Upload-Content-Type': String(d.mime || 'video/mp4'), 'X-Upload-Content-Length': String(size) }
  });
  var h = res.getHeaders(), url = h.Location || h.location;
  if (res.getResponseCode() !== 200 || !url) throw new Error('Drive would not start the upload (' + res.getResponseCode() + ')');
  return { ok: true, url: url };
}

function videoChunk(d) {
  if (String(d.url).indexOf('https://www.googleapis.com/upload/drive/') !== 0) throw new Error('Bad upload address');
  var bytes = Utilities.base64Decode(d.data), start = Number(d.start), total = Number(d.total);
  var res = UrlFetchApp.fetch(d.url, {
    method: 'put', contentType: 'application/octet-stream', payload: bytes, muteHttpExceptions: true,
    headers: { 'Content-Range': 'bytes ' + start + '-' + (start + bytes.length - 1) + '/' + total }
  });
  var code = res.getResponseCode();
  if (code === 308) return { ok: true, done: false };
  if (code === 200 || code === 201) return { ok: true, done: true, id: JSON.parse(res.getContentText()).id };
  throw new Error('Upload piece failed (' + code + ')');
}

function submit(d) {
  var lock = LockService.getScriptLock();
  lock.waitLock(30000);
  try {
    var a = d.answers || {}, me = ownFolder(d.folder);
    var name = clean(a.name) || 'Unnamed';
    var stamp = Utilities.formatDate(new Date(), 'Asia/Kolkata', 'yyyy-MM-dd HH:mm');

    (d.photos || []).slice(0, 5).forEach(function (ph, i) {
      var bytes = Utilities.base64Decode(String(ph.data).split(',')[1]);
      me.createFile(Utilities.newBlob(bytes, 'image/jpeg', 'Photo ' + (i + 1) + ', ' + clean(ph.name || 'photo.jpg')));
    });
    var videos = (d.videos || []).map(function (v) { return v.label + ': ' + (v.id ? 'https://drive.google.com/file/d/' + v.id + '/view' : v.name); });

    // a readable document, then a PDF of it
    var doc = DocumentApp.create(name + ', ATDP profile');
    var body = doc.getBody();
    body.appendParagraph(name).setHeading(DocumentApp.ParagraphHeading.TITLE);
    body.appendParagraph('ATDP student profile. Sent ' + stamp + ' IST.' + (a.age != null ? ' Age ' + a.age + '.' : ''));
    (d.readable || []).forEach(function (s) {
      body.appendParagraph(s.section).setHeading(DocumentApp.ParagraphHeading.HEADING1);
      s.items.forEach(function (x) {
        body.appendParagraph(x.q).setHeading(DocumentApp.ParagraphHeading.HEADING3);
        body.appendParagraph(x.a || 'Not answered').setItalic(!x.a);
      });
    });
    body.appendParagraph('Files').setHeading(DocumentApp.ParagraphHeading.HEADING1);
    body.appendParagraph((d.photos || []).length + ' photos in this folder.');
    videos.forEach(function (v) { body.appendParagraph(v); });
    doc.saveAndClose();
    var docFile = DriveApp.getFileById(doc.getId());
    docFile.moveTo(me);
    var pdf = me.createFile(docFile.getAs('application/pdf')).setName(name + ', ATDP profile.pdf');
    me.createFile(Utilities.newBlob(JSON.stringify(a, null, 1), 'application/json', name + ', ATDP profile.json'));

    // one row in the sheet, one column per answer
    var sh = SpreadsheetApp.openById(prop('SHEET')).getSheetByName('Profiles');
    var fixed = ['Sent (IST)', 'name', 'age', 'city', 'streams', 'phone', 'parentPhone', 'Videos', 'Folder', 'PDF'];
    var head = sh.getLastColumn() ? sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0] : [];
    if (!head.length) { head = fixed.slice(); sh.getRange(1, 1, 1, head.length).setValues([head]).setFontWeight('bold'); sh.setFrozenRows(1); }
    Object.keys(a).forEach(function (k) { if (head.indexOf(k) < 0) { head.push(k); sh.getRange(1, head.length).setValue(k).setFontWeight('bold'); } });
    var extra = { 'Sent (IST)': stamp, 'Videos': videos.join('\n'), 'Folder': me.getUrl(), 'PDF': pdf.getUrl() };
    sh.appendRow(head.map(function (h) {
      if (h in extra) return extra[h];
      var v = a[h];
      return Array.isArray(v) ? v.join('; ') : (v == null ? '' : v);
    }));

    // emails
    if (TEAM_EMAIL) MailApp.sendEmail({ to: TEAM_EMAIL, subject: 'New ATDP profile: ' + name, attachments: [pdf.getBlob()],
      body: name + (a.city ? ' from ' + a.city : '') + ' sent their ATDP profile.\n\nFolder: ' + me.getUrl() + '\nSheet: ' + sh.getParent().getUrl() });
    var to = a.minor ? a.parentEmail : a.email;
    if (SEND_COPY && /^\S+@\S+\.\S+$/.test(to || '')) MailApp.sendEmail({ to: to, subject: 'Your ATDP profile', attachments: [pdf.getBlob()],
      body: 'Hi,\n\nThank you for filling in ' + (a.minor ? (a.callName || name.split(' ')[0]) + '’s' : 'your') + ' ATDP profile. A copy of the answers is attached.\n' +
            'To change anything, message the ATDP team on WhatsApp.\n\nThe ATDP team, Artium Academy' });

    return { ok: true };
  } finally {
    lock.releaseLock();
  }
}

function prop(k) { var v = PropertiesService.getScriptProperties().getProperty(k); if (!v) throw new Error('Run setup first'); return v; }
function clean(s) { return String(s || '').replace(/[\/\\:*?"<>|]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80); }
function out(o) { return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON); }
