#!/usr/bin/env -S uv run --script
# /// script
# dependencies = ["dbus-fast"]
# ///
"""Re-pair this Bhai-ped with Linux BlueZ and check the Pose Studio state read."""

import argparse
import asyncio
import fcntl
import math
import sys

from dbus_fast import BusType, DBusError, Message, MessageType, Variant
from dbus_fast.aio import MessageBus
from dbus_fast.service import ServiceInterface, method

ADDRESS = "EC:C9:FF:FF:02:AA"
PIN = 638204
STATE_UUID = "4f994a02-0900-4e16-91e2-1dd106e5f87d"
ADAPTER = "org.bluez.Adapter1"
DEVICE = "org.bluez.Device1"
CHARACTERISTIC = "org.bluez.GattCharacteristic1"


class PairingAgent(ServiceInterface):
    """Only answer PIN requests for this robot on our own pairing session."""

    def __init__(self, device):
        super().__init__("org.bluez.Agent1")
        self.device = device

    @method()
    def RequestPasskey(self, device: "o") -> "u":
        if device != self.device:
            raise DBusError("org.bluez.Error.Rejected", "Unexpected device")
        return PIN

    @method()
    def Cancel(self):
        pass

    @method()
    def Release(self):
        pass


async def call(bus, path, interface, member, signature="", *args):
    msg = Message(destination="org.bluez", path=path, interface=interface,
                  member=member, signature=signature, body=list(args))
    try:
        reply = await asyncio.wait_for(bus.call(msg), 45)
    except TimeoutError:
        raise RuntimeError(f"{member} timed out") from None
    if reply.message_type == MessageType.ERROR:
        raise RuntimeError(f"{member} failed ({reply.error_name}) {' '.join(map(str, reply.body))}")
    return reply.body[0] if reply.body else None


async def objects(bus):
    return await call(bus, "/", "org.freedesktop.DBus.ObjectManager", "GetManagedObjects")


async def reset(bus, adapter, device, known):
    # Register before removing the old bond. BlueZ releases the agent on bus disconnect.
    bus.export("/bhaiped", PairingAgent(device))
    await call(bus, "/org/bluez", "org.bluez.AgentManager1", "RegisterAgent",
               "os", "/bhaiped", "KeyboardOnly")
    if known:
        print("Removing the saved Bhai-ped pairing and service cache…")
        await call(bus, adapter, ADAPTER, "RemoveDevice", "o", device)

    print(f"Scanning for Bhai-ped ({ADDRESS})…")
    await call(bus, adapter, ADAPTER, "SetDiscoveryFilter", "a{sv}",
               {"Transport": Variant("s", "le")})
    await call(bus, adapter, ADAPTER, "StartDiscovery")
    try:
        for _ in range(60):
            if DEVICE in (await objects(bus)).get(device, {}):
                break
            await asyncio.sleep(0.5)
        else:
            raise RuntimeError("Bhai-ped was not found within 30 seconds")
        print("Pairing with the firmware PIN…")
        await call(bus, device, DEVICE, "Pair")
    finally:
        await call(bus, adapter, ADAPTER, "StopDiscovery")

    if not (await objects(bus))[device][DEVICE]["Connected"].value:
        await call(bus, device, DEVICE, "Connect")


async def verify(bus, device):
    print("Checking the authenticated robot state…")
    for _ in range(30):
        tree = await objects(bus)
        props = tree.get(device, {}).get(DEVICE, {})
        if all(key in props and props[key].value for key in
               ("Connected", "Paired", "Bonded", "ServicesResolved")):
            break
        await asyncio.sleep(0.5)
    else:
        raise RuntimeError("Bhai-ped is not connected, bonded and ready")

    # Handles change between firmware versions. Only read the state UUID.
    for path, interfaces in tree.items():
        if not path.startswith(device + "/") or CHARACTERISTIC not in interfaces:
            continue
        if interfaces[CHARACTERISTIC]["UUID"].value == STATE_UUID:
            data = await call(bus, path, CHARACTERISTIC, "ReadValue", "a{sv}", {})
            break
    else:
        raise RuntimeError("Bhai-ped state characteristic missing")

    state = bytes(data).decode("ascii")
    fields = [part.split(",") for part in state[2:].split(";")]
    if (not state.startswith("T ") or len(fields) != 3
            or any(len(row) != 16 for row in fields)
            or not all(math.isfinite(float(v)) for row in fields for v in row)):
        raise RuntimeError("Unexpected Bhai-ped state format")
    print("Bhai-ped is paired and connected. Pose Studio state read succeeded.")


async def main(check):
    bus = await MessageBus(bus_type=BusType.SYSTEM).connect()
    try:
        tree = await objects(bus)
        adapter = next((path for path, obj in tree.items()
                        if ADAPTER in obj and obj[ADAPTER]["Powered"].value), None)
        if not adapter:
            raise RuntimeError("Turn on Bluetooth on the laptop first")
        device = adapter + "/dev_" + ADDRESS.replace(":", "_")
        if not check:
            await reset(bus, adapter, device, device in tree)
        await verify(bus, device)
    finally:
        bus.disconnect()


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--check", action="store_true", help="only verify the existing connection")
    args = parser.parse_args()
    with open(__file__) as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            sys.exit("A Bhai-ped Bluetooth check or reset is already running.")
        try:
            asyncio.run(main(args.check))
        except KeyboardInterrupt:
            sys.exit("Cancelled.")
        except (RuntimeError, DBusError, OSError, ValueError, KeyError) as error:
            sys.exit(f"Bluetooth check failed ({error}). Check robot power, close other connections and retry.")
