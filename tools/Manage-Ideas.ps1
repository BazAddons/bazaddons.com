param([switch]$LocalTest)
$ErrorActionPreference = 'Stop'
$origin = if ($LocalTest) { 'http://127.0.0.1:8796' } else { 'https://bazaddons.com' }
$key = [Security.Cryptography.CngKey]::Open('BazAddons.Ideas.Owner.3072')
$rsa = [Security.Cryptography.RSACng]::new($key)
try {
    $time = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds()
    $nonce = [Guid]::NewGuid().ToString('N')
    $payload = "ideas-owner|$origin|$time|$nonce"
    $signature = $rsa.SignData([Text.Encoding]::UTF8.GetBytes($payload),
        [Security.Cryptography.HashAlgorithmName]::SHA256, [Security.Cryptography.RSASignaturePadding]::Pss)
    $ticket = "$time.$nonce." + [Convert]::ToBase64String($signature)
    if ($LocalTest) {
        $env:LOCAL_BOARD_TICKET = $ticket
        try { node "$PSScriptRoot/../tests/ideas.mjs" } finally { Remove-Item Env:LOCAL_BOARD_TICKET }
        exit $LASTEXITCODE
    }
    Start-Process "$origin/addons/bazfish/ideas/#owner=$ticket"
} finally {
    $rsa.Dispose()
    $key.Dispose()
}
