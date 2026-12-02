$ErrorActionPreference = 'Stop'
try {
    Add-Type -AssemblyName System.Security
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    $entropy = [Text.Encoding]::UTF8.GetBytes('Jarvis-Atlas-OAuth-v1')
    if ($request.operation -eq 'protect') {
        $bytes = [Text.Encoding]::UTF8.GetBytes([string]$request.value)
        $protected = [Security.Cryptography.ProtectedData]::Protect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Console]::Out.Write([Convert]::ToBase64String($protected))
    } elseif ($request.operation -eq 'unprotect') {
        $bytes = [Convert]::FromBase64String([string]$request.value)
        $plain = [Security.Cryptography.ProtectedData]::Unprotect($bytes, $entropy, [Security.Cryptography.DataProtectionScope]::CurrentUser)
        [Console]::Out.Write([Text.Encoding]::UTF8.GetString($plain))
    } else { throw 'Unknown credential operation' }
} catch {
    [Console]::Error.Write('Windows could not access these Atlas credentials for the signed-in user.')
    exit 1
}
