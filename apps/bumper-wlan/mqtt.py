"""The little MQTT 3.1.1 this needs, standard library only: connect, subscribe, publish at QoS 0, ping, read.
Bumper's own MQTT inside its pod, without TLS (bumper-wlan.container); nothing leaves the pod."""
import socket
import struct


def _laenge(n: int) -> bytes:
    out = bytearray()
    while True:
        b, n = n % 128, n // 128
        out.append(b | (0x80 if n else 0))
        if not n:
            return bytes(out)


def _text(s: str) -> bytes:
    b = s.encode()
    return struct.pack("!H", len(b)) + b


def paket(art: int, rest: bytes) -> bytes:
    return bytes([art]) + _laenge(len(rest)) + rest


def connect(client_id: str, user: str, keepalive: int) -> bytes:
    flags = 0x02 | (0x80 if user else 0)                  # clean session, a user name without a password
    return paket(0x10, _text("MQTT") + bytes([4, flags]) + struct.pack("!H", keepalive) + _text(client_id) +
                 (_text(user) if user else b""))


def subscribe(pid: int, themen: list[str]) -> bytes:
    return paket(0x82, struct.pack("!H", pid) + b"".join(_text(t) + b"\0" for t in themen))


def publish(thema: str, nutzlast: bytes) -> bytes:
    return paket(0x30, _text(thema) + nutzlast)


PING = paket(0xC0, b"")


class Verbindung:
    """one connection; lesen() returns (type, body) of each packet, publish's as (topic, payload)"""

    def __init__(self, host: str, port: int, client_id: str, user: str, keepalive: int = 60, warte: float = 10):
        self.sock = socket.create_connection((host, port), timeout=warte)
        self.sock.sendall(connect(client_id, user, keepalive))
        art, body = self.lesen(warte)
        if art != 0x20 or len(body) < 2 or body[1] != 0:
            raise ConnectionError(f"MQTT lehnt ab: Paket {art:#x}, Antwort {body[1:2].hex() or 'leer'}")

    def senden(self, daten: bytes) -> None:
        self.sock.sendall(daten)

    def _genau(self, n: int) -> bytes:
        out = b""
        while len(out) < n:
            stueck = self.sock.recv(n - len(out))
            if not stueck:
                raise ConnectionError("MQTT hat die Verbindung geschlossen")
            out += stueck
        return out

    def lesen(self, warte: float = 1) -> tuple[int, bytes]:
        """the next packet; socket.timeout when none began within warte seconds (then nothing was read)"""
        self.sock.settimeout(warte)
        kopf = self._genau(1)[0]
        self.sock.settimeout(30)                          # a packet begun is read whole: a map piece is large
        n, faktor = 0, 1
        while True:
            b = self._genau(1)[0]
            n += (b & 0x7F) * faktor
            faktor *= 128
            if not b & 0x80:
                break
        return kopf & 0xF0, self._genau(n)



def thema_und_last(body: bytes) -> tuple[str, bytes]:
    """a PUBLISH's topic and payload (QoS 0, as subscribed: no packet id)"""
    n = struct.unpack("!H", body[:2])[0]
    return body[2:2 + n].decode(errors="replace"), body[2 + n:]
