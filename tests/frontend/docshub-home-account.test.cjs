const test = require('node:test');
const assert = require('node:assert/strict');
const {pathToFileURL} = require('node:url');
const path = require('node:path');
const moduleURL = pathToFileURL(path.resolve(__dirname, '../../sources/docshub/assets/js/modules/home-account.mjs')).href;

async function fixture() {
  const nodes = new Map();
  const node = key => { if(!nodes.has(key)) nodes.set(key, {textContent:'',hidden:false,disabled:false}); return nodes.get(key); };
  const welcome = {querySelector:node};
  const card = {dataset:{checkinSource:'progression'},querySelector:selector => selector==='[aria-busy="true"]'?null:node(selector)};
  const listeners = new Map(), requests=[];
  const originalDocument=global.document,originalWindow=global.window;
  global.document={documentElement:{dataset:{}},querySelector:s=>s==='[data-docs-home-welcome]'?welcome:card,addEventListener:(e,f)=>listeners.set(e,f)};
  global.window={ChunnelInteractions:{getSession:async()=>({authenticated:false}),api:()=>new Promise((resolve,reject)=>requests.push({resolve,reject}))},ChunnelTime:{formatDateTime:x=>x}};
  const {initHomeAccount}=await import(moduleURL);
  initHomeAccount();
  await Promise.resolve();
  return {nodes,node,requests,async session(value){listeners.get('chunnel:session')({detail:value});await Promise.resolve();},async settle(){await Promise.resolve();await Promise.resolve();},restore(){global.document=originalDocument;global.window=originalWindow;}};
}

test('DocsHub home resolves authenticated identity and persisted check-in state',async()=>{
  const f=await fixture();
  try{
    await f.session({authenticated:true,id:7,name:'读者'});
    f.requests[0].resolve({account:{user_id:7,experience:10},level:{name:'入门'},settings:{experience:{name:'经验'},check_in:{enabled:true}},next_check_in:'2999-01-01T00:00:00Z'});
    await f.settle();
    assert.equal(f.node('[data-docs-home-name]').textContent,'读者');
    assert.equal(f.node('[data-docs-home-progress]').textContent,'入门 · 10 经验');
    assert.equal(f.node('[data-home-checkin-label]').textContent,'本轮已领取');
    assert.equal(f.node('[data-home-checkin]').disabled,true);
  }finally{f.restore();}
});

test('DocsHub home discards an in-flight account response after logout',async()=>{
  const f=await fixture();
  try{
    await f.session({authenticated:true,id:7,name:'读者'});
    await f.session({authenticated:false});
    f.requests[0].resolve({account:{user_id:7,experience:999},level:{name:'旧账户'},settings:{check_in:{enabled:true}}});
    await f.settle();
    assert.equal(f.node('[data-docs-home-member]').hidden,true);
    assert.doesNotMatch(f.node('[data-docs-home-progress]').textContent,/999|旧账户/);
    assert.equal(f.node('[data-home-checkin-label]').textContent,'登录后签到');
  }finally{f.restore();}
});

test('DocsHub home rejects a response belonging to another account',async()=>{
  const f=await fixture();
  try{
    await f.session({authenticated:true,id:7,name:'读者'});
    f.requests[0].resolve({account:{user_id:8,experience:999},settings:{check_in:{enabled:true}}});
    await f.settle();
    assert.doesNotMatch(f.node('[data-docs-home-progress]').textContent,/999/);
  }finally{f.restore();}
});

test('DocsHub home keeps an account-center recovery path when state cannot be loaded',async()=>{
  const f=await fixture();
  try{
    await f.session({authenticated:true,id:7,name:'读者'});
    f.requests[0].reject(new Error('offline'));
    await f.settle();
    assert.match(f.node('[data-docs-home-progress]').textContent,/个人中心/);
    assert.equal(f.node('[data-home-checkin]').disabled,false);
  }finally{f.restore();}
});
