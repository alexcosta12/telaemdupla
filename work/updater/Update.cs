using System;
using System.IO;
using System.IO.Compression;
using System.Text.RegularExpressions;
using System.Reflection;
using System.Security.Cryptography;
using System.Threading;

namespace TelaEmDupla {
    internal sealed class Update {
        internal static readonly string[] Names = {
            @"TelaEmDuplaNative\TelaEmDuplaCapture.exe", "TelaEmDupla.plugin.js"
        };
        internal readonly string Root;
        internal readonly Version Release;
        readonly byte[][] payload = new byte[2][];
        readonly string[] hashes;
        readonly string journal;

        internal Update(string root) {
            Root = Path.GetFullPath(root);
            journal = Path.Combine(Root, "TelaEmDupla-update");
            var assembly = typeof(Update).Assembly;
            using (var input = assembly.GetManifestResourceStream("release.txt"))
            using (var reader = new StreamReader(input)) {
                Release = Version.Parse(reader.ReadLine());
                hashes = new string[] {reader.ReadLine(), reader.ReadLine()};
            }
            using (var stream = assembly.GetManifestResourceStream("release.zip"))
            using (var zip = new ZipArchive(stream, ZipArchiveMode.Read)) {
                for (int i = 0; i < Names.Length; i++) {
                    var entry = zip.GetEntry(Names[i].Replace('\\', '/'));
                    if (entry == null || entry.Length > 32 * 1024 * 1024) throw new InvalidDataException("Pacote incompleto.");
                    using (var source = entry.Open())
                    using (var buffer = new MemoryStream()) {
                        source.CopyTo(buffer);
                        payload[i] = buffer.ToArray();
                    }
                    using (var bytes = new MemoryStream(payload[i]))
                        if (Hash(bytes) != hashes[i]) throw new InvalidDataException("O pacote não passou na verificação de integridade.");
                }
            }
        }

        string Target(int i) { return Path.Combine(Root, "plugins", Names[i]); }
        string Stage(string file) { return Path.Combine(journal, file); }
        public bool Ready { get { return Directory.Exists(Path.Combine(Root, "plugins")); } }
        public bool Pending { get { return File.Exists(Stage("pending")); } }
        static string Hash(Stream stream) {
            using (var sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(stream)).Replace("-", "");
        }
        static string FileHash(string file) {
            if (!File.Exists(file)) return null;
            using (var input = File.OpenRead(file)) return Hash(input);
        }
        public Version Installed {
            get {
                if (!File.Exists(Target(1))) return null;
                using (var reader = File.OpenText(Target(1))) {
                    for (int i=0;i<40;i++) {
                        var line = reader.ReadLine();
                        if (line == null || line.Trim() == "*/") break;
                        var match = Regex.Match(line, @"^\s*\*\s+@version\s+(\d+\.\d+\.\d+(?:\.\d+)?)\s*$");
                        Version version;
                        if (match.Success && Version.TryParse(match.Groups[1].Value, out version)) return version;
                    }
                }
                throw new InvalidDataException("O plugin instalado tem uma versão desconhecida. Confira o arquivo antes de substituí-lo.");
            }
        }
        public bool Current { get { return !Pending && FileHash(Target(0)) == hashes[0] && FileHash(Target(1)) == hashes[1]; } }

        static void Store(string file, byte[] data) {
            using (var dst = new FileStream(file, FileMode.Create, FileAccess.Write, FileShare.None)) {
                dst.Write(data,0,data.Length);
                dst.Flush(true);
            }
        }
        static void Swap(string source, string target) {
            if (File.Exists(target)) File.Replace(source,target,null);
            else File.Move(source,target);
        }
        // O marcador só existe depois de preparar cópias de todos os arquivos.
        // Ele permanece até validar a instalação inteira ou concluir a restauração.
        void Restore() {
            if (!Pending) return;
            var old = File.ReadAllLines(Stage("pending"));
            if (old.Length != Names.Length) throw new InvalidDataException("Registro de recuperação incompleto.");
            for (int i=0;i<Names.Length;i++) {
                var target = Target(i);
                if (old[i] == "-") { if (File.Exists(target)) File.Delete(target); continue; }
                if (FileHash(target) == old[i]) continue;
                var backup = Stage(i+".bak");
                if (FileHash(backup) != old[i]) throw new InvalidDataException("Cópia de recuperação inválida.");
                var restore = Stage(i+".restore");
                File.Copy(backup,restore,true);
                Swap(restore,target);
            }
            File.Delete(Stage("pending"));
        }
        void CleanStage() {
            if (Pending) return;
            foreach (var name in new[]{"0.bak","1.bak","0.restore","1.restore","0.new","1.new","pending.tmp"})
                File.Delete(Stage(name));
        }
        public void Apply() {
            if (!Environment.Is64BitOperatingSystem) throw new InvalidOperationException("O componente requer Windows x64.");
            if (!Ready) throw new InvalidOperationException("Instale o BetterDiscord para este usuário antes de continuar.");
            Directory.CreateDirectory(journal);
            using (var gate = new FileStream(Stage("update.lock"), FileMode.OpenOrCreate, FileAccess.ReadWrite, FileShare.None)) {
                Restore();
                var installed = Installed;
                if (installed != null && installed > Release) throw new InvalidOperationException("Já existe uma versão mais recente instalada.");
                if (Current) { CleanStage(); return; }
                var old = new string[Names.Length];
                try {
                    for (int i=0;i<Names.Length;i++) {
                        var target = Target(i);
                        Directory.CreateDirectory(Path.GetDirectoryName(target));
                        old[i] = FileHash(target) ?? "-";
                        if (old[i] != "-") {
                            File.Copy(target,Stage(i+".bak"),true);
                            if (FileHash(Stage(i+".bak")) != old[i]) throw new IOException("O arquivo instalado mudou durante a preparação.");
                        }
                        Store(Stage(i+".new"),payload[i]);
                    }
                    Store(Stage("pending.tmp"), System.Text.Encoding.ASCII.GetBytes(String.Join("\n",old)));
                    File.Move(Stage("pending.tmp"), Stage("pending"));
                    for (int i=0;i<Names.Length;i++)
                        if (old[i] != hashes[i]) Swap(Stage(i+".new"),Target(i));
                    for (int i=0;i<Names.Length;i++)
                        if (FileHash(Target(i)) != hashes[i]) throw new IOException("A verificação final da instalação falhou.");
                    File.Delete(Stage("pending"));
                } catch { Restore(); throw; }
                finally { CleanStage(); }
            }
        }
    }
}
