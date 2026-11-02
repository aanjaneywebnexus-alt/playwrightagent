$ErrorActionPreference = 'Stop'
if (-not (Get-Command node -ErrorAction SilentlyContinue)) { throw 'Please install Node.js LTS first.' }
npm install
if ($LASTEXITCODE -ne 0) { throw 'npm install failed' }
npx playwright install chromium
if ($LASTEXITCODE -ne 0) { throw 'Playwright Chromium install failed' }
if (-not (Test-Path '.env')) { Copy-Item '.env.example' '.env'; Write-Host 'Created .env. Add test-account credentials locally.' }
Write-Host 'Ready. Run npm run doctor, then npm run test:public.'
