# Builds assets/app.ico, assets/taskmanager.ico and src/renderer/src/assets/app-icon.png from the PNGs in assets/ (no extra dependencies).
# Run from apps/desktop:  powershell -File scripts/make-icons.ps1
Add-Type -AssemblyName System.Drawing
$root = Split-Path -Parent $PSScriptRoot
$sizes = 16, 24, 32, 48, 64, 128, 256

function New-SquareFromTile([string]$path) {
  # The app icon is a rounded tile in the middle of a wide transparent picture: crop to the tile.
  $src = [System.Drawing.Bitmap]::FromFile($path)
  $cx = [int]($src.Width / 2); $cy = [int]($src.Height / 2)
  $left = $cx; while ($left -gt 0 -and $src.GetPixel($left - 1, $cy).A -gt 128) { $left-- }
  $right = $cx; while ($right -lt $src.Width - 1 -and $src.GetPixel($right + 1, $cy).A -gt 128) { $right++ }
  $top = $cy; while ($top -gt 0 -and $src.GetPixel($cx, $top - 1).A -gt 128) { $top-- }
  $bottom = $cy; while ($bottom -lt $src.Height - 1 -and $src.GetPixel($cx, $bottom + 1).A -gt 128) { $bottom++ }
  $side = [Math]::Max($right - $left, $bottom - $top) + 1
  $mx = [int](($left + $right) / 2); $my = [int](($top + $bottom) / 2)
  $x = [Math]::Max(0, $mx - [int]($side / 2)); $y = [Math]::Max(0, $my - [int]($side / 2))
  $sq = New-Object System.Drawing.Bitmap $side, $side, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($sq)
  $g.CompositingMode = 'SourceCopy'
  $g.DrawImage($src, (New-Object System.Drawing.Rectangle 0, 0, $side, $side), (New-Object System.Drawing.Rectangle $x, $y, $side, $side), 'Pixel')
  $g.Dispose(); $src.Dispose()
  return $sq
}

function New-PaddedSquare([string]$path) {
  # The Task Manager picture is not square: center it on a transparent square.
  $src = [System.Drawing.Bitmap]::FromFile($path)
  $side = [Math]::Max($src.Width, $src.Height)
  $sq = New-Object System.Drawing.Bitmap $side, $side, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
  $g = [System.Drawing.Graphics]::FromImage($sq)
  $g.CompositingMode = 'SourceCopy'
  $g.DrawImage($src, [int](($side - $src.Width) / 2), [int](($side - $src.Height) / 2), $src.Width, $src.Height)
  $g.Dispose(); $src.Dispose()
  return $sq
}

function Save-Ico([System.Drawing.Bitmap]$square, [string]$out) {
  $images = @()
  foreach ($s in $sizes) {
    $bmp = New-Object System.Drawing.Bitmap $s, $s, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.InterpolationMode = 'HighQualityBicubic'; $g.SmoothingMode = 'HighQuality'
    $g.PixelOffsetMode = 'HighQuality'; $g.CompositingMode = 'SourceCopy'
    $g.DrawImage($square, 0, 0, $s, $s); $g.Dispose()
    $ms = New-Object System.IO.MemoryStream
    $bmp.Save($ms, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
    $images += , @{ Size = $s; Bytes = $ms.ToArray() }
  }
  $fs = [System.IO.File]::Create($out); $w = New-Object System.IO.BinaryWriter $fs
  $w.Write([uint16]0); $w.Write([uint16]1); $w.Write([uint16]$images.Count)
  $offset = 6 + 16 * $images.Count
  foreach ($i in $images) {
    $dim = if ($i.Size -ge 256) { 0 } else { $i.Size }
    $w.Write([byte]$dim); $w.Write([byte]$dim); $w.Write([byte]0); $w.Write([byte]0)
    $w.Write([uint16]1); $w.Write([uint16]32)
    $w.Write([uint32]$i.Bytes.Length); $w.Write([uint32]$offset)
    $offset += $i.Bytes.Length
  }
  foreach ($i in $images) { $w.Write($i.Bytes) }
  $w.Close(); $fs.Close()
}

New-Item -ItemType Directory -Force (Join-Path $root 'assets') | Out-Null
$app = New-SquareFromTile (Join-Path $root 'assets\hostbridge_app_icon.png')
Save-Ico $app (Join-Path $root 'assets\app.ico')
# A small copy of the app picture for the in-app title bar (bundled by the renderer build).
$small = New-Object System.Drawing.Bitmap 64, 64, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
$sg = [System.Drawing.Graphics]::FromImage($small)
$sg.InterpolationMode = 'HighQualityBicubic'; $sg.SmoothingMode = 'HighQuality'; $sg.PixelOffsetMode = 'HighQuality'
$sg.CompositingMode = 'SourceCopy'; $sg.DrawImage($app, 0, 0, 64, 64); $sg.Dispose()
$smallDir = Join-Path $root 'src\renderer\src\assets'
New-Item -ItemType Directory -Force $smallDir | Out-Null
$small.Save((Join-Path $smallDir 'app-icon.png'), [System.Drawing.Imaging.ImageFormat]::Png); $small.Dispose()
$app.Dispose()
$tm = New-PaddedSquare (Join-Path $root 'assets\hostbridge_taskmanager_icon.png')
Save-Ico $tm (Join-Path $root 'assets\taskmanager.ico')
$tm.Dispose()
Write-Output 'Wrote assets\app.ico and assets\taskmanager.ico'
