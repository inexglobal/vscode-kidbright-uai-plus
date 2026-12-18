# TCP Client: ต่อไปยังบอร์ดที่รัน TCP Server แล้วส่งข้อความทุก 1 วินาที (แก้ SERVER_IP ให้ตรงกับจอของบอร์ด Server)
import socket
from maix import app, time

SERVER_IP = "192.168.1.100"  # <-- ใส่ IP ที่ขึ้นบนจอบอร์ด TCP Server
PORT = 6000
NAME = socket.gethostname()

while not app.need_exit():
    try:
        sock = socket.create_connection((SERVER_IP, PORT), timeout=3)
    except OSError as e:
        print("connect failed:", e, "- retry in 2 s")
        time.sleep(2)
        continue
    print("connected to", SERVER_IP)
    count = 0
    try:
        while not app.need_exit():
            sock.sendall(f"{NAME} #{count}\n".encode())
            reply = sock.recv(1024)
            if not reply:
                break
            print("server:", reply.decode().strip())
            count += 1
            time.sleep(1)
    except OSError as e:
        print("connection lost:", e)
    finally:
        sock.close()
