/**
 * @name TelaEmDupla
 * @author Codex
 * @version 2.7.0
 * @description Compartilhe uma janela com um espectador por convite na conversa.
 */
"use strict";

const inviteBase = "https://discord.com/channels/@me#tela-em-dupla=";
const randomKey = () => crypto.randomUUID().replaceAll("-", "");
const nativeDigest = "1cfce66c1a314d1eeff0bf97c51b09db4741c82e97c58507a7a5665d95237161";
const releaseKey = {kty:"EC", crv:"P-256", x:"cyjfF3X5EHZWzOMFaVxVl2FpGSpHKJq3MjVax8gDptA", y:"-_4S9w_w1KBp30HdOuLTs82e2tRxY53FuSyXtKM7kHA"};
const releaseAsset = "TelaEmDupla-release.json";
const officialRepo = "alexcosta12/telaemdupla";
const versionSyntax = /^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/;

function newerVersion(version, previous) {
    if (!versionSyntax.test(version) || !versionSyntax.test(previous)) throw Error("Versão inválida.");
    const a = version.split(".").map(Number), b = previous.split(".").map(Number);
    for (let i=0; i<3; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
}

function repositoryName(input) {
    const match = /^(?:https:\/\/github\.com\/)?([a-z0-9-]{1,39})\/([a-z0-9_.-]{1,100})\/?$/i.exec(input.trim());
    if (!match || /^\.{1,2}$/.test(match[2])) throw Error("Informe a página do repositório público no GitHub.");
    return match[1] + "/" + match[2];
}

async function digest(bytes) {
    return Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)), n => n.toString(16).padStart(2,"0")).join("");
}

async function prepareNative(exe) {
    const fs = require("fs"), path = require("path");
    const matches = async () => fs.existsSync(exe) && await digest(new Uint8Array(fs.readFileSync(exe,null))) === nativeDigest;
    if (await matches()) return;
    const bytes = Uint8Array.from(atob(embeddedNative), letter=>letter.charCodeAt(0));
    if (await digest(bytes) !== nativeDigest) throw Error("O componente de captura está danificado. Baixe o plugin novamente.");
    fs.mkdirSync(path.dirname(exe),{recursive:true});
    const temporary = exe + "." + randomKey() + ".tmp";
    try {
        fs.writeFileSync(temporary,bytes);
        fs.renameSync(temporary,exe);
    } catch (error) {
        if (!(await matches())) throw error;
    } finally {
        if (fs.existsSync(temporary)) fs.unlinkSync(temporary);
    }
}

function installedVersion(source) {
    const header = source.slice(0,2048).split("*/")[0];
    if (!/^\s*\*\s+@name\s+TelaEmDupla\s*$/m.test(header)) throw Error("Nome do plugin inválido.");
    const match = /^\s*\*\s+@version\s+(\S+)\s*$/m.exec(header);
    if (!match || !versionSyntax.test(match[1])) throw Error("Versão do plugin inválida.");
    return match[1];
}

async function verifyRelease(data, version) {
    if (data.format !== 1 || data.version !== version || !versionSyntax.test(version)) throw Error("A versão do pacote difere da tag.");
    const decode = (s,max) => {
        if (typeof s !== "string" || !s.length || s.length > max) throw Error("Pacote incompleto ou grande demais.");
        return Uint8Array.from(atob(s), c => c.charCodeAt(0));
    };
    const js = decode(data.plugin,6*1024*1024), native = decode(data.native,12*1024*1024);
    const [jsHash, nativeHash] = await Promise.all([digest(js),digest(native)]);
    const pub = await crypto.subtle.importKey("jwk", releaseKey, {name:"ECDSA",namedCurve:"P-256"}, false, ["verify"]);
    const message = new TextEncoder().encode(["TelaEmDupla/1",version,jsHash,nativeHash].join("\n"));
    if (!await crypto.subtle.verify({name:"ECDSA",hash:"SHA-256"},pub,decode(data.signature,100),message))
        throw Error("Assinatura inválida. A instalação foi cancelada.");
    const source = new TextDecoder("utf-8",{fatal:true}).decode(js);
    if (installedVersion(source) !== version || !source.includes('const nativeDigest = "' + nativeHash + '";'))
        throw Error("O plugin e o componente pertencem a versões diferentes.");
    return {js,native,nativeHash,version};
}

async function installRelease(pkg) {
    const fs = require("fs"), path = require("path");
    const root = BdApi.Plugins.folder;
    const target = path.join(root,"TelaEmDupla.plugin.js");
    const home = path.join(root,"TelaEmDuplaNative");
    const dir = path.join(home,pkg.nativeHash);
    const binary = path.join(dir,"TelaEmDuplaCapture.exe");
    fs.mkdirSync(home, {recursive:true});
    const alreadyPresent = fs.existsSync(binary) && await digest(new Uint8Array(fs.readFileSync(binary,null))) === pkg.nativeHash;
    const lock = path.join(home,"updating.lock");
    // Somente gravações locais síncronas são feitas com o bloqueio ativo.
    try { fs.mkdirSync(lock); }
    catch (error) {
        if (!fs.existsSync(lock) || Date.now() - new Date(fs.statSync(lock).mtime).getTime() < 600000) throw Error("Outra atualização está em andamento. Tente novamente.");
        fs.rmdirSync(lock);
        fs.mkdirSync(lock);
    }
    const tmp = [];
    function writeAndMove(file, bytes) {
        const stage = file + "." + randomKey() + ".tmp";
        tmp.push(stage);
        fs.writeFileSync(stage,bytes);
        fs.renameSync(stage,file);
    }
    try {
        if (!newerVersion(pkg.version,installedVersion(fs.readFileSync(target,"utf8")))) return;
        fs.mkdirSync(dir,{recursive:true});
        if (!alreadyPresent) writeAndMove(binary,pkg.native);
        // A troca atômica do JS ativa o par. A versão anterior mantém seu binário.
        writeAndMove(target,pkg.js);
    } finally {
        for (const file of tmp) if (fs.existsSync(file)) fs.unlinkSync(file);
        fs.rmdirSync(lock);
    }
}

