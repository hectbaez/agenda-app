# Crea en Azure una base Azure SQL + un App Service (Linux, Node) y publica la agenda.
# Requisitos: Azure CLI (az) y haber iniciado sesión con `az login`.
# Uso:  .\scripts\desplegar-azure.ps1 -Nombre mi-agenda-eventos     (el nombre debe ser único en el mundo: será <nombre>.azurewebsites.net)
# Para actualizar el código después, ejecútalo con -SoloCodigo.
# ⚠️ Crea recursos que pueden generar costo (App Service B1 y, si se agota el nivel gratuito, Azure SQL). Revisa antes en el portal de Azure.
param(
  [Parameter(Mandatory)][string]$Nombre,
  [string[]]$Region = @('centralus', 'westus3', 'southcentralus', 'westus2', 'canadacentral', 'northcentralus', 'westeurope'),   # se usa la primera que acepte SQL
  [string]$AdminAgenda,        # contraseña inicial del usuario "admin" de la agenda (se pide cambiarla al entrar). Si se omite, se genera una aleatoria.
  [switch]$SoloCodigo
)
$ErrorActionPreference = 'Continue'   # az escribe avisos en stderr; los errores se detectan con el código de salida
$raiz = Split-Path $PSScriptRoot -Parent
$rg = "rg-$Nombre"; $srv = "sql-$Nombre"; $plan = "plan-$Nombre"; $bd = 'agenda'
$estado = Join-Path $raiz '.azure-estado.json'   # guarda datos de la base localmente (ignorado por git)

function Paso($m) { Write-Host "▶ $m" -ForegroundColor Cyan }
function AzOk { & az @args | Out-Null; if ($LASTEXITCODE -ne 0) { throw "Falló: az $($args[0..2] -join ' ')" } }
function Aleatoria($n) { -join (('abcdefghijkmnpqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'.ToCharArray()) | Get-Random -Count $n) }

if (-not $SoloCodigo) {
  if (-not $AdminAgenda) { $AdminAgenda = Aleatoria 16 }
  $sqlClave = (Aleatoria 24) + 'aA1'

  Paso 'Registrando servicios de Azure (Web y SQL)'
  AzOk provider register -n Microsoft.Web --wait
  AzOk provider register -n Microsoft.Sql --wait
  # Algunas regiones no aceptan servidores SQL nuevos en suscripciones recientes: se prueba una por una
  $creado = $false
  foreach ($r in $Region) {
    Paso "Grupo de recursos $rg y servidor SQL $srv en $r"
    AzOk group create -n $rg -l $r
    & az sql server create -g $rg -n $srv -l $r -u agendaadmin -p $sqlClave | Out-Null
    if ($LASTEXITCODE -eq 0) { $Region = $r; $creado = $true; break }
    Write-Host "  $r no acepta SQL; probando otra región" -ForegroundColor Yellow
    if (-not (& az resource list -g $rg --query '[].name' -o tsv)) { & az group delete -n $rg --yes | Out-Null }   # solo se borra si está vacío
  }
  if (-not $creado) { throw 'Ninguna región de la lista aceptó crear el servidor SQL.' }
  Paso 'Permitir el acceso desde servicios de Azure';  AzOk sql server firewall-rule create -g $rg -s $srv -n AzureServices --start-ip-address 0.0.0.0 --end-ip-address 0.0.0.0
  Paso "Base de datos $bd (nivel gratuito si está disponible)"
  & az sql db create -g $rg -s $srv -n $bd --use-free-limit --free-limit-exhaustion-behavior AutoPause | Out-Null
  if ($LASTEXITCODE -ne 0) { Write-Host '  (sin nivel gratuito: se usa Basic, ~5 USD/mes)' -ForegroundColor Yellow; AzOk sql db create -g $rg -s $srv -n $bd --edition Basic }
  Paso "App Service $Nombre (Linux, Node 22, plan B1)"
  AzOk appservice plan create -g $rg -n $plan --is-linux --sku B1
  AzOk webapp create -g $rg -p $plan -n $Nombre --runtime 'NODE:22-lts'

  $conexion = "Server=tcp:$srv.database.windows.net,1433;Database=$bd;User ID=agendaadmin;Password=$sqlClave;Encrypt=true;TrustServerCertificate=false;Connection Timeout=60;"
  Paso 'Configuración de la app'
  AzOk webapp config appsettings set -g $rg -n $Nombre --settings "AGENDA_SQL=$conexion" 'AGENDA_PROXY=1' "AGENDA_ADMIN_CLAVE=$AdminAgenda" 'SCM_DO_BUILD_DURING_DEPLOYMENT=true'
  AzOk webapp update -g $rg -n $Nombre --https-only true
  AzOk webapp config set -g $rg -n $Nombre --always-on true --min-tls-version 1.2 --ftps-state Disabled
  @{ nombre = $Nombre; rg = $rg; sql = "$srv.database.windows.net"; usuarioSql = 'agendaadmin'; claveSql = $sqlClave; claveInicialAdmin = $AdminAgenda } | ConvertTo-Json | Set-Content $estado -Encoding utf8
  Write-Host "Datos guardados en $estado (no lo subas a git)." -ForegroundColor Yellow
  Write-Host "Usuario inicial: admin   Contraseña temporal: $AdminAgenda   (la app pide cambiarla al entrar)" -ForegroundColor Green
}

Paso 'Empaquetando el código'
$zip = Join-Path $env:TEMP "agenda-$Nombre.zip"
if (Test-Path $zip) { Remove-Item $zip }
# Se arma con "/" en las rutas: Compress-Archive de PowerShell 5.1 usa "\" y Azure (Linux) crearía archivos llamados "core\store.js"
Add-Type -AssemblyName System.IO.Compression.FileSystem
$z = [IO.Compression.ZipFile]::Open($zip, 'Create')
foreach ($it in 'app.js', 'server.js', 'package.json', 'package-lock.json', 'config.json', 'datos-prueba.json', 'core', 'modules', 'public') {
  $p = Join-Path $raiz $it
  $archivos = if (Test-Path $p -PathType Container) { Get-ChildItem $p -Recurse -File } else { Get-Item $p }
  foreach ($f in $archivos) { [IO.Compression.ZipFileExtensions]::CreateEntryFromFile($z, $f.FullName, $f.FullName.Substring($raiz.Length + 1).Replace('\', '/')) | Out-Null }
}
$z.Dispose()
Paso 'Publicando (instala dependencias en Azure; tarda un par de minutos)'
AzOk webapp deploy -g $rg -n $Nombre --src-path $zip --type zip
Write-Host "`nListo: https://$Nombre.azurewebsites.net" -ForegroundColor Green
