$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
Add-Type -AssemblyName WindowsBase

$root = [System.Windows.Automation.AutomationElement]::RootElement
$all = $root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
$win = $null
foreach ($w in $all) {
  if ($w.Current.Name -like '*AI*') { $win = $w; break }
}
if (-not $win) {
  Write-Output 'NOT_FOUND'
  foreach ($w in $all) { if ($w.Current.Name) { Write-Output ('TOP: ' + $w.Current.Name) } }
  exit
}
Write-Output ('MAIN: ' + $win.Current.Name + ' | class=' + $win.Current.ClassName)

function Dump-Tree($el, $depth, $maxDepth) {
  if ($depth -gt $maxDepth) { return }
  $walker = [System.Windows.Automation.TreeWalker]::ControlViewWalker
  $child = $walker.GetFirstChild($el)
  while ($child) {
    $c = $child.Current
    $indent = '  ' * $depth
    $name = $c.Name
    if ($name.Length -gt 55) { $name = $name.Substring(0, 55) }
    $t = $c.ControlType.ProgrammaticName.Replace('ControlType.', '')
    Write-Output ($indent + '[' + $t + '] ' + $name + ' #' + $c.AutomationId)
    Dump-Tree $child ($depth + 1) $maxDepth
    $child = $walker.GetNextSibling($child)
  }
}

Dump-Tree $win 1 7
