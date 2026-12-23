/**
 * The website's publish lock (website/.publish.lock): one writer at a time of data/catalog.json, the catalog pages
 * (build-catalog.js) and every page's shared layout (sync-layout.js), and of an interview's public/Forms/<folder>
 * while it is copied in or put back.
 *
 * Until December 15, 2026 only publish-interview.js took it. The publish pipeline's put-back (flowchart-edits/
 * pipeline.js restore: the catalog entry, the Forms folder, build-catalog again) and every build-catalog.js or
 * sync-layout.js a helper ran by hand wrote the same files without it, and the pipeline's catalog write used the same
 * "catalog.json.tmp" name as publish-interview.js (two-lane analysis, bugs B8 and B9). Now all of them take it here.
 *
 *   const lock = require('./publish-lock');
 *   const release = lock.takeSync();                 // waits; publish-interview.js, build-catalog.js, sync-layout.js
 *   const release = await lock.take(dir, { say });   // the same, without blocking the event loop (pipeline.js)
 *   lock.childEnv()                                  // env for a child that runs inside this hold (build-catalog.js)
 *
 * The lock is a folder; its "pid" file names the holder. It is taken over only once that process is gone, or, when it
 * names nobody (being made right now, or made by hand), once it is 30 minutes old. A takeover happens under a second
 * folder (<lock>.takeover), so two waiters can't both clear a dead holder's lock and then one clear the other's new
 * one (the old code's rmSync could). A child started inside a hold (FORMSTAR_PUBLISH_LOCK_PID names the holder, and the
 * lock still names it) doesn't wait for its own parent.
 *
 * The folder and the pid file are the ones publish-interview.js has always used, so a copy of it already running when
 * this file came in and this code keep out of each other's way.
 * Test: tools/tests/website-publish-lock.test.js.
 */
'use strict';
const fs = require('fs');
const path = require('path');

const DEFAULT = path.join(__dirname, '..', '.publish.lock');
const NAMELESS_MS = 30 * 60 * 1000;
const TAKEOVER_STALE_MS = 60 * 1000;

function alive(pid) {
  if (!pid) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}
function holderOf(dir) {
  try { return parseInt(fs.readFileSync(path.join(dir, 'pid'), 'utf8'), 10) || 0; } catch (e) { return 0; }
}
/** The pids above this process (parent, grandparent, ...). */
function ancestorPids() {
  const out = [];
  let pid = process.ppid;
  for (let i = 0; i < 40 && pid > 1; i++) {
    out.push(pid);
    let row = '';
    try { row = require('child_process').execFileSync('ps', ['-o', 'ppid=', '-p', String(pid)], { encoding: 'utf8' }).trim(); } catch (e) { break; }
    pid = Number(row) || 0;
  }
  return out;
}
/**
 * This process may write under the lock: it holds it, a process above it holds it (publish-interview.js running
 * build-catalog.js running sync-layout.js; the pipeline's put-back running build-catalog.js), or FORMSTAR_PUBLISH_LOCK_PID
 * names the holder. The walk up matters while copies from before December 15 still run: they start their children
 * without FORMSTAR_PUBLISH_LOCK_PID, and a child that waited for its own parent's lock would wait 45 minutes.
 */
function heldHere(dir = DEFAULT) {
  const pid = holderOf(dir);
  if (!pid) return false;
  if (pid === process.pid) return true;
  if (String(pid) === String(process.env.FORMSTAR_PUBLISH_LOCK_PID || '') && alive(pid)) return true;
  return ancestorPids().includes(pid);
}
/**
 * The env for a child that runs inside this hold: it names the holder. Inside a parent's hold that is the parent (the
 * first version named this process, so sync-layout.js under build-catalog.js under publish-interview.js waited for a
 * lock its grandparent held; tests/build-catalog-lock.test.js).
 */
function childEnv(base = process.env, dir = DEFAULT) {
  const holder = heldHere(dir) ? holderOf(dir) : process.pid;
  return Object.assign({}, base, { FORMSTAR_PUBLISH_LOCK_PID: String(holder) });
}

function tryTake(dir) {
  try { fs.mkdirSync(dir); } catch (e) { if (e.code === 'EEXIST') return false; throw e; }
  // The holder's name goes in whole (written aside, then renamed in).
  const tmp = path.join(dir, 'pid.' + process.pid + '.tmp');
  fs.writeFileSync(tmp, String(process.pid));
  fs.renameSync(tmp, path.join(dir, 'pid'));
  return true;
}

