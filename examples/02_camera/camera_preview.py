# เปิดกล้องแล้วแสดงภาพบนจอ พร้อมค่า FPS
from maix import camera, display, image, app, time

cam = camera.Camera(512, 320)
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    img.draw_string(4, 4, f"FPS: {time.fps():.1f}", image.COLOR_GREEN)
    disp.show(img)
