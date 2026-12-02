import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export const fail = (message, status = 400) => Object.assign(new Error(message), { status });
export function text(value, limit = 2000, required = false) {
  if (value == null && !required) return '';
  if (typeof value !== 'string' || value.length > limit || (required && !value.trim())) throw fail(`Enter text of at most ${limit} characters.`);
  return value.trim();
}
export const PIPELINE = ['New Lead','Contacted','Responded','Analyzing','Offer Submitted','Under Contract','Buyer Matched','Closing','Closed','Lost'];
export const KINDS = ['property','seller','buyer','comp','communication','offer','contract','task','outcome','session','analysis','lesson'];
export const normalizeAddress = value => text(value, 500).toLowerCase().replace(/[.,#]/g, ' ').replace(/\bstreet\b/g,'st').replace(/\broad\b/g,'rd').replace(/\bavenue\b/g,'ave').replace(/\bdrive\b/g,'dr').replace(/\s+/g,' ').trim();

export function createEstateStore({ directory, now = Date.now }) {
  mkdirSync(directory, { recursive: true });
  const db = new DatabaseSync(path.join(directory, 'atlas.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;
    CREATE TABLE IF NOT EXISTS settings(owner TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY, owner TEXT NOT NULL, kind TEXT NOT NULL, property_id TEXT, dedup TEXT, data TEXT NOT NULL, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS records_owner ON records(owner,kind,property_id);
    CREATE UNIQUE INDEX IF NOT EXISTS records_dedup ON records(owner,kind,dedup) WHERE dedup IS NOT NULL;
    CREATE TABLE IF NOT EXISTS sources(id TEXT PRIMARY KEY, owner TEXT NOT NULL, hash TEXT NOT NULL, title TEXT NOT NULL, data TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1, created_at INTEGER NOT NULL, UNIQUE(owner,hash));
    CREATE TABLE IF NOT EXISTS chunks(id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES sources(id), owner TEXT NOT NULL, page INTEGER, content TEXT NOT NULL);
    CREATE VIRTUAL TABLE IF NOT EXISTS knowledge USING fts5(content, chunk_id UNINDEXED, owner UNINDEXED, tokenize='porter unicode61');
    CREATE TABLE IF NOT EXISTS commands(id TEXT PRIMARY KEY, owner TEXT NOT NULL, role TEXT NOT NULL, command TEXT NOT NULL, property_id TEXT, input TEXT NOT NULL, status TEXT NOT NULL, steps TEXT NOT NULL, result TEXT, error TEXT, created_at INTEGER NOT NULL, updated_at INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS command_owner ON commands(owner,created_at);
    CREATE TABLE IF NOT EXISTS approvals(id TEXT PRIMARY KEY, owner TEXT NOT NULL, draft_id TEXT NOT NULL, hash TEXT NOT NULL, expires_at INTEGER NOT NULL, used_at INTEGER);
    CREATE TABLE IF NOT EXISTS deliveries(id TEXT PRIMARY KEY, owner TEXT NOT NULL, draft_id TEXT NOT NULL, fingerprint TEXT NOT NULL, status TEXT NOT NULL, provider_id TEXT, created_at INTEGER NOT NULL, UNIQUE(owner,fingerprint));
    CREATE TABLE IF NOT EXISTS suppression(owner TEXT NOT NULL, email TEXT NOT NULL, reason TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(owner,email));
    CREATE TABLE IF NOT EXISTS history(id INTEGER PRIMARY KEY AUTOINCREMENT, owner TEXT NOT NULL, property_id TEXT, kind TEXT NOT NULL, record_id TEXT, detail TEXT NOT NULL, created_at INTEGER NOT NULL);
    PRAGMA user_version=1;`);
  // A server restart cannot mean that an interrupted command completed successfully.
  db.prepare("UPDATE commands SET status='interrupted',error='Jarvis restarted before this command completed.',updated_at=? WHERE status IN ('queued','running')").run(now());
  function transaction(fn) { db.exec('BEGIN IMMEDIATE'); try { const value=fn(); db.exec('COMMIT'); return value; } catch(error) { db.exec('ROLLBACK'); throw error; } }
  function history(owner, propertyId, kind, recordId, detail) {
    db.prepare('INSERT INTO history(owner,property_id,kind,record_id,detail,created_at) VALUES(?,?,?,?,?,?)').run(owner,propertyId||null,kind,recordId||null,JSON.stringify(detail),now());
  }
  function get(owner, kind, id) {
    const row=db.prepare('SELECT * FROM records WHERE id=? AND owner=? AND kind=?').get(id,owner,kind);
    if (!row) throw fail('That Atlas record was not found in this profile.',404);
    return {...JSON.parse(row.data), id:row.id, createdAt:row.created_at, updatedAt:row.updated_at};
  }
  function list(owner, kind, propertyId) {
    if(!KINDS.includes(kind)) throw fail('Unknown record type.');
    const rows = propertyId ? db.prepare('SELECT * FROM records WHERE owner=? AND kind=? AND property_id=? ORDER BY updated_at DESC').all(owner,kind,propertyId) : db.prepare('SELECT * FROM records WHERE owner=? AND kind=? ORDER BY updated_at DESC').all(owner,kind);
    return rows.map(r=>({...JSON.parse(r.data),id:r.id,createdAt:r.created_at,updatedAt:r.updated_at}));
  }
  function put(owner, kind, input, { id, propertyId = input.propertyId || null, dedup = null } = {}) {
    if(!KINDS.includes(kind)) throw fail('Unknown record type.');
    if(propertyId) get(owner,'property',propertyId);
    const current = id ? get(owner,kind,id) : null;
    const recordId=id||randomUUID(),stamp=now();
    const {id: _id,createdAt:_created,updatedAt:_updated,...data}=input;
    try { db.prepare('INSERT INTO records(id,owner,kind,property_id,dedup,data,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET property_id=excluded.property_id,dedup=excluded.dedup,data=excluded.data,updated_at=excluded.updated_at').run(recordId,owner,kind,propertyId,dedup,JSON.stringify({...data,propertyId}),current?.createdAt||stamp,stamp); }
    catch(error) { if(error.code?.includes('SQLITE')&&dedup) throw fail('A record with that address or email already exists.',409); throw error; }
    history(owner,propertyId|| (kind==='property'?recordId:null),kind+'.saved',recordId,{before:current,after:data});
    return get(owner,kind,recordId);
  }
  function settings(owner, patch) {
    const saved=JSON.parse(db.prepare('SELECT data FROM settings WHERE owner=?').get(owner)?.data||'{}');
    if(patch) db.prepare('INSERT INTO settings(owner,data) VALUES(?,?) ON CONFLICT(owner) DO UPDATE SET data=excluded.data').run(owner,JSON.stringify({...saved,...patch}));
    return patch?{...saved,...patch}:saved;
  }
  function command(owner, role, name, input={}, propertyId=null) {
    const id=randomUUID(),stamp=now();
    db.prepare('INSERT INTO commands(id,owner,role,command,property_id,input,status,steps,created_at,updated_at) VALUES(?,?,?,?,?,?,?, ?,?,?)').run(id,owner,role,name,propertyId,JSON.stringify(input),'running','[]',stamp,stamp);
    return id;
  }
  function progress(id, label, status='completed') {
    const row=db.prepare('SELECT steps FROM commands WHERE id=?').get(id); if(!row)return;
    const steps=JSON.parse(row.steps);steps.push({label,status,at:now()});
    db.prepare('UPDATE commands SET steps=?,updated_at=? WHERE id=?').run(JSON.stringify(steps),now(),id);
  }
  function finish(id, result, error, status=error?'failed':'completed') {
    db.prepare('UPDATE commands SET status=?,result=?,error=?,updated_at=? WHERE id=?').run(status,result==null?null:JSON.stringify(result),error?String(error.message||error).slice(0,1500):null,now(),id);
  }
  function commands(owner, limit=60) { return db.prepare('SELECT * FROM commands WHERE owner=? ORDER BY created_at DESC,rowid DESC LIMIT ?').all(owner,limit).map(r=>({id:r.id,role:r.role,command:r.command,propertyId:r.property_id,input:JSON.parse(r.input),status:r.status,steps:JSON.parse(r.steps),result:r.result?JSON.parse(r.result):null,error:r.error,createdAt:r.created_at,updatedAt:r.updated_at})); }
  return {db,transaction,get,list,put,settings,history,command,progress,finish,commands,
    timeline:(owner,id)=>db.prepare('SELECT * FROM history WHERE owner=? AND property_id=? ORDER BY id DESC LIMIT 300').all(owner,id).map(r=>({...r,detail:JSON.parse(r.detail)})),close:()=>db.close()};
}
