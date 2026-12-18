# โปรเจกต์ UDP Group: บอร์ดที่ตั้ง GROUP เดียวกันส่ง-รับข้อมูลกันตามชื่อ topic ใช้ไลบรารี lib/kbnet.py
from maix import app, display, image, time
from lib.kbnet import GroupLink

GROUP = 1          # <-- ตั้งเลขกลุ่ม 0-255 ให้ตรงกันทุกบอร์ดที่จะคุยกัน
SEND_EVERY_MS = 1000

net = GroupLink(group=GROUP)
disp = display.Display()
log = []

# ตัวอย่างการรับแบบระบุ topic
def on_counter(value, sender):
    log.append(f"{sender}: counter = {value}")

def on_message(value, sender):
    log.append(f"{sender}: {value}")

net.on("counter", on_counter)
net.on("message", on_message)

print(f"I am {net.name}, group {GROUP}")
net.send("message", f"hello from {net.name}")

counter = 0
last_send = 0
while not app.need_exit():
    now = time.ticks_ms()
    if now - last_send >= SEND_EVERY_MS:
        net.send("counter", counter)                       # ตัวเลข
        net.send("status", {"fps": round(time.fps(), 1)})  # dict ก็ได้
        counter += 1
        last_send = now

    # แสดงผลบนจอ
    img = image.Image(disp.width(), disp.height())
    img.draw_string(8, 6, f"{net.name}  group {GROUP}", image.COLOR_YELLOW, scale=1.4)
    img.draw_string(8, 34, f"peers: {', '.join(net.peers()) or '-'}", image.COLOR_GREEN)
    for i, line in enumerate(log[-7:]):
        img.draw_string(8, 64 + i * 24, line[:45], image.COLOR_WHITE, scale=1.2)
    disp.show(img)
    del log[:-20]
    time.sleep_ms(50)

net.close()
