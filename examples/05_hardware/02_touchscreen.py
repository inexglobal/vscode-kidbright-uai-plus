# อ่านตำแหน่งที่แตะบนจอสัมผัส แล้ววาดจุดตามนิ้ว อ้างอิง MaixPy examples/vision/touchscreen
from maix import touchscreen, display, image, app, time

ts = touchscreen.TouchScreen()
disp = display.Display()
img = image.Image(disp.width(), disp.height())
img.draw_string(8, 8, "Touch the screen", image.COLOR_WHITE, scale=1.5)
disp.show(img)

was_pressed = False
while not app.need_exit():
    x, y, pressed = ts.read()
    if pressed:
        img.draw_circle(x, y, 6, image.COLOR_GREEN, thickness=-1)
        disp.show(img)
        was_pressed = True
    elif was_pressed:
        print(f"clicked at x: {x}, y: {y}")
        was_pressed = False
    time.sleep_ms(5)
