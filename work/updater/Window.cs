using System;
using System.Drawing;
using System.IO;
using System.Windows.Forms;
using System.Reflection;

[assembly: AssemblyTitle("Atualizador do TelaEmDupla")]
[assembly: AssemblyProduct("TelaEmDupla")]

namespace TelaEmDupla {
    internal sealed class Window : Form {
        readonly Update update;
        readonly Label versions = new Label();
        readonly Label status = new Label();
        readonly Button action = new Button();
        readonly Button close = new Button();

        internal Window(Update release) {
            update = release;
            Text = "Atualizador do TelaEmDupla";
            Font = new Font("Segoe UI", 10);
            AutoScaleMode = AutoScaleMode.Dpi;
            FormBorderStyle = FormBorderStyle.FixedDialog;
            MaximizeBox = false;
            MinimizeBox = false;
            StartPosition = FormStartPosition.CenterScreen;
            ClientSize = new Size(510, 225);
            var heading = new Label {Text="TelaEmDupla para Discord", Font=new Font(Font.FontFamily,16,FontStyle.Bold), AutoSize=true, Location=new Point(20,18)};
            versions.SetBounds(22,60,468,36);
            status.SetBounds(22,104,467,64);
            action.SetBounds(230,178,152,32);
            close.SetBounds(393,178,96,32);
            close.Text = "Fechar";
            close.Click += delegate { Close(); };
            action.Click += delegate { Apply(); };
            Controls.AddRange(new Control[]{heading,versions,status,action,close});
            CancelButton = close;
            RefreshRelease();
        }
        void RefreshRelease() {
            action.Visible = false;
            if (!update.Ready) {
                versions.Text = "Versão do pacote   " + update.Release;
                status.Text = "O BetterDiscord precisa estar instalado neste perfil do Windows.";
                return;
            }
            var old = update.Pending ? null : update.Installed;
            versions.Text = "Instalada   " + (update.Pending ? "Em recuperação" : old == null ? "Nenhuma" : old.ToString()) + "       Pacote   " + update.Release;
            if (old != null && old > update.Release && !update.Pending) {
                status.Text = "A versão instalada é mais recente que este pacote."; return;
            }
            if (update.Current) { status.Text = "O plugin e o componente de captura estão atualizados."; return; }
            action.Text = update.Pending ? "Recuperar" : old == null ? "Instalar" : old == update.Release ? "Reparar" : "Atualizar";
            status.Text = update.Pending ? "Uma atualização anterior foi interrompida. Retome a instalação para recuperar os arquivos." :
                "O pacote inclui o plugin e o seletor de tela do Windows. Encerre a captura antes de continuar.";
            action.Visible = true;
            AcceptButton = action;
        }
        void Apply() {
            action.Enabled = close.Enabled = false;
            UseWaitCursor = true;
            try {
                var first = !update.Pending && update.Installed == null;
                update.Apply();
                RefreshRelease();
                status.Text = first ? "Instalação concluída. No Discord, abra Configurações → Plugins e ative TelaEmDupla." :
                    "Atualização concluída. O plugin e o componente de captura foram verificados.";
            } catch (IOException ex) {
                status.Text = "Feche o seletor de captura ou outra cópia do atualizador e tente novamente.";
                MessageBox.Show(this, ex.Message,"Atualização pendente",MessageBoxButtons.OK,MessageBoxIcon.Information);
            } catch (Exception ex) { MessageBox.Show(this, ex.Message,Text,MessageBoxButtons.OK,MessageBoxIcon.Error); }
            finally { UseWaitCursor = false; action.Enabled = close.Enabled = true; }
        }
        [STAThread]
        static void Main() {
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            try {
                var root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData),"BetterDiscord");
                Application.Run(new Window(new Update(root)));
            } catch (Exception ex) { MessageBox.Show(ex.Message,"TelaEmDupla",MessageBoxButtons.OK,MessageBoxIcon.Error); }
        }
    }
}
