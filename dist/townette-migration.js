// Move this game's notebook between its old and new origins. The short-lived
// fragment is never part of an HTTP request; Townette clears it before startup.
export const MAX_PROGRESS_BYTES = 262144;
const progressKey = /^(?:toymere|townette):(?:(?:traveller|passport|audio|first-walk-hint):v1|(?:adventures|puzzles|secrets|town-tales|environment):v1:[a-z0-9-]{1,100})$/;
const bytes = value => new TextEncoder().encode(value);
export function notebookDestination({href, storage, now=Date.now()}={}) {
  const destination = new URL('https://townette.com/');
  try {
    const town = new URL(href).searchParams.get('town');
    if (/^[a-z0-9-]{1,100}$/.test(town ?? '')) destination.searchParams.set('town', town);
  } catch { /* An invalid old link can still open the new town. */ }
  const payload = {version:1, at:now, entries:[]};
  try {
    const keys=[];
    for(let i=0;i<Math.min(storage.length,4096);i++) {
      const key=storage.key(i);
      if(typeof key==='string' && progressKey.test(key)) keys.push(key);
    }
    keys.sort((a,b)=>Number(b.startsWith('townette:'))-Number(a.startsWith('townette:')) || a.localeCompare(b));
    const seen=new Set();
    for(const key of keys) {
      const canonical=key.replace(/^toymere:/,'townette:');
      if(seen.has(canonical) || payload.entries.length>=128) continue;
      const value=storage.getItem(key);
      if(typeof value!=='string' || bytes(value).length>196608) continue;
      payload.entries.push([key,value]);
      if(bytes(JSON.stringify(payload)).length>MAX_PROGRESS_BYTES) {payload.entries.pop();continue;}
      seen.add(canonical);
    }
  } catch { /* Private browsing and disabled storage must never block travel. */ }
  if(payload.entries.length) {
    let binary='';
    for(const byte of bytes(JSON.stringify(payload))) binary+=String.fromCharCode(byte);
    destination.hash='townette-migrate='+btoa(binary).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  }
  return destination.href;
}
export function moveNotebook(view=globalThis.window) {
  let storage;
  try {storage=view.localStorage;} catch { /* Storage is optional. */ }
  const destination=notebookDestination({href:view.location.href,storage});
  view.location.replace(destination);
  return destination;
}
