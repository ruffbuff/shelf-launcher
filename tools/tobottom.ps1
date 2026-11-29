Add-Type @"
using System; using System.Runtime.InteropServices;
public class B {
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
}
"@
$h = [B]::FindWindow("Tauri Window", "Shelf")
[B]::SetWindowPos($h, [IntPtr]1, 0, 0, 0, 0, 0x0013) | Out-Null  # HWND_BOTTOM | NOSIZE | NOMOVE | NOACTIVATE
"bottom $h"
