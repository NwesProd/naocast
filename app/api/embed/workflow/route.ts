import { readFile } from "fs/promises";
import path from "path";
import { requestOrigin } from "@/lib/requestOrigin";

// Sert le diagnostic (public/diagnostics/workflow-post-prod.html, remplaçable sans toucher au code) avec le pont
// `window.claude` injecté en tête. Le document tourne dans une iframe sandbox SANS allow-same-origin : aucun accès aux
// cookies ni à la session naocast, et la CSP interdit tout fetch. Il ne parle qu'à la page hôte par postMessage.
const FILE = path.join(process.cwd(), "public", "diagnostics", "workflow-post-prod.html");

const BRIDGE = (host: string) => `<script>
(function(){
var HOST=${JSON.stringify(host)};
var pending={},n=0,info=null,initP=null,chain=Promise.resolve(),token=null,email='',lastSig=null;
function sig(d){try{var r=d.reponses||{};return JSON.stringify([d.niveau,d.moyenne,d.etapes_a_progresser,Object.keys(r).sort().map(function(k){return k+':'+r[k].reponse})])}catch(e){return null}}
function init(){return initP||(initP=call('init').then(function(i){info=i;if(i&&i.lastData)lastSig=sig(i.lastData);return i}))}
function call(type,payload){return new Promise(function(res,rej){
  var id='r'+(++n)+'-'+Math.random().toString(36).slice(2);
  pending[id]={res:res,rej:rej};
  parent.postMessage({naocast:1,id:id,type:type,payload:payload},HOST);
  setTimeout(function(){if(pending[id]){delete pending[id];rej(new Error('timeout'))}},20000);
})}
addEventListener('message',function(e){
  if(e.source!==parent||e.origin!==HOST)return;
  var m=e.data;if(!m||m.naocast!==1||!pending[m.id])return;
  var p=pending[m.id];delete pending[m.id];
  m.error?p.rej(new Error(m.error)):p.res(m.result);
});
var last=0;
function sendHeight(){var h=Math.ceil(document.documentElement.getBoundingClientRect().height);if(h&&h!==last){last=h;parent.postMessage({naocast:1,type:'height',height:h},HOST)}}
if(window.ResizeObserver)new ResizeObserver(sendHeight).observe(document.documentElement);
addEventListener('load',sendHeight);
window.claude={hot:{snapshot:function(){},ready:function(cb){init().then(function(i){if(i&&i.restore)cb(i.restore)}).catch(function(){})}},use:async function(name){
  if(name!=='naocast')return null;
  await init();
  var api={context:info.context,user:info.user||null,
    submit:function(a){
      var run=function(){
        // App : un résultat identique au dernier enregistré (réouverture du détail) n'est pas renvoyé.
        if(info.context==='app'&&a.step==='result'){var sg=sig(a.data);if(sg&&sg===lastSig)return Promise.resolve({submissionId:null});lastSig=sg}
        var body={contact:a.contact,step:a.step,data:a.data};if(a.contact&&a.contact.email)email=a.contact.email;
        if(info.context==='public'&&token)body.submissionId=token;
        return call('submit',body).then(function(r){if(info.context==='public'&&r&&r.submissionId)token=r.submissionId;return {submissionId:r&&r.submissionId}});
      };
      var p=chain.then(run,run);chain=p.catch(function(){});return p;
    }};
  if(info.context==='public'&&info.signupUrl){
    Object.defineProperty(api,'signupUrl',{enumerable:true,get:function(){
      try{var u=new URL(info.signupUrl,HOST);if(email)u.searchParams.set('email',email);if(token)u.searchParams.set('claim',token);return u.toString()}catch(e){return ''}
    }});
  }
  return api;
}};
})();
</script>`;

export async function GET(req: Request) {
  const origin = requestOrigin(req);
  const hostParam = new URL(req.url).searchParams.get("host");
  // La page hôte doit être sur notre propre domaine : le pont ne répond jamais à un autre site.
  if (hostParam !== origin) return new Response("Requête invalide.", { status: 400 });

  let html: string;
  try {
    html = await readFile(FILE, "utf8");
  } catch {
    return new Response("Diagnostic indisponible.", { status: 404 });
  }
  const injected = /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, (m) => `${m}\n${BRIDGE(origin)}`) : BRIDGE(origin) + html;

  const csp = [
    "default-src 'none'",
    "script-src 'unsafe-inline' https://cdnjs.cloudflare.com https://cdn.jsdelivr.net https://unpkg.com",
    "style-src 'unsafe-inline' https://fonts.googleapis.com",
    "font-src https://fonts.gstatic.com",
    "img-src data: blob:",
    "connect-src 'none'",
    "form-action 'none'",
    "base-uri 'none'",
    "frame-ancestors 'self'",
  ].join("; ");
  return new Response(injected, {
    headers: { "Content-Type": "text/html; charset=utf-8", "Content-Security-Policy": csp, "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer" },
  });
}
