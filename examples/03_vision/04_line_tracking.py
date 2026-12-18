# เดินตามเส้น: หาเส้นสีด้วย get_regression แล้วบอกมุมเอียง (ใช้กับหุ่นยนต์เดินตามเส้น) อ้างอิง MaixPy examples/vision/image_basic
from maix import camera, display, image, app

cam = camera.Camera(320, 240)
disp = display.Display()

# thresholds = [[0, 80, 40, 80, 10, 80]]      # แดง
thresholds = [[0, 80, -120, -10, 0, 30]]      # เขียว
# thresholds = [[0, 80, 30, 100, -120, -60]]  # น้ำเงิน

while not app.need_exit():
    img = cam.read()
    for a in img.get_regression(thresholds, area_threshold=100):
        img.draw_line(a.x1(), a.y1(), a.x2(), a.y2(), image.COLOR_GREEN, 2)
        theta = a.theta()
        theta = 270 - theta if theta > 90 else 90 - theta
        img.draw_string(0, 0, f"theta: {theta}, rho: {a.rho()}", image.COLOR_BLUE)
    disp.show(img)