/** A lock whose holder is gone is cleared, under <lock>.takeover so only one waiter clears it. */
function clearIfAbandoned(dir) {
  const pid = holderOf(dir);
  let st;
  try { st = fs.statSync(dir); } catch (e) { return true; }   // gone already: try again
  const abandoned = pid ? !alive(pid) : Date.now() - st.mtimeMs > NAMELESS_MS;
  if (!abandoned) return false;
  const tk = dir + '.takeover';
  try { fs.mkdirSync(tk); } catch (e) {
    if (e.code !== 'EEXIST') throw e;
    // A takeover left by a process that died in it is cleared after a minute.
    const t = holderOf(tk);
    try { if ((!t || !alive(t)) && Date.now() - fs.statSync(tk).mtimeMs > TAKEOVER_STALE_MS) fs.rmSync(tk, { recursive: true, force: true }); } catch (e2) { /* gone */ }
    return false;
  }
  try {
    fs.writeFileSync(path.join(tk, 'pid'), String(process.pid));
    // Still the same abandoned lock? Only a takeover removes another process's lock, and this is the only takeover.
    const again = holderOf(dir);
    let still = false;
    try { const st2 = fs.statSync(dir); still = again === pid && (pid ? !alive(pid) : Date.now() - st2.mtimeMs > NAMELESS_MS); } catch (e) { still = false; }
    if (still) fs.rmSync(dir, { recursive: true, force: true });
  } finally {
    fs.rmSync(tk, { recursive: true, force: true });
  }
  return true;
}

// The locks this process holds, let go when it exits (one exit handler, however many holds a long-running process takes).
const HELD = new Set();
function releaser(dir) {
  let done = false;
  const release = () => {
    if (done) return;
    done = true;
    HELD.delete(release);
    try { if (holderOf(dir) === process.pid) fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* gone already */ }
  };
  if (!HELD.size && !releaser.hooked) { process.once('exit', () => Array.from(HELD).forEach((r) => r())); releaser.hooked = true; }
  HELD.add(release);
  return release;
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/** Waits for the lock (up to waitMs, then throws) and returns the function that lets it go. */
function takeSync(dir = DEFAULT, { waitMs = 45 * 60 * 1000, say = null, pollMs = 250 } = {}) {
  if (heldHere(dir)) return () => {};
  const started = Date.now();
  let said = false;
  for (;;) {
    if (tryTake(dir)) return releaser(dir);
    if (clearIfAbandoned(dir)) continue;
    if (Date.now() - started > waitMs) throw new Error('Another publish has held ' + dir + ' for ' + Math.round(waitMs / 60000) + ' minutes.');
    if (say && !said) { say('Waiting for the website publish lock (' + dir + ', held by process ' + (holderOf(dir) || '?') + ')'); said = true; }
    sleepSync(pollMs);
  }
}

async function take(dir = DEFAULT, { waitMs = 45 * 60 * 1000, say = null, pollMs = 250, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  if (heldHere(dir)) return () => {};
  const started = Date.now();
  let said = false;
  for (;;) {
    if (tryTake(dir)) return releaser(dir);
    if (clearIfAbandoned(dir)) continue;
    if (Date.now() - started > waitMs) throw new Error('Another publish has held ' + dir + ' for ' + Math.round(waitMs / 60000) + ' minutes.');
    if (say && !said) { say('Waiting for the website publish lock (' + dir + ', held by process ' + (holderOf(dir) || '?') + ')'); said = true; }
    await sleep(pollMs);
  }
}

/** A file written whole or not at all: written beside it under this process's own name, then renamed over it. */
function writeAtomic(file, data) {
  const tmp = file + '.' + process.pid + '.' + Math.random().toString(36).slice(2, 8) + '.tmp';
  try {
    fs.writeFileSync(tmp, data);
    fs.renameSync(tmp, file);
  } catch (e) {
    try { fs.rmSync(tmp, { force: true }); } catch (e2) { /* never written */ }
    throw e;
  }
}

module.exports = { DEFAULT, takeSync, take, heldHere, holderOf, childEnv, writeAtomic, clearIfAbandoned, tryTake };
