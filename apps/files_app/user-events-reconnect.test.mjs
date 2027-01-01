import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import vm from 'node:vm';
import { feature, harness, flush, row } from './notifications-test-utils.mjs';
const transportSource=await readFile(new URL('./modules/infra/user-events-transport.js',import.meta.url),'utf8');
function runtimeHarness() {
  const h=harness(), sockets=[],timers=new Set(),intervals=new Set(),listeners=new Map(),visibility={visible:true,online:true};
  const window={location:{href:'http://127.0.0.1:8123/files/'}};vm.runInNewContext(transportSource,{window,globalThis:window,URL});
  const runtime={online:()=>visibility.online,visible:()=>visibility.visible,
    listenOnline(fn){listeners.set('online',fn);return()=>listeners.delete('online');},listenVisibility(fn){listeners.set('visibility',fn);return()=>listeners.delete('visibility');},
    timeout(fn,ms){const timer={fn,ms};timers.add(timer);return timer;},clearTimeout:timer=>timers.delete(timer),interval(fn,ms){const timer={fn,ms};intervals.add(timer);return timer;},clearInterval:timer=>intervals.delete(timer),
    ticketUrl:ticket=>window.FigmaUserEventsTransport.resolveWebSocketUrl({ticket,apiBase:'http://127.0.0.1:8080',locationHref:window.location.href}),
    socket(url){const events=new Map();const socket={url,readyState:0,addEventListener:(type,fn)=>events.set(type,fn),emit:(type,event={})=>events.get(type)?.(event),close(){this.readyState=3;this.emit('close');},open(){this.readyState=1;this.emit('open');}};sockets.push(socket);return socket;}};
  const controller=feature.createNotificationsController(h.api,h.host,runtime);
  const fire=async()=>{const timer=[...timers][0];timers.delete(timer);timer.fn();await flush();return timer;};
  return {...h,controller,sockets,timers,intervals,listeners,visibility,fire};
}
test('close and online recovery mint distinct one-use tickets; duplicate starts keep one timer/listener/socket',async()=>{
  const h=runtimeHarness();h.controller.start();h.controller.start();assert.equal(h.requests.filter(r=>r.name==='ticket').length,1);assert.equal(h.intervals.size,1);assert.equal(h.listeners.size,2);
  h.pending('ticket').resolve('ticket-1');await flush();assert.equal(new URL(h.sockets[0].url).origin,'ws://127.0.0.1:8081');assert.equal(new URL(h.sockets[0].url).searchParams.get('ticket'),'ticket-1');
  h.sockets[0].open();h.sockets[0].close();assert.equal([...h.timers][0].ms,1000);await h.fire();h.pending('ticket').resolve('ticket-2');await flush();
  h.visibility.online=false;h.sockets[1].close();assert.equal(h.timers.size,0);h.visibility.online=true;h.listeners.get('online')();h.pending('ticket').resolve('ticket-3');await flush();
  assert.deepEqual(h.sockets.map(s=>new URL(s.url).searchParams.get('ticket')),['ticket-1','ticket-2','ticket-3']);
  for(const socket of h.sockets)assert.deepEqual([...new URL(socket.url).searchParams.keys()],['ticket']);h.controller.stop();
});
test('a stale ticket and socket cannot cross an account epoch',async()=>{
  const h=runtimeHarness();h.controller.start();const old=h.pending('ticket');h.scope.identity='b';h.scope.userId='b';h.controller.start();assert.equal(old.args[0].aborted,true);
  h.pending('ticket').resolve('ticket-b');await flush();old.resolve('ticket-a');await flush();assert.equal(h.sockets.length,1);
  h.sockets[0].open();h.scope.identity='c';h.scope.userId='c';h.controller.start();h.sockets[0].emit('message',{data:JSON.stringify(row('private'))});assert.equal(h.controller.store.getState().list.length,0);
  h.controller.stop();assert.equal(h.listeners.size,0);assert.equal(h.intervals.size,0);assert.equal(h.timers.size,0);assert.equal(h.pending('ticket').args[0].aborted,true);
});
test('offline/hidden gating and capped reconnect backoff preserve fallback polling and dispose every resource',async()=>{
  const h=runtimeHarness();h.visibility.online=false;h.controller.start();assert.equal(h.requests.filter(r=>r.name==='ticket').length,0);assert.equal(h.intervals.size,1);
  h.visibility.online=true;h.visibility.visible=false;h.listeners.get('online')();assert.equal(h.requests.filter(r=>r.name==='ticket').length,0);
  const counts=h.requests.filter(r=>r.name==='count').length;[...h.intervals][0].fn();assert.equal(h.requests.filter(r=>r.name==='count').length,counts);
  h.visibility.visible=true;h.listeners.get('visibility')();h.pending('ticket').reject(Error('offline'));await flush();
  const delays=[];for(let i=0;i<7;i++){delays.push([...h.timers][0].ms);await h.fire();h.pending('ticket').reject(Error('offline'));await flush();}
  assert.deepEqual(delays,[1000,2000,4000,8000,16000,30000,30000]);h.controller.stop();assert.equal(h.timers.size,0);assert.equal(h.intervals.size,0);assert.equal(h.listeners.size,0);assert.equal(h.controller.store.getState().connection,'stopped');
});
test('only current socket valid row messages affect the feed and duplicate pushes are ignored',async()=>{
  const h=runtimeHarness();h.controller.start();h.pending('ticket').resolve('ticket');await flush();h.sockets[0].open();
  for(const data of ['no-json','{}',JSON.stringify(row('one')),JSON.stringify(row('one'))])h.sockets[0].emit('message',{data});
  assert.equal(h.controller.store.getState().list.length,1);assert.equal(h.controller.store.getState().unreadCount,1);h.controller.stop();h.sockets[0].emit('message',{data:JSON.stringify(row('late'))});assert.equal(h.controller.store.getState().list.length,0);
});
