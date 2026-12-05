$ErrorActionPreference = 'Stop'

$scriptDirectory = Split-Path -Parent $MyInvocation.MyCommand.Path
$windowsDirectory = Split-Path -Parent $scriptDirectory
$projectDirectory = Split-Path -Parent $windowsDirectory
$sourcePath = Join-Path $projectDirectory 'public\app-icon.png'
$outputPath = Join-Path $windowsDirectory 'app-icon.ico'

Add-Type -AssemblyName System.Drawing

# Every size Explorer, the taskbar and title bar ask for, so Windows never
# has to shrink one large picture into a blurry small one.
$sizes = @(16, 20, 24, 32, 40, 48, 64, 128, 256)

function Get-PngBytes([System.Drawing.Image]$image, [int]$size) {
    $bitmap = New-Object System.Drawing.Bitmap $size, $size, ([System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
    try {
        $graphics = [System.Drawing.Graphics]::FromImage($bitmap)
        try {
            $graphics.Clear([System.Drawing.Color]::Transparent)
            $graphics.CompositingQuality = [System.Drawing.Drawing2D.CompositingQuality]::HighQuality
            $graphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
            $graphics.PixelOffsetMode = [System.Drawing.Drawing2D.PixelOffsetMode]::HighQuality
            $attributes = New-Object System.Drawing.Imaging.ImageAttributes
            $attributes.SetWrapMode([System.Drawing.Drawing2D.WrapMode]::TileFlipXY)
            $graphics.DrawImage($image, (New-Object System.Drawing.Rectangle 0, 0, $size, $size),
                0, 0, $image.Width, $image.Height, [System.Drawing.GraphicsUnit]::Pixel, $attributes)
        }
        finally {
            $graphics.Dispose()
        }
        $memory = New-Object System.IO.MemoryStream
        try {
            if ($size -ge 256) {
                # The large size is stored as PNG, as Windows expects.
                $bitmap.Save($memory, [System.Drawing.Imaging.ImageFormat]::Png)
                return , $memory.ToArray()
            }
            # Smaller sizes are classic 32-bit bitmaps that every reader understands.
            $rect = New-Object System.Drawing.Rectangle 0, 0, $size, $size
            $locked = $bitmap.LockBits($rect, [System.Drawing.Imaging.ImageLockMode]::ReadOnly,
                [System.Drawing.Imaging.PixelFormat]::Format32bppArgb)
            try {
                $stride = $locked.Stride
                $pixels = New-Object byte[] ($stride * $size)
                [System.Runtime.InteropServices.Marshal]::Copy($locked.Scan0, $pixels, 0, $pixels.Length)
            }
            finally {
                $bitmap.UnlockBits($locked)
            }
            $maskRow = [int]([math]::Ceiling($size / 32.0) * 4)
            $writer = New-Object System.IO.BinaryWriter $memory
            $writer.Write([UInt32]40)
            $writer.Write([Int32]$size)
            $writer.Write([Int32]($size * 2))
            $writer.Write([UInt16]1)
            $writer.Write([UInt16]32)
            $writer.Write([UInt32]0)
            $writer.Write([UInt32]($size * $size * 4 + $maskRow * $size))
            $writer.Write([Int32]0)
            $writer.Write([Int32]0)
            $writer.Write([UInt32]0)
            $writer.Write([UInt32]0)
            for ($row = $size - 1; $row -ge 0; $row--) {
                $writer.Write($pixels, $row * $stride, $size * 4)
            }
            $writer.Write((New-Object byte[] ($maskRow * $size)))
            $writer.Flush()
            return , $memory.ToArray()
        }
        finally {
            $memory.Dispose()
        }
    }
    finally {
        $bitmap.Dispose()
    }
}

$source = [System.Drawing.Image]::FromFile($sourcePath)
try {
    $images = foreach ($size in $sizes) { , (Get-PngBytes $source $size) }
}
finally {
    $source.Dispose()
}

# ICO container with PNG-compressed entries (supported since Windows Vista).
$stream = [System.IO.File]::Create($outputPath)
$writer = New-Object System.IO.BinaryWriter $stream
try {
    $writer.Write([UInt16]0)
    $writer.Write([UInt16]1)
    $writer.Write([UInt16]$sizes.Count)
    $offset = 6 + 16 * $sizes.Count
    for ($index = 0; $index -lt $sizes.Count; $index++) {
        $size = $sizes[$index]
        $data = $images[$index]
        $writer.Write([byte]($size % 256))
        $writer.Write([byte]($size % 256))
        $writer.Write([byte]0)
        $writer.Write([byte]0)
        $writer.Write([UInt16]1)
        $writer.Write([UInt16]32)
        $writer.Write([UInt32]$data.Length)
        $writer.Write([UInt32]$offset)
        $offset += $data.Length
    }
    foreach ($data in $images) { $writer.Write($data) }
}
finally {
    $writer.Dispose()
    $stream.Dispose()
}

Write-Output "Windows icon created: $outputPath"
