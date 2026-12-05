$ErrorActionPreference = 'Stop'
try {
  Add-Type -AssemblyName System.Speech
  [Console]::InputEncoding = [Text.UTF8Encoding]::new($false)
  $text = [Console]::In.ReadToEnd()
  if ([string]::IsNullOrWhiteSpace($text) -or $text.Length -gt 2000) { exit 2 }
  $bytes = [byte[]]::new(2097152)
  $audio = [IO.MemoryStream]::new($bytes, 0, $bytes.Length, $true, $true)
  $audio.SetLength(0)
  $voice = [System.Speech.Synthesis.SpeechSynthesizer]::new()
  try {
    $voice.SelectVoice('Microsoft Zira Desktop')
    $voice.SetOutputToWaveStream($audio)
    $voice.Speak($text)
    $voice.SetOutputToNull()
    $audio.WriteTo([Console]::OpenStandardOutput())
  } finally { $voice.Dispose(); $audio.Dispose() }
} catch { exit 1 }
