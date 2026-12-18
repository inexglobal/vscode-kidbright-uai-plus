# ตรวจจับวัตถุ 80 ชนิดด้วย YOLO11 (โมเดลใหม่ แม่นกว่า YOLOv5) อ้างอิง MaixPy examples/vision/ai_vision
from maix import camera, display, image, nn, app

detector = nn.YOLO11(model="/root/models/yolo11n.mud", dual_buff=True)
cam = camera.Camera(detector.input_width(), detector.input_height(), detector.input_format())
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    objs = detector.detect(img, conf_th=0.5, iou_th=0.45)
    for obj in objs:
        img.draw_rect(obj.x, obj.y, obj.w, obj.h, color=image.COLOR_RED)
        img.draw_string(obj.x, obj.y, f"{detector.labels[obj.class_id]}: {obj.score:.2f}", color=image.COLOR_RED)
    disp.show(img)
