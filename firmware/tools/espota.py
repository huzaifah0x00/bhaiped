"""Upload an image using the ArduinoOTA protocol supported by the biped."""

import argparse
import hashlib
import logging
import select
import socket
from pathlib import Path
from time import monotonic


TRANSFER_TIMEOUT = 10
RESULT_TIMEOUT = 15


def invite(udp, port, image, args):
    digest = hashlib.md5(image).hexdigest()
    command = 100 if args.spiffs else 0
    invitation = f"{command} {port} {len(image)} {digest}\n".encode()
    logging.info("Inviting %s to receive %d bytes", args.ip, len(image))
    for _ in range(3):
        udp.send(invitation)
        try:
            reply = udp.recv(256)
            break
        except TimeoutError:
            continue
    else:
        raise RuntimeError("The ESP32 did not answer the OTA invitation.")

    if reply.startswith(b"AUTH "):
        nonce = reply[5:].strip()
        if not args.auth:
            raise RuntimeError("The ESP32 requires an OTA password.")
        nonce_input = f"{args.file}{len(image)}{digest}{args.ip}".encode()
        client_nonce = hashlib.md5(nonce_input).hexdigest().encode()
        password_hash = hashlib.md5(args.auth.encode()).hexdigest().encode()
        response = hashlib.md5(b":".join((password_hash, nonce, client_nonce))).hexdigest().encode()
        udp.send(b"200 " + client_nonce + b" " + response + b"\n")
        try:
            reply = udp.recv(256)
        except TimeoutError:
            raise RuntimeError("The ESP32 did not answer the OTA authentication request.") from None

    if reply != b"OK":
        raise RuntimeError(f"The ESP32 rejected the OTA invitation: {reply.decode(errors='replace')}")


def send_image(connection, image, progress):
    # ArduinoOTA writes unframed decimal byte counts before its final OK or error line.
    # Drain them while sending and keep the final reply across TCP reads.
    connection.setblocking(False)
    image = memoryview(image)
    sent = 0
    next_report = 25
    result = b""
    deadline = monotonic() + TRANSFER_TIMEOUT
    while True:
        sending = sent < len(image)
        remaining = deadline - monotonic()
        if remaining <= 0:
            if sending:
                raise RuntimeError(f"OTA transfer stalled after sending {sent} of {len(image)} bytes.")
            raise RuntimeError("Timed out waiting for the ESP32 to confirm the update.")

        readable, writable, _ = select.select([connection], [connection] if sending else [], [], remaining)
        if readable:
            reply = connection.recv(4096)
            if not reply:
                raise RuntimeError("The ESP32 closed the connection before confirming the update.")
            result += reply if result else reply.lstrip(b"0123456789")
            if result.strip() == b"OK":
                if sending:
                    raise RuntimeError("The ESP32 confirmed the update before the full image was sent.")
                return
            if b"\n" in result or len(result) > 256:
                raise RuntimeError(f"ESP32 OTA error: {result[:256].decode(errors='replace').strip()}")

        if writable:
            sent += connection.send(image[sent : sent + 4096])
            percent = 100 * sent // len(image)
            if progress and percent >= next_report:
                logging.info("Sent %d%% of the image", percent)
                next_report = (percent // 25 + 1) * 25
            if sent == len(image):
                logging.info("Waiting up to %d seconds for the ESP32 to confirm the update", RESULT_TIMEOUT)
                deadline = monotonic() + RESULT_TIMEOUT
            else:
                deadline = monotonic() + TRANSFER_TIMEOUT


def upload(args):
    image = args.file.read_bytes()
    if not image:
        raise RuntimeError("The OTA image is empty.")

    device = socket.gethostbyname(args.ip)
    with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as udp, socket.socket() as listener:
        udp.bind((args.host_ip, 0))
        udp.connect((device, args.port))
        udp.settimeout(args.timeout)
        listener.bind((udp.getsockname()[0], args.host_port))
        listener.listen(1)
        invite(udp, listener.getsockname()[1], image, args)

        listener.settimeout(TRANSFER_TIMEOUT)
        try:
            connection, peer = listener.accept()
        except TimeoutError:
            raise RuntimeError("The ESP32 accepted OTA but did not open the transfer connection.") from None
        with connection:
            if peer[0] != device:
                raise RuntimeError(f"Received an unexpected OTA transfer connection from {peer[0]}.")
            # Keep progress close to the transfer by limiting how much TCP queues ahead.
            connection.setsockopt(socket.SOL_SOCKET, socket.SO_SNDBUF, 16384)
            send_image(connection, image, args.progress)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("-i", "--ip", required=True)
    parser.add_argument("-f", "--file", required=True, type=Path)
    parser.add_argument("-I", "--host_ip", default="0.0.0.0")
    parser.add_argument("-p", "--port", type=int, default=3232)
    parser.add_argument("-P", "--host_port", type=int, default=0)
    parser.add_argument("-a", "--auth", default="")
    parser.add_argument("-t", "--timeout", type=int, default=3)
    parser.add_argument("-s", "--spiffs", action="store_true")
    parser.add_argument("-d", "--debug", action="store_true")
    parser.add_argument("-r", "--progress", action="store_true")
    args = parser.parse_args()
    log_level = logging.INFO if args.debug or args.progress else logging.WARNING
    logging.basicConfig(level=log_level, format="%(message)s")
    try:
        upload(args)
    except (OSError, RuntimeError) as error:
        logging.error("OTA failed: %s", error)
        return 1
    print("ESP32 confirmed the OTA update.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