async function invitationProof(key, role, nonce, viewerId) {
    const bytes = new TextEncoder();
    const hmac = await crypto.subtle.importKey("raw", bytes.encode(key),
        {name: "HMAC", hash: "SHA-256"}, false, ["sign"]);
    const value = await crypto.subtle.sign("HMAC", hmac, bytes.encode([role, nonce, viewerId].join("/")));
    return Array.from(new Uint8Array(value), byte => byte.toString(16).padStart(2, "0")).join("");
}

function readInvite(text) {
    if (!text.startsWith(inviteBase)) return null;
    const match = /^([a-f0-9]{32})\.([a-f0-9]{32})$/.exec(text.slice(inviteBase.length));
    return match && {id: match[1], key: match[2]};
}

function inviteFromAnchor(link) {
    const direct = readInvite(link.href);
    if (direct) return direct;
    // O Discord pode deixar o fragmento fora da âncora na mensagem renderizada.
    const prefix = "https://discord.com/channels/@me";
    if (link.href !== prefix || link.textContent.trim() !== prefix) return null;
    const message = link.closest('[id^="message-content-"]') || link.parentElement;
    if (!message) return null;
    const tail = document.createRange();
    tail.selectNodeContents(message);
    tail.setStartAfter(link);
    const suffix = /^#tela-em-dupla=[a-f0-9]{32}\.[a-f0-9]{32}(?![a-f0-9])/i.exec(tail.toString());
    return suffix && readInvite(prefix + suffix[0]);
}

