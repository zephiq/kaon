# Raccourci « Kaon Canary » sur le bureau. Identifiant de barre des tâches = celui que Kaon calcule pour ce profil : un raccourci épinglé et sa fenêtre partagent le même bouton.
param([string]$lnk = (Join-Path ([Environment]::GetFolderPath('Desktop')) 'Kaon Canary.lnk'))
$ErrorActionPreference = 'Stop'
$s = (New-Object -ComObject WScript.Shell).CreateShortcut($lnk)
$s.TargetPath = 'C:\kaon-build\next\app\kaon.exe'
$s.Arguments = '-no-remote -profile "C:\kaon-build\next\profil"'
$s.WorkingDirectory = 'C:\kaon-build\next\app'
$s.IconLocation = 'C:\kaon-build\next\app\kaon.exe,0'
$s.Description = "Kaon Canary, version d'essai séparée"
$s.Save()
Add-Type @'
using System; using System.Runtime.InteropServices;
public static class Lnk {
  [StructLayout(LayoutKind.Sequential, Pack = 4)] struct Key { public Guid g; public uint id; }
  [StructLayout(LayoutKind.Sequential)] struct Var { public ushort vt, a, b, c; public IntPtr p, q; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface Store { void GetCount(out uint n); void GetAt(uint i, out Key k); void GetValue(ref Key k, out Var v); void SetValue(ref Key k, ref Var v); void Commit(); }
  [DllImport("shell32.dll", CharSet = CharSet.Unicode, PreserveSig = false)]
  static extern void SHGetPropertyStoreFromParsingName(string path, IntPtr bc, int flags, ref Guid iid, out Store s);
  public static void SetId(string path, string id) {
    Guid iid = typeof(Store).GUID; Store s; SHGetPropertyStoreFromParsingName(path, IntPtr.Zero, 2, ref iid, out s);
    Key k = new Key { g = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3"), id = 5 };
    Var v = new Var { vt = 31, p = Marshal.StringToCoTaskMemUni(id) };
    s.SetValue(ref k, ref v); s.Commit(); Marshal.FreeCoTaskMem(v.p); Marshal.ReleaseComObject(s);
  }
}
'@
[Lnk]::SetId($lnk, '1046318396')
"Raccourci créé : $lnk"
