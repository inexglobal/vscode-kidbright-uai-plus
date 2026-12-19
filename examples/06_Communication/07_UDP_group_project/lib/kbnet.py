"""
kbnet: ส่งข้อมูลระหว่างบอร์ดในวงแลนเดียวกันด้วย UDP broadcast แบ่งเป็น "กลุ่ม" และ "topic"

    from lib.kbnet import GroupLink

    net = GroupLink(group=1)              # บอร์ดที่ตั้งเลขกลุ่มเดียวกันเท่านั้นจึงคุยกันได้
    net.send("temp", 25.4)                # ส่งค่า (ตัวเลข, ข้อความ, bool, list, dict) ไปที่ topic
    net.on("temp", lambda value, sender: print(sender, value))   # เรียกเมื่อมีค่าใหม่ใน topic
    net.get("temp")                       # ค่าล่าสุดของ topic (หรือ None)
    net.close()

รูปแบบข้อมูลบนเครือข่าย (JSON): {"g": กลุ่ม, "t": topic, "v": ค่า, "f": ชื่อผู้ส่ง, "n": node id, "s": ลำดับ}
"""
import json
import random
import socket
import threading
import time

DEFAULT_PORT = 5006
MAX_PACKET = 1400  # ให้อยู่ใน 1 แพ็กเก็ต UDP บนวงแลน


class GroupLink:
    def __init__(self, group=1, port=DEFAULT_PORT, name=None, receive_own=False):
        if not 0 <= int(group) <= 255:
            raise ValueError("group ต้องอยู่ระหว่าง 0-255")
        self.group = int(group)
        self.port = port
        self.name = name or socket.gethostname()
        self.receive_own = receive_own
        self._node = random.getrandbits(32)  # แยกแพ็กเก็ตของตัวเองออก แม้ชื่อซ้ำ
        self._seq = 0
        self._values = {}       # topic -> (value, sender, time)
        self._handlers = {}     # topic -> [callback]
        self._any = []          # callback(topic, value, sender)
        self._peers = {}        # sender -> (ip, last_seen)
        self._lock = threading.Lock()

        self._tx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._tx.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)

        self._rx = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        self._rx.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        if hasattr(socket, "SO_REUSEPORT"):
            try:
                self._rx.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEPORT, 1)
            except OSError:
                pass
        self._rx.bind(("0.0.0.0", port))
        self._rx.settimeout(0.3)

        self._running = True
        self._thread = threading.Thread(target=self._loop, daemon=True)
        self._thread.start()

    # ---------- ส่ง ----------
    def send(self, topic, value):
        """ส่งค่า value ไปที่ topic ให้ทุกบอร์ดในกลุ่มเดียวกัน"""
        self._seq = (self._seq + 1) & 0xFFFF
        packet = json.dumps(
            {"g": self.group, "t": str(topic), "v": value, "f": self.name, "n": self._node, "s": self._seq},
            separators=(",", ":"),
        ).encode()
        if len(packet) > MAX_PACKET:
            raise ValueError(f"ข้อมูลใหญ่เกิน {MAX_PACKET} bytes")
        self._tx.sendto(packet, ("255.255.255.255", self.port))

    # ---------- รับ ----------
    def on(self, topic, callback):
        """ลงทะเบียน callback(value, sender) ที่จะถูกเรียกเมื่อมีข้อมูลใหม่ใน topic"""
        with self._lock:
            self._handlers.setdefault(str(topic), []).append(callback)

    def on_any(self, callback):
        """ลงทะเบียน callback(topic, value, sender) สำหรับทุก topic"""
        with self._lock:
            self._any.append(callback)

    def get(self, topic, default=None):
        """ค่าล่าสุดที่ได้รับของ topic"""
        with self._lock:
            item = self._values.get(str(topic))
        return item[0] if item else default

    def values(self):
        """dict ของทุก topic -> (value, sender, เวลาที่ได้รับ)"""
        with self._lock:
            return dict(self._values)

    def peers(self, timeout=10):
        """รายชื่อบอร์ดในกลุ่มที่ส่งข้อมูลมาภายใน timeout วินาที -> {ชื่อ: ip}"""
        now = time.time()
        with self._lock:
            return {n: ip for n, (ip, t) in self._peers.items() if now - t <= timeout}

    def _loop(self):
        while self._running:
            try:
                data, addr = self._rx.recvfrom(2048)
            except socket.timeout:
                continue
            except OSError:
                break
            try:
                msg = json.loads(data.decode())
                if msg.get("g") != self.group:
                    continue  # คนละกลุ่ม
                if msg.get("n") == self._node and not self.receive_own:
                    continue  # ข้อความของตัวเอง
                topic, value, sender = str(msg["t"]), msg.get("v"), msg.get("f", addr[0])
            except (ValueError, KeyError, TypeError):
                continue  # ไม่ใช่แพ็กเก็ตของ kbnet
            with self._lock:
                self._values[topic] = (value, sender, time.time())
                self._peers[sender] = (addr[0], time.time())
                topic_cbs = list(self._handlers.get(topic, []))
                any_cbs = list(self._any)
            for cb in topic_cbs:
                self._call(cb, value, sender)
            for cb in any_cbs:
                self._call(cb, topic, value, sender)

    @staticmethod
    def _call(cb, *args):
        try:
            cb(*args)
        except Exception as e:  # อย่าให้ error ใน callback ทำให้การรับหยุด
            print("[kbnet] callback error:", e)

    def close(self):
        self._running = False
        self._thread.join(timeout=1)
        self._rx.close()
        self._tx.close()
