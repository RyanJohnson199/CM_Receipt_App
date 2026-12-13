/**
 * CM Receipts — Google Apps Script backend.
 *
 * Receives receipt PDFs from the CM Receipts web app and saves them into
 * Google Drive. Each subfolder of ROOT_FOLDER_ID is one "event"; the app's
 * dropdown lists those subfolders.
 *
 * Deploy as a Web app with:
 *   Execute as:      Me
 *   Who has access:  Anyone
 * Because it runs as you, people using the app don't need their own access
 * to the Drive folder. They only need the passcode.
 *
 * Setup: see README.md in the repository.
 */

// The ID of the Drive folder that holds one subfolder per event.
// It's the long string at the end of the folder's URL:
//   https://drive.google.com/drive/folders/THIS_PART_IS_THE_ID
const ROOT_FOLDER_ID = '1qYVY3svmZiq69lnA5lPg427QrIIk_F0Q';

// The passcode is kept in Script Properties (Project Settings > Script
// Properties) under the name PASSCODE, so it never lives in the code.

const MAX_PDF_BYTES = 20 * 1024 * 1024;

function doPost(e) {
  try {
    const req = JSON.parse(e.postData.contents);
    checkPasscode_(req.passcode);

    switch (req.action) {
      case 'events':
        return json_({ ok: true, events: listEvents_() });
      case 'createEvent':
        return json_({ ok: true, event: createEvent_(req.name) });
      case 'upload':
        return json_({ ok: true, file: upload_(req) });
      default:
        throw new Error('Unknown action');
    }
  } catch (err) {
    return json_({ ok: false, error: err.message || String(err) });
  }
}

// Visiting the web app URL in a browser shows this, which is a handy check
// that the deployment works.
function doGet() {
  return json_({ ok: true, app: 'CM Receipts backend' });
}

function checkPasscode_(passcode) {
  const expected = PropertiesService.getScriptProperties().getProperty('PASSCODE');
  if (!expected) throw new Error('Server passcode not set up yet');
  if (String(passcode || '') !== expected) throw new Error('Wrong passcode');
}

function root_() {
  return DriveApp.getFolderById(ROOT_FOLDER_ID);
}

function listEvents_() {
  const it = root_().getFolders();
  const events = [];
  while (it.hasNext()) {
    const f = it.next();
    if (f.isTrashed()) continue;
    events.push({ id: f.getId(), name: f.getName() });
  }
  events.sort((a, b) => a.name.localeCompare(b.name));
  return events;
}

function createEvent_(name) {
  name = cleanName_(name);
  if (!name) throw new Error('Event name is empty');
  const root = root_();
  const existing = root.getFoldersByName(name);
  while (existing.hasNext()) {
    const f = existing.next();
    if (!f.isTrashed()) return { id: f.getId(), name: f.getName() };
  }
  const f = root.createFolder(name);
  return { id: f.getId(), name: f.getName() };
}

// Only allow saving into direct subfolders of the root folder, so the
// passcode can't be used to write anywhere else in your Drive.
function eventFolder_(id) {
  const folder = DriveApp.getFolderById(String(id || ''));
  const parents = folder.getParents();
  while (parents.hasNext()) {
    if (parents.next().getId() === ROOT_FOLDER_ID) return folder;
  }
  throw new Error('That folder is not an event folder');
}

function upload_(req) {
  const folder = eventFolder_(req.folderId);
  let filename = cleanName_(req.filename);
  if (!/\.pdf$/i.test(filename)) filename += '.pdf';

  // Idempotent: the app retries failed uploads, so if a file with this exact
  // name already exists (each name has a timestamp), don't save it twice.
  const dupes = folder.getFilesByName(filename);
  while (dupes.hasNext()) {
    const f = dupes.next();
    if (!f.isTrashed()) return { id: f.getId(), name: f.getName(), duplicate: true };
  }

  const bytes = Utilities.base64Decode(String(req.pdfBase64 || ''));
  if (bytes.length === 0) throw new Error('Empty file');
  if (bytes.length > MAX_PDF_BYTES) throw new Error('File too large');
  // Every PDF starts with "%PDF".
  if (String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== '%PDF') {
    throw new Error('Not a PDF');
  }

  const blob = Utilities.newBlob(bytes, 'application/pdf', filename);
  const file = folder.createFile(blob);
  const desc = [
    req.submittedBy ? 'Submitted by: ' + cleanName_(req.submittedBy) : '',
    req.note ? 'Note: ' + String(req.note).slice(0, 500) : '',
    'Captured: ' + (req.capturedAt || new Date().toISOString()),
  ].filter(Boolean).join('\n');
  file.setDescription(desc);
  return { id: file.getId(), name: file.getName() };
}

function cleanName_(s) {
  return String(s || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, '').trim().slice(0, 150);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj))
    .setMimeType(ContentService.MimeType.JSON);
}
