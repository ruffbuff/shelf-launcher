Add-Type @"
using System; using System.Runtime.InteropServices; using System.Text;
public class L {
  public delegate bool EnumProc(IntPtr h, IntPtr l);
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc cb, IntPtr l);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint pid);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int n);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
}
"@
$ids = (Get-Process shelf).Id
[L]::EnumWindows({ param($h, $l)
  $p = 0; [L]::GetWindowThreadProcessId($h, [ref]$p) | Out-Null
  if ($ids -contains $p) {
    $t = New-Object Text.StringBuilder 256; [L]::GetWindowText($h, $t, 256) | Out-Null
    $c = New-Object Text.StringBuilder 256; [L]::GetClassName($h, $c, 256) | Out-Null
    $r = New-Object L+RECT; [L]::GetWindowRect($h, [ref]$r) | Out-Null
    Write-Host "$h '$t' [$c] vis=$([L]::IsWindowVisible($h)) icon=$([L]::IsIconic($h)) $($r.L),$($r.T),$($r.R),$($r.B)"
  }
  return $true }, [IntPtr]::Zero) | Out-Null
