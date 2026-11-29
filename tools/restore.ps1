Add-Type @"
using System; using System.Runtime.InteropServices;
public class R {
  [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
}
"@
$h = [R]::FindWindow("Tauri Window", "Shelf")
[R]::ShowWindow($h, 4) | Out-Null                                # SW_SHOWNOACTIVATE
[R]::SetWindowPos($h, [IntPtr]1, 0, 0, 2560, 1400, 0x0010) | Out-Null  # bottom of z-order, no activate
"handle=$h iconic=$([R]::IsIconic($h))"
