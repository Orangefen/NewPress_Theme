const test = require('node:test');
const assert = require('node:assert/strict');
const load = () => import('../../sources/docshub/assets/js/modules/learning-state.mjs');
test('reading history rejects foreign, malformed and non-document URLs', async () => {
 const {normalizeHistory}=await load(),origin='https://docs.example.test';
 const values=['https://evil.test/posts/a','//evil.test/posts/a','javascript:alert(1)','/admin/','/account/?token=secret','/posts/a/b'].map(url=>({url,title:'secret',at:1}));
 assert.deepEqual(normalizeHistory(values,origin),[]);
 assert.deepEqual(normalizeHistory(null,origin),[]);
});
test('reading history strips query tokens and fragments and uses bounded text',async()=>{
 const {normalizeHistory}=await load();
 assert.deepEqual(normalizeHistory([{url:'/posts/intro?token=secret#heading',title:'  Intro  ',at:3}], 'https://docs.test'),[{url:'/posts/intro',title:'Intro',at:3}]);
});
test('revisiting a document moves it to the front without duplicates',async()=>{
 const {rememberDocument}=await load();
 const items=Array.from({length:14},(_,i)=>({url:'/posts/'+i,title:'Document '+i,at:i}));
 const next=rememberDocument(items,{url:'/posts/2',title:'Updated',at:100},'https://docs.test');
 assert.equal(next.length,12);assert.equal(next[0].title,'Updated');assert.equal(next.filter(x=>x.url==='/posts/2').length,1);
});
