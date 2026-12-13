// Lanceur de la version portable : Kaon.exe démarre App\kaon.exe avec le profil du dossier Profil, à côté.
// Tout reste sur la clé USB ; rien n'est écrit dans le profil Windows.
using System;
using System.Diagnostics;
using System.IO;
using System.Linq;
using System.Text;
using System.Windows.Forms;

static class KaonPortable {
  // Citation d'un argument de ligne de commande Windows : les barres obliques inverses qui précèdent un guillemet
  // (ou la fin de l'argument, devant le guillemet fermant) sont doublées, sinon « C:\dossier\ » avalerait le guillemet.
  static string Quote(string a) {
    var sb = new StringBuilder("\"");
    int bs = 0;
    foreach (char c in a) {
      if (c == '\\') { bs++; continue; }
      if (c == '"') sb.Append('\\', bs * 2 + 1).Append('"');
      else sb.Append('\\', bs).Append(c);
      bs = 0;
    }
    return sb.Append('\\', bs * 2).Append('"').ToString();
  }

  [STAThread]
  static void Main(string[] args) {
    string root = AppDomain.CurrentDomain.BaseDirectory;
    string exe = Path.Combine(root, "App", "kaon.exe");
    string profile = Path.Combine(root, "Profil");
    if (!File.Exists(exe)) { MessageBox.Show("Dossier App introuvable à côté de Kaon.exe.", "Kaon"); return; }
    try {
      // un fichier (ou un lien) nommé « Profil » ne doit pas faire planter le lanceur ni envoyer le profil ailleurs
      if (File.Exists(profile)) throw new IOException("« Profil » est un fichier, pas un dossier.");
      var di = Directory.CreateDirectory(profile);
      if ((di.Attributes & FileAttributes.ReparsePoint) != 0) throw new IOException("« Profil » est un lien : le profil doit rester dans ce dossier.");
      string extra = string.Join(" ", args.Select(Quote));
      Process.Start(new ProcessStartInfo(exe, "-profile " + Quote(profile) + " " + extra) { UseShellExecute = false, WorkingDirectory = Path.Combine(root, "App") });
    } catch (Exception e) {
      MessageBox.Show("Kaon ne peut pas démarrer : " + e.Message, "Kaon");
    }
  }
}
