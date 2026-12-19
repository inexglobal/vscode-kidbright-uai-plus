# UDP ส่งข้อความแบบ broadcast ถึงทุกบอร์ดในวงแลนเดียวกัน (คู่กับ UDP Receiver)
import socket
from maix import app, time

PORT = 5005  # ต้องตรงกับฝั่ง Receiver
NAME = socket.gethostname()  # เช่น kidbright-65f3

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)

count = 0
while not app.need_exit():
    msg = f"{NAME}: hello #{count}"
    sock.sendto(msg.encode(), ("255.255.255.255", PORT))
    print("sent ->", msg)
    count += 1
    time.sleep(1)
sock.close()
