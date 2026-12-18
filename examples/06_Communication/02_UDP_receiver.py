# UDP รับข้อความจากบอร์ดอื่น แล้วแสดงบนจอ (คู่กับ UDP Sender)
import socket
from maix import app, display, image

PORT = 5005

sock = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
sock.bind(("0.0.0.0", PORT))
sock.settimeout(0.5)  # ไม่ค้าง เพื่อให้กดออกจากแอปได้
disp = display.Display()
lines = [f"UDP listening on port {PORT}"]

def show():
    img = image.Image(disp.width(), disp.height())
    for i, t in enumerate(lines[-8:]):
        img.draw_string(8, 8 + i * 28, t, image.COLOR_WHITE, scale=1.5)
    disp.show(img)

show()
while not app.need_exit():
    try:
        data, addr = sock.recvfrom(1024)
    except socket.timeout:
        continue
    text = data.decode(errors="replace")
    print(f"from {addr[0]}: {text}")
    lines.append(text)
    show()
sock.close()
