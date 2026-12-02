const fs = require("node:fs");
const path = require("node:path");
const {pathToFileURL} = require("node:url");
const {spawn} = require("node:child_process");
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, message, ms=35000) {
    const start=Date.now();
    while(Date.now()-start<ms){const result=await fn();if(result)return result;await wait(120);}
    throw Error(message);
}
const page=path.join(__dirname,"teste-convite.html");
fs.writeFileSync(page,'<meta charset=utf-8><body><script>const module={};</script><script src="../outputs/TelaEmDupla.plugin.js"></script><script>window.plugin=new module.exports();plugin.start()</script>');
const profile=fs.mkdtempSync(path.join(__dirname,"edge-invite-"));
const app=spawn(path.join(process.env["ProgramFiles(x86)"],"Microsoft/Edge/Application/msedge.exe"),
    ["--headless=new","--no-first-run","--disable-extensions","--autoplay-policy=no-user-gesture-required","--mute-audio","--disable-background-timer-throttling","--disable-renderer-backgrounding","--remote-debugging-port=0","--user-data-dir="+profile,"about:blank"],{windowsHide:true,stdio:"ignore"});
async function connect(url){
    const ws=new WebSocket(url);
    await new Promise((r,j)=>{ws.onopen=r;ws.onerror=j;});
    let id=0;const pending=new Map();
    ws.onmessage=({data})=>{const msg=JSON.parse(data);if(pending.has(msg.id)){pending.get(msg.id)(msg);pending.delete(msg.id);}};
    const call=(method,params={})=>new Promise(r=>{pending.set(++id,r);ws.send(JSON.stringify({id,method,params}));});
    const ev=async expression=>{const msg=await call("Runtime.evaluate",{expression,awaitPromise:true,returnByValue:true});
      if(msg.result?.exceptionDetails)throw Error(msg.result.exceptionDetails.exception?.description||msg.result.exceptionDetails.text);
      return msg.result?.result.value;};
    return {call,ev,ws};
}
async function run(){
    const file=path.join(profile,"DevToolsActivePort");
    await until(()=>fs.existsSync(file),"Edge não iniciou",15000);
    const port=fs.readFileSync(file,"utf8").split(/\r?\n/)[0];
    const base="http://127.0.0.1:"+port;
    const open=async()=>{
        const target=await(await fetch(base+"/json/new?"+encodeURIComponent(pathToFileURL(page).href),{method:"PUT"})).json();
        const tab=await connect(target.webSocketDebuggerUrl);
        await until(()=>tab.ev("Boolean(window.plugin?.ui)"),"plugin não iniciou",7000);
        return tab;
    };
    const host=await open(),viewer=await open(),other=await open();
    try {
        await other.ev(`window.testPrefs={placement:'header'};
          window.BdApi={Data:{load:(n,k)=>testPrefs[k],save:(n,k,v)=>testPrefs[k]=v},Plugins:{get:()=>({version:'2.6.0'})}};
          window.testHeader=document.createElement('header');testHeader.innerHTML='<div class="toolbar_fixture"></div>';document.body.prepend(testHeader);
          plugin.start();`);
        const point=()=>other.ev("(()=>{const r=plugin.launcher.getBoundingClientRect();return {x:r.left+12,y:r.top+12}})()");
        const origin=await point();
        await other.call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",buttons:1,clickCount:1,...origin});
        await other.call("Input.dispatchMouseEvent",{type:"mouseMoved",button:"left",buttons:1,x:234,y:165});
        await other.call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,x:234,y:165});
        const dropped=await point();
        if(Math.abs(dropped.x-234)>2 || Math.abs(dropped.y-165)>2 || !await other.ev("testPrefs.placement==='free' && plugin.ui.panel.hidden"))throw Error("Arraste impreciso ou abriu o painel");
        await other.ev("plugin.stop();plugin.start()");
        const restored=await point();
        if(Math.abs(restored.x-dropped.x)>1 || Math.abs(restored.y-dropped.y)>1)throw Error("Posição perdida ao recarregar");
        await other.call("Emulation.setDeviceMetricsOverride",{width:260,height:200,deviceScaleFactor:1,mobile:false});
        await until(()=>other.ev("(()=>{const r=plugin.launcher.getBoundingClientRect();return r.right<=innerWidth && r.bottom<=innerHeight})()"),"Botão fora da janela");
        await other.call("Emulation.clearDeviceMetricsOverride");
        await other.ev("plugin.getSettingsPanel().click();if(testPrefs.buttonPoint.x!==0.5)throw Error('Falha ao recuperar botão');plugin.stop();testHeader.remove();delete window.BdApi;plugin.start()");
        await host.ev(`window.canvas=document.createElement('canvas');canvas.width=320;canvas.height=180;
          let frame=0;setInterval(()=>{const ctx=canvas.getContext('2d');ctx.fillStyle=frame++%2?'green':'blue';ctx.fillRect(0,0,320,180);},70);
          Object.defineProperty(navigator.mediaDevices,'getDisplayMedia',{value:async()=>{
            const ac=new AudioContext(), sink=ac.createMediaStreamDestination();
            const tone=ac.createOscillator();tone.connect(sink);tone.start();await ac.resume();
            window.capture=canvas.captureStream(15);capture.addTrack(sink.stream.getAudioTracks()[0]);return capture;
          }});
          plugin.show();plugin.ui.share.click();void 0`);
        const invite=await until(async()=>{const s=await host.ev("({url:plugin.ui.invite.value,active:!!plugin.session,status:plugin.ui.status.textContent})");if(!s.active)throw Error(s.status);return s.url;},"Convite não gerado");
        const clickLink=async(url,tab=viewer)=>{
            await tab.ev(`document.querySelector('#message-content-test')?.remove();
              var block=document.createElement('div');block.id='message-content-test';
              var a=document.createElement('a');a.id='dm-link';var url=new URL(${JSON.stringify(url)});
              a.href=url.origin+url.pathname;a.textContent=a.href;block.append(a,document.createTextNode(url.hash));document.body.prepend(block);void 0`);
            const pos=await tab.ev("(()=>{const r=document.querySelector('#dm-link').getBoundingClientRect();return {x:r.left+5,y:r.top+5}})()");
            await tab.call("Input.dispatchMouseEvent",{type:"mousePressed",button:"left",clickCount:1,...pos});
            await tab.call("Input.dispatchMouseEvent",{type:"mouseReleased",button:"left",clickCount:1,...pos});
        };
        const wrong=invite.slice(0,-1)+(invite.endsWith("0")?"1":"0");
        await clickLink(wrong,other);
        await until(()=>other.ev("!plugin.session && plugin.ui.status.textContent.includes('outro participante')"),"Convite alterado não recusado");
        if(await other.ev("!!plugin.ui.video.srcObject"))throw Error("Link alterado exibiu mídia");
        await viewer.ev("plugin.show();plugin.ui.watchMode.click();void 0");
        await until(()=>viewer.ev("plugin.ui.paste.getRootNode().activeElement===plugin.ui.paste"),"Campo não recebeu foco");
        const testPaste = await viewer.ev(`(async()=>{
          const ui=plugin.ui;
          const buffer=new DataTransfer();
          const paste=txt=>{buffer.setData('text/plain',txt);ui.paste.dispatchEvent(new ClipboardEvent('paste',{bubbles:true,composed:true,cancelable:true,clipboardData:buffer}));};
          paste('palavra');if(ui.paste.value!=='palavra' || !ui.status.textContent.includes('Texto colado'))return false;
          paste('https://discord.com/channels/@me');
          if(!ui.status.textContent.includes('incompleto'))return false;
          const invite=${JSON.stringify(invite)};
          Object.defineProperty(navigator.clipboard,'readText',{configurable:true,value:async()=>{throw Error('denied');}});
          await ui.fromClipboard.onclick();
          if(!ui.status.textContent.includes('Ctrl+V'))return false;
          paste('Mensagem de teste: '+invite);
          if(ui.paste.value!==invite || !ui.status.textContent.includes('pronto'))return false;
          ui.paste.value='';
          Object.defineProperty(navigator.clipboard,'readText',{configurable:true,value:async()=>invite});
          await ui.fromClipboard.onclick();
          if(ui.paste.value!==invite)return false;
          ui.watch.click();return true;
        })()`);
        if(!testPaste)throw Error("Falha no fluxo de colagem");
        await until(async()=>{const s=await viewer.ev("({width:plugin.ui.video.videoWidth,active:!!plugin.session,status:plugin.ui.status.textContent})");if(!s.active)throw Error(s.status);return s.width===320;},"Sem imagem");
        await until(()=>host.ev("plugin.ui.status.textContent.includes('recebendo')"),"Sem confirmação");
        const frames=await until(()=>viewer.ev("plugin.ui.video.getVideoPlaybackQuality().totalVideoFrames>=4 && plugin.ui.video.getVideoPlaybackQuality().totalVideoFrames"),"Quadros ausentes");
        const audioEnergy=await until(()=>viewer.ev(`(async()=>{
            const player=plugin.ui.video;
            if(player.muted || !player.srcObject?.getAudioTracks().length)return 0;
            const stats=await plugin.session.call.peerConnection.getStats();
            return Array.from(stats.values()).find(s=>s.type==='inbound-rtp' && s.kind==='audio')?.totalAudioEnergy||0;
        })()`),"Sem energia de áudio no espectador");
        await clickLink(invite,other);
        await until(()=>other.ev("!plugin.session && plugin.ui.status.textContent.includes('outro participante')"),"Segundo espectador não recusado");
        if(!await viewer.ev("plugin.ui.video.videoWidth===320 && !!plugin.session"))throw Error("Primeiro espectador foi desconectado");
        await host.ev("plugin.ui.close.click();if(!plugin.session || !plugin.ui.panel.hidden)throw Error('Ocultar interrompeu a transmissão');plugin.show();plugin.ui.leave.click()");
        await until(()=>viewer.ev("!plugin.session"),"O espectador não saiu");
        if(!await host.ev("capture.getVideoTracks()[0].readyState==='ended'"))throw Error("Captura ainda ativa");
        await clickLink(invite);
        await until(()=>viewer.ev("!plugin.session && plugin.ui.status.textContent.includes('expirou')"),"Convite encerrado não sinalizou expiração",35000);
        console.log(JSON.stringify({frames,audioEnergy,inviteLength:invite.length,paste:true,button:true,incompleteDetected:true,deniedFallback:true,click:true,stopped:true,expired:true,wrongLinkRefused:true,secondViewerRefused:true}));
    } finally { await host.call("Browser.close").catch(()=>{}); other.ws.close();viewer.ws.close();host.ws.close(); }
}
run().catch(e=>{console.error(e);process.exitCode=1;}).finally(()=>app.kill());
