# Hello World: พิมพ์ข้อความออก Output ทุก 1 วินาที
from maix import app, time

count = 0
while not app.need_exit():
    print(f"Hello KidBright uAI Plus! #{count}")
    count += 1
    time.sleep(1)
