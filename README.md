# TelaEmDupla

Compartilhe uma janela com uma pessoa pelo Discord para Windows. Quem transmite escolhe a janela no seletor do Windows e envia um convite por mensagem direta. Quem recebe abre o convite no painel do plugin. A transmissão usa WebRTC e requer o TelaEmDupla nos dois computadores.

**[Baixar TelaEmDupla.plugin.js para Windows x64](https://github.com/alexcosta12/telaemdupla/releases/latest/download/TelaEmDupla.plugin.js)** · [Ver todas as versões](https://github.com/alexcosta12/telaemdupla/releases)

## Primeira instalação

1. Instale o BetterDiscord no Discord para desktop em cada computador. [Site do BetterDiscord](https://betterdiscord.app/)
2. Baixe **TelaEmDupla.plugin.js**. Em **Configurações de usuário → BetterDiscord → Extensões**, abra a pasta de plugins pelo ícone de pasta e coloque o arquivo nela.
3. Ative **TelaEmDupla**. Em uma instalação nova, o botão **Tela em dupla** aparece à direita da janela. Na primeira transmissão, o plugin verifica e extrai o componente do Windows que já vem dentro do arquivo.

## Transmitir e assistir

1. Abra **Tela em dupla → Transmitir** e escolha **480p**, **720p** ou **1080p**. Para enviar áudio, marque **Som do aplicativo**.
2. Clique em **Escolher janela ou tela**. Para compartilhar com som, escolha a janela do jogo, player ou aplicativo no seletor do Windows. Para transmitir um monitor inteiro, deixe o som desmarcado.
3. Clique em **Copiar convite** e envie o link por DM. O primeiro espectador com o convite pode entrar. O **×** oculta o painel e a transmissão continua. Para finalizar, abra o painel e clique em **Encerrar transmissão**.
4. Quem recebe pode clicar no convite dentro do Discord ou abrir **Assistir**, colar o link e pressionar **Enter** ou **Assistir agora**. Se o endereço vier incompleto, use **Copiar texto da mensagem** na DM para incluir o trecho depois de `#`.

**Áudio.** O Windows isola o som pelo processo do aplicativo e seus processos filhos. Janelas ou abas do mesmo aplicativo podem sair juntas. O microfone fica fora da captura. Se o Windows não conseguir associar a janela a um aplicativo compatível, o painel avisa e permite tentar novamente. O teste de áudio desta versão foi feito no Windows 11. [API de áudio por processo da Microsoft](https://learn.microsoft.com/en-us/windows/win32/api/audioclientactivationparams/ns-audioclientactivationparams-audioclient_process_loopback_params)

**Mover o botão.** Segure o botão **Tela em dupla** com o mouse, arraste e solte onde quiser dentro da janela. Isso também funciona a partir do ícone ao lado do microfone ou no cabeçalho. Um clique abre o painel. A posição fica salva e se ajusta quando você redimensiona o Discord. Para localizar o botão novamente, abra a engrenagem da extensão **TelaEmDupla** no BetterDiscord e clique em **Trazer Tela em dupla para o centro**.

**Conexão.** O plugin usa PeerJS para estabelecer a conexão WebRTC entre os participantes. Algumas redes precisam de um servidor de retransmissão. Nesse caso, os dois participantes podem abrir **Ajustes → Servidor TURN opcional**.

## Atualizar pelo Discord

Clique em **Checar atualizações**. Quando houver uma versão estável mais recente, o painel oferece a instalação. O plugin verifica a assinatura do pacote e a integridade dos arquivos antes de aplicá-los. O repositório configurado por padrão é `alexcosta12/telaemdupla`. Quem estiver em uma versão antiga também pode substituir o arquivo do plugin pelo download acima.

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
3. Envie o código ao repositório e crie uma release pública estável com a tag `v` seguida da versão (por exemplo, `v2.5.0`). Anexe `TelaEmDupla.plugin.js` para a instalação em arquivo único e `TelaEmDupla-release.json` para a atualização automática das instalações existentes.

## Histórico

**2.7.0** simplifica o painel com duas ações principais, **Transmitir** e **Assistir**. O painel abre junto ao botão flutuante. Os ajustes de posição, rede e repositório ficam em **Ajustes**. Use **×** para ocultar o painel durante a live e **Encerrar transmissão** quando quiser terminar.

**2.6.0** permite arrastar o botão para qualquer posição dentro da janela. O modo livre mostra o nome **Tela em dupla**, lembra a posição escolhida e permite recuperá-lo pelas configurações da extensão.

**2.5.0** reúne o plugin, a biblioteca de transmissão e o componente nativo em um único arquivo para instalação. O ícone de tela dividida fica nos controles de voz ou no cabeçalho da conversa. Ao atualizar, a antiga preferência por um canto superior leva o botão para o cabeçalho.

**2.4.1** corrige a consulta de atualizações no Discord quando o GitHub responde com HTTP 403. Se a API atingir o limite de consultas, o plugin pode verificar o pacote assinado da release pública mais recente. Quem vir o erro na versão 2.4.0 pode usar o instalador da versão 2.4.1 e reativar a extensão no Discord.

**2.4.0**

- Áudio opcional do aplicativo selecionado e três limites de resolução.
- Posição do botão configurável e salva por usuário.
- Colagem de palavras e de convites no painel por botão ou Ctrl+V.
- Botão **Checar atualizações** e repositório oficial pré-configurado.
