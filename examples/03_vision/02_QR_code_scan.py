# สแกน QR Code แล้วพิมพ์ข้อความที่อ่านได้
from maix import camera, display, image, app

cam = camera.Camera(320, 240)
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    for q in img.find_qrcodes():
        corners = q.corners()
        for i in range(4):
            a, b = corners[i], corners[(i + 1) % 4]
            img.draw_line(a[0], a[1], b[0], b[1], image.COLOR_RED, 2)
        x, y, w, h = q.rect()
        img.draw_string(x, y - 15, q.payload(), image.COLOR_RED)
        print("QR:", q.payload())
    disp.show(img)
