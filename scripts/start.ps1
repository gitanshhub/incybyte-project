$ErrorActionPreference = 'Stop'
Set-Location (Join-Path $PSScriptRoot '..')
if (!(Test-Path .env)) {
    $password = [Guid]::NewGuid().ToString('N') + [Guid]::NewGuid().ToString('N')
    $config = (Get-Content -Raw .env.example).Replace('POSTGRES_PASSWORD=', "POSTGRES_PASSWORD=$password")
    [IO.File]::WriteAllText((Join-Path $PWD '.env'), $config)
}
if (Select-String -Quiet -Path .env -Pattern '^OLLAMA_URL=http://ollama:11434') {
    docker compose --profile ollama up -d --build
    if ($LASTEXITCODE -ne 0) { exit $LASTEXITCODE }
    $model = if ($env:FINLENS_PULL_MODEL) { $env:FINLENS_PULL_MODEL } else { 'qwen3:4b' }
    docker compose exec -T ollama ollama pull $model
} else {
    docker compose up -d --build
}
exit $LASTEXITCODE
