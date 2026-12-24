param([Parameter(Mandatory)][string]$Path)
$ErrorActionPreference = 'Stop'
$flags = [Security.Cryptography.X509Certificates.X509KeyStorageFlags]::DefaultKeySet
$certificate = [Security.Cryptography.X509Certificates.X509Certificate2]::new(
    [Convert]::FromBase64String($env:WINDOWS_PFX), $env:WINDOWS_PASSWORD, $flags)
try {
    $result = Set-AuthenticodeSignature -FilePath $Path -Certificate $certificate -HashAlgorithm SHA256 -TimestampServer 'http://timestamp.digicert.com'
    if ($result.Status -ne 'Valid' -or !$result.TimeStamperCertificate) { throw "Windows signing failed for $Path" }
} finally {
    $certificate.Dispose()
}
