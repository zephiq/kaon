"""Remplace l'icône d'un programme Windows : python icone.py <programme.exe> <icone.ico>"""
import ctypes as C, struct, sys
from ctypes import wintypes as W
exe, ico = sys.argv[1:3]
k = C.WinDLL('kernel32', use_last_error=True)
P = C.c_void_p
k.LoadLibraryExW.restype = k.BeginUpdateResourceW.restype = W.HANDLE
k.LoadLibraryExW.argtypes = [W.LPCWSTR, W.HANDLE, W.DWORD]; k.FreeLibrary.argtypes = [W.HANDLE]
k.BeginUpdateResourceW.argtypes = [W.LPCWSTR, W.BOOL]; k.EndUpdateResourceW.argtypes = [W.HANDLE, W.BOOL]
k.UpdateResourceW.argtypes = [W.HANDLE, P, P, W.WORD, C.c_char_p, W.DWORD]
CB = C.WINFUNCTYPE(W.BOOL, W.HANDLE, P, P, P)
CL = C.WINFUNCTYPE(W.BOOL, W.HANDLE, P, P, W.WORD, P)
k.EnumResourceNamesW.argtypes = [W.HANDLE, P, CB, P]; k.EnumResourceLanguagesW.argtypes = [W.HANDLE, P, P, CL, P]
RT_ICON, RT_GROUP = 3, 14
def ok(r):
    if not r: raise C.WinError(C.get_last_error())
    return r
m = ok(k.LoadLibraryExW(exe, None, 2)); groups = []
def name(_, t, n, __):
    k.EnumResourceLanguagesW(m, t, n, CL(lambda _, t, n, l, __: groups.append((n, l)) or True), None); return True
ok(k.EnumResourceNamesW(m, RT_GROUP, CB(name), None))
assert all(n < 65536 for n, _ in groups), 'groupe nommé non géré'
ok(k.FreeLibrary(m))
d = open(ico, 'rb').read(); n = struct.unpack('<3H', d[:6])[2]
images = [struct.unpack('<4B2H2I', d[6 + 16 * i:22 + 16 * i]) for i in range(n)]
h = ok(k.BeginUpdateResourceW(exe, False)); BASE = 900  # numéros libres : les anciennes images restent, plus rien ne les montre
langs = {l for _, l in groups}
for l in langs:
    for i, e in enumerate(images): ok(k.UpdateResourceW(h, RT_ICON, BASE + i, l, d[e[7]:e[7] + e[6]], e[6]))
g = struct.pack('<3H', 0, 1, n) + b''.join(struct.pack('<4B2HIH', *e[:7], BASE + i) for i, e in enumerate(images))
for gid, l in groups: ok(k.UpdateResourceW(h, RT_GROUP, gid, l, g, len(g)))
ok(k.EndUpdateResourceW(h, False)); print(f'{len(groups)} groupes, {n} tailles')
