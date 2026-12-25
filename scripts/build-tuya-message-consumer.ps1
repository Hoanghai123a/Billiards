$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$root = (Resolve-Path (Join-Path $PSScriptRoot '..')).Path
$sdk = Join-Path $root '.build\tuya-pulsar-sdk-java'
$maven = 'C:\Program Files\Apache\apache-maven-3.9.16\bin\mvn.cmd'
$javaHome = 'C:\Program Files\Eclipse Adoptium\jdk-17.0.21.10002-hotspot'
if (-not (Test-Path $maven)) { throw "Không tìm thấy Maven: $maven" }
if (-not (Test-Path $javaHome)) { throw "Không tìm thấy JDK: $javaHome" }
$env:JAVA_HOME = $javaHome
if (Test-Path $sdk) { Remove-Item $sdk -Recurse -Force }
New-Item -ItemType Directory (Join-Path $root '.build') -Force | Out-Null
git clone --depth 1 https://github.com/tuya/tuya-pulsar-sdk-java.git $sdk
$source = Join-Path $root 'tuya-message-consumer\src\main\java\com\h2billiards\TuyaMessageConsumer.java'
$targetDir = Join-Path $sdk 'open-mq-sdk\src\main\java\com\h2billiards'
New-Item -ItemType Directory $targetDir -Force | Out-Null
Copy-Item $source $targetDir
$mqConsumer = Join-Path $sdk 'open-mq-sdk\src\main\java\com\tuya\open\sdk\mq\MqConsumer.java'
$mqSource = (Get-Content $mqConsumer -Raw).Replace('.subscriptionName(String.format("%s-sub", accessId))', '.subscriptionName(System.getenv().getOrDefault("TUYA_MQ_SUBSCRIPTION", String.format("%s-sub", accessId)))')
[IO.File]::WriteAllText($mqConsumer, $mqSource, [Text.UTF8Encoding]::new($false))
Push-Location (Join-Path $sdk 'open-mq-sdk')
try { & $maven -q package dependency:build-classpath '-Dmdep.outputFile=target/classpath.txt' }
finally { Pop-Location }
$out = Join-Path $root 'tuya-message-consumer\target'
New-Item -ItemType Directory $out -Force | Out-Null
Copy-Item (Join-Path $sdk 'open-mq-sdk\target\open-mq-sdk-1.0-SNAPSHOT.jar') $out
Copy-Item (Join-Path $sdk 'open-mq-sdk\target\classpath.txt') $out
Write-Host "Consumer đã build: $out"
