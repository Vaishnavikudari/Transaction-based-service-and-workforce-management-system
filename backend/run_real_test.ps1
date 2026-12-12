# Isolated Local PostgreSQL Test Runner (Phase 1 E2)
# Service & Workforce Management System
# Vaishnavi — E2 Database & Transaction Management
#
# Safe interactive runner: prompts for PostgreSQL 18 password securely without
# echo or disk exposure if not already supplied via .env.test or environment.

param(
    [string]$User = "postgres"
)

$ErrorActionPreference = "Stop"

Write-Host "===============================================================" -ForegroundColor Cyan
Write-Host "E2 SAFE LOCAL POSTGRESQL TEST RUNNER (ISOLATED 127.0.0.1:5432)" -ForegroundColor Cyan
Write-Host "===============================================================" -ForegroundColor Cyan

$envTestPath = Join-Path $PSScriptRoot ".env.test"

if (-not $env:TEST_DB_PASSWORD) {
    if (Test-Path $envTestPath) {
        Write-Host "Found backend/.env.test. Using configured credentials." -ForegroundColor Green
    } else {
        Write-Host "Interactive secure prompt (input is masked and never logged):" -ForegroundColor Yellow
        $promptMsg = "Enter password for local PostgreSQL user '$User':"
        $secPass = Read-Host -Prompt $promptMsg -AsSecureString
        $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($secPass)
        $env:TEST_DB_PASSWORD = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

$env:TEST_DB_USER = $User

Set-Location $PSScriptRoot
npx tsx src/test_real_integration_e2.ts
