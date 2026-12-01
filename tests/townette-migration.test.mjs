import test from 'node:test';
import assert from 'node:assert/strict';
import {notebookDestination,moveNotebook,MAX_PROGRESS_BYTES} from '../dist/townette-migration.js';
const storage=entries=>({length:entries.length,key:index=>entries[index][0],getItem:key=>entries.find(entry=>entry[0]===key)?.[1]??null});
const decode=url=>JSON.parse(Buffer.from(new URL(url).hash.split('=')[1],'base64url').toString('utf8'));
test('old town bookmarks keep their destination without carrying other query data',()=>{
 const url=new URL(notebookDestination({href:'https://jasvir.github.io/toymere/?town=menlo-park&private=ignore',storage:storage([])}));
 assert.equal(url.href,'https://townette.com/?town=menlo-park');
});
test('only durable notebook keys cross origins, including Unicode names',()=>{
 const url=notebookDestination({href:'https://jasvir.github.io/toymere/',now:42,storage:storage([
 ['toymere:traveller:v1','iris'],['toymere:passport:v1','{"note":"Zoë 森","places":[]}'],
 ['toymere:adventures:v1:menlo-park','{}'],['toymere:google-analytics:consent:v1','yes'],
 ['toymere:analytics:id:v1','secret'],['unrelated','private'],['toymere:weather:v1:menlo-park','{}']])});
 const payload=decode(url);assert.equal(payload.version,1);assert.equal(payload.at,42);
 assert.deepEqual(payload.entries.map(x=>x[0]).sort(),['toymere:adventures:v1:menlo-park','toymere:passport:v1','toymere:traveller:v1']);
 assert.ok(payload.entries.some(x=>x[1].includes('Zoë 森')));
});
test('current brand data wins over a stale legacy alias',()=>{
 const payload=decode(notebookDestination({storage:storage([['toymere:passport:v1','old'],['townette:passport:v1','new']])}));
 assert.deepEqual(payload.entries,[['townette:passport:v1','new']]);
});
test('payloads stay bounded and oversized values are skipped',()=>{
 const payload=decode(notebookDestination({storage:storage([['toymere:passport:v1','x'.repeat(196609)],['toymere:audio:v1','{}']])}));
 assert.deepEqual(payload.entries,[['toymere:audio:v1','{}']]);assert.ok(Buffer.byteLength(JSON.stringify(payload))<=MAX_PROGRESS_BYTES);
});
test('inaccessible storage still redirects to the town',()=>{
 let destination;
 moveNotebook({get localStorage(){throw Error('denied')},location:{href:'https://jasvir.github.io/toymere/?town=geelong',replace:value=>destination=value}});
 assert.equal(destination,'https://townette.com/?town=geelong');
});
