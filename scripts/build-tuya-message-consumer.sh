#!/usr/bin/env bash
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SDK="$ROOT/.build/tuya-pulsar-sdk-java"
rm -rf "$ROOT/.build"
mkdir -p "$ROOT/.build"
git clone --depth 1 https://github.com/tuya/tuya-pulsar-sdk-java.git "$SDK"
mkdir -p "$SDK/open-mq-sdk/src/main/java/com/h2billiards"
cp "$ROOT/tuya-message-consumer/src/main/java/com/h2billiards/TuyaMessageConsumer.java" "$SDK/open-mq-sdk/src/main/java/com/h2billiards/"
sed -i 's/\.subscriptionName(String.format("%s-sub", accessId))/\.subscriptionName(System.getenv().getOrDefault("TUYA_MQ_SUBSCRIPTION", String.format("%s-sub", accessId)))/' "$SDK/open-mq-sdk/src/main/java/com/tuya/open/sdk/mq/MqConsumer.java"
cd "$SDK/open-mq-sdk"
mvn -q package dependency:build-classpath -Dmdep.outputFile=target/classpath.txt
mkdir -p "$ROOT/tuya-message-consumer/target"
cp target/open-mq-sdk-1.0-SNAPSHOT.jar "$ROOT/tuya-message-consumer/target/"
cp target/classpath.txt "$ROOT/tuya-message-consumer/target/"
echo "Built target/open-mq-sdk-1.0-SNAPSHOT.jar"
