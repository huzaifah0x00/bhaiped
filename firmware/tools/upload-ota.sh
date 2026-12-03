#!/usr/bin/env bash
set -euo pipefail

exec 9< "${BASH_SOURCE[0]}"
if ! flock -n 9; then
  echo 'A biped OTA upload is already running.' >&2
  exit 1
fi

cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.."

pio=pio
if ! command -v "$pio" >/dev/null; then
  pio="$HOME/.platformio/penv/bin/pio"
fi

if ! hotspot_uuid=$(nmcli -g connection.uuid connection show id biped-ota); then
  echo 'Save the biped-ota Wi-Fi network on this computer first.' >&2
  exit 1
fi

# Build while the current internet connection is still available.
"$pio" run -e esp32-ota

previous_uuid=
wifi_device=()
connections=$(nmcli -t -f TYPE,DEVICE,UUID connection show --active)
while IFS=: read -r type device uuid; do
  [[ $type == 802-11-wireless ]] || continue
  if [[ $uuid == "$hotspot_uuid" ]]; then
    "$pio" run -e esp32-ota -t upload
    exit
  fi
  if [[ -z $previous_uuid ]]; then
    previous_uuid=$uuid
    wifi_device=(ifname "$device")
  fi
done <<< "$connections"

restore_wifi() {
  local status=$?
  trap - EXIT
  trap '' HUP INT TERM

  if [[ -n $previous_uuid ]]; then
    if ! nmcli --wait 25 connection up uuid "$previous_uuid" "${wifi_device[@]}"; then
      echo 'Could not restore the previous Wi-Fi network.' >&2
      exit 1
    fi
  elif nmcli -g UUID connection show --active | grep -Fxq "$hotspot_uuid"; then
    nmcli --wait 10 connection down uuid "$hotspot_uuid" || exit 1
  fi
  exit "$status"
}

trap restore_wifi EXIT
trap 'exit 129' HUP
trap 'exit 130' INT
trap 'exit 143' TERM

nmcli --wait 18 connection up uuid "$hotspot_uuid" "${wifi_device[@]}"
"$pio" run -e esp32-ota -t upload
