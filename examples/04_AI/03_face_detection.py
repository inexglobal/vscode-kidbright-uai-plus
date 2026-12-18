# ตรวจจับใบหน้าพร้อมจุดสำคัญ (ตา จมูก ปาก) อ้างอิง MaixPy examples/vision/ai_vision
import math
from maix import camera, display, image, nn, app

detector = nn.YOLOv8(model="/root/models/yolov8n_face.mud", dual_buff=False)

cam = camera.Camera(detector.input_width(), detector.input_height(), detector.input_format())
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    for obj in detector.detect(img, conf_th=0.4, iou_th=0.45):
        img.draw_rect(obj.x, obj.y, obj.w, obj.h, color=image.COLOR_RED)
        radius = math.ceil(obj.w / 10)
        img.draw_keypoints(obj.points, image.COLOR_RED, size=min(radius, 4))
    disp.show(img)
