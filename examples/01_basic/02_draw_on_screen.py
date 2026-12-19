# วาดข้อความและรูปทรงบนหน้าจอบอร์ด (ภาพจะขึ้นในหน้า Preview ด้วย)
from maix import image, display, app, time

disp = display.Display()
x = 0
while not app.need_exit():
    img = image.Image(disp.width(), disp.height())
    img.draw_string(10, 10, "KidBright uAI Plus", image.COLOR_WHITE, scale=2)
    img.draw_rect(20, 60, 120, 80, image.COLOR_RED, thickness=3)
    img.draw_circle(x, 180, 25, image.COLOR_GREEN, thickness=-1)
    disp.show(img)
    x = (x + 8) % disp.width()
    time.sleep_ms(30)
