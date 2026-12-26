# Confirm the named save/open dialog of our disposable test process only.
param([int]$AppId, [string]$Title, [string]$File)
$ErrorActionPreference='Stop'
if ((Get-Process -Id $AppId).ProcessName -ne 'inkfold') { throw 'Unexpected test host' }
if (-not [IO.Path]::IsPathFullyQualified($File)) {throw 'Use an absolute path'}
Add-Type -TypeDefinition @'
using System;
using System.Text;
using System.Runtime.InteropServices;
public static class InkFoldTestDialog {
 public delegate bool Callback(IntPtr h, IntPtr data);
 [DllImport("user32")] public static extern bool EnumWindows(Callback cb,IntPtr data);
 [DllImport("user32")] public static extern bool EnumChildWindows(IntPtr parent,Callback cb,IntPtr data);
 [DllImport("user32")] public static extern uint GetWindowThreadProcessId(IntPtr h,out uint pid);
 [DllImport("user32",CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h,StringBuilder text,int n);
 [DllImport("user32",CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h,StringBuilder text,int n);
 [DllImport("user32",CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h,uint msg,IntPtr w,string text);
 [DllImport("user32")] public static extern bool PostMessage(IntPtr h,uint msg,IntPtr w,IntPtr l);
 [DllImport("user32")] public static extern bool IsWindowVisible(IntPtr h);
 [DllImport("user32")] public static extern IntPtr GetDlgItem(IntPtr parent,int id);
 public static string seen="";
 static string Class(IntPtr h){var b=new StringBuilder(512);GetClassName(h,b,512);return b.ToString();}
 public static bool Fill(int app,string title,string file){
  bool ok=false;
  EnumWindows((h,d)=>{
    uint owner; GetWindowThreadProcessId(h,out owner);
    if(owner!=app||Class(h)!="#32770"||!IsWindowVisible(h))return true;
    var b=new StringBuilder(2048);GetWindowText(h,b,2048);seen=b.ToString();
    if(seen!=title)return true;
    var button=GetDlgItem(h,1);
    if(button==IntPtr.Zero)return true;
    EnumChildWindows(h,(child,o)=>{
     if(Class(child)!="Edit"||!IsWindowVisible(child))return true;
     if(SendMessage(child,12,IntPtr.Zero,file)==IntPtr.Zero)return true;
     ok=PostMessage(button,245,IntPtr.Zero,IntPtr.Zero);return false;
    },IntPtr.Zero);return !ok;
  },IntPtr.Zero);
  return ok;
 }
}
'@
for($i=0;$i -lt 75;$i++){
    if([InkFoldTestDialog]::Fill($AppId,$Title,$File)){return}
    Start-Sleep -Milliseconds 100
}
throw "Expected '$Title', observed '$([InkFoldTestDialog]::seen)'"
