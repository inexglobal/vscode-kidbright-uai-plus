# TCP Server: รอบอร์ดอื่นต่อเข้ามา รับข้อความแล้วตอบกลับ (คู่กับ TCP Client) IP ของบอร์ดนี้จะขึ้นบนจอ
import socket
from maix import app, display, image

PORT = 6000

def my_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("8.8.8.8", 80))  # ไม่ได้ส่งข้อมูลจริง แค่หาว่าใช้ IP ไหนออกเน็ต
        return s.getsockname()[0]
    except OSError:
        return "0.0.0.0"
    finally:
        s.close()

disp = display.Display()
def show(*lines):
    img = image.Image(disp.width(), disp.height())
    for i, t in enumerate(lines):
        img.draw_string(8, 8 + i * 30, t, image.COLOR_WHITE, scale=1.5)
    disp.show(img)

server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
server.bind(("0.0.0.0", PORT))
server.listen(1)
server.settimeout(0.5)
ip = my_ip()
print(f"TCP server at {ip}:{PORT}")
show("TCP Server", f"{ip}:{PORT}", "waiting...")

while not app.need_exit():
    try:
        conn, addr = server.accept()
    except socket.timeout:
        continue
    print("client connected:", addr[0])
    conn.settimeout(0.5)
    with conn:
        while not app.need_exit():
            try:
                data = conn.recv(1024)
            except socket.timeout:
                continue
            if not data:
                break  # client ปิดการเชื่อมต่อ
            text = data.decode(errors="replace").strip()
            print(f"{addr[0]} says: {text}")
            show("TCP Server", f"{ip}:{PORT}", f"from {addr[0]}", text)
            conn.sendall(f"ok: {text}\n".encode())
    print("client disconnected")
server.close()