function inviteFromText(text) {
    // "Copiar texto" na DM também pode trazer o texto que acompanha o convite.
    const links = text.match(/https:\/\/discord\.com\/channels\/@me#tela-em-dupla=[a-f0-9]{32}\.[a-f0-9]{32}(?![a-z0-9])/gi);
    return links?.length === 1 ? readInvite(links[0]) : null;
}

// Esta página usa o seletor padrão do navegador e a mesma implementação de vídeo
// do plugin. Ela só solicita uma fonte após um clique na própria página.
const capturePageHtml = `<!doctype html>
<html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Tela em dupla · Captura</title>
<style>body{margin:0;background:#18191d;color:#f4f4fa;font:16px/1.5 system-ui}</style>
<body><script>const module={exports:{}};</script><script src="./TelaEmDupla.plugin.js"></script>
<script>
const captura=new module.exports();
captura.capturePage=true;
captura.start();
captura.show();
window.addEventListener("pagehide",()=>captura.stop(),{once:true});
</script></body></html>`;

module.exports = class TelaEmDupla {
    start() {
        this.stop();
        this.host = document.createElement("div");
        const root = this.host.attachShadow({mode: "open"});
        root.innerHTML = `
          <style>
            :host{all:initial;position:fixed;right:16px;bottom:76px;z-index:9999;color-scheme:dark;color:#f3f3f5;font:14px/1.45 system-ui}
            :host([data-corner^="top"]){top:48px;bottom:auto}
            :host([data-corner$="left"]){left:16px;right:auto}
            :host([data-capture-page]){position:static;display:block;width:fit-content;margin:10vh auto}
            *{box-sizing:border-box}[hidden]{display:none!important}
            section{background:#24252b;border:1px solid #50515c;border-radius:14px;padding:16px;width:min(376px,calc(100vw - 20px));max-height:min(78vh,calc(100vh - 60px));overflow:auto;box-shadow:0 8px 32px #0005}
            header,.row,.setting,.footer,.switcher{display:flex;align-items:center;gap:8px}header,.setting,.footer{justify-content:space-between}
            h2,p{margin:0}h2{font-size:17px;letter-spacing:-.02em}p{color:#d0d1dc}#status:empty{display:none}#status:not(:empty),#releaseStatus:not(:empty){margin-top:12px}
            button,input,select{font:inherit;color:inherit;border-radius:7px;padding:7px 10px}
            button,select,summary{cursor:pointer}button{border:0;background:#3b3d47}button:hover{filter:brightness(1.15)}button:disabled{opacity:.55}
            :focus-visible{outline:2px solid #a9b2ff;outline-offset:2px}input,select{min-width:0;border:1px solid #62636e;background:#202127}
            input{width:100%}label{display:block}summary{padding:5px 0}details label{margin-top:8px}
            #close{background:transparent;color:#c3c4cd;font-size:22px;line-height:1;padding:3px 7px}
            .switcher{margin:14px 0 12px;padding:3px;background:#18191e;border-radius:9px;gap:3px}
            .switcher button{flex:1;background:transparent;color:#c7c8d1;font-weight:600}
            .switcher button[aria-pressed=true]{color:white;background:#434652}
            .setting{min-height:36px}.setting+.setting{margin-top:4px}
            input[type=checkbox]{width:18px;height:18px;accent-color:#8793ff}
            .primary{font-weight:650;background:#5865e8;color:#fff;min-height:38px}
            #share,#leave{width:100%;margin-top:12px}#watch{flex:1}
            .row{margin-top:8px}.row input{flex:1}#invite{max-width:50%}#copy{flex:1}
            #paste{margin-top:5px}.footer{margin-top:14px;padding-top:8px;border-top:1px solid #40414a}
            .footer button{background:transparent;color:#cacbd7;padding:4px 0;font-size:13px}.footer button:hover{text-decoration:underline}
            #settings,#updates{margin-top:9px}#leave{background:#503038;color:#ffc8cc}
            video{display:block;width:100%;max-height:42vh;margin-top:12px;background:#151619;border-radius:8px}
          </style>
          <button id="open">Tela em dupla</button>
          <section hidden role="dialog" aria-label="Tela em dupla">
            <header><h2>Tela em dupla</h2><button id="close" aria-label="Ocultar painel" title="Ocultar painel">×</button></header>
            <p role="status" aria-live="polite" id="status"></p>
            <video hidden autoplay muted playsinline controls></video>
            <div id="setup">
              <div class="switcher" id="modes" role="group" aria-label="Ação"><button id="sendMode" aria-pressed="true" aria-controls="sendForm">Transmitir</button><button id="watchMode" aria-pressed="false" aria-controls="receive">Assistir</button></div>
              <div id="sendForm">
                <label class="setting">Qualidade máxima <select id="quality"><option value="480">480p</option><option value="720" selected>720p</option><option value="1080">1080p</option></select></label>
                <label class="setting">Som do aplicativo <input id="sound" type="checkbox"></label>
                <button id="share" class="primary">Escolher janela ou tela</button>
              </div>
              <div id="receive" hidden>
                <label>Convite da DM<input id="paste" type="text" placeholder="Cole o convite aqui" autocomplete="off" spellcheck="false"></label>
                <div class="row"><button id="fromClipboard">Colar</button><button id="watch" class="primary">Assistir agora</button></div>
              </div>
              <div class="footer"><button id="settingsButton" aria-expanded="false" aria-controls="settings">Ajustes</button><button id="quickCheck" hidden>Checar atualizações</button></div>
              <div id="settings" hidden>
              <label>Botão no Discord <select id="placement"><option value="free">Livre — arraste para mover</option><option value="account">Ao lado do microfone</option><option value="header">No cabeçalho da conversa</option></select></label>
              <details><summary>Servidor TURN opcional</summary>
                <label>Endereço<input id="turn" placeholder="turns:servidor:5349"></label>
                <label>Usuário<input id="user" autocomplete="off"></label>
                <label>Senha<input id="pass" type="password" autocomplete="off"></label>
              </details>
              <details id="repoSettings" hidden><summary>Origem das atualizações</summary>
                <label>Repositório público do projeto<input id="repo" placeholder="https://github.com/usuario/TelaEmDupla" spellcheck="false"></label>
                <div class="row"><button id="check">Salvar e verificar</button></div>
              </details>
              </div>
              <div id="updates" hidden><p role="status" id="releaseStatus" aria-live="polite"></p><button id="upgrade" class="primary" hidden>Atualizar</button></div>
            </div>
            <div class="row" id="outgoing" hidden><input aria-label="Convite privado" id="invite" readonly><button id="copy" class="primary">Copiar convite</button></div>
            <button id="leave" hidden>Encerrar transmissão</button>
          </section>`;
        const ui = Object.fromEntries(Array.from(root.querySelectorAll("[id]"), el => [el.id, el]));
        this.ui = ui;
        ui.panel = root.querySelector("section");
        ui.video = root.querySelector("video");
        const prefs = typeof BdApi !== "undefined" ? BdApi.Data : null;
        const placement = prefs?.load("TelaEmDupla","placement");
        ui.placement.value = ["account","header"].includes(placement) ? placement : "free";
        const savedPoint = prefs?.load("TelaEmDupla","buttonPoint");
        this.buttonPoint = Number.isFinite(savedPoint?.x) && Number.isFinite(savedPoint?.y) ? savedPoint : {x:0.97,y:0.77};
        ui.placement.parentElement.hidden = !prefs || !!this.capturePage;
        ui.placement.onchange=()=>{
            prefs?.save("TelaEmDupla","placement",ui.placement.value);
            this.mountLauncher();
        };
        const savedQuality = prefs?.load("TelaEmDupla","quality");
        if (["480","720","1080"].includes(savedQuality)) ui.quality.value=savedQuality;
        ui.quality.onchange=()=>prefs?.save("TelaEmDupla","quality",ui.quality.value);
        if (this.capturePage) {
            this.host.dataset.capturePage = "";
            ui.share.textContent = "Selecionar janela ou tela";
            ui.status.textContent = "Selecione a fonte e mantenha esta aba aberta durante a transmissão.";
            ui.modes.hidden = true;
        }
        const chooseMode = watching => {
            ui.receive.hidden = !watching;
            ui.sendForm.hidden = watching;
            ui.sendMode.setAttribute("aria-pressed",String(!watching));
            ui.watchMode.setAttribute("aria-pressed",String(watching));
            ui.status.textContent="";
            if (watching) ui.paste.focus();
        };
        ui.sendMode.onclick = () => chooseMode(false);
        ui.watchMode.onclick = () => chooseMode(true);
        ui.settingsButton.onclick = () => {
            ui.settings.hidden=!ui.settings.hidden;
            ui.settingsButton.setAttribute("aria-expanded",String(!ui.settings.hidden));
        };
        ui.open.onclick = () => this.show();
        ui.close.onclick = () => {
            if (this.capturePage) return;
            ui.panel.hidden = true;
            ui.open.hidden = !!this.launcher;
            (this.launcherButton || ui.open).focus();
            this.launcherButton?.setAttribute("aria-expanded","false");
        };
        if (this.capturePage) ui.close.hidden=true;
        ui.leave.onclick = () => this.end();
        ui.panel.onkeydown = e => {
            if (e.key==="Escape" && !this.capturePage) { e.stopPropagation(); ui.close.click(); }
        };
        ui.share.onclick = () => this.begin(null);
        const checkPaste = (wantToWatch=false) => {
            const invite = inviteFromText(ui.paste.value);
            if (invite) {
                ui.paste.value = inviteBase + invite.id + "." + invite.key;
                ui.status.textContent = "Convite pronto. Clique em Assistir.";
            } else if (ui.paste.value.includes("discord.com/channels/@me")) {
                ui.status.textContent = "O link está incompleto. Na DM, use Copiar texto da mensagem para incluir o código depois de #.";
            } else {
                ui.status.textContent = ui.paste.value && !wantToWatch ? "Texto colado no painel." : "Para assistir, cole o convite completo recebido na DM.";
            }
            return invite;
        };
        ui.fromClipboard.onclick = async () => {
            ui.paste.focus();
            try {
                const text = await navigator.clipboard.readText();
                if (this.ui !== ui || ui.panel.hidden || ui.receive.hidden) return;
                if (!text.trim()) { ui.status.textContent = "A área de transferência não contém texto. Copie o convite da DM."; return; }
                ui.paste.value = text;
                checkPaste();
            } catch {
                if (this.ui !== ui || ui.panel.hidden || ui.receive.hidden) return;
                ui.paste.focus();
                ui.status.textContent = "O campo está selecionado. Pressione Ctrl+V para colar o texto da mensagem.";
            }
        };
        // O painel usa Shadow DOM. Contém o atalho no campo para que a caixa de
        // mensagem do Discord não intercepte Ctrl+V ou o evento de colagem.
        const inInviteField = () => !ui.panel.hidden && !ui.setup.hidden && !ui.receive.hidden && root.activeElement === ui.paste;
        this.onInviteKey = event => {
            if (!inInviteField()) return;
            if (((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "v") ||
                (event.shiftKey && event.key === "Insert")) event.stopImmediatePropagation();
        };
        this.onInvitePaste = event => {
            if (!inInviteField()) return;
            const text = event.clipboardData?.getData("text/plain");
            event.stopImmediatePropagation();
            if (!text) return;
            event.preventDefault();
            ui.paste.value = text;
            checkPaste();
        };
        window.addEventListener("keydown", this.onInviteKey, true);
        window.addEventListener("paste", this.onInvitePaste, true);
        ui.paste.oninput = () => { if (inviteFromText(ui.paste.value)) checkPaste(); };
        ui.watch.onclick = () => {
            const invite = checkPaste(true);
            if (invite) this.begin(invite);
        };
        ui.paste.onkeydown = e => {
            if (e.key==="Enter" && !e.isComposing) { e.preventDefault(); ui.watch.click(); }
        };
        ui.copy.onclick = async () => {
            const link = ui.invite.value;
            if (ui.outgoing.hidden || !readInvite(link)) return;
            ui.invite.focus();
            ui.invite.select();
            // Faz a primeira tentativa dentro do gesto de clique do usuário.
            // A seleção também mantém Ctrl+C disponível no campo somente leitura.
            let copied = false;
            try { copied = document.execCommand("copy"); } catch {}
            if (!copied) {
                try { await navigator.clipboard.writeText(link); copied = true; } catch {}
            }
            if (this.ui !== ui || ui.outgoing.hidden || ui.invite.value !== link) return;
            ui.status.textContent = copied ? "Convite copiado. Cole na DM com Ctrl+V."
                : "O link está selecionado. Pressione Ctrl+C e cole na DM com Ctrl+V.";
        };
        ui.invite.onclick = () => ui.invite.select();
        this.onClick = event => {
            if (!event.isTrusted || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
            const link = event.composedPath().find(element => element instanceof HTMLAnchorElement);
            const invite = link && inviteFromAnchor(link);
            if (!invite) return;
            event.preventDefault();
            event.stopImmediatePropagation();
            this.show();
            if (!this.session) this.begin(invite);
            else if (this.session.invite.id !== invite.id)
                ui.status.textContent = "Encerre a sessão atual antes de abrir outro convite.";
        };
        window.addEventListener("click", this.onClick, true);
        document.body.appendChild(this.host);
        if (typeof BdApi !== "undefined" && !this.capturePage) {
            this.setupLauncher();
            this.setupUpdates();
        }
    }

    setupLauncher() {
        this.ui.open.hidden = true;
        this.launcher = document.createElement("span");
        const shadow = this.launcher.attachShadow({mode:"open"});
        shadow.innerHTML = `<style>
            :host{display:inline-flex;flex:0 0 auto;align-self:center}
            :host([data-free]){position:fixed;z-index:9998}
            button{display:grid;place-items:center;width:32px;height:32px;padding:0;border:0;border-radius:8px;background:transparent;color:var(--interactive-normal,#b5bac1);cursor:pointer}
            button{touch-action:none;user-select:none;-webkit-app-region:no-drag}
            button span{display:none}
            :host([data-free]) button{display:inline-flex;align-items:center;gap:7px;width:auto;height:38px;padding:0 13px;color:white;background:#454e94;border:1px solid #929aeb;box-shadow:0 2px 8px #0006;cursor:grab;white-space:nowrap;font:600 14px/1 system-ui}
            :host([data-free]) button span{display:inline}
            :host([data-free]) button:active{cursor:grabbing}
            button:hover,button[aria-expanded=true]{background:var(--background-modifier-hover,#41434a);color:var(--interactive-active,#fff)}
            button:focus-visible{outline:2px solid var(--focus-primary,#65adff)}
        </style><button type="button" title="Tela em dupla" aria-label="Tela em dupla" aria-haspopup="dialog" aria-expanded="false"><svg aria-hidden="true" width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="4" width="19" height="14" rx="2"/><path d="M12 4v14M9 21h6M12 18v3"/></svg></button>`;
        this.launcherButton = shadow.querySelector("button");
        const label = document.createElement("span");
        label.textContent = "Tela em dupla";
        this.launcherButton.append(label);
        this.launcherButton.title = "Tela em dupla · clique para abrir ou arraste para mover";
        this.launcherButton.onclick = event => {
            if (!this.ignoreDragClick || event.detail===0) this.show();
            this.ignoreDragClick=false;
        };
        this.launcherButton.onpointerdown = event => this.startButtonDrag(event);
        this.onLauncherResize = () => { if (this.activePlacement==="free") this.positionLauncher(); };
        window.addEventListener("resize",this.onLauncherResize);
        this.mountLauncher();
        this.panelResize = new ResizeObserver(()=>this.placePanel());
        this.panelResize.observe(this.ui.panel);
        this.toolbarObserver = new MutationObserver(()=>{
            if (this.launcherFrame || (this.launcher?.isConnected && this.activePlacement === this.ui?.placement.value)) return;
            this.launcherFrame = requestAnimationFrame(()=>{ this.launcherFrame=0; this.mountLauncher(); });
        });
        this.toolbarObserver.observe(document.body,{childList:true,subtree:true});
    }

    mountLauncher() {
        if (!this.launcher) return;
        const preferred = this.ui.placement.value;
        this.launcher.toggleAttribute("data-free",preferred==="free");
        if (preferred==="free") {
            if (this.launcher.parentNode!==document.body) document.body.append(this.launcher);
            this.activePlacement="free";
            this.positionLauncher();
            return;
        }
        this.launcher.style.removeProperty("left");
        this.launcher.style.removeProperty("top");
        this.host.style.removeProperty("inset");
        const account = () => document.querySelector('section[class*="panels_"] [class*="buttons_"],section[class*="panels_"] [class*="actionButtons_"]')
            || document.querySelector('button[aria-label="Configurações de usuário" i],button[aria-label="User Settings" i]')?.parentElement;
        const header = () => document.querySelector('section[aria-label] [class*="toolbar_"],header [class*="toolbar_"],[class*="title_"] [class*="toolbar_"]');
        const lookups = {account,header};
        for (const place of [preferred,preferred==="account" ? "header" : "account"]) {
            const target = lookups[place]();
            if (!target) continue;
            if (this.launcher.parentElement !== target) target.prepend(this.launcher);
            this.activePlacement = place;
            this.host.dataset.corner = place==="account" ? "bottom-left" : "top-right";
            return;
        }
    }

    positionLauncher(left,top) {
        const bounds = this.launcher.getBoundingClientRect();
        const width = Math.max(0,window.innerWidth-bounds.width-16);
        const height = Math.max(0,window.innerHeight-bounds.height-44);
        const clamp = value => Math.max(0,Math.min(1,value));
        if (left!==undefined) this.buttonPoint={x:clamp((left-8)/(width||1)),y:clamp((top-36)/(height||1))};
        this.launcher.style.left = Math.round(8+width*clamp(this.buttonPoint.x))+"px";
        this.launcher.style.top = Math.round(36+height*clamp(this.buttonPoint.y))+"px";
        this.host.dataset.corner = (this.buttonPoint.y<0.5?"top":"bottom")+"-"+(this.buttonPoint.x<0.5?"left":"right");
        this.placePanel();
    }

    placePanel() {
        if (this.activePlacement!=="free" || !this.launcher?.isConnected || !this.ui || this.ui.panel.hidden) return;
        const anchor=this.launcher.getBoundingClientRect(), panel=this.ui.panel.getBoundingClientRect();
        const left=Math.max(8,Math.min(anchor.left,innerWidth-panel.width-8));
        const below=innerHeight-anchor.bottom-8, above=anchor.top-36;
        const preferredTop=below>=panel.height || below>=above ? anchor.bottom+8 : anchor.top-panel.height-8;
        const top=Math.max(36,Math.min(preferredTop,innerHeight-panel.height-8));
        this.host.style.inset=top+"px auto auto "+left+"px";
    }

    startButtonDrag(event) {
        if (!event.isPrimary || event.button!==0) return;
        this.dragEvents?.abort();
        this.ignoreDragClick=false;
        const controller = this.dragEvents = new AbortController();
        const options = {capture:true,signal:controller.signal};
        const startX = event.clientX, startY = event.clientY, pointer = event.pointerId;
        const rect = this.launcher.getBoundingClientRect();
        const offsetX = startX-rect.left, offsetY = startY-rect.top;
        let moved=false;
        window.addEventListener("pointermove", e=>{
            if (e.pointerId!==pointer) return;
            if (!moved) {
                if (Math.hypot(e.clientX-startX,e.clientY-startY)<5) return;
                moved=true;
                this.ui.placement.value="free";
                this.mountLauncher();
                this.launcherButton.setPointerCapture(pointer);
            }
            e.preventDefault();
            this.positionLauncher(e.clientX-offsetX,e.clientY-offsetY);
        },options);
        const finish = e=>{
            if (e.pointerId!==undefined && e.pointerId!==pointer) return;
            controller.abort();
            if (!moved) return;
            this.ignoreDragClick=true;
            BdApi.Data.save("TelaEmDupla","buttonPoint",this.buttonPoint);
            BdApi.Data.save("TelaEmDupla","placement","free");
        };
        window.addEventListener("pointerup",finish,options);
        window.addEventListener("pointercancel",finish,options);
        window.addEventListener("blur",finish,{signal:controller.signal});
    }

    getSettingsPanel() {
        const locate = document.createElement("button");
        locate.textContent = "Trazer Tela em dupla para o centro";
        locate.onclick = () => {
            if (!this.launcher) return;
            this.buttonPoint={x:0.5,y:0.5};
            BdApi.Data.save("TelaEmDupla","buttonPoint",this.buttonPoint);
            this.ui.placement.value="free";
            this.ui.placement.onchange();
            this.launcherButton.focus();
        };
        return locate;
    }

    setupUpdates() {
        const ui = this.ui;
        ui.repoSettings.hidden = false;
        const current = () => BdApi.Plugins.get("TelaEmDupla")?.version || installedVersion(require("fs").readFileSync(require("path").join(BdApi.Plugins.folder,"TelaEmDupla.plugin.js"),"utf8"));
        const saved = BdApi.Data.load("TelaEmDupla","githubRepo") || officialRepo;
        ui.repo.value = saved;
        ui.quickCheck.hidden=false;
        ui.releaseStatus.textContent = "Instalada: " + current();
        let candidate;
        const check = async manual => {
            if (this.ui !== ui || this.checking || this.updating || (!manual && this.session)) return;
            this.checking = true;
            let repo;
            try {
                repo = repositoryName(ui.repo.value);
                if (manual) { BdApi.Data.save("TelaEmDupla","githubRepo",repo); ui.repo.value=repo; }
                candidate = null;
                ui.upgrade.hidden = true;
                ui.repo.disabled = ui.check.disabled = true;
                if (manual) ui.updates.hidden=false;
                ui.releaseStatus.textContent = "Consultando o GitHub…";
                const headers = {Accept:"application/vnd.github+json","User-Agent":"TelaEmDupla-Updater"};
                const rsp = await BdApi.Net.fetch("https://api.github.com/repos/" + repo + "/releases/latest", {timeout:15000,headers});
                if (this.ui !== ui) return;
                if (rsp.status === 404) throw Error("Repositório sem release estável pública ou endereço incorreto.");
                let release;
                if (rsp.status===403 || rsp.status===429) {
                    const url = "https://github.com/" + repo + "/releases/latest/download/" + releaseAsset;
                    const asset = await BdApi.Net.fetch(url,{timeout:30000,headers:{"User-Agent":"TelaEmDupla-Updater"}});
                    if (!asset.ok) throw Error("O GitHub não disponibilizou o pacote de atualização (HTTP " + asset.status + ").");
                    const bytes = await asset.arrayBuffer();
                    if (bytes.byteLength>24*1024*1024) throw Error("Pacote de atualização grande demais.");
                    const data = JSON.parse(new TextDecoder().decode(bytes));
                    await verifyRelease(data,data.version);
                    release = {tag_name:"v"+data.version,assets:[{name:releaseAsset,size:bytes.byteLength,state:"uploaded"}]};
                } else {
                    if (!rsp.ok) throw Error("O GitHub respondeu com HTTP " + rsp.status + ". Tente novamente mais tarde.");
                    release = await rsp.json();
                }
                if (this.ui !== ui) return;
                const tag = String(release.tag_name || ""), version = tag.replace(/^v/,"");
                if (release.draft || release.prerelease || !versionSyntax.test(version)) throw Error("Use uma release estável com tag como v2.3.1.");
                if (!newerVersion(version,current())) { ui.releaseStatus.textContent = "Versão instalada em dia (" + current() + ")."; return; }
                const asset = release.assets?.find(a=>a.name===releaseAsset && a.state==="uploaded");
                if (!asset || !Number.isSafeInteger(asset.size) || asset.size<1 || asset.size>24*1024*1024) throw Error("A release precisa incluir " + releaseAsset + ".");
                const url = "https://github.com/" + repo + "/releases/download/" + tag + "/" + releaseAsset;
                candidate = {url,version,size:asset.size,repo};
                ui.upgrade.textContent = "Atualizar para " + version;
                ui.upgrade.hidden = false;
                ui.updates.hidden = false;
                ui.releaseStatus.textContent = "Nova versão disponível.";
                if (!manual) BdApi.UI.showToast("TelaEmDupla " + version + " disponível no painel do plugin.", {type:"info"});
            } catch (error) { ui.releaseStatus.textContent = error.message; }
            finally { this.checking = false; ui.repo.disabled = ui.check.disabled = false; }
        };
        ui.check.onclick = () => check(true);
        ui.quickCheck.onclick = () => check(true);
        ui.repo.oninput = () => { candidate=null; ui.upgrade.hidden=true; };
        ui.upgrade.onclick = async () => {
            if (!candidate || this.updating || this.session) return;
            const release = candidate;
            this.updating = true;
            ui.repo.disabled = ui.check.disabled = ui.upgrade.disabled = ui.share.disabled = ui.watch.disabled = true;
            try {
                ui.releaseStatus.textContent = "Baixando e verificando a assinatura…";
                const response = await BdApi.Net.fetch(release.url,{timeout:60000});
                if (!response.ok) throw Error("Falha no download (HTTP " + response.status + ").");
                const bytes = await response.arrayBuffer();
                if (bytes.byteLength !== release.size) throw Error("Download incompleto.");
                const pkg = await verifyRelease(JSON.parse(new TextDecoder().decode(bytes)),release.version);
                if (this.ui !== ui || this.session) return;
                await installRelease(pkg);
                candidate=null;
                ui.upgrade.hidden = true;
                ui.releaseStatus.textContent = "Atualização instalada. O BetterDiscord recarregará o plugin.";
                BdApi.UI.showToast("TelaEmDupla " + release.version + " instalado.",{type:"success"});
            } catch (error) { ui.releaseStatus.textContent = error.message; }
            finally { this.updating=false; ui.repo.disabled=ui.check.disabled=ui.upgrade.disabled=ui.share.disabled=ui.watch.disabled=false; }
        };
        if (saved) this.firstCheck = setTimeout(()=>check(false),3000);
        this.releaseTimer = setInterval(()=>{if ((BdApi.Data.load("TelaEmDupla","githubRepo")||officialRepo)===ui.repo.value) check(false);},6*60*60*1000);
    }

    show() {
        this.ui.open.hidden = true;
        this.ui.panel.hidden = false;
        this.launcherButton?.setAttribute("aria-expanded","true");
        this.placePanel();
        const ui=this.ui;
        const focus=this.session ? (ui.outgoing.hidden ? ui.leave : ui.copy) : (ui.receive.hidden ? ui.share : ui.paste);
        focus.focus({preventScroll:true});
    }

    async nativeStream(session) {
        const path = require("path");
        const fs = require("fs");
        const base = path.join(BdApi.Plugins.folder, "TelaEmDuplaNative");
        const byHash = path.join(base,nativeDigest);
        const folder = byHash;
        const exe = path.join(folder, "TelaEmDuplaCapture.exe");
        const secret = randomKey();
        const sound = this.ui.sound.checked;
        const params = secret + " " + this.ui.quality.value + " " + (sound ? "1" : "0");
        const request = path.join(folder, "TelaEmDupla.request");
        const ready = path.join(folder, "TelaEmDupla-" + secret + ".port");
        const cleanRequest = () => {
            try { if (fs.readFileSync(request, "utf8") === params) fs.unlinkSync(request); } catch {}
        };
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
        let endpoint;
        const context = sound ? new AudioContext({sampleRate:48000}) : null;
        session.stopNative = () => {
            cleanRequest();
            if (context && context.state !== "closed") context.close().catch(()=>{});
            if (endpoint) BdApi.Net.fetch(endpoint + "/stop", {method: "POST", timeout: 2000}).catch(()=>{});
        };
        if (context) await context.resume();
        await prepareNative(exe);
        if (this.session !== session) throw Error("Sessão encerrada.");
        fs.writeFileSync(request, params, "utf8");
        const opening = await require("electron").shell.openPath(exe);
        if (opening) throw Error("Não foi possível abrir o seletor do Windows. " + opening);
        const start = Date.now();
        while (this.session === session && !fs.existsSync(ready) && Date.now() - start < 12000) await sleep(100);
        if (this.session !== session) throw Error("Sessão encerrada.");
        if (!fs.existsSync(ready)) throw Error("O componente do Windows não iniciou.");
        const port = Number(fs.readFileSync(ready, "utf8"));
        if (!Number.isInteger(port) || port < 1 || port > 65535) throw Error("Resposta local inválida.");
        endpoint = "http://127.0.0.1:" + port + "/" + secret;
        cleanRequest();
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d", {alpha: false});
        let frameId = "0";
        const nextFrame = async () => {
            if (!fs.existsSync(ready)) throw Error("O seletor ou a fonte de captura foi fechado.");
            const response = await BdApi.Net.fetch(endpoint + "/frame/" + frameId, {timeout: 3000});
            if (response.status === 204) return false;
            if (response.status !== 200) throw Error("O componente de captura não respondeu.");
            const image = await createImageBitmap(new Blob([await response.arrayBuffer()], {type:"image/jpeg"}));
            try {
                if (this.session !== session) return false;
                if (canvas.width !== image.width || canvas.height !== image.height) {
                    canvas.width = image.width; canvas.height = image.height;
                }
                ctx.drawImage(image, 0, 0);
                frameId = response.headers.get("x-frame") || "0";
                return true;
            } finally { image.close(); }
        };
        this.ui.status.textContent = sound ? "Selecione uma janela para compartilhar imagem e som do aplicativo." : "Selecione uma janela ou monitor no seletor do Windows.";
        while (this.session === session && !(await nextFrame())) await sleep(150);
        if (this.session !== session) throw Error("Sessão encerrada.");
        const stream = canvas.captureStream(12);
        ctx.drawImage(canvas, 0, 0);
        if (context) {
            const output = context.createMediaStreamDestination();
            stream.addTrack(output.stream.getAudioTracks()[0]);
            let nextTime=0;
            const receiveSound = async () => {
                try {
                    while (this.session === session) {
                        const response = await BdApi.Net.fetch(endpoint + "/audio",{timeout:3000});
                        if (response.status !== 204 && response.status !== 200) throw Error("Som indisponível");
                        if (response.status === 200) {
                            const pcm = new Int16Array(await response.arrayBuffer());
                            if (this.session !== session) break;
                            if (pcm.length>=2) {
                                const n=Math.floor(pcm.length/2);
                                const audio=context.createBuffer(2,n,48000);
                                for (let ch=0;ch<2;ch++) {
                                    const samples=audio.getChannelData(ch);
                                    for (let i=0;i<n;i++) samples[i]=pcm[2*i+ch]/32768;
                                }
                                if (nextTime < context.currentTime || nextTime > context.currentTime+0.4) nextTime=context.currentTime+0.045;
                                const src=context.createBufferSource();
                                src.buffer=audio; src.connect(output); src.start(nextTime);
                                nextTime+=audio.duration;
                            }
                        }
                        await sleep(55);
                    }
                } catch { if (this.session===session) this.end("O Windows não liberou o som deste aplicativo. Escolha uma janela compatível ou desmarque a opção de som."); }
            };
            void receiveSound();
        }
        const update = async () => {
            try {
                while (this.session === session) {
                    await sleep(80);
                    if (this.session === session) await nextFrame();
                }
            } catch { if (this.session === session) this.end("O componente do Windows encerrou a captura."); }
        };
        void update();
        return stream;
    }

    peerOptions() {
        const url = this.ui.turn.value.trim();
        if (!url) return {secure: true};
        if (!/^turns?:[^\s]+$/i.test(url)) throw Error("Use um endereço turn: ou turns:.");
        return {secure: true, config: {iceServers: [
            {urls: "stun:stun.l.google.com:19302"},
            {urls: url, username: this.ui.user.value, credential: this.ui.pass.value}
        ]}};
    }

    deadline(session, seconds, message) {
        clearTimeout(session.timer);
        session.timer = setTimeout(() => {
            if (this.session === session) this.end(message);
        }, seconds * 1000);
    }

    async begin(invite) {
        if (this.session || this.updating) return;
        const ui = this.ui;
        const sender = !invite;
        const session = {sender, invite: invite || {id: randomKey(), key: randomKey()}};
        this.session = session;
        ui.setup.hidden = true;
        ui.leave.textContent=sender ? "Encerrar transmissão" : "Sair da transmissão";
        ui.leave.hidden=false;
        try {
            const options = this.peerOptions();
            if (sender) {
                ui.status.textContent = "Selecione a janela ou tela que deseja compartilhar.";
                const height=Number(ui.quality.value);
                const native = typeof BdApi !== "undefined" && !this.capturePage;
                if (!native && ui.sound.checked) throw Error("Use o seletor nativo do plugin no Discord para incluir o som do aplicativo.");
                const stream = native
                    ? await this.nativeStream(session)
                    : await navigator.mediaDevices.getDisplayMedia({video:{height:{max:height},width:{max:Math.round(height*16/9)}},audio:false});
                if (this.session !== session) { stream.getTracks().forEach(track => track.stop()); return; }
                session.stream = stream;
                const [track] = stream.getVideoTracks();
                if (!track) throw Error("A janela selecionada não forneceu vídeo.");
                track.onended = () => { if (this.session === session) this.end("Captura encerrada."); };
                ui.video.muted = true;
                ui.video.srcObject = stream;
                ui.video.hidden = false;
            }
            ui.status.textContent = sender ? "Preparando o convite…" : "Abrindo o convite…";
            const peer = new DuplaPeer("dupla-" + (sender ? session.invite.id : randomKey()), options);
            session.peer = peer;
            this.deadline(session, 25, "O serviço de convites não respondeu. Tente novamente.");
            peer.on("open", () => {
                if (this.session !== session) return;
                clearTimeout(session.timer);
                if (sender) {
                    ui.invite.value = inviteBase + session.invite.id + "." + session.invite.key;
                    ui.outgoing.hidden = false;
                    ui.status.textContent = "Envie o convite em uma DM. A primeira pessoa com o link poderá assistir.";
                } else {
                    session.nonce = randomKey();
                    const control = peer.connect("dupla-" + invite.id, {label: "tela-em-dupla-v2", serialization: "json", reliable: true});
                    this.manageControl(session, control);
                    control.on("open", async () => {
                        try {
                            const join = await invitationProof(invite.key, "assistir", session.nonce, peer.id);
                            session.expectedProof = await invitationProof(invite.key, "transmitir", session.nonce, peer.id);
                            if (this.session === session && control.open) control.send({join, nonce: session.nonce});
                        } catch { if (this.session === session) this.end("Falha ao validar o convite."); }
                    });
                    this.deadline(session, 45, "O convite não conectou. Confira se a sessão está aberta ou configure um servidor TURN.");
                }
            });
            peer.on("connection", control => {
                if (!sender || session.control || this.session !== session || control.label !== "tela-em-dupla-v2") {
                    control.on("open", () => control.close());
                    return;
                }
                const timeout = setTimeout(() => control.close(), 15000);
                control.once("close", () => clearTimeout(timeout));
                control.once("data", async request => {
                    clearTimeout(timeout);
                    if (typeof request?.nonce !== "string" || !/^[a-f0-9]{32}$/.test(request.nonce)) { control.close(); return; }
                    try {
                        const expected = await invitationProof(session.invite.key, "assistir", request.nonce, control.peer);
                        if (request.join !== expected) { control.close(); return; }
                        const proof = await invitationProof(session.invite.key, "transmitir", request.nonce, control.peer);
                        if (this.session !== session || session.control || !control.open) { control.close(); return; }
                        this.manageControl(session, control);
                        ui.outgoing.hidden = true;
                        ui.status.textContent = "Conectando ao espectador…";
                        this.deadline(session, 45, "Não foi possível enviar o vídeo. Confira a rede ou configure um servidor TURN.");
                        const call = peer.call(control.peer, session.stream, {metadata: {proof}});
                        this.manageCall(session, call);
                    } catch {
                        control.close();
                        if (this.session === session && session.control === control) this.end("Não foi possível abrir a transmissão de vídeo.");
                    }
                });
            });
            peer.on("call", call => {
                if (this.session !== session || sender || session.call || call.peer !== "dupla-" + invite.id
                    || !session.expectedProof || call.metadata?.proof !== session.expectedProof) { call.close(); return; }
                this.manageCall(session, call);
                call.on("stream", stream => {
                    if (this.session !== session) return;
                    ui.video.onloadeddata = () => {
                        if (this.session !== session) return;
                        clearTimeout(session.timer);
                        ui.status.textContent = "Assistindo à tela compartilhada.";
                        if (session.control?.open) session.control.send("recebendo");
                    };
                    ui.video.muted = stream.getAudioTracks().length===0;
                    ui.video.srcObject = stream;
                    ui.video.hidden = false;
                    ui.video.play().catch(()=>{ if(this.session===session) ui.status.textContent="Clique em reproduzir no vídeo para assistir com som."; });
                });
                call.answer();
            });
            peer.on("error", error => {
                if (this.session !== session) return;
                const missing = error.type === "peer-unavailable";
                this.end(missing ? "Este convite expirou ou a transmissão foi encerrada."
                    : "Falha na conexão com o serviço de convites (" + error.type + ").");
            });
            peer.on("disconnected", () => {
                if (this.session === session && !session.call) this.end("O serviço de convites desconectou. Crie ou abra o convite novamente.");
            });
        } catch (error) {
            if (this.session === session) this.end(error.name === "NotAllowedError" ? "Captura cancelada ou indisponível neste cliente." : error.message);
        }
    }

    manageControl(session, control) {
        session.control = control;
        const closed = () => {
            if (this.session === session) this.end("O outro participante saiu ou o convite já está em uso.");
        };
        control.on("close", closed);
        control.on("error", closed);
        control.on("data", data => {
            if (this.session !== session) return;
            if (data === "fim") closed();
            if (data === "recebendo" && session.sender) {
                clearTimeout(session.timer);
                this.ui.status.textContent = "Seu espectador está recebendo o vídeo.";
            }
        });
    }

    manageCall(session, call) {
        session.call = call;
        const closed = () => { if (this.session === session) this.end("A transmissão terminou."); };
        call.on("close", closed);
        call.on("error", closed);
    }

    end(message = "Sessão encerrada. Você pode iniciar outra transmissão.") {
        const session = this.session;
        this.session = null;
        if (session) {
            clearTimeout(session.timer);
            if (session.control?.open) {
                try { session.control.send("fim"); } catch { /* O outro lado já pode ter fechado. */ }
            }
            session.stream?.getTracks().forEach(track => track.stop());
            session.stopNative?.();
            session.peer?.destroy();
        }
        if (!this.ui) return;
        this.ui.video.onloadeddata = null;
        this.ui.video.srcObject = null;
        this.ui.video.hidden = this.ui.outgoing.hidden = true;
        this.ui.invite.value = this.ui.paste.value = "";
        this.ui.setup.hidden = false;
        this.ui.leave.hidden = true;
        this.ui.status.textContent = message;
    }

    stop() {
        this.panelResize?.disconnect();
        this.dragEvents?.abort();
        if (this.onLauncherResize) window.removeEventListener("resize",this.onLauncherResize);
        this.toolbarObserver?.disconnect();
        if (this.launcherFrame) cancelAnimationFrame(this.launcherFrame);
        this.launcherFrame = 0;
        this.launcher?.remove();
        this.launcher = this.launcherButton = null;
        this.activePlacement = null;
        if (this.onInviteKey) window.removeEventListener("keydown", this.onInviteKey, true);
        if (this.onInvitePaste) window.removeEventListener("paste", this.onInvitePaste, true);
        clearInterval(this.releaseTimer);
        clearTimeout(this.firstCheck);
        if (this.onClick) window.removeEventListener("click", this.onClick, true);
        this.onClick = null;
        this.end();
        this.host?.remove();
        this.host = this.ui = null;
    }
};
