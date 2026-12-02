using System;
using System.IO;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using System.Web.Script.Serialization;
using System.Collections.Generic;

internal static class Publish {
    static readonly Regex VersionLine = new Regex(@"(?m)^(\s*\*\s+@version[ \t]+)(\d+\.\d+\.\d+)[ \t]*\r?$");
    static readonly Regex HashLine = new Regex("(?m)^const nativeDigest = \"[a-f0-9]{64}\";$");
    static byte[] Entry(ZipArchive zip, string name, int limit) {
        var entry=zip.GetEntry(name);
        if(entry==null || entry.Length>limit) throw new InvalidDataException("Arquivo ausente ou muito grande: "+name);
        using(var stream=entry.Open()) using(var data=new MemoryStream()) {stream.CopyTo(data); return data.ToArray();}
    }
    static string Hash(byte[] data) { using(var sha=SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(data)).Replace("-","").ToLowerInvariant(); }
    static string Pack(string zipPath, string target, string version) {
        using(var zip=ZipFile.OpenRead(zipPath)) {
            var native=Entry(zip,"TelaEmDuplaNative/TelaEmDuplaCapture.exe",8*1024*1024);
            var js=new UTF8Encoding(false,true).GetString(Entry(zip,"TelaEmDupla.plugin.js",4*1024*1024)).Replace("\r\n","\n");
            var name=Regex.IsMatch(js.Substring(0,Math.Min(js.Length,2048)),@"(?m)^\s*\*\s+@name\s+TelaEmDupla\s*$");
            var match=VersionLine.Match(js);
            if(!name || !match.Success || !HashLine.IsMatch(js)) throw new InvalidDataException("Use um plugin TelaEmDupla com suporte a atualizações pelo GitHub.");
            version=String.IsNullOrEmpty(version)?match.Groups[2].Value:version.Trim();
            if(!Regex.IsMatch(version,@"^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$")) throw new InvalidDataException("Versão inválida.");
            var nativeHash=Hash(native);
            js=VersionLine.Replace(js,m=>m.Groups[1].Value+version,1);
            js=HashLine.Replace(js,"const nativeDigest = \""+nativeHash+"\";",1);
            var plugin=Encoding.UTF8.GetBytes(js);
            using(var key=CngKey.Open("TelaEmDupla-Releases-v1"))
            using(var signer=new ECDsaCng(key)) {
                var pub=key.Export(CngKeyBlobFormat.EccPublicBlob);
                var xy=new List<string>();
                for(int i=0;i<2;i++) xy.Add(Convert.ToBase64String(pub,8+i*32,32).TrimEnd('=').Replace('+','-').Replace('/','_'));
                if(!js.Contains("x:\""+xy[0]+"\"") || !js.Contains("y:\""+xy[1]+"\""))
                    throw new InvalidDataException("A chave deste perfil do Windows não corresponde ao plugin.");
                signer.HashAlgorithm=CngAlgorithm.Sha256;
                byte[] signature=signer.SignData(Encoding.UTF8.GetBytes(String.Join("\n",new[]{"TelaEmDupla/1",version,Hash(plugin),nativeHash})));
                var serializer=new JavaScriptSerializer{MaxJsonLength=24*1024*1024};
                var json=serializer.Serialize(new {format=1,version=version,plugin=Convert.ToBase64String(plugin),native=Convert.ToBase64String(native),signature=Convert.ToBase64String(signature)});
                string stage=target+"."+Guid.NewGuid().ToString("N")+".tmp";
                try {
                    File.WriteAllText(stage,json,new UTF8Encoding(false));
                    if(File.Exists(target))File.Replace(stage,target,null); else File.Move(stage,target);
                } finally {if(File.Exists(stage))File.Delete(stage);}
                return version;
            }
        }
    }
    [STAThread] static int Main(string[] args) {
        try {
            if(args.Length==3){Pack(args[0],args[1],args[2]);return 0;}
            Application.EnableVisualStyles();
            using(var src=new OpenFileDialog{Title="Escolha o ZIP com o plugin e o componente da versão nova",Filter="Pacote do TelaEmDupla|*.zip"})
            using(var dst=new SaveFileDialog{Title="Salvar o arquivo para anexar ao GitHub Release",FileName="TelaEmDupla-release.json",Filter="Pacote de publicação|*.json"}) {
                if(src.ShowDialog()!=DialogResult.OK)return 0;
                var version=Microsoft.VisualBasic.Interaction.InputBox("Informe a versão a publicar (por exemplo, 2.3.1).","Preparar release");
                if(String.IsNullOrWhiteSpace(version) || dst.ShowDialog()!=DialogResult.OK)return 0;
                if(Path.GetFileName(dst.FileName)!="TelaEmDupla-release.json")throw new InvalidDataException("Use o nome TelaEmDupla-release.json.");
                Pack(src.FileName,dst.FileName,version);
                MessageBox.Show("No GitHub, publique uma release estável com a tag v"+version+" e anexe TelaEmDupla-release.json.","Release preparada");
            }
            return 0;
        } catch(Exception ex) {
            if(args.Length==3) Console.Error.WriteLine(ex.Message);
            else MessageBox.Show(ex.Message,"Falha ao preparar a release",MessageBoxButtons.OK,MessageBoxIcon.Error);
            return 1;
        }
    }
}
