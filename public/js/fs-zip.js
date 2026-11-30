/* Saving several finished forms as one file (November 30, 2026).
 *
 * A page that saves each form by clicking a download link in code, one after another, gets one of
 * them: Chrome lets a click start one download, and asks "Download multiple files?" for the rest (a
 * person who misses it or picks Block gets only the first, and Chrome remembers Block for the site).
 * iPhone Safari asks once per file. So FormStar saves one PDF on its own, and several as one .zip named
 * after the form packet:
 *   - My Forms' Download and Download all (forms.js, fsDownloadDocuments);
 *   - the finish screen's Download my forms (js/my-documents.js).
 *
 *   FormStarFiles.save(files, zipName)    files: [{ name, blob } or { name, bytes: Uint8Array }]
 *   FormStarFiles.zip(files) -> Blob       a stored (uncompressed) .zip: PDFs are compressed already
 *   FormStarFiles.saveBlob(blob, name)     one download, freed a minute later
 *   FormStarFiles.cleanName(name)          a name any computer accepts
 *
 * Tests: tools/tests/download-all.test.js (My Forms), tools/tests/finish-download.test.js (finish screen);
 * both read the zip back with unzip -t and JSZip.
 */
(function () {
  'use strict';
  if (window.FormStarFiles) return;

  var TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) { var c = n; for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  function cleanName(name) {
    return String(name || '').replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 150);
  }
  // Two files of one name would overwrite each other in the zip: "X.pdf", "X (2).pdf".
  function uniqueNames(files) {
    var seen = {};
    return files.map(function (f) {
      var name = cleanName(f.name) || 'form.pdf';
      var key = name.toLowerCase();
      seen[key] = (seen[key] || 0) + 1;
      if (seen[key] > 1) name = name.replace(/(\.[a-z0-9]{1,5})?$/i, ' (' + seen[key] + ')$1');
      return { name: name, bytes: f.bytes };
    });
  }
  function zip(files, when) {
    when = when || new Date();
    var time = (when.getHours() << 11) | (when.getMinutes() << 5) | (when.getSeconds() >> 1);
    var date = ((Math.max(when.getFullYear(), 1980) - 1980) << 9) | ((when.getMonth() + 1) << 5) | when.getDate();
    var enc = new TextEncoder();
    var parts = [];
    var central = [];
    var offset = 0;
    var header = function (size) { var b = new Uint8Array(size); return { b: b, v: new DataView(b.buffer) }; };
    uniqueNames(files).forEach(function (f) {
      var name = enc.encode(f.name);
      var crc = crc32(f.bytes);
      var size = f.bytes.length;
      var local = header(30 + name.length);
      local.v.setUint32(0, 0x04034b50, true);
      local.v.setUint16(4, 20, true);
      local.v.setUint16(6, 0x0800, true);       // names in UTF-8
      local.v.setUint16(8, 0, true);            // stored
      local.v.setUint16(10, time, true);
      local.v.setUint16(12, date, true);
      local.v.setUint32(14, crc, true);
      local.v.setUint32(18, size, true);
      local.v.setUint32(22, size, true);
      local.v.setUint16(26, name.length, true);
      local.b.set(name, 30);
      var entry = header(46 + name.length);
      entry.v.setUint32(0, 0x02014b50, true);
      entry.v.setUint16(4, 20, true);
      entry.v.setUint16(6, 20, true);
      entry.v.setUint16(8, 0x0800, true);
      entry.v.setUint16(12, time, true);
      entry.v.setUint16(14, date, true);
      entry.v.setUint32(16, crc, true);
      entry.v.setUint32(20, size, true);
      entry.v.setUint32(24, size, true);
      entry.v.setUint16(28, name.length, true);
      entry.v.setUint32(42, offset, true);
      entry.b.set(name, 46);
      parts.push(local.b, f.bytes);
      central.push(entry.b);
      offset += local.b.length + size;
    });
    var dirSize = central.reduce(function (n, b) { return n + b.length; }, 0);
    var end = header(22);
    end.v.setUint32(0, 0x06054b50, true);
    end.v.setUint16(8, central.length, true);
    end.v.setUint16(10, central.length, true);
    end.v.setUint32(12, dirSize, true);
    end.v.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end.b]), { type: 'application/zip' });
  }
  function saveBlob(blob, name) {
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    a.rel = 'noopener';
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Freed a minute later: an iPhone asks "Download?" first and fetches the file only after the tap.
    setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
  }
  async function bytesOf(f) {
    if (f.bytes) return f.bytes;
    return new Uint8Array(await f.blob.arrayBuffer());
  }
  // One file: that file, under its own name. Several: one .zip.
  async function save(files, zipName) {
    if (!files || !files.length) throw new Error('no files to save');
    if (files.length === 1) {
      var f = files[0];
      saveBlob(f.blob || new Blob([f.bytes], { type: 'application/pdf' }), cleanName(f.name) || 'form.pdf');
      return { kind: 'file', name: cleanName(f.name) };
    }
    var list = [];
    for (var i = 0; i < files.length; i++) list.push({ name: files[i].name, bytes: await bytesOf(files[i]) });
    var name = (cleanName(zipName) || 'My forms').replace(/\.zip$/i, '') + '.zip';
    saveBlob(zip(list), name);
    return { kind: 'zip', name: name, count: list.length };
  }

  window.FormStarFiles = { save: save, zip: zip, saveBlob: saveBlob, cleanName: cleanName, crc32: crc32 };
})();
