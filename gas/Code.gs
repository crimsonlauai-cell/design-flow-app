// ---------------------------------------------------------------------------
// Design Flow — Google Apps Script Web App (dev storage backend).
//
// Matches the StorageProvider contract:
//   POST { type:'upload', rootFolderId, folderPath[], fileName, mimeType, fileBase64 }
//        — legacy pipe; cannot carry large files, see resolveFolder below
//   POST { action:'getStates', keys[] } -> { states: { key: stateData } }
//   POST { action:'resolveFolder', rootFolderId, folderPath[] } -> { folderId }
//   POST { action:'shareFile', fileId } -> { fileUrl }
//   POST { action:'saveState', key, stateData }
//   GET  ?action=getState&key=...
//   GET  ?action=getFile&fileId=...
//
// Deploy: Extensions > Apps Script (bound to a Google Sheet), or standalone
// with SPREADSHEET_ID set. Deploy as Web App, "Execute as me", access "Anyone".
// After changing scopes you MUST create a NEW deployment (not just update).
// ---------------------------------------------------------------------------

const SPREADSHEET_ID = ''; // standalone only; leave blank if bound to a Sheet
const STATE_SHEET_NAME = 'SubmissionState';

function getSpreadsheet() {
  if (SPREADSHEET_ID) {
    try {
      return SpreadsheetApp.openById(SPREADSHEET_ID);
    } catch (e) {
      /* fall through */
    }
  }
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    throw new Error('No spreadsheet. Set SPREADSHEET_ID at the top of Code.gs for standalone scripts.');
  }
  return ss;
}

function json(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function getOrCreateFolder(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

// Walk an ordered folderPath under the given root, creating as needed.
function resolveFolder(rootFolderId, folderPath) {
  let folder;
  try {
    folder = rootFolderId ? DriveApp.getFolderById(rootFolderId) : DriveApp.getRootFolder();
  } catch (e) {
    folder = DriveApp.getRootFolder();
  }
  (folderPath || []).forEach(function (seg) {
    if (seg) folder = getOrCreateFolder(folder, String(seg));
  });
  return folder;
}

function doPost(e) {
  try {
    const data = JSON.parse(e.postData.contents);

    if (data.type === 'upload') {
      const folder = resolveFolder(data.rootFolderId, data.folderPath);
      const blob = Utilities.newBlob(Utilities.base64Decode(data.fileBase64), data.mimeType, data.fileName);
      const file = folder.createFile(blob);
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (shareErr) {
        /* ignore sharing errors */
      }
      return json({ status: 'success', fileUrl: file.getUrl(), fileId: file.getId() });
    }

    // Resolve (creating as needed) a folder path and hand back its id, so the
    // BROWSER can upload the file body straight to Drive.
    //
    // This has to happen here, not in the browser: the web client holds the
    // `drive.file` scope, which can only see files IT created, so it cannot
    // find the folders this script made and would build duplicates of the whole
    // tree on every upload. Resolving a path is small and quick — it is
    // carrying the file body that this script cannot do.
    if (data.action === 'resolveFolder') {
      const target = resolveFolder(data.rootFolderId, data.folderPath);
      return json({ status: 'success', folderId: target.getId() });
    }

    // Make an already-uploaded file link-viewable and hand it to the folder
    // owner, so a colleague's upload is readable by everyone like the ones
    // this script used to create itself.
    if (data.action === 'shareFile') {
      const file = DriveApp.getFileById(data.fileId);
      try {
        file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (shareErr) {
        /* ignore sharing errors */
      }
      return json({ status: 'success', fileUrl: file.getUrl() });
    }

    // Read MANY keys in one request.
    //
    // The single-key read already loads the whole sheet and scans it, so N keys
    // cost N full sheet reads and N round trips. A project board asks for one
    // key per submission; at 48 submissions that is 48 requests, each with its
    // own independent chance of coming back as a Google error page. One request
    // is both faster and far less likely to fail.
    //
    // Keys that are not in the sheet are simply absent from the reply, which is
    // the batch equivalent of not_found.
    if (data.action === 'getStates') {
      const sheet = getStateSheet();
      const rows = sheet.getDataRange().getValues();
      const wanted = {};
      (data.keys || []).forEach(function (k) {
        wanted[k] = true;
      });
      const states = {};
      for (let i = 1; i < rows.length; i++) {
        const key = rows[i][0];
        if (wanted[key] && !Object.prototype.hasOwnProperty.call(states, key)) {
          try {
            states[key] = JSON.parse(rows[i][1]);
          } catch (parseErr) {
            // A row we cannot parse is not an empty document — say nothing
            // about it rather than report it as blank.
          }
        }
      }
      return json({ status: 'success', states: states });
    }

    if (data.action === 'saveState') {
      const sheet = getStateSheet();
      const key = data.key;
      const stateJSON = JSON.stringify(data.stateData);
      const now = new Date();
      const rows = sheet.getDataRange().getValues();
      let rowIndex = -1;
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][0] === key) {
          rowIndex = i + 1;
          break;
        }
      }
      if (rowIndex > -1) {
        sheet.getRange(rowIndex, 2).setValue(stateJSON);
        sheet.getRange(rowIndex, 3).setValue(now);
      } else {
        sheet.appendRow([key, stateJSON, now]);
      }
      return json({ status: 'success' });
    }

    return json({ status: 'error', message: 'Unknown POST action' });
  } catch (error) {
    return json({ status: 'error', message: error.toString() });
  }
}

function getStateSheet() {
  const ss = getSpreadsheet();
  let sheet = ss.getSheetByName(STATE_SHEET_NAME);
  if (!sheet) {
    sheet = ss.insertSheet(STATE_SHEET_NAME);
    sheet.appendRow(['Key', 'StateJSON', 'LastUpdated']);
  }
  return sheet;
}

function doGet(e) {
  try {
    if (e.parameter.action === 'getState') {
      const sheet = getStateSheet();
      const rows = sheet.getDataRange().getValues();
      for (let i = 1; i < rows.length; i++) {
        if (rows[i][0] === e.parameter.key) {
          return json({ status: 'success', stateData: JSON.parse(rows[i][1]) });
        }
      }
      return json({ status: 'not_found' });
    }

    if (e.parameter.action === 'getFile') {
      const file = DriveApp.getFileById(e.parameter.fileId);
      const blob = file.getBlob();
      return json({
        status: 'success',
        fileName: file.getName(),
        mimeType: blob.getContentType(),
        base64Content: Utilities.base64Encode(blob.getBytes()),
      });
    }

    return json({ status: 'connected' });
  } catch (error) {
    return json({ status: 'error', message: error.toString() });
  }
}

function doOptions() {
  return ContentService.createTextOutput('').setMimeType(ContentService.MimeType.JSON);
}

// Run once in the editor to force OAuth scope authorization for Drive + Sheets.
function authorize() {
  DriveApp.getRootFolder().getName();
  getSpreadsheet().getName();
}
