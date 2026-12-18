# ตรวจจับ AprilTag (ตระกูล TAG36H11) แสดงกรอบและ ID อ้างอิง MaixPy examples/vision/image_basic
from maix import camera, display, image, app
from maix.image import ApriltagFamilies

cam = camera.Camera(320, 240)
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    for a in img.find_apriltags(families=ApriltagFamilies.TAG36H11):
        c = a.corners()
        for i in range(4):
            img.draw_line(c[i][0], c[i][1], c[(i + 1) % 4][0], c[(i + 1) % 4][1], image.COLOR_GREEN, 2)
        img.draw_string(a.x(), a.y() - 15, f"id: {a.id()}", image.COLOR_GREEN)
    disp.show(img)
