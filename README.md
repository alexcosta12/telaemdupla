# TelaEmDupla

Compartilhe uma janela com uma pessoa pelo Discord para Windows. Quem transmite escolhe a janela no seletor do Windows e envia um convite por mensagem direta. Quem recebe abre o convite no painel do plugin. A transmissão usa WebRTC e requer o TelaEmDupla nos dois computadores.

**[Baixar o instalador para Windows x64](https://github.com/alexcosta12/telaemdupla/releases/latest/download/TelaEmDupla-Atualizador.exe)** · [Ver todas as versões](https://github.com/alexcosta12/telaemdupla/releases)

## Primeira instalação

1. Instale o BetterDiscord no Discord para desktop em cada computador. [Site do BetterDiscord](https://betterdiscord.app/)
2. Execute **TelaEmDupla-Atualizador.exe** e clique em **Instalar**. Ele instala o plugin e o componente de captura no perfil do Windows.
3. Abra **Configurações de usuário → BetterDiscord → Extensões** e ative **TelaEmDupla**. O botão **Tela em dupla** aparece no canto inferior direito.

## Transmitir e assistir

1. Abra **Tela em dupla** e escolha a qualidade máxima de **480p**, **720p** ou **1080p**. Para enviar áudio, marque **Incluir som do aplicativo da janela**.
2. Clique em **Escolher tela**. Para compartilhar com som, escolha a janela do jogo, player ou aplicativo no seletor do Windows. Para transmitir um monitor inteiro, deixe o som desmarcado.
3. Clique em **Copiar convite** e envie o link completo por DM. O primeiro espectador com o convite pode entrar. **Fechar e encerrar** termina a sessão e invalida o convite.
4. Quem recebe pode clicar no convite dentro do Discord. Também pode abrir **Colar link ou texto**, colar com **Ctrl+V** ou com **Colar da área de transferência** e clicar em **Assistir**. Se o endereço vier incompleto, use **Copiar texto da mensagem** na DM para incluir o trecho depois de `#`.

**Áudio.** O Windows isola o som pelo processo do aplicativo e seus processos filhos. Janelas ou abas do mesmo aplicativo podem sair juntas. O microfone fica fora da captura. Se o Windows não conseguir associar a janela a um aplicativo compatível, o painel avisa e permite tentar novamente. O teste de áudio desta versão foi feito no Windows 11. [API de áudio por processo da Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/audioclientactivationparams/ns-audioclientactivationparams-audioclient_process_loopback_params)

**Posição do botão.** Escolha um dos quatro cantos em **Posição do botão**. O plugin lembra o canto e a qualidade na próxima abertura.

**Conexão.** O plugin usa PeerJS para estabelecer a conexão WebRTC entre os participantes. Algumas redes precisam de um servidor de retransmissão. Nesse caso, os dois participantes podem configurar **Servidor TURN opcional** no painel.

## Atualizar pelo Discord

Clique em **Checar atualizações**. Quando houver uma versão estável mais recente, o painel oferece a instalação. O plugin verifica a assinatura do pacote e a integridade dos arquivos antes de aplicá-los. O repositório configurado por padrão é `alexcosta12/telaemdupla`. Quem já tem o atualizador pelo painel pode usar esse endereço. Para a primeira instalação, ou ao partir de uma versão sem o atualizador integrado, use o instalador acima.

## Compilar e publicar uma versão

O código do plugin fica em `work/dupla-v2.js`, a captura de vídeo e áudio em `work/native` e o instalador e o publicador em `work/updater`. A distribuição de navegador do PeerJS 1.5.5 usada no pacote está em `work/package`, com sua licença.

Em Windows x64, use Node.js 22 ou mais recente, Visual Studio 2022 Community com C++ para desktop, um Windows SDK com a interface `IWindowGraphicsCaptureItemInterop` (a compilação desta versão usa o SDK 26100) e o compilador do .NET Framework 4.x. Execute os comandos na raiz do repositório.

```powershell
.\work\native\build.cmd
.\work\updater\build-online.ps1 -SomenteLocal
.\work\updater\check.ps1
node work/check-link.cjs
```

O teste de convite usa perfis temporários do Edge e requer acesso ao serviço PeerJS. Para testar o isolamento de áudio, execute `.\work\native\check-audio.cmd`. Dois players locais reproduzem tons baixos e o teste compara o sinal dos dois na captura de uma janela.

Para publicar a próxima versão oficial:

1. Atualize `@version` em `work/dupla-v2.js` e compile o componente nativo.
2. No computador do mantenedor que possui a chave de assinatura, execute `.\work\updater\build-online.ps1` e `node work/updater/check-online.cjs`. O pacote assinado aparece em `outputs/TelaEmDupla-release.json`.
3. Envie o código ao repositório e crie uma release pública estável com a tag `v` seguida da versão (por exemplo, `v2.4.1`). Anexe o JSON com seu nome original e o instalador atualizado. O ZIP é a opção para instalação manual. O utilitário **TelaEmDupla-PrepararRelease.exe** permite assinar um ZIP já compilado no computador do mantenedor.

## Histórico

**2.4.1** corrige a consulta de atualizações no Discord quando o GitHub responde com HTTP 403. Se a API atingir o limite de consultas, o plugin pode verificar o pacote assinado da release pública mais recente. Quem vir o erro na versão 2.4.0 pode usar o instalador da versão 2.4.1 e reativar a extensão no Discord.

**2.4.0**

- Áudio opcional do aplicativo selecionado e três limites de resolução.
- Posição do botão configurável e salva por usuário.
- Colagem de palavras e de convites no painel por botão ou Ctrl+V.
- Botão **Checar atualizações** e repositório oficial pré-configurado.
