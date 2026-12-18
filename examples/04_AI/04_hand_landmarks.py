# ตรวจจับมือและจุดข้อนิ้ว 21 จุด บอกมือซ้าย/ขวา อ้างอิง MaixPy examples/vision/ai_vision
from maix import camera, display, image, nn, app

detector = nn.HandLandmarks(model="/root/models/hand_landmarks.mud")
cam = camera.Camera(320, 240, detector.input_format())
disp = display.Display()

while not app.need_exit():
    img = cam.read()
    objs = detector.detect(img, conf_th=0.7, iou_th=0.45, conf_th2=0.8)
    for obj in objs:
        color = image.COLOR_RED if obj.class_id == 0 else image.COLOR_GREEN
        img.draw_string(obj.points[0], obj.points[1], f"{detector.labels[obj.class_id]}: {obj.score:.2f}", color=color, scale=1.4, thickness=2)
        detector.draw_hand(img, obj.class_id, obj.points, 4, 10, box=True)
    disp.show(img)
