#!/usr/bin/env bash
# Запускає емулятор Android, проганяє тести на справжньому WebView і відкриває підписаний застосунок.
set -euo pipefail
trap 'code=$?; [ $code = 0 ] || { echo "— Журнал емулятора"; tail -40 /tmp/emulator.log; free -m; "$adb" devices; }' EXIT

echo 'KERNEL=="kvm", GROUP="kvm", MODE="0666", OPTIONS+="static_node=kvm"' | sudo tee /etc/udev/rules.d/99-kvm.rules >/dev/null
sudo udevadm control --reload-rules
sudo udevadm trigger --name-match=kvm
sudo chmod 666 /dev/kvm

image='system-images;android-34;default;x86_64'
tools=$ANDROID_HOME/cmdline-tools/latest/bin
adb=$ANDROID_HOME/platform-tools/adb
export ANDROID_AVD_HOME=$HOME/avd
mkdir -p "$ANDROID_AVD_HOME" screens
(yes || true) | "$tools/sdkmanager" --licenses >/dev/null || true
"$tools/sdkmanager" --install emulator platform-tools "$image" | tail -1
echo no | "$tools/avdmanager" create avd -n check -k "$image" -d pixel_5
"$ANDROID_HOME/emulator/emulator" -avd check -no-window -no-audio -no-boot-anim -gpu swiftshader \
  -feature -Vulkan,-GLDirectMem -memory 4096 -cores 2 -no-snapshot -no-metrics </dev/null >/tmp/emulator.log 2>&1 &

timeout 420 "$adb" wait-for-device shell 'while [ "$(getprop sys.boot_completed)" != 1 ]; do sleep 2; done'
sleep 10

echo '— Тести на пристрої'
"$adb" install -g "$(find in -name app-debug.apk)"
"$adb" install -g "$(find in -name app-debug-androidTest.apk)"
"$adb" shell am instrument -w -r pl.laz94.astra.debug.test/androidx.test.runner.AndroidJUnitRunner | tee /tmp/tests.txt
grep -q '^OK (' /tmp/tests.txt || { "$adb" logcat -d | grep -E 'Astra|chromium|AndroidRuntime' | tail -60; exit 1; }
"$adb" uninstall pl.laz94.astra.debug >/dev/null

app=pl.laz94.astra
"$adb" root >/dev/null
sleep 3
"$adb" wait-for-device
# Ключ обміну сторінка створює один раз і тримає у своєму сховищі. Якщо після оновлення
# він той самий, то й решта даних людини на місці.
sync_key() { "$adb" shell cat /data/data/$app/shared_prefs/astra.xml 2>/dev/null | grep -oE 'name="key">[0-9a-f]{32}' || true; }

echo '— Оновлення з попередньої версії'
curl -sfL -o previous.apk "https://github.com/$GITHUB_REPOSITORY/raw/apk/astra-monitor.apk"
"$adb" install -g previous.apk
"$adb" shell am start -W -n $app/.Main
before=''
for _ in $(seq 1 30); do before=$(sync_key); [ -n "$before" ] && break; sleep 2; done
[ -n "$before" ] || { echo 'Попередня версія не створила даних'; exit 1; }
"$adb" shell input keyevent HOME
sleep 3

echo '— Підписаний застосунок'
"$adb" install -r -g "$(find in -name astra-monitor.apk)"
"$adb" logcat -c
"$adb" shell am start -W -n $app/.Main
sleep 12
"$adb" exec-out screencap -p >screens/android.png
[ "$(sync_key)" = "$before" ] || { echo 'Після оновлення дані зникли'; exit 1; }
echo '✓ Дані пережили оновлення'
"$adb" shell dumpsys activity services $app | grep -q 'isForeground=true' || { echo 'Фонова служба не працює'; exit 1; }
"$adb" shell input keyevent HOME
sleep 3
"$adb" shell pidof $app >/dev/null || { echo 'Застосунок закрився у фоні'; exit 1; }
if "$adb" logcat -d -s AndroidRuntime:E | grep -q "Process: $app"; then
  "$adb" logcat -d -s AndroidRuntime:E
  exit 1
fi
echo '✓ Працює'
