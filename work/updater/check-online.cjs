const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const assert = require("node:assert/strict");
const {webcrypto} = require("node:crypto");
const project = path.resolve(__dirname,"../..");
const folder = fs.mkdtempSync(path.join(__dirname,"teste-github-"));
const file = path.join(folder,"TelaEmDupla.plugin.js");
const installed = fs.readFileSync(path.join(project,"outputs/TelaEmDupla.plugin.js"),"utf8");
const published=JSON.parse(fs.readFileSync(path.join(project,"outputs/TelaEmDupla-release.json"),"utf8"));
const pkg=JSON.parse(fs.readFileSync(path.join(project,"work/teste-release-231.json"),"utf8"));
const src=installed.split("/* PeerJS 1.5.5,")[0];
fs.writeFileSync(file,installed);
const net=[],config={},notifications=[];
let failRename=false,asset=JSON.stringify(pkg),tag="v"+pkg.version,status=200;
const bd={Plugins:{folder,get:()=>({version:published.version})},
    Data:{save:(n,k,v)=>config[k]=v,load:(n,k)=>config[k]},
    UI:{showToast:(...args)=>notifications.push(args)},
    Net:{fetch:async url=>{
        net.push(url);
        if(url==="https://api.github.com/repos/dono/TelaEmDupla/releases/latest") {
            return Response.json({tag_name:tag,assets:[{name:"TelaEmDupla-release.json",size:Buffer.byteLength(asset),state:"uploaded"}]},{status});
        }
        if (url==="https://github.com/dono/TelaEmDupla/releases/latest/download/TelaEmDupla-release.json") return new Response(JSON.stringify(published));
        assert.equal(url,"https://github.com/dono/TelaEmDupla/releases/download/"+tag+"/TelaEmDupla-release.json");
        return new Response(asset);
    }}};
const fakeFs={...fs,renameSync:(a,b)=>{if(failRename && b===file)throw Error("Arquivo em uso");return fs.renameSync(a,b);}};
const context=vm.createContext({BdApi:bd,module:{exports:{}},require:n=>n==="fs"?fakeFs:require(n),
    crypto:webcrypto,TextEncoder,TextDecoder,Uint8Array,atob,setInterval:()=>1,setTimeout:()=>1,clearInterval,clearTimeout});
vm.runInContext(src,context);
const plugin=new context.module.exports();
plugin.ui=Object.fromEntries(["updates","repoSettings","repo","releaseStatus","check","quickCheck","upgrade","share","watch"].map(id=>[id,{}]));
const ui=plugin.ui;
async function run(){
    const actualRelease=await vm.runInContext("verifyRelease",context)(published,published.version);
    assert.equal(Buffer.compare(Buffer.from(actualRelease.js),Buffer.from(installed)),0);
    const exe=path.join(folder,"cache-limpo","TelaEmDuplaCapture.exe");
    const prepare=vm.runInContext("prepareNative",context);
    await prepare(exe);
    assert.deepEqual(fs.readFileSync(exe),Buffer.from(actualRelease.native));
    fs.writeFileSync(exe,"cache danificado");
    await prepare(exe);
    assert.deepEqual(fs.readFileSync(exe),Buffer.from(actualRelease.native));
    plugin.setupUpdates();
    assert.equal(net.length,0);
    ui.repo.value="https://github.com/dono/TelaEmDupla";status=404;
    await ui.check.onclick();
    assert.match(ui.releaseStatus.textContent,/sem release/);
    assert.equal(config.githubRepo,"dono/TelaEmDupla");
    assert(ui.upgrade.hidden);
    status=403;await ui.quickCheck.onclick();assert.match(ui.releaseStatus.textContent,/em dia/);
    status=200;tag="v"+published.version;await ui.check.onclick();
    assert.match(ui.releaseStatus.textContent,/em dia/);
    tag="v"+pkg.version;asset=JSON.stringify({...pkg,native:pkg.native.slice(0,-4)+"QUFB"});
    await ui.check.onclick();await ui.upgrade.onclick();
    assert.match(ui.releaseStatus.textContent,/Assinatura inválida/);
    assert.equal(installed,fs.readFileSync(file,"utf8"));
    asset=JSON.stringify(pkg);await ui.check.onclick();
    failRename=true;await ui.upgrade.onclick();assert.equal(installed,fs.readFileSync(file,"utf8"));
    assert.match(ui.releaseStatus.textContent,/Arquivo em uso/);
    failRename=false;await ui.upgrade.onclick();
    assert.match(ui.releaseStatus.textContent,/instalada/);
    assert.ok(fs.readFileSync(file,"utf8").includes("@version "+pkg.version));
    const verified=await vm.runInContext("verifyRelease",context)(pkg,pkg.version);
    assert.deepEqual(fs.readFileSync(path.join(folder,"TelaEmDuplaNative",verified.nativeHash,"TelaEmDuplaCapture.exe")),Buffer.from(verified.native));
    await vm.runInContext("installRelease",context)(actualRelease);
    assert.ok(fs.readFileSync(file,"utf8").includes("@version "+pkg.version));
    console.log("OK: pacote de publicação, configuração inicial, 404, versão em dia, assinatura inválida, falha de gravação, nova tentativa, atualização pelo botão e downgrade.");
}
run().catch(e=>{console.error(e);process.exitCode=1;});
