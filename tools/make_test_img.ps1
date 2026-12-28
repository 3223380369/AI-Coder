param($dst)
Add-Type -AssemblyName System.Drawing
$w = 720; $h = 540
$bmp = New-Object System.Drawing.Bitmap($w, $h)
$g = [System.Drawing.Graphics]::FromImage($bmp)
$g.SmoothingMode = 'AntiAlias'
$g.Clear([System.Drawing.Color]::FromArgb(14, 18, 28))
$blue = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(79,124,255))
$green = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::FromArgb(64,200,120))
$txt = New-Object System.Drawing.SolidBrush ([System.Drawing.Color]::White)
$big = New-Object System.Drawing.Font('Microsoft YaHei', 54, [System.Drawing.FontStyle]::Bold)
$mid = New-Object System.Drawing.Font('Microsoft YaHei', 34)
$g.DrawString('AI 码匠', $big, $txt, 40, 40)
$g.DrawString('视觉链路测试图', $mid, $green, 42, 150)
$g.FillEllipse($blue, 470, 300, 180, 180)
$g.FillRectangle($green, 60, 380, 300, 90)
$g.DrawString('42', $big, $txt, 120, 385)
$bmp.Save($dst, [System.Drawing.Imaging.ImageFormat]::Png)
$g.Dispose(); $bmp.Dispose()
Write-Output "$dst"
