# ติดตามวัตถุสีแดงด้วย find_blobs
# ปรับค่า threshold (L min, L max, A min, A max, B min, B max) ตามสีที่ต้องการ
from maix import camera, display, image, app

RED = [[0, 80, 40, 80, 10, 80]]
GREEN = [[0, 80, -120, -10, 0, 30]]
BLUE = [[0, 80, 30, 100, -120, -60]]

cam = camera.Camera(320, 240)
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    blobs = img.find_blobs(RED, pixels_threshold=500)
    for b in blobs:
        img.draw_rect(b.x(), b.y(), b.w(), b.h(), image.COLOR_GREEN, 2)
        img.draw_string(b.x(), b.y() - 15, f"({b.cx()},{b.cy()})", image.COLOR_GREEN)
    disp.show(img)
