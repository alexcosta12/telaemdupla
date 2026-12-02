const fs = require("node:fs");
const path = require("node:path");
const read = name => fs.readFileSync(path.join(__dirname, name), "utf8");
const library = read("package/dist/peerjs.js");
const end = library.match(/window\.peerjs = \{\s*Peer: (\$[\w$]+),[\s\S]+?sourceMappingURL=peerjs\.js\.map\s*$/);
if (!end || !library.startsWith("(() => {")) throw Error("Formato inesperado do pacote PeerJS");
const scoped = library.slice(0, end.index) + "return " + end[1] + ";\n})();\n";
const native = fs.readFileSync(path.join(__dirname,"native/TelaEmDuplaCapture.exe")).toString("base64");
fs.writeFileSync(path.join(__dirname, "../outputs/TelaEmDupla.plugin.js"),
    (read("dupla-v2.js") + "\nconst embeddedNative = " + JSON.stringify(native) +
    ";\n/* PeerJS 1.5.5, distribuição para navegador, com exportação local.\n" +
    read("package/LICENSE") + "\n*/\nconst DuplaPeer = " + scoped).replace(/\r\n/g,"\n"));
