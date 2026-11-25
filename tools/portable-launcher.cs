// Lanceur de la version portable : Kaon.exe démarre App\kaon.exe avec le profil du dossier Profil, à côté.
// Tout reste sur la clé USB ; rien n'est écrit dans le profil Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Windows.Forms;

static class KaonPortable {
  [STAThread]
  static void Main(string[] args) {
    string root = AppDomain.CurrentDomain.BaseDirectory;
    string exe = Path.Combine(root, "App", "kaon.exe");
    string profile = Path.Combine(root, "Profil");
    if (!File.Exists(exe)) { MessageBox.Show("Dossier App introuvable à côté de Kaon.exe.", "Kaon"); return; }
    Directory.CreateDirectory(profile);
    string extra = string.Join(" ", args.Select(a => "\"" + a.Replace("\"", "\\\"") + "\""));
    Process.Start(new ProcessStartInfo(exe, "-profile \"" + profile + "\" " + extra) { UseShellExecute = false, WorkingDirectory = Path.Combine(root, "App") });
  }
}
